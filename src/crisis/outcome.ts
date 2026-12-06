import { hashString } from '../core/rng';
import type { CrewId } from '../data/crew';
import type { GameState } from '../state/GameState';
import type { CrisisDef, CrisisRun } from './types';
import { CRISES } from './warden';

/**
 * How the run's crisis ended, read from story flags (step 11). Pure, so the
 * ending, the dossier and any test read it the same way.
 *
 * - **stopped**: the spike killed the protocol (`warden_down`); `firstTry`
 *   if it never failed.
 * - **burnt**: two wrong ciphers (`warden_flee`); WARDEN is still running.
 * - **running**: nobody ever stopped it (no spike run, or one failure and then
 *   the hatch).
 */
export interface CrisisOutcome {
  status: 'stopped' | 'burnt' | 'running';
  firstTry: boolean;
  variant: string;
  variantName: string;
  crisisName: string;
  /** The diagnosis locked in the journal (null: never locked). */
  diagnosis: string | null;
  diagnosisRight: boolean;
  /** Crew WARDEN sealed in and never released. */
  taken: CrewId[];
  /** Positive evidence readings found, and planted ones exposed. */
  found: number;
  exposed: number;
}

export function crisisOutcome(s: GameState, humans: readonly CrewId[]): CrisisOutcome {
  const def = CRISES[s.crisis.crisis] as CrisisDef;
  const variant = s.crisis.variant;
  const flagged = (prefix: string) => [...s.flags].filter((f) => f.startsWith(prefix)).map((f) => f.slice(prefix.length));
  const diagnosis = flagged('diagnosis:')[0] ?? null;
  const status = s.has('warden_down') ? 'stopped' : s.has('warden_flee') ? 'burnt' : 'running';
  return {
    status,
    firstTry: status === 'stopped' && !s.has('spike_failed_1'),
    variant,
    variantName: def.variants.find((v) => v.id === variant)?.name ?? variant,
    crisisName: def.name,
    diagnosis,
    diagnosisRight: diagnosis === variant,
    taken: status === 'stopped' ? [] : humans.filter((id) => s.has(`warden_took:${id}`)),
    found: flagged('evf:').length,
    exposed: flagged('evp:').length,
  };
}

/** The crew member whose voice WARDEN borrows in a Mimic run: a truthful one, never the actor (seeded). */
export function mimicVoice(seed: number, run: CrisisRun, humans: readonly CrewId[]): CrewId {
  const pool = humans.filter((id) => id !== run.human.actor && run.human.states[id] === 'truthful');
  const list = pool.length ? pool : humans;
  return list[hashString(`${seed}:mimic`) % list.length];
}
