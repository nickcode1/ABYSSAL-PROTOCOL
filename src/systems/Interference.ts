import * as THREE from 'three';
import type { Station } from '../world/Station';

/**
 * Interference field (DESIGN.md §5 engine hook, docs/M5-WARDEN-09.md step 7).
 *
 * Zones with a radius and a strength (0–1). The field strength at the diver
 * is the strongest zone's falloff there, smoothed over time; the game feeds it
 * to the lamp (flicker and dropouts), the minimap (static), the scanner
 * (slower readings, garbled numbers) and, for zones that ask for it, a suit
 * O₂ drain. Cheap by design: a handful of zones, one distance test each.
 */
export interface InterferenceZone {
  id: string;
  pos: THREE.Vector3;
  radius: number;
  /** Peak strength at the centre, 0–1. */
  strength: number;
  /** O₂ per second drained at full strength (default none). */
  drain?: number;
  enabled?: () => boolean;
}

export class Interference {
  readonly zones: InterferenceZone[] = [];
  /** Smoothed field strength at the diver, 0–1. */
  level = 0;
  /** O₂ per second the field is draining right now. */
  drain = 0;

  add(z: InterferenceZone): void {
    this.remove(z.id);
    this.zones.push(z);
  }

  remove(id: string): void {
    const i = this.zones.findIndex((z) => z.id === id);
    if (i >= 0) this.zones.splice(i, 1);
  }

  /** Raw strength at a point (strongest zone; full inside 35% of the radius, fading to 0 at the edge). */
  sample(p: THREE.Vector3): { strength: number; drain: number } {
    let strength = 0;
    let drain = 0;
    for (const z of this.zones) {
      if (z.enabled && !z.enabled()) continue;
      const d = Math.hypot(p.x - z.pos.x, p.z - z.pos.z);
      if (d >= z.radius) continue;
      const s = z.strength * (1 - THREE.MathUtils.smoothstep(d, z.radius * 0.35, z.radius));
      if (s > strength) strength = s;
      drain = Math.max(drain, (z.drain ?? 0) * s);
    }
    return { strength, drain };
  }

  update(dt: number, p: THREE.Vector3): void {
    const { strength, drain } = this.sample(p);
    this.level += (strength - this.level) * (1 - Math.exp(-4 * dt));
    if (this.level < 0.002) this.level = 0;
    this.drain = drain;
  }

  /** Scanner speed multiplier: readings take up to ~3× longer in a strong field. */
  get scanFactor(): number {
    return 1 - 0.65 * this.level;
  }

  /** Swap characters of a reading for noise, more as the field grows. Leaves markup alone (plain text only). */
  garble(text: string): string {
    if (this.level < 0.15) return text;
    const p = (this.level - 0.15) * 0.6;
    const noise = '#%&?/\\░▒';
    return text.replace(/[A-Za-z0-9]/g, (c) => (Math.random() < p ? noise[Math.floor(Math.random() * noise.length)] : c));
  }

  /** Permanent low fields around WARDEN-09's own hardware: its core under the bridge, its relay panels, its cameras. */
  registerWarden(st: Station, active: () => boolean = () => true): void {
    const north = st.level('north');
    const bridge = north.doors.find((d) => d.ch === 'F');
    if (bridge) this.add({ id: 'warden_core', pos: bridge.pos.clone(), radius: 11, strength: 0.7, enabled: active });
    const relay = (id: string, chunk: Parameters<Station['level']>[0], ch: string, strength: number) => {
      const c = st.level(chunk).consoles.get(ch);
      if (c) this.add({ id, pos: c.pos.clone(), radius: 6, strength, enabled: active });
    };
    relay('relay_east', 'east', 'R', 0.4);
    relay('relay_south', 'south', 'C', 0.4);
    relay('relay_north', 'north', 'Q', 0.45);
    north.cameras.forEach((cam, i) => this.add({ id: `camera_${i}`, pos: cam.pos.clone(), radius: 4, strength: 0.3, enabled: active }));
  }
}
