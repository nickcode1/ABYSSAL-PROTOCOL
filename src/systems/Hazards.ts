import * as THREE from 'three';
import type { Player } from '../entities/Player';
import { PAL } from '../graphics/PixelTextureGenerator';
import type { Level, Leak, Pylon } from '../world/Level';
import { BurstParticles } from '../world/Particles';
import type { Station } from '../world/Station';

const VENT_CYCLE = 4.4;
const VENT_BURST = 1.4;
const VENT_WARN = 0.7;
const VENT_RADIUS = 1.15;

const ARC_CYCLE = 3.2;
const ARC_ON = 1.4;
const ARC_WARN = 0.6;

const LEAK_RADIUS = 2.6;
const O2_DRAIN = 11;
const O2_REGEN = 4;
const O2_STATION = 45;
const SUFFOCATE = 14;

interface Arc {
  level: Level;
  a: Pylon;
  b: Pylon;
  disabled: boolean;
  lines: THREE.Line[];
  wasOn: boolean;
}

export type HazardKind = 'steam' | 'arc' | 'suffocation' | 'smoker';

/**
 * Environmental hazards. All run on fixed, readable rhythms with a visible
 * and audible tell — never a global clock. Dashing grants i-frames.
 */
export class Hazards {
  readonly steam: BurstParticles;
  readonly spray: BurstParticles;
  /** Black-smoker plumes outside the hull (dark, heavy particles). */
  readonly plume: BurstParticles;
  private vents: { pos: THREE.Vector3; phase: 0 | 1; kind?: 'steam' | 'smoker'; wasBursting: boolean; wasWarning: boolean }[];
  private arcs: Arc[] = [];
  private leaks: Leak[];
  private o2Stations: THREE.Vector3[];
  private hitCooldown = 0;
  /** True while the player is in a breach spray this frame. */
  inLeak = false;
  atStation = false;
  /** Extra O₂ drain this frame from other sources (spore clouds, open water outside). */
  externalDrain = 0;
  /** True while anything is draining your air. */
  draining = false;
  onBurst?: (pos: THREE.Vector3) => void;
  onArc?: (pos: THREE.Vector3) => void;
  onHit?: (kind: HazardKind) => void;

  constructor(station: Station, scene: THREE.Scene) {
    this.vents = station.levels.flatMap((l) => l.vents.map((v) => ({ ...v, wasBursting: false, wasWarning: false })));
    this.leaks = station.levels.flatMap((l) => l.leaks);
    this.o2Stations = station.levels.flatMap((l) => l.o2Stations);
    this.steam = new BurstParticles(600, new THREE.Color(0xa9bcc4), 0.55, 1.2, 0.6, false);
    this.spray = new BurstParticles(360, new THREE.Color(0x7ecbe6), 0.32, 0.4, -7);
    this.plume = new BurstParticles(500, new THREE.Color(0x2a2624), 0.7, 1.6, 0.9, false);
    scene.add(this.steam.points, this.spray.points, this.plume.points);

    // Pylons pair up in build order (top then bottom of each gate).
    for (const level of station.levels) {
      for (let i = 0; i + 1 < level.pylons.length; i += 2) {
        const mk = (color: string) => {
          const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(12 * 3), 3));
          const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, toneMapped: false }));
          line.frustumCulled = false;
          line.visible = false;
          scene.add(line);
          return line;
        };
        this.arcs.push({ level, a: level.pylons[i], b: level.pylons[i + 1], disabled: false, lines: [mk(PAL.white), mk(PAL.teal3)], wasOn: false });
      }
    }
  }

  /** Kill every arc gate in a chunk (welding its junction box). */
  disableArcs(level: Level): void {
    for (const a of this.arcs)
      if (a.level === level) {
        a.disabled = true;
        a.lines.forEach((l) => (l.visible = false));
        a.a.coil.color.set(PAL.steel2);
        a.b.coil.color.set(PAL.steel2);
      }
  }

  update(dt: number, t: number, player: Player): void {
    this.hitCooldown = Math.max(0, this.hitCooldown - dt);
    this.updateVents(t, player);
    this.updateArcs(t, player);
    this.updateOxygen(dt, t, player);
    this.steam.update(dt);
    this.spray.update(dt);
    this.plume.update(dt);
  }

  private hurt(player: Player, from: THREE.Vector3, force: number, dmg: number, kind: HazardKind): void {
    if (player.isDashing || this.hitCooldown > 0) return;
    player.knockback(from, force, dmg);
    this.hitCooldown = 0.9;
    this.onHit?.(kind);
  }

  private updateVents(t: number, player: Player): void {
    for (const v of this.vents) {
      const phase = (t + v.phase * (VENT_CYCLE / 2)) % VENT_CYCLE;
      const bursting = phase < VENT_BURST;
      const warning = !bursting && phase > VENT_CYCLE - VENT_WARN;
      const smoker = v.kind === 'smoker';
      const sys = smoker ? this.plume : this.steam;
      const top = smoker ? 2.2 : 0.15;
      if (bursting) {
        for (let i = 0; i < 3; i++)
          sys.emit(
            v.pos.x + (Math.random() - 0.5) * 0.8,
            top,
            v.pos.z + (Math.random() - 0.5) * 0.8,
            (Math.random() - 0.5) * (smoker ? 3.2 : 1.2),
            (smoker ? 3 : 5) + Math.random() * 3,
            (Math.random() - 0.5) * 1.2,
            0.9 + Math.random() * 0.5,
          );
        const d = Math.hypot(player.position.x - v.pos.x, player.position.z - v.pos.z);
        // Smokers scald a wider ring around the chimney.
        if (d < (smoker ? 2.1 : VENT_RADIUS) + player.radius * 0.5) this.hurt(player, v.pos, 9, smoker ? 10 : 8, smoker ? 'smoker' : 'steam');
      } else if (warning && Math.random() < 0.3) {
        sys.emit(v.pos.x + (Math.random() - 0.5) * 0.5, top, v.pos.z + (Math.random() - 0.5) * 0.5, 0, 1.2, 0, 0.6);
      }
      if (bursting && !v.wasBursting) this.onBurst?.(v.pos);
      v.wasBursting = bursting;
      v.wasWarning = warning;
    }
  }

  private updateArcs(t: number, player: Player): void {
    const frame = Math.floor(t * 15);
    for (const arc of this.arcs) {
      if (arc.disabled) continue;
      const phase = t % ARC_CYCLE;
      const on = phase < ARC_ON;
      const warn = !on && phase > ARC_CYCLE - ARC_WARN;
      const coilCol = on ? PAL.white : warn ? (frame % 2 ? PAL.teal3 : PAL.teal1) : PAL.teal1;
      arc.a.coil.color.set(coilCol);
      arc.b.coil.color.set(coilCol);
      for (const [li, line] of arc.lines.entries()) {
        line.visible = on;
        if (!on) continue;
        // Jagged lightning, re-rolled at 15 FPS.
        const pos = line.geometry.attributes.position as THREE.BufferAttribute;
        const n = pos.count;
        for (let i = 0; i < n; i++) {
          const k = i / (n - 1);
          const jitter = i === 0 || i === n - 1 ? 0 : 0.35;
          const seed = Math.sin((frame + li * 7) * 12.9898 + i * 78.233) * 43758.5453;
          const rx = (seed - Math.floor(seed) - 0.5) * jitter * 2;
          const seed2 = Math.sin((frame + li * 3) * 4.1 + i * 9.7) * 1234.5;
          const ry = (seed2 - Math.floor(seed2) - 0.5) * jitter;
          pos.setXYZ(i, THREE.MathUtils.lerp(arc.a.pos.x, arc.b.pos.x, k) + rx, 1.7 + ry, THREE.MathUtils.lerp(arc.a.pos.z, arc.b.pos.z, k) + rx * 0.3);
        }
        pos.needsUpdate = true;
      }
      if (on && !arc.wasOn) this.onArc?.(arc.a.pos.clone().lerp(arc.b.pos, 0.5));
      arc.wasOn = on;
      if (on) {
        // Distance from player to the arc segment on the ground plane.
        const ax = arc.a.pos.x;
        const az = arc.a.pos.z;
        const bx = arc.b.pos.x - ax;
        const bz = arc.b.pos.z - az;
        const k = THREE.MathUtils.clamp(((player.position.x - ax) * bx + (player.position.z - az) * bz) / (bx * bx + bz * bz), 0, 1);
        const cx = ax + bx * k;
        const cz = az + bz * k;
        if (Math.hypot(player.position.x - cx, player.position.z - cz) < 0.6) this.hurt(player, new THREE.Vector3(cx, 0, cz), 11, 14, 'arc');
      }
    }
  }

  private updateOxygen(dt: number, t: number, player: Player): void {
    this.inLeak = false;
    const emitTick = Math.floor(t * 30) !== Math.floor((t - dt) * 30);
    for (const leak of this.leaks) {
      if (leak.sealed) continue;
      if (emitTick)
        for (let i = 0; i < 3; i++)
          this.spray.emit(
            leak.pos.x + (Math.random() - 0.5) * 0.3,
            leak.pos.y + (Math.random() - 0.5) * 0.3,
            leak.pos.z + (Math.random() - 0.5) * 0.3,
            leak.dir.x * (5 + Math.random() * 3) + (Math.random() - 0.5) * 2,
            Math.random() * 2,
            leak.dir.z * (5 + Math.random() * 3) + (Math.random() - 0.5) * 2,
            0.6 + Math.random() * 0.3,
          );
      const zx = leak.pos.x + leak.dir.x * 2;
      const zz = leak.pos.z + leak.dir.z * 2;
      if (Math.hypot(player.position.x - zx, player.position.z - zz) < LEAK_RADIUS) this.inLeak = true;
    }
    this.atStation = this.o2Stations.some((s) => Math.hypot(player.position.x - s.x, player.position.z - s.z) < 2.2);
    const drain = (this.inLeak ? O2_DRAIN : 0) + this.externalDrain;
    this.draining = drain > 0 && !this.atStation;
    if (this.atStation) player.oxygen = Math.min(100, player.oxygen + O2_STATION * dt);
    else if (drain > 0) player.oxygen = Math.max(0, player.oxygen - drain * dt);
    else player.oxygen = Math.min(100, player.oxygen + O2_REGEN * dt);
    if (player.oxygen <= 0) {
      player.integrity = Math.max(0, player.integrity - SUFFOCATE * dt);
      player.hurtFlash = Math.max(player.hurtFlash, 0.4);
      if (this.hitCooldown <= 0) {
        this.hitCooldown = 1;
        this.onHit?.('suffocation');
      }
    }
  }

  /** Stepped helper for HUD/audio: is any arc currently live near the player? */
  arcNear(p: THREE.Vector3, t: number): boolean {
    if (t % ARC_CYCLE >= ARC_ON) return false;
    return this.arcs.some((a) => !a.disabled && a.a.pos.distanceTo(p) < 10);
  }

  resize(h: number): void {
    this.steam.resize(h);
    this.spray.resize(h);
    this.plume.resize(h);
  }
}
