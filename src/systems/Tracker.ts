import * as THREE from 'three';

/**
 * Minimap motion tracker (M6 §3.5): acoustic blips for moving things within
 * range. Stillness is invisible to it. Earned at the sonar console once North
 * power is on (`has_tracker`). Under interference it lies: dropped blips,
 * smeared positions and ghost blips, scaled by field strength.
 */

/** Tracker reach (m) and how long a blip lingers after the last movement it heard. */
export const TRACKER_RANGE = 26;
const LINGER = 0.9;
/** Speed (m/s) above which something registers: anything mobile, or crew in a hurry. */
const MOVE = 0.7;
const CREW_MOVE = 2.4;

export type BlipKind = 'drone' | 'fauna' | 'crew' | 'ghost';

export interface Trackable {
  id: string;
  pos: THREE.Vector3;
  kind: Exclude<BlipKind, 'ghost'>;
}

export interface Blip {
  x: number;
  z: number;
  /** 1 fresh → 0 gone. */
  life: number;
  kind: BlipKind;
}

export class Tracker {
  private last = new Map<string, { x: number; z: number }>();
  private live = new Map<string, Blip>();
  private ghosts: Blip[] = [];
  private ghostT = 0;

  /** Current blips, for the minimap (empty unless the tracker is owned). */
  readonly blips: Blip[] = [];

  update(dt: number, on: boolean, player: THREE.Vector3, things: Trackable[], noise: number): void {
    this.blips.length = 0;
    if (!on || dt <= 0) {
      this.last.clear();
      this.live.clear();
      this.ghosts.length = 0;
      return;
    }
    const seen = new Set<string>();
    for (const t of things) {
      seen.add(t.id);
      const prev = this.last.get(t.id);
      this.last.set(t.id, { x: t.pos.x, z: t.pos.z });
      if (!prev) continue;
      const speed = Math.hypot(t.pos.x - prev.x, t.pos.z - prev.z) / dt;
      if (Math.hypot(t.pos.x - player.x, t.pos.z - player.z) > TRACKER_RANGE) continue;
      if (speed < (t.kind === 'crew' ? CREW_MOVE : MOVE)) continue;
      // Interference drops returns and smears the ones it keeps.
      if (noise > 0.02 && Math.random() < noise * 0.5) continue;
      const smear = noise * 4;
      this.live.set(t.id, {
        x: t.pos.x + (Math.random() - 0.5) * smear,
        z: t.pos.z + (Math.random() - 0.5) * smear,
        life: 1,
        kind: t.kind,
      });
    }
    for (const id of this.last.keys()) if (!seen.has(id)) this.last.delete(id);
    for (const [id, b] of this.live) {
      b.life -= dt / LINGER;
      if (b.life <= 0) this.live.delete(id);
      else this.blips.push(b);
    }
    // Ghosts: false returns, more and more often as the field strengthens.
    this.ghostT -= dt;
    if (noise > 0.05 && this.ghostT <= 0) {
      this.ghostT = 0.25 + Math.random() * 0.5;
      const n = Math.round(noise * 3 * Math.random() + (Math.random() < noise ? 1 : 0));
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const r = 4 + Math.random() * (TRACKER_RANGE - 4);
        this.ghosts.push({ x: player.x + Math.cos(a) * r, z: player.z + Math.sin(a) * r, life: 1, kind: 'ghost' });
      }
    }
    this.ghosts = this.ghosts.filter((g) => (g.life -= dt / (LINGER * 0.8)) > 0);
    this.blips.push(...this.ghosts);
  }
}
