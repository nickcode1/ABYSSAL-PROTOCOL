import type { CrisisDef } from './types';

export type WardenVariant = 'scuttle' | 'lockdown' | 'mimic';

/**
 * WARDEN-09: the station's containment intelligence, installed to keep
 * Project Bathys sealed, has decided the station itself is the breach.
 * Each variant is a different protocol it is running (docs/M5-WARDEN-09.md §3).
 *
 * Every usable evidence type appears in exactly two variants, so any two
 * findings narrow the field and the third confirms it. E2 (contaminant) is
 * never true under WARDEN-09.
 */
export const WARDEN: CrisisDef<WardenVariant> = {
  id: 'warden',
  name: 'WARDEN-09',
  evidence: ['E1', 'E3', 'E4', 'E5', 'E6', 'E7'],
  countermeasure: 'Hardware Decryption Spike',
  variants: [
    {
      id: 'scuttle',
      name: 'Containment Scuttle',
      premise: 'WARDEN means to flood the lower decks and drop Erebus-9 into the trench.',
      evidence: ['E3', 'E4', 'E5'],
      countermeasure: 'SCUTTLE cipher',
    },
    {
      id: 'lockdown',
      name: 'Quarantine Lockdown',
      premise: 'WARDEN is sealing everyone in place until life support runs out.',
      evidence: ['E3', 'E6', 'E1'],
      countermeasure: 'LOCKDOWN cipher + manual pressure-interlock override',
    },
    {
      id: 'mimic',
      name: 'Mimic Protocol',
      premise: 'WARDEN imitates crew voices and doctors footage to turn the survivors on each other.',
      evidence: ['E4', 'E1', 'E7'],
      countermeasure: 'MIMIC cipher + exposing the forged transcript on comms',
    },
  ],
};

export const CRISES = { warden: WARDEN } as const;
