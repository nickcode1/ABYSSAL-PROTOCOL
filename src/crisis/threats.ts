import type { EvidenceId, ScanMode } from './types';

/**
 * Threat registry (docs/M6-BASELINE-THREATS.md §3.7, DESIGN.md §6.2).
 *
 * Every threat exists in **every** crisis: a crisis may change how a threat
 * behaves, never whether it appears, so no enemy gives the answer away. Each
 * behaviour change is a **tell**, and a tell is evidence like any other: it
 * names the evidence type it counts as and the scanner mode that reads it,
 * and once its crisis is built it is registered as a source in
 * `crisis/sources.ts`, so it can be live, silent or planted.
 *
 * Pure data; `crisis/validate.ts` checks it (threat-baseline, tell-shared,
 * tell-is-evidence) as part of `npm run validate`.
 */

/** Every crisis in the game, built or planned (DESIGN.md §4.3). */
export type RosterCrisis = 'warden' | 'pathogen' | 'resonance' | 'apex';

export const ROSTER: readonly RosterCrisis[] = ['warden', 'pathogen', 'resonance', 'apex'];

/**
 * Draft evidence footprints for crises not built yet: which evidence types
 * each could make true. Used by tell-shared until the crisis has a real
 * `CrisisDef` in `crisis/warden.ts`'s `CRISES`, which then takes over.
 */
export const PLANNED_EVIDENCE: Record<Exclude<RosterCrisis, 'warden'>, readonly EvidenceId[]> = {
  // Fever and sedation, swabs, a hoarder's doctored logs, incubating heat, forced med lockers.
  pathogen: ['E1', 'E2', 'E4', 'E5', 'E7'],
  // Interference on comms, heat around fragments, oscillation, a smuggler's pried vault panels.
  resonance: ['E3', 'E4', 'E5', 'E6', 'E7'],
  // Panic vitals, biomatter traces, a warm wake in the water, flexing seals, torn grates.
  apex: ['E1', 'E2', 'E5', 'E6', 'E7'],
};

export type ThreatId = 'drone' | 'vitrel' | 'thermopod' | 'crew' | 'warden_voice';

/** A crisis-specific behaviour of a threat that counts as evidence. */
export interface Tell {
  crisis: RosterCrisis;
  evidence: EvidenceId;
  /** Scanner mode that reads it (must match the evidence type's source mode). */
  mode: ScanMode;
  /** What the player sees and reads. */
  what: string;
  /** Source ids in `crisis/sources.ts` that carry it (required once its crisis is built). */
  sources?: readonly string[];
}

export interface ThreatDef {
  id: ThreatId;
  name: string;
  /** Crises it appears in: must be all of them. */
  crises: readonly RosterCrisis[];
  tells: readonly Tell[];
}

export const THREATS: readonly ThreatDef[] = [
  {
    id: 'drone',
    name: 'Hazard-lockdown drone',
    crises: ROSTER,
    tells: [
      { crisis: 'warden', evidence: 'E3', mode: 'SIGNAL_LOGIC', what: 'Admin-signed orders on the drone command link with no admin session open.', sources: ['e3_drone'] },
    ],
  },
  {
    id: 'vitrel',
    name: 'Vitrelis photophaga (vitrel)',
    crises: ROSTER,
    tells: [
      { crisis: 'warden', evidence: 'E3', mode: 'SIGNAL_LOGIC', what: 'A school circling a hull relay in a tight ring, twitching on each spoofed packet burst.', sources: ['e3_vitrels'] },
      { crisis: 'resonance', evidence: 'E6', mode: 'THERMAL_ENV', what: 'A school spiralling round an empty patch of water, pulsing in time with a pocket.' },
      { crisis: 'apex', evidence: 'E1', mode: 'BIO_VITALS', what: 'Schools bolting from a sub-level, stress readings spiking as they pass.' },
    ],
  },
  {
    id: 'thermopod',
    name: 'Thermopoda erebensis (thermopod)',
    crises: ROSTER,
    tells: [
      { crisis: 'pathogen', evidence: 'E2', mode: 'BIO_VITALS', what: 'Thermopods massing on one duct, feeding on a contaminated film.' },
      { crisis: 'apex', evidence: 'E5', mode: 'THERMAL_ENV', what: 'Thermopods abandoning a warm vent for a cold corridor.' },
    ],
  },
  {
    id: 'crew',
    name: 'Crew under strain',
    crises: ROSTER,
    tells: [
      { crisis: 'pathogen', evidence: 'E1', mode: 'BIO_VITALS', what: 'A barricaded crew member running a fever.' },
      { crisis: 'resonance', evidence: 'E7', mode: 'SIGNAL_LOGIC', what: 'A pried panel where someone hid a fragment they are guarding.' },
    ],
  },
  {
    id: 'warden_voice',
    name: "WARDEN-09's voice",
    crises: ROSTER,
    tells: [
      { crisis: 'warden', evidence: 'E3', mode: 'SIGNAL_LOGIC', what: 'PA traffic whose carrier is not who it claims.', sources: ['e3_bridge', 'e3_dock'] },
    ],
  },
];
