import type { CrewId } from '../data/crew';

/**
 * Crisis framework types (see DESIGN.md §4 and docs/M5-WARDEN-09.md).
 *
 * Each run seeds two independent layers: the **crisis** (what is wrong with
 * the station, one variant of one crisis type) and the **human layer** (how
 * each crew member behaves, and whose agenda set the disaster off).
 */

/** Crisis types. Only WARDEN-09 is built; the others are planned (DESIGN.md §4.3). */
export type CrisisId = 'warden';

/** Evidence types shared by every crisis (DESIGN.md §4.2). */
export type EvidenceId = 'E1' | 'E2' | 'E3' | 'E4' | 'E5' | 'E6' | 'E7';

export type ScanMode = 'BIO_VITALS' | 'SIGNAL_LOGIC' | 'THERMAL_ENV';

export interface EvidenceDef {
  id: EvidenceId;
  name: string;
  /** Scanner mode that reads it (null: found by inspection). */
  mode: ScanMode | null;
  /** One line for the journal. */
  hint: string;
}

export interface VariantDef<V extends string = string> {
  id: V;
  name: string;
  /** What the crisis is doing, in a line (shown only once diagnosed or in debug). */
  premise: string;
  /** Exactly three evidence types identify the variant. */
  evidence: readonly [EvidenceId, EvidenceId, EvidenceId];
  /** How the countermeasure must be configured for this variant. */
  countermeasure: string;
}

export interface CrisisDef<V extends string = string> {
  id: CrisisId;
  name: string;
  /** Evidence types that can be true in this crisis (the rest always read negative). */
  evidence: readonly EvidenceId[];
  variants: readonly VariantDef<V>[];
  countermeasure: string;
}

/**
 * How a crew member behaves this run.
 * truthful: tells it straight · mistaken: believes something false (e.g. a spoofed message)
 * frightened: withholds · compromised: someone (or something) has leverage on them.
 */
export type CrewState = 'truthful' | 'mistaken' | 'frightened' | 'compromised';

/** Why the hostile actor acted. They never meant to doom the station (DESIGN.md §2). */
export type Motive = 'smuggle' | 'coverup' | 'evacuate';

export interface HumanLayer {
  /**
   * The person whose agenda set the disaster off (the existing seeded
   * saboteur). Always one of the suspect pool, so the night simulation,
   * alibis and forensics keep working.
   */
  actor: CrewId;
  motive: Motive;
  /** Who physically placed the Bay 04 charge: the actor, or Bram under the crisis's control. */
  planter: 'actor' | 'bram';
  /** Behaviour of every other human crew member. */
  states: Partial<Record<CrewId, CrewState>>;
  /** Whether each rejoins the Atrium later in the run, or stays put until the finale. */
  rejoin: { thorne: boolean; toby: boolean };
}

/** Everything the run's crisis layer decides, derived from the seed. */
export interface CrisisRun {
  crisis: CrisisId;
  variant: string;
  /** One false positive planted for an evidence type outside the variant. */
  planted: EvidenceId;
  human: HumanLayer;
}
