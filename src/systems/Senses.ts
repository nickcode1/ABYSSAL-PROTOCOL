import * as THREE from 'three';
import type { ChunkId } from '../data/maps';

/**
 * One sense model for everything that hunts (M6 §3.1): lockdown drones now,
 * trench fauna and later the Apex stalker. Each kind of threat declares a
 * {@link SenseProfile}; the per-frame world it reads is a {@link Stimuli}.
 * Sounds and lures go through {@link Senses}, which passes them to every
 * registered {@link Listener}, so a pinger or a dash reaches drones and
 * fauna alike.
 */

/** What a kind of threat can perceive. Leave a sense out and it doesn't have it. */
export interface SenseProfile {
  /** A sight cone: range with the diver's lamp off / on, and the cosine of the half-angle (-1 = every direction). */
  sight?: { dark: number; lit: number; cos: number };
  /** Anything this close is sensed, lamp or not (body heat, vibration underfoot). */
  heat?: number;
  /** Multiplier on how far a noise carries to it (1 = as loud as it is). */
  hearing?: number;
  /** How the lamp beam acts on it: draws it in, or drives it off. */
  light?: 'drawn' | 'flees';
}

/** Lockdown and security drones (M5 step 9b). */
export const DRONE_SENSES: SenseProfile = { sight: { dark: 3.5, lit: 7, cos: 0.6 }, heat: 1.8, hearing: 1 };

/** How far each sound carries, in world units. */
export const NOISE = {
  /** Footsteps: only something right next to you turns to look. */
  step: 2.4,
  dash: 7,
  /** The welding arc, every half second while it burns. */
  weld: 6,
  /** A welder discharge. */
  zap: 8,
  /** The harpoon's gas charge, and its bolt biting into a wall. */
  harpoon: 6,
} as const;

export type NoiseKind = keyof typeof NOISE;

/** The world a sensing thing reads each frame. */
export interface Stimuli {
  player: THREE.Vector3;
  /** Lamp or scanner beam on: sight cones reach their lit range. */
  lampOn: boolean;
  /** Which wing the diver is in, if they are in control (threats only sense their own wing). */
  chunk: ChunkId | null;
  los: (a: THREE.Vector3, b: THREE.Vector3) => boolean;
  /** Is this point inside the lamp beam right now? */
  inBeam: (p: THREE.Vector3) => boolean;
}

/** Sight range for a profile under the current lamp. */
export function sightRange(p: SenseProfile, lampOn: boolean): number {
  return p.sight ? (lampOn ? p.sight.lit : p.sight.dark) : 0;
}

/**
 * Does something at `from`, facing `heading`, perceive the diver? Sight (cone
 * and range, set by the lamp) or heat (right next to it), and in either case a
 * clear line between them.
 */
export function perceives(p: SenseProfile, from: THREE.Vector3, heading: THREE.Vector3, s: Stimuli): boolean {
  const dx = s.player.x - from.x;
  const dz = s.player.z - from.z;
  const dist = Math.hypot(dx, dz);
  let sensed = p.heat !== undefined && dist < p.heat;
  if (!sensed && p.sight) {
    const ahead = dist > 0 ? (dx * heading.x + dz * heading.z) / dist : 1;
    sensed = dist < sightRange(p, s.lampOn) && ahead > p.sight.cos;
  }
  return sensed && s.los(new THREE.Vector3(from.x, 0, from.z), s.player);
}

/** Within the radius a noise reaches this listener (scaled by its hearing)? */
export function hears(p: SenseProfile, at: THREE.Vector3, pos: THREE.Vector3, radius: number): boolean {
  if (!p.hearing) return false;
  return Math.hypot(at.x - pos.x, at.z - pos.z) <= radius * p.hearing;
}

/** Anything that reacts to sounds and lures. */
export interface Listener {
  /** A sound at `pos` carrying `radius`. */
  hear(pos: THREE.Vector3, radius: number, kind: NoiseKind): void;
  /** A pinger at `pos`: go and look for `secs`. Returns how many answered. */
  lure(pos: THREE.Vector3, secs: number, radius: number): number;
}

/** The shared hearing bus: every sound and lure reaches every listener. */
export class Senses {
  private readonly listeners: Listener[] = [];

  register(l: Listener): void {
    if (!this.listeners.includes(l)) this.listeners.push(l);
  }

  /** A noise of a known kind at `pos`. */
  noise(pos: THREE.Vector3, kind: NoiseKind): void {
    const radius = NOISE[kind];
    for (const l of this.listeners) l.hear(pos, radius, kind);
  }

  /** A pinger: everything in earshot breaks off and goes to look. */
  lure(pos: THREE.Vector3, secs: number, radius = 16): number {
    let n = 0;
    for (const l of this.listeners) n += l.lure(pos, secs, radius);
    return n;
  }
}
