import { hashString, mulberry32 } from '../core/rng';
import type { GameState } from '../state/GameState';
import type { CrewId } from './crew';

/**
 * The run's hidden truth. Everything here is derived from the run seed, so a
 * save/load (or `?seed=`) reproduces the same mystery, and clues always agree
 * with who the saboteur really is.
 */
export interface RunSecrets {
  /** Maintenance closet M-1 keypad code: 4 distinct digits. */
  closetCode: string;
}

export function runSecrets(seed: number): RunSecrets {
  const rng = mulberry32(seed ^ hashString('closet'));
  const digits = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  for (let i = digits.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [digits[i], digits[j]] = [digits[j], digits[i]];
  }
  return { closetCode: digits.slice(0, 4).join('') };
}

/**
 * Physical trace left where conduit E-2 was cut. Each points to a *place*, and
 * more than one crew member frequents each place — evidence, not a verdict.
 */
const TRACES: Partial<Record<CrewId, { trace: string; place: string }>> = {
  thorne: { trace: 'flecks of polished brass, like from a keycard clip', place: 'Command Bridge staff' },
  sato: { trace: 'black, heat-proof geothermal grease', place: 'the Core crew' },
  mercer: { trace: 'faint violet spore dust that glows under the lamp', place: 'the Bio-Lab' },
  sparks: { trace: 'solder flux and a scorched fuse casing', place: 'Comms & Security' },
};

export function conduitTrace(s: GameState): { trace: string; place: string } {
  return TRACES[s.run.saboteur] ?? TRACES.sato!;
}

/** Which side of Sato's grate the seal welds are on. */
export function grateSealClue(s: GameState): string {
  return s.isSaboteur('sato')
    ? "The seal welds on Sato's grate are on the INSIDE face. It was sealed from within."
    : "The seal welds on Sato's grate are on the OUTSIDE face. Someone locked her in.";
}
