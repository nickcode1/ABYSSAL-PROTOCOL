import type { CrisisDef, EvidenceId } from './types';

/**
 * Evidence journal logic (docs/M5-WARDEN-09.md §3.6, step 5), Phasmophobia
 * style. Pure, so `npm run validate` can test it.
 *
 * The player marks each evidence type; the game never marks for them.
 * - **confirmed**: it's real. A variant without it is eliminated.
 * - **ruled out**: it isn't happening. A variant with it is eliminated.
 * - **planted**: someone faked it. Ignored for narrowing (same as unmarked).
 */
export type Mark = 'none' | 'confirmed' | 'ruled_out' | 'planted';

export const MARKS: Exclude<Mark, 'none'>[] = ['confirmed', 'ruled_out', 'planted'];

export const MARK_LABEL: Record<Mark, string> = {
  none: 'UNMARKED',
  confirmed: 'CONFIRMED',
  ruled_out: 'RULED OUT',
  planted: 'PLANTED?',
};

export type VariantStanding = 'possible' | 'eliminated' | 'match';

export interface NarrowResult {
  id: string;
  standing: VariantStanding;
  /** Why it's out (first reason), for the journal. */
  why?: string;
}

/** Which variants survive the player's marks. */
export function narrow(def: CrisisDef, marks: Partial<Record<EvidenceId, Mark>>): NarrowResult[] {
  const confirmed = def.evidence.filter((e) => marks[e] === 'confirmed');
  return def.variants.map((v) => {
    const ruled = v.evidence.find((e) => marks[e] === 'ruled_out');
    if (ruled) return { id: v.id, standing: 'eliminated', why: `${ruled} ruled out` };
    const foreign = confirmed.find((e) => !v.evidence.includes(e));
    if (foreign) return { id: v.id, standing: 'eliminated', why: `${foreign} doesn't fit` };
    return { id: v.id, standing: v.evidence.every((e) => marks[e] === 'confirmed') ? 'match' : 'possible' };
  });
}
