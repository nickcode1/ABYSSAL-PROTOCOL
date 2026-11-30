/** Static definitions for the eight characters aboard Erebus-9 (player included). */
export type CrewId = 'thorne' | 'sato' | 'mercer' | 'sparks' | 'rostova' | 'toby' | 'bram';

/** Silhouette pieces that make each crew member readable at 360p. */
export type Kit = 'coat' | 'labcoat' | 'cap' | 'goggles' | 'glasses' | 'headset' | 'weldpack' | 'bun' | 'toolbelt' | 'armband';

export interface CrewDef {
  id: CrewId;
  name: string;
  short: string;
  role: string;
  /** Work-suit colour: scuffed, patched utility gear, never a clean primary. */
  suit: number;
  /** Trim / collar / boots colour. */
  accent: number;
  skin: number;
  hair: number;
  kit: Kit[];
  height: number;
  /** Where the crew manifest says they were last logged. */
  manifestStatus: string;
  bio: string;
  holdsCode?: 'Alpha' | 'Beta' | 'Gamma';
}

export const CREW: Record<CrewId, CrewDef> = {
  thorne: {
    id: 'thorne',
    name: 'Dr. Aris Thorne',
    short: 'Thorne',
    role: 'Station Director',
    suit: 0x2e3532,
    accent: 0x8a744c,
    skin: 0xc9a183,
    hair: 0x9a9a9a,
    kit: ['coat'],
    height: 1.08,
    manifestStatus: 'ATRIUM — VITALS ELEVATED',
    bio: 'Exhausted, guarded. Says he was locked in the Command Bridge during the blast.',
    holdsCode: 'Alpha',
  },
  sato: {
    id: 'sato',
    name: 'Mira Sato',
    short: 'Sato',
    role: 'Chief Hydro-Engineer',
    suit: 0x5e4636,
    accent: 0x1d2627,
    skin: 0xd8b08c,
    hair: 0x1a1a1a,
    kit: ['bun', 'goggles', 'weldpack'],
    height: 1.0,
    manifestStatus: 'EAST WING — SIGNAL LOST',
    bio: 'Pragmatic and protective of her reactor crew. Moves between the Core and Life Support.',
    holdsCode: 'Beta',
  },
  mercer: {
    id: 'mercer',
    name: 'Dr. Julian Mercer',
    short: 'Mercer',
    role: 'Xenobiologist',
    suit: 0x3e4a3e,
    accent: 0xa9b0a6,
    skin: 0xe6c3a5,
    hair: 0x6b4a2b,
    kit: ['labcoat', 'glasses'],
    height: 1.04,
    manifestStatus: 'WEST WING — QUARANTINE',
    bio: 'Obsessed with the trench specimens. Nervous; avoids eye contact.',
    holdsCode: 'Gamma',
  },
  sparks: {
    id: 'sparks',
    name: "Kaelen 'Sparks' Reyes",
    short: 'Sparks',
    role: 'Comms & Security Officer',
    suit: 0x3b3442,
    accent: 0x8a744c,
    skin: 0xa87454,
    hair: 0x2a1a12,
    kit: ['headset'],
    height: 1.02,
    manifestStatus: 'NORTH WING — SEALED',
    bio: 'Paranoid. Lives at the CCTV terminals. Hoards spare fuses.',
  },
  rostova: {
    id: 'rostova',
    name: 'Elena Rostova',
    short: 'Rostova',
    role: 'Medical Officer',
    suit: 0x8a9590,
    accent: 0x6e3b26,
    skin: 0xf0d2bc,
    hair: 0xc9a24a,
    kit: ['bun', 'armband'],
    height: 1.0,
    manifestStatus: 'MEDBAY — STABLE',
    bio: 'Calm. Tracks crew vitals and injuries from the MedBay.',
  },
  toby: {
    id: 'toby',
    name: 'Toby Lin',
    short: 'Toby',
    role: 'Junior Technician',
    suit: 0x474b44,
    accent: 0x7d5530,
    skin: 0xe2bd98,
    hair: 0x1c1c1c,
    kit: ['cap', 'toolbelt'],
    height: 0.94,
    manifestStatus: 'ATRIUM — VITALS ELEVATED',
    bio: 'Anxious. Sticks close to whoever seems safest.',
  },
  bram: {
    id: 'bram',
    name: 'UNIT-04 "Bram"',
    short: 'Bram',
    role: 'Maintenance Automaton',
    suit: 0x566360,
    accent: 0xb87d3b,
    skin: 0x000000,
    hair: 0x000000,
    kit: [],
    height: 0.8,
    manifestStatus: 'LOCATION UNKNOWN — TELEMETRY DROPPED',
    bio: 'Wheeled repair bot. Logs every corridor movement unless its buffer is wiped.',
  },
};

export const CREW_ORDER: CrewId[] = ['thorne', 'sato', 'mercer', 'sparks', 'rostova', 'toby', 'bram'];

/** Crew who can be the saboteur. Seeded per run. */
export const SUSPECT_POOL: CrewId[] = ['thorne', 'sato', 'mercer', 'sparks'];
