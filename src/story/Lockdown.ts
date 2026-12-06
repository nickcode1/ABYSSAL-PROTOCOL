import * as THREE from 'three';
import { TOOL_TETHER, type Game } from '../core/Game';
import type { ChunkId } from '../data/maps';
import type { Drone } from '../systems/Drones';
import type { Level } from '../world/Level';

/** How close you must be to rip a stunned drone's battery out with the tether. */
const RIP_RANGE = 4.5;

/**
 * Hazard-lockdown drones, story side (DESIGN.md §6, M5 step 9b).
 *
 * - Every drone is a tether target: the first latch knocks it out of the air;
 *   latching a downed drone again from close range rips its battery out, and
 *   it stays down for good (`drone_dead:<id>`). The battery is a power cell:
 *   if the spike still needs one, that's it (`part_raw:cell`).
 * - North security drones answer to the grid's alarm; lone lockdown drones
 *   hunt on their own.
 * - WARDEN's beat 3 wakes a lockdown patrol in the wing it blacks out
 *   (`warden_beat3:<wing>` → drone `warden_<wing>`); `warden_down` stands
 *   every lockdown drone down.
 */
export class Lockdown {
  private wired = new Set<string>();

  constructor(private g: Game) {
    const d = g.drones;
    for (const x of d.list) this.wire(x);
    d.onSpot = (x) => this.spotted(x);
    d.onZap = (_x, from) => this.zapped(from);
    d.onStun = () => {
      g.audio.zap(0.9);
      g.audio.impact(0.25);
    };
    g.state.bus.on('flag', (f) => {
      if (f.startsWith('warden_beat3:')) g.after(3.2, () => this.wakePatrol(f.slice('warden_beat3:'.length) as ChunkId, false));
      if (f === 'warden_down') this.standDown();
    });
  }

  private get s() {
    return this.g.state;
  }

  /** Make a drone a tether target (once). */
  private wire(d: Drone): void {
    if (this.wired.has(d.id)) return;
    this.wired.add(d.id);
    this.g.tether.add({
      id: 'drone',
      pos: () => d.pos,
      label: 'DRONE',
      enabled: () => d.mode === 'patrol' || d.mode === 'hunt' || d.mode === 'lured' || d.mode === 'stunned',
      onLatch: () => this.latched(d),
    });
  }

  private latched(d: Drone): void {
    const g = this.g;
    const s = this.s;
    const close = d.pos.distanceTo(g.player.position.clone().setY(d.pos.y)) <= RIP_RANGE;
    if (d.mode === 'stunned' && close) return this.rip(d);
    if (d.mode === 'stunned') {
      s.toast('Too far to get a grip on its battery. Get closer and latch it again.', 'warn');
      return;
    }
    g.drones.stun(d);
    s.chronicle.record('stealth', 'Knocked a drone out of the air', { pressure: 1 }, { once: 'drone_stun' });
    if (s.setFlag('hint_drone_rip')) g.after(0.8, () => g.forceHint(`It's down for a few seconds. Get close and latch it again with the tether <kbd>${TOOL_TETHER + 1}</kbd> to rip its battery out.`, 6));
  }

  private rip(d: Drone): void {
    const g = this.g;
    const s = this.s;
    g.drones.kill(d);
    s.setFlag(`drone_dead:${d.id}`);
    g.story.warden.remark('droneRipped');
    g.audio.impact(0.5);
    g.audio.zap(1);
    g.rig.shake(0.35);
    s.chronicle.record('stealth', 'Ripped the battery out of a drone', { pressure: 1, recklessness: 1 });
    const needsCell = s.has('spike_known') && !s.has('part_raw:cell') && !s.has('part_fab:cell');
    if (needsCell) s.setFlag('part_raw:cell');
    else s.toast(`Battery ripped out. The drone drops and stays down.${s.has('part_raw:cell') || s.has('part_fab:cell') ? ' (You already have a power cell for the spike.)' : ''}`, 'success');
    g.save();
  }

  private spotted(d: Drone): void {
    const g = this.g;
    if (g.security.owns(d)) {
      g.security.raise('drone');
      return;
    }
    g.audio.alarm();
    g.rig.shake(0.15);
    if (this.s.setFlag('hint_lockdown_drone')) this.s.toast('LOCKDOWN DRONE — it has seen you. Break its line of sight, kill your lamp, or knock it down.', 'alert');
  }

  private zapped(from: THREE.Vector3): void {
    const g = this.g;
    g.player.knockback(from, 10, 16);
    g.audio.zap(1);
    g.audio.hurt();
    g.rig.shake(0.4);
    this.s.chronicle.record('hazard', 'Zapped by a drone', { recklessness: 1 });
  }

  /** WARDEN's beat 3: a lockdown drone spins up in the blacked-out wing, out of the diver's immediate reach. */
  private wakePatrol(wing: ChunkId, instant: boolean): void {
    const g = this.g;
    const id = `warden_${wing}`;
    if (g.drones.byId(id) || this.s.has('warden_down')) return;
    const l = g.station.level(wing);
    const spot = this.patrolSpot(l);
    if (!spot) return;
    const d = g.drones.spawn(id, spot, l, 'lockdown');
    this.wire(d);
    if (this.s.has(`drone_dead:${id}`)) g.drones.kill(d, true);
    if (!instant) {
      g.audio.beep(180, 0.4, 0.05, 'sawtooth');
      this.s.toast('Somewhere in the dark, rotors spin up. A lockdown drone, answering to WARDEN.', 'warn');
    }
  }

  /** A floor cell with a long open run (a corridor or hall), not on top of the diver. */
  private patrolSpot(l: Level): THREE.Vector3 | null {
    const p = this.g.player.position;
    let best: THREE.Vector3 | null = null;
    let bestScore = -Infinity;
    const run = (c: number, r: number, dc: number, dr: number) => {
      let n = 0;
      while (!l.isSolid(c + dc * (n + 1), r + dr * (n + 1)) && n < 30) n++;
      return n;
    };
    for (let r = 0; r < l.rows; r++)
      for (let c = 0; c < l.cols; c++) {
        if (l.isSolid(c, r)) continue;
        const pos = l.cellCenter(c, r);
        const away = pos.distanceTo(p);
        if (away < 9) continue;
        const len = Math.max(run(c, r, -1, 0) + run(c, r, 1, 0), run(c, r, 0, -1) + run(c, r, 0, 1));
        const score = Math.min(len, 16) - Math.abs(away - 14) * 0.3;
        if (score > bestScore) {
          bestScore = score;
          best = pos;
        }
      }
    return best;
  }

  /**
   * WARDEN takes a wing's drones for itself (the finale): docked security
   * drones there wake as lockdown units, and a fresh patrol spins up.
   */
  rouse(wing: ChunkId, instant: boolean): void {
    if (this.s.has('warden_down')) return;
    for (const d of this.g.drones.list)
      if (d.level.id === wing && d.mode === 'docked') {
        d.owner = 'lockdown';
        d.mode = 'patrol';
      }
    this.wakePatrol(wing, instant);
  }

  private standDown(): void {
    for (const d of this.g.drones.list) if (d.owner === 'lockdown') this.g.drones.dock(d);
  }

  /** Rebuild drones from flags after a load: WARDEN's patrols, ripped batteries, stand-down. */
  applyWorld(): void {
    const s = this.s;
    for (const f of s.flags) if (f.startsWith('warden_beat3:')) this.wakePatrol(f.slice('warden_beat3:'.length) as ChunkId, true);
    for (const f of s.flags)
      if (f.startsWith('drone_dead:')) {
        const d = this.g.drones.byId(f.slice('drone_dead:'.length));
        if (d) this.g.drones.kill(d, true);
      }
    if (s.has('warden_down')) this.standDown();
  }
}
