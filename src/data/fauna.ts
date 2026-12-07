import type { ChunkId } from './maps';
import type { SenseProfile } from '../systems/Senses';

/**
 * Trench fauna (docs/M6-BASELINE-THREATS.md §3.2, DESIGN.md §6.3): original
 * creatures, small and sparse, each with a weakness to one kind of tool.
 * Tunables live here; behaviour in `systems/Fauna.ts`.
 */

export type Species = 'vitrel';

export interface SpeciesDef {
  id: Species;
  /** Scientific name (Databank title). */
  latin: string;
  /** What Vance calls it. */
  common: string;
  senses: SenseProfile;
  /** Wings it lives in, and how many groups each holds (before pressure scaling). */
  habitat: Partial<Record<ChunkId, number>>;
  /** Members per group. */
  group: [number, number];
}

/**
 * Vitrelis photophaga, "vitrel": finger-length, translucent, eel-like, in
 * loose schools. Sees only light (any direction, as far as the lamp reaches),
 * hears footsteps and splashing. Weak to heat: a welder discharge kills every
 * vitrel in its burst. Shrugs off light: the lamp only brings more.
 */
export const VITREL: SpeciesDef = {
  id: 'vitrel',
  latin: 'Vitrelis photophaga',
  common: 'vitrel',
  // No dark sight: lamp off and keep still and they lose you.
  senses: { sight: { dark: 0, lit: 7, cos: -1 }, hearing: 1.2, light: 'drawn' },
  habitat: { trench: 2, south: 1 },
  group: [3, 5],
};

export const VITREL_TUNE = {
  /** School speed: idling, homing on light or a sound (slower than you walk), answering a pinger. */
  drift: 0.9,
  drawn: 3.6,
  lured: 2.6,
  /** Seconds a school keeps coming after the last thing that drew it. */
  interest: 3,
  /** Seconds it investigates a sound. */
  investigate: 2.5,
  /** How far it wanders around its home. */
  wander: 2.6,
  /** Members dart in to bite once the school is this close. */
  strike: 2.4,
  /** Bite: reach, suit damage, seconds between one member's bites. */
  nipReach: 0.65,
  nipDamage: 3,
  nipCooldown: 1.1,
  /** Welder discharge burst: centre this far ahead of the diver, radius. */
  burstAhead: 1.2,
  burstRadius: 1.5,
  /** Survivors of a burst scatter for this long. */
  scatter: 2.5,
  /** Spawn no closer than this to an O₂ station (where you arrive and respawn). */
  clearOfO2: 6,
} as const;
