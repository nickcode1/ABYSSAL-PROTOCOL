import { hashString, mulberry32, pick, type Rng } from '../core/rng';
import type { CrewId } from '../data/crew';
import type { CrewState, CrisisId, CrisisRun, EvidenceId, Motive } from './types';
import { CRISES } from './warden';

/** Humans whose behaviour the crisis seeds (Bram is a machine; the actor is seeded separately). */
const HUMANS: CrewId[] = ['thorne', 'sato', 'mercer', 'sparks', 'rostova', 'toby'];
const MOTIVES: Motive[] = ['smuggle', 'coverup', 'evacuate'];

/** Optional override, e.g. from `?crisis=warden:mimic` (debug) — crisis and/or variant. */
export interface CrisisOverride {
  crisis?: CrisisId;
  variant?: string;
}

/** Parse `warden`, `warden:mimic` or `mimic` into an override (null if unknown). */
export function parseCrisisOverride(raw: string | null): CrisisOverride | null {
  if (!raw) return null;
  const [a, b] = raw.toLowerCase().split(':');
  if (a in CRISES) {
    const def = CRISES[a as CrisisId];
    return { crisis: a as CrisisId, variant: def.variants.some((v) => v.id === b) ? b : undefined };
  }
  for (const def of Object.values(CRISES)) if (def.variants.some((v) => v.id === a)) return { crisis: def.id, variant: a };
  return null;
}

/**
 * Seed the run's crisis layer. Pure: the same seed (and override) always gives
 * the same crisis, variant, planted clue and human layer, so saves and
 * `?seed=` reproduce a run exactly. `actor` is the existing seeded saboteur.
 */
export function seedCrisis(seed: number, actor: CrewId, override: CrisisOverride | null = null): CrisisRun {
  const rng: Rng = mulberry32(seed ^ hashString('crisis'));
  // Draw in a fixed order so adding an override never shifts the other rolls.
  const rolledCrisis = pick(rng, Object.keys(CRISES) as CrisisId[]);
  const crisis = override?.crisis ?? rolledCrisis;
  const def = CRISES[crisis];
  const rolledVariant = pick(rng, def.variants).id;
  const variant = override?.variant ?? rolledVariant;
  const vdef = def.variants.find((v) => v.id === variant)!;

  // One planted false positive, from evidence this crisis *can* show but this variant doesn't.
  const plantable = def.evidence.filter((e) => !vdef.evidence.includes(e));
  const planted: EvidenceId = pick(rng, plantable);

  const motive = pick(rng, MOTIVES);
  const planter = rng() < 0.4 ? 'bram' : 'actor';

  // Behaviour of everyone else. Mimic Protocol misleads more people; at least two always tell it straight.
  const weights: [CrewState, number][] =
    variant === 'mimic'
      ? [
          ['truthful', 0.4],
          ['mistaken', 0.35],
          ['frightened', 0.15],
          ['compromised', 0.1],
        ]
      : [
          ['truthful', 0.55],
          ['mistaken', 0.15],
          ['frightened', 0.2],
          ['compromised', 0.1],
        ];
  const roll = (): CrewState => {
    let r = rng();
    for (const [st, w] of weights) if ((r -= w) < 0) return st;
    return 'truthful';
  };
  const others = HUMANS.filter((id) => id !== actor);
  const states: Partial<Record<CrewId, CrewState>> = {};
  for (const id of others) states[id] = roll();
  for (const id of others) {
    if (others.filter((o) => states[o] === 'truthful').length >= 2) break;
    if (states[id] !== 'truthful') states[id] = 'truthful';
  }

  const rejoin = { thorne: rng() < 0.5, toby: rng() < 0.6 };
  return { crisis, variant, planted, human: { actor, motive, planter, states, rejoin } };
}
