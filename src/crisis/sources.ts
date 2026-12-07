import { hashString, mulberry32, type Rng } from '../core/rng';
import type { CrewId } from '../data/crew';
import type { ChunkId } from '../data/maps';
import type { CrisisRun, EvidenceId, ScanMode } from './types';
import { CRISES } from './warden';

/**
 * Where each evidence type can be found in the station (docs/M5-WARDEN-09.md §3.3).
 *
 * Pure data plus a pure seeding function, so `npm run validate` can check the
 * fairness rules over thousands of seeds without loading the game. Positions
 * are chunk-local cells; `story/Evidence.ts` turns them into scannables.
 *
 * Per run every source is one of:
 * - **live**: reads positive (two per true evidence type, in different wings);
 * - **planted**: reads positive, but close inspection shows a tell (one per run);
 * - **silent**: reads a clean negative. Clean readings are evidence too.
 */

export type SourceStatus = 'live' | 'planted' | 'silent';

export interface EvidenceSource {
  id: string;
  evidence: EvidenceId;
  /** The wing it sits in (crew sources: the wing that person lives in). */
  chunk: ChunkId;
  /** Chunk-local cell of the thing scanned (ignored for crew sources). */
  at?: [number, number];
  /** A drone whose command traffic is the source (it moves; scanned wherever it is). */
  drone?: string;
  /** A vitrel school that carries the tell (M6 step 10): it circles the source while it reads positive. */
  school?: string;
  /** Build a hull relay box at `at` (exterior sources have nothing else to scan). */
  relay?: boolean;
  /** Crew member whose BIO reading is the source (E1). */
  crew?: CrewId;
  /** Short name, e.g. "Bridge intercom panel". */
  name: string;
  /** What the scanner reads when the source is live. */
  live: string;
}

/** Which scanner mode reads a source (E7 tamper marks read under SIGNAL / LOGIC). */
export const SOURCE_MODE: Record<EvidenceId, ScanMode> = {
  E1: 'BIO_VITALS',
  E2: 'BIO_VITALS',
  E3: 'SIGNAL_LOGIC',
  E4: 'SIGNAL_LOGIC',
  E5: 'THERMAL_ENV',
  E6: 'THERMAL_ENV',
  E7: 'SIGNAL_LOGIC',
};

/** A planted positive always carries a tell (§3.6): the reading is right, the details are wrong. */
export const PLANTED_TELL: Record<EvidenceId, string> = {
  E1: 'The anomaly steps up and down in exact four-second blocks. Bodies drift; this is a sensor loop someone patched into the suit telemetry.',
  E2: 'The sample tag is printed in a format the lab stopped using last year.',
  E3: 'The spoofed carrier is stamped in local time; every real station packet is stamped in UTC. Someone typed this one by hand.',
  E4: 'The rewrite is too clean: the altered lines carry a checksum, and the station OS never checksums its own logs.',
  E5: 'The heat is real but there is no power feed to it: a chemical hand-warmer pack is taped behind the panel. Still warm. Fresh.',
  E6: 'The pulse is perfectly regular, to the millisecond. Seals flex with the hull; this one is being tapped by a clamp somebody left on the gauge line.',
  E7: 'The tool marks are bright, unscratched metal. Too fresh: this was done after the blast, not before it.',
};

/** What a silent source reads (a clean negative). */
export const CLEAN: Record<EvidenceId, string> = {
  E1: 'Vitals track what they say and how they look. Stressed, but nothing that contradicts them.',
  E2: 'Clean. No contaminant.',
  E3: 'Every packet on this line has a real origin and a real carrier. Nothing spoofed.',
  E4: 'Timestamps are continuous and agree with the station clock. No edits.',
  E5: 'Ambient temperature. Nothing running in there that shouldn\'t be.',
  E6: 'Pressure steady. The seal sits flat.',
  E7: 'Old wear and corrosion only. Nobody has had this open in months.',
};

export const SOURCES: EvidenceSource[] = [
  // ---- E1 Biometric anomaly (BIO, crew) ----
  { id: 'e1_toby', evidence: 'E1', chunk: 'atrium', crew: 'toby', name: 'Toby Lin (vitals)', live: 'O₂ saturation 88% and falling, though the hub air reads normal. He says he feels fine. His blood says he has been breathing something else.' },
  { id: 'e1_sato', evidence: 'E1', chunk: 'east', crew: 'sato', name: 'Mira Sato (vitals)', live: 'Trace sedative in her bloodstream, a few hours old. She says she hasn\'t slept since the quake.' },
  { id: 'e1_rostova', evidence: 'E1', chunk: 'west', crew: 'rostova', name: 'Dr. Rostova (vitals)', live: 'Heart rate flat at 72, to the beat, while she argues with you. Nobody is that calm. Something is regulating it.' },
  { id: 'e1_mercer', evidence: 'E1', chunk: 'west', crew: 'mercer', name: 'Dr. Mercer (vitals)', live: 'Sedative trace and a slow O₂ drop, the pattern of someone sealed in a room on a throttled air supply.' },
  { id: 'e1_sparks', evidence: 'E1', chunk: 'north', crew: 'sparks', name: 'Sparks (vitals)', live: 'Cortisol through the roof and a sedative trace they swear they never took. The dose matches the medbay dispenser log.' },

  // ---- E3 Signal spoofing (SIGNAL) ----
  { id: 'e3_bridge', evidence: 'E3', chunk: 'atrium', at: [9.6, 2], name: 'Bridge intercom panel', live: 'The last three calls on this line came from a terminal with no operator session. Somebody — something — spoke here in a voice it borrowed.' },
  { id: 'e3_w1', evidence: 'E3', chunk: 'atrium', at: [1, 6], name: 'W-1 intercom', live: 'A quarantine order went out on this line at 03:14 with Dr. Rostova\'s voiceprint. The carrier came from the server room, not the Bio-Lab.' },
  { id: 'e3_n3', evidence: 'E3', chunk: 'north', at: [30, 8], name: 'N-3 intercom', live: 'Calls on this line answer themselves: a reply is queued before the question finishes. No human types that fast.' },
  { id: 'e3_comms', evidence: 'E3', chunk: 'north', at: [30, 2], name: 'Comms array terminal', live: 'The distress beacon is still transmitting — to a relay that does not exist. Every outbound packet is being swallowed and answered locally.' },
  { id: 'e3_drone', evidence: 'E3', chunk: 'north', drone: 'north_0', name: 'Lockdown drone (command link)', live: 'The drone is taking orders over its command link with an admin signature — but no admin session is open anywhere on the station. Someone is steering the lockdown.' },
  { id: 'e3_dock', evidence: 'E3', chunk: 'south', at: [32, 7], name: 'Dock PA horn', live: 'The PA played "all crew to the dock" at 03:20 with no microphone keyed anywhere on the station.' },

  // Fauna tell (M6 step 10): a vitrel school circling a hull relay that carries WARDEN's spoofed traffic.
  { id: 'e3_vitrels', evidence: 'E3', chunk: 'trench', at: [15, 9], school: 'trench0', relay: true, name: 'Trench hull relay (vitrel school)', live: 'The relay box on the trench floor is pushing admin-signed packets into the station with no admin session behind them. A vitrel school circles it in a tight ring, twitching on every burst. They can feel the carrier.' },

  // ---- E4 Log tampering (SIGNAL) ----
  { id: 'e4_status', evidence: 'E4', chunk: 'atrium', at: [8, 2.6], name: 'Atrium status console', live: 'The incident log has a hole: eleven minutes after the blast were rewritten in one block, then backdated. The edit carries no user ID at all.' },
  { id: 'e4_relay', evidence: 'E4', chunk: 'east', at: [14, 2.6], name: 'Relay terminal', live: 'The relay fault log claims E-2 failed at 03:12:40. The relay\'s own hardware counter says the line was cut eight minutes later.' },
  { id: 'e4_biolog', evidence: 'E4', chunk: 'west', at: [14, 1.6], name: 'Bio-Lab log terminal', live: 'Tank telemetry for the night of the blast has been replaced with a copy of the night before. Same numbers, to the decimal.' },
  { id: 'e4_cctv', evidence: 'E4', chunk: 'north', at: [34, 1.6], name: 'Security log terminal', live: 'Door logs and camera logs disagree by forty seconds everywhere — except where someone fixed them by hand. The fixes are what give it away.' },
  { id: 'e4_sonar', evidence: 'E4', chunk: 'north', at: [2, 1.6], name: 'Sonar log terminal', live: 'The sonar log shows the "quake" with no seismic wave in front of it. The trace was pasted in from a training file.' },

  // ---- E5 Thermal bloom (THERMAL): racks running in dark, "powered down" places ----
  { id: 'e5_sonar_rack', evidence: 'E5', chunk: 'north', at: [9, 7], name: 'Sonar room cabinet', live: '41°C behind a panel in a wing with no power. A server rack is running flat out on its own battery, and nothing on the station admits to it.' },
  { id: 'e5_comms_rack', evidence: 'E5', chunk: 'north', at: [35, 6], name: 'Comms equipment locker', live: 'The locker is 38°C inside. Behind the spare headsets: a processing node, fans screaming, wired straight into the comms bus.' },
  { id: 'e5_med_cab', evidence: 'E5', chunk: 'west', at: [30, 5], name: 'Medbay cabinet', live: 'Warm, 36°C, on a cold wall. Behind it a duct runs heat from somewhere below the Bio-Lab — somewhere that isn\'t on the plans.' },
  { id: 'e5_dock_locker', evidence: 'E5', chunk: 'south', at: [8, 6], name: 'Dock locker bank', live: 'A rack of relay cards, hot to the touch, half under water. Still processing. Still talking to something.' },

  // ---- E6 Pressure oscillation (THERMAL) ----
  { id: 'e6_tank', evidence: 'E6', chunk: 'atrium', at: [23, 1], name: 'Atrium pressure tank', live: 'The tank gauge pulses: up a tenth of an atmosphere, down again, every nine seconds. Something is cycling the hub\'s pressure, testing the seals.' },
  { id: 'e6_airlock', evidence: 'E6', chunk: 'west', at: [5, 20], name: 'Specimen airlock seal', live: 'The airlock seal flexes on a nine-second cycle. Every cycle it gives a little more. It is being worked loose.' },
  { id: 'e6_dock_lock', evidence: 'E6', chunk: 'south', at: [1, 18], name: 'Dock airlock seal', live: 'The outer door is being cracked and resealed on a cycle — a hair\'s width, nine seconds apart. Practice.' },
  { id: 'e6_dock_tank', evidence: 'E6', chunk: 'south', at: [34, 12], name: 'Ballast pressure tank', live: 'Ballast pressure rises and falls on a slow nine-second wave. Someone is rehearsing a flood.' },

  // ---- E7 Tamper marks (SIGNAL / inspection) ----
  { id: 'e7_junction', evidence: 'E7', chunk: 'east', at: [13, 15], name: 'Arc junction box', live: 'The panel was forced with a pry bar and the arc gate\'s interlock bridged with a jumper. Old marks; this was done before the blast.' },
  { id: 'e7_camera', evidence: 'E7', chunk: 'north', at: [9, 10], name: 'Security camera housing', live: 'The camera has been opened and its feed spliced into a second line that runs into the wall. Neat work, done days ago.' },
  { id: 'e7_tether', evidence: 'E7', chunk: 'south', at: [1, 7], name: 'Mag-tether rig', live: 'The rig\'s comms line was cut and respliced with a tap. Whoever did it knew the dock schematics better than the dock crew.' },
  { id: 'e7_suits', evidence: 'E7', chunk: 'west', at: [1, 17], name: 'Hydro-suit rack', live: 'The suit telemetry loom has been cut and rejoined through a small black module. Every suit on this rack reports through it.' },
  { id: 'e7_crates', evidence: 'E7', chunk: 'atrium', at: [22, 10], name: 'Atrium service hatch', live: 'The hatch behind the crates was opened from inside the wall: the screws are scored on the wrong side.' },
];

export const SOURCE: Record<string, EvidenceSource> = Object.fromEntries(SOURCES.map((s) => [s.id, s]));

/** E1 prefers crew the human layer already marks as compromised or frightened. */
const E1_WEIGHT: Record<string, number> = { compromised: 3, frightened: 2, mistaken: 1, truthful: 0 };

function shuffle<T>(rng: Rng, arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Status of every source this run. Deterministic from the seed and the crisis
 * layer: two live sources (different wings) per true evidence type, exactly
 * one planted source of the planted type, everything else silent.
 */
export function seedSources(seed: number, run: CrisisRun): Record<string, SourceStatus> {
  const rng = mulberry32(seed ^ hashString('sources'));
  const def = CRISES[run.crisis];
  const variant = def.variants.find((v) => v.id === run.variant);
  const out: Record<string, SourceStatus> = {};
  for (const s of SOURCES) out[s.id] = 'silent';
  const pool = (e: EvidenceId) => {
    let list = shuffle(rng, SOURCES.filter((s) => s.evidence === e));
    // Crew who are actually unwell this run surface first; the actor never reads as a victim.
    if (e === 'E1') {
      list = list.filter((s) => s.crew !== run.human.actor);
      list.sort((a, b) => (E1_WEIGHT[run.human.states[b.crew!] ?? 'truthful'] ?? 0) - (E1_WEIGHT[run.human.states[a.crew!] ?? 'truthful'] ?? 0));
    }
    return list;
  };
  for (const e of variant?.evidence ?? []) {
    const list = pool(e);
    const first = list[0];
    const second = list.find((s) => s.chunk !== first?.chunk);
    if (first) out[first.id] = 'live';
    if (second) out[second.id] = 'live';
  }
  const planted = pool(run.planted)[0];
  if (planted) out[planted.id] = 'planted';
  return out;
}
