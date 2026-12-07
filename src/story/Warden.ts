import * as THREE from 'three';
import type { Game } from '../core/Game';
import { CELL, type ChunkId } from '../data/maps';
import { WARDEN_LINES, type WardenLines, type WardenRole } from '../data/wardenLines';
import type { Level } from '../world/Level';

/** How far past N-1 the diver gets before WARDEN seals it behind them (world units). */
const SEAL_DEPTH = 9;

/**
 * WARDEN-09's voice and escalation beats (docs/M5-WARDEN-09.md §3.5, step 8).
 *
 * Event-driven, never timed. Each beat fires once from its trigger and is a
 * run flag, so `applyWorld` rebuilds its effect after a load:
 *   1. `warden_beat1` first positive evidence → WARDEN calls Vance by name.
 *   2. `warden_beat2` deep into the dark North Wing → N-1 seals behind you,
 *      reopening only when Sparks restores the wing's power.
 *   3. `warden_beat3:<wing>` second spike component built (flag
 *      `spike_parts_2`, set by the fabricator in step 9) → the lights in your
 *      wing go out and an interference field rises there.
 * Lines are deliberately variant-neutral: the PA never hints at the protocol.
 */
export class Warden {
  private atrium: Level;
  private north: Level;

  constructor(private g: Game) {
    this.atrium = g.station.level('atrium');
    this.north = g.station.level('north');
    g.state.bus.on('flag', (f) => {
      if (f.startsWith('evf:')) this.beat1();
      else if (f === 'north_power') this.releaseNorth();
      else if (f === 'spike_parts_2') this.beat3();
    });
    this.register();
  }

  private get s() {
    return this.g.state;
  }

  /**
   * Which voice WARDEN speaks in (M6 §3.6): `cause` when WARDEN-09 is the
   * run's crisis, `bystander` otherwise. `?debug&wardenrole=bystander` plays
   * the other set for review.
   */
  get role(): WardenRole {
    const s = this.s;
    if (s.debug) {
      const r = new URLSearchParams(location.search).get('wardenrole');
      if (r === 'cause' || r === 'bystander') return r;
    }
    return s.crisis.crisis === 'warden' ? 'cause' : 'bystander';
  }

  /** The line set for the current role. */
  get lines(): WardenLines {
    return WARDEN_LINES[this.role];
  }

  /** WARDEN on the PA: chime, flat burble, a red-edged line. */
  say(text: string, delay = 0): void {
    this.g.after(delay, () => {
      this.g.audio.wardenVoice(Math.min(14, 4 + Math.round(text.length / 12)));
      this.s.toast(text, 'warden');
    });
  }

  // ---------------------------------------------------------------------------
  // Beats
  // ---------------------------------------------------------------------------

  private beat1(): void {
    const s = this.s;
    if (!s.setFlag('warden_beat1')) return;
    this.g.after(2, () => this.g.audio.sting('warden'));
    s.chronicle.record('warden', 'WARDEN-09 spoke to Vance by name', {});
    this.say(this.lines.beat1[0], 2.2);
    this.say(this.lines.beat1[1], 9);
  }

  private beat2(): void {
    const g = this.g;
    const s = this.s;
    if (!s.setFlag('warden_beat2')) return;
    g.audio.sting('warden');
    s.chronicle.record('warden', 'WARDEN-09 sealed N-1 behind Vance', {});
    this.atrium.closeDoor('N');
    g.audio.impact(0.6);
    g.rig.shake(0.45);
    // Respawn inside the wing, never on the wrong side of a sealed door.
    const cp = this.north.checkpoints[0] ?? this.north.cellCenter(12, 22);
    g.checkpoint.copy(cp);
    g.save();
    this.say(this.lines.beat2, 0.8);
    if (!s.has('n3_released'))
      g.after(8, () => s.toast('N-3 intercom, Sparks: "That wasn\'t me! Something just slammed N-1 — I didn\'t touch it. Get the power back and the doors are ours again."', 'alert'));
  }

  private releaseNorth(): void {
    if (!this.s.has('warden_beat2')) return;
    this.g.after(3, () => {
      this.atrium.openDoor('N');
      this.g.audio.doorOpen();
      this.say(this.lines.n1Released);
    });
  }

  private beat3(): void {
    const g = this.g;
    const s = this.s;
    const wing = g.currentChunk?.id ?? 'atrium';
    if (!s.setFlag(`warden_beat3:${wing}`)) return;
    s.setFlag('warden_beat3');
    g.audio.sting('warden');
    s.chronicle.record('warden', `WARDEN-09 cut the lights in ${wing}`, {});
    this.say(this.lines.beat3);
    g.after(2.4, () => {
      this.blackout(wing, false);
      g.audio.impact(0.5);
      g.rig.shake(0.3);
      s.advanceStage('WARDEN BLACKOUT');
      g.save();
    });
  }

  /** Lights out in a wing plus a strong interference field across it, until WARDEN is beaten. */
  private blackout(wing: ChunkId, _instant: boolean): void {
    const l = this.g.station.level(wing);
    l.setBlackout(true);
    const b = l.bounds();
    const centre = new THREE.Vector3((b.min.x + b.max.x) / 2, 0, (b.min.y + b.max.y) / 2);
    const radius = Math.max(b.max.x - b.min.x, b.max.y - b.min.y) * 0.6;
    this.g.interference.add({ id: `warden_blackout_${wing}`, pos: centre, radius, strength: 0.65, drain: 0.6, enabled: () => !this.s.has('warden_down') });
  }

  // ---------------------------------------------------------------------------
  // Triggers, world state, interactions
  // ---------------------------------------------------------------------------

  /** First visit to a wing after WARDEN has spoken: it comments (variant-neutral). */
  enterChunk(level: Level): void {
    const s = this.s;
    const line = this.lines.wing[level.id];
    if (!line || !s.has('warden_beat1') || s.has('warden_down') || !s.setFlag(`warden_wing:${level.id}`)) return;
    this.say(line, 1.6);
  }

  /** One-off remarks on things Vance does to WARDEN's property. */
  remark(key: 'droneRipped' | 'pinger'): void {
    const s = this.s;
    if (!s.has('warden_beat1') || s.has('warden_down') || !s.setFlag(`warden_remark:${key}`)) return;
    this.say(this.lines[key], 1.2);
  }

  update(): void {
    const s = this.s;
    const g = this.g;
    if (s.has('warden_beat2') || s.has('north_power') || g.currentChunk?.id !== 'north') return;
    const n = this.atrium.doors.find((d) => d.ch === 'N');
    if (n && n.pos.distanceTo(g.player.position) > SEAL_DEPTH) this.beat2();
  }

  /** Rebuild beat effects from flags (after a load). Runs after the wings, so it can re-close N-1. */
  applyWorld(instant: boolean): void {
    const s = this.s;
    if (s.has('warden_beat2') && !s.has('north_power')) this.atrium.closeDoor('N', instant);
    if (!s.has('warden_down'))
      for (const f of s.flags) if (f.startsWith('warden_beat3:')) this.blackout(f.slice('warden_beat3:'.length) as ChunkId, instant);
  }

  debugReadout(): string {
    const s = this.s;
    const n = this.atrium.doors.find((d) => d.ch === 'N');
    const beats = [1, 2, 3].filter((i) => s.has(`warden_beat${i}`)).join(',') || 'none';
    return `role=${this.role}  beats=${beats}  N-1=${n ? (n.powered ? 'open' : 'shut') : '?'}  field=${this.g.interference.level.toFixed(2)}  drones=${this.g.drones.list.map((d) => d.mode).join('/')}`;
  }

  private register(): void {
    const g = this.g;
    const s = this.s;
    const n = this.atrium.doors.find((d) => d.ch === 'N');
    if (!n) return;
    // The inside face of N-1, for when it has been slammed behind you.
    g.interactions.add({
      id: 'n1-inside',
      position: n.pos.clone().addScaledVector(n.facing, -CELL * 0.9),
      range: 2.2,
      promptHeight: 2.4,
      label: () => 'N-1 bulkhead (sealed)',
      enabled: () => s.has('warden_beat2') && !s.has('north_power'),
      onInteract: () => {
        g.audio.deny();
        if (s.setFlag('warden_n1_tried')) this.say(this.lines.n1Tried);
        else s.toast('N-1 · LOCKED — OVERRIDE: WARDEN-09. The servo won\'t answer. North Wing power would give the crew control back.', 'warn');
      },
    });
  }
}
