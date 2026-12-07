import type { ChunkId } from './maps';
import type { SenseProfile } from '../systems/Senses';

/**
 * Trench fauna (docs/M6-BASELINE-THREATS.md §3.2, DESIGN.md §6.3): original
 * creatures, small and sparse, each with a weakness to one kind of tool.
 * Tunables live here; behaviour in `systems/Fauna.ts`.
 */

export type Species = 'vitrel' | 'thermopod';

export interface SpeciesDef {
  id: Species;
  /** Scientific name (Databank title). */
  latin: string;
  /** What Vance calls it. */
  common: string;
  senses: SenseProfile;
  /**
   * Wings it lives in: one entry per group, the hub stage (`GameState.stage`)
   * that group wakes at (pressure scaling, M6 §3.8). Nothing lives anywhere
   * at stage 0.
   */
  habitat: Partial<Record<ChunkId, number[]>>;
  /**
   * Members per group. The first `group[0]` wake with the group; each one
   * past that joins a stage later (a school of 5 that wakes at stage 1 is
   * 3 strong, then 4 at stage 2, 5 at stage 3).
   */
  group: [number, number];
}

/**
 * Vitrelis photophaga, "vitrel": a glass triskel (three hooked lobes
 * pinwheeling round a hollow, toothed lens), in loose schools. It spins as
 * it swims; spin speed shows its mood. Sees only light (any direction, as far as the lamp reaches),
 * hears footsteps and splashing. Weak to heat: a welder discharge kills every
 * vitrel in its burst. Shrugs off light: the lamp only brings more.
 */
export const VITREL: SpeciesDef = {
  id: 'vitrel',
  latin: 'Vitrelis photophaga',
  common: 'vitrel',
  // No dark sight: lamp off and keep still and they lose you.
  senses: { sight: { dark: 0, lit: 7, cos: -1 }, hearing: 1.2, light: 'drawn' },
  habitat: { trench: [1, 2], south: [2] },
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

/**
 * Thermopoda erebensis, "thermopod": the "hex kiln", a six-sided plated dome
 * on a fringe of stilts, ember pores venting the heat it drinks. Nests on
 * warm vents and smokers. Blind; feels vibration (dashes, the welder, a
 * pinger) and warmth (you, close in). Flees the lamp beam; hold the beam on
 * one and it flips, showing a pale lattice belly with one soft core. Weak
 * to light: a flipped thermopod dies to a welder discharge (later the
 * harpoon). Shrugs off heat: upright, it basks in the welder. Bites only
 * when it isn't lit.
 */
export const THERMOPOD: SpeciesDef = {
  id: 'thermopod',
  latin: 'Thermopoda erebensis',
  common: 'thermopod',
  senses: { heat: 2.4, hearing: 1, light: 'flees' },
  habitat: { east: [1, 3], trench: [2] },
  group: [3, 5],
};

export const THERMO_TUNE = {
  /** Walking speeds: pottering round the nest, homing on your warmth, skittering out of the beam. */
  idle: 0.5,
  seek: 1.7,
  flee: 3.2,
  /** How far from its anchor a pod wanders. */
  roam: 1.4,
  /** The lamp reaches this far for a thermopod to feel it. */
  lampReach: 9,
  /** Seconds of steady beam to flip one; seconds it stays flipped. */
  flipTime: 1.4,
  flipHold: 4.5,
  /** Bite (only unlit): reach, suit damage, cooldown. */
  biteReach: 0.75,
  biteDamage: 5,
  biteCooldown: 2.2,
  /** Seconds it investigates a vibration. */
  investigate: 2.2,
  /** Body temperature the THERMAL scan reads (°C): fed on vent heat, it runs hot. */
  temp: 64,
} as const;
