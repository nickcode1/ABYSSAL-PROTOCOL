/**
 * Research scanner Databank content (docs/M5-WARDEN-09.md §3.9).
 *
 * Entries are written in Vance's voice: a salvage contractor's field notes,
 * practical first, curious second. Entries are flavour and lore — they can
 * hint at evidence ("this shouldn't be warm"), never conclude it.
 *
 * Where each entry's scan targets are in the world is decided in
 * `systems/Research.ts`; ids here are referenced there.
 */

export type DatabankCategory = 'station' | 'hazard' | 'life' | 'lore';

export const CATEGORY_NAME: Record<DatabankCategory, string> = {
  station: 'STATION SYSTEMS',
  hazard: 'HAZARDS',
  life: 'TRENCH LIFE',
  lore: 'RECORDS',
};

export interface DatabankEntry {
  id: string;
  title: string;
  category: DatabankCategory;
  text: string;
  /** Practical field note, shown highlighted. */
  note?: string;
  /** Separate samples needed to complete the entry (fragments). Default 1. */
  samples?: number;
  /** Seconds of steady scanning per sample. Default 1.6. */
  scanTime?: number;
  /** Scanning it draws WARDEN-09's attention (network hardware). */
  warden?: boolean;
}

export const DATABANK: DatabankEntry[] = [
  // ---- station systems ----
  {
    id: 'status_console',
    title: 'Station OS terminal',
    category: 'station',
    text: 'EREBUS-9 STATION OS v4.1. A commercial build with half its menus stripped out and something else bolted underneath. Every terminal on the station routes through the same core.',
  },
  {
    id: 'holo_table',
    title: 'Holo-table',
    category: 'station',
    text: 'A wireframe of the station turning in the air: hub, four wings, the dock. One sub-level is drawn in red and labelled only "B-4". It flickers out every few seconds, like someone keeps deleting it.',
  },
  {
    id: 'geo_core',
    title: 'Geothermal core',
    category: 'station',
    text: 'A tap straight into the vent field under the station. Runs everything below the hub. Cold-shut by hand, according to its own log — someone stood here and pulled the scram.',
    note: 'Reads about 70°C cold, over 600°C running.',
  },
  {
    id: 'turbine',
    title: 'Turbine fan',
    category: 'station',
    text: 'Geothermal draft turbine. The blades are scored with something that is not rust: a fine pale scale, like salt crystals, only it grows back.',
  },
  {
    id: 'o2_station',
    title: 'O₂ refill station',
    category: 'station',
    text: 'Compressed oxygen, a mask and a gauge. Standard fit on every deck. These are the most valuable things on the station and nobody has locked them.',
    note: 'Stand at one to refill your suit O₂.',
  },
  {
    id: 'escape_sub',
    title: 'Persephone (escape sub)',
    category: 'station',
    text: 'Six-seat pressure sub, rated for a straight ascent and nothing else. Hull numbers filed off. The ballast intake has fresh tool marks; the battery bay has a seal that was opened and closed again.',
  },
  {
    id: 'security_cam',
    title: 'Security camera',
    category: 'station',
    text: 'Pan-tilt camera on a WARDEN bus, not the station network. Its feed goes somewhere Sparks\'s desk can\'t see.',
    warden: true,
  },
  {
    id: 'observation_glass',
    title: 'Observation glass',
    category: 'station',
    text: 'Forty centimetres of acrylic holding back six thousand metres of water. The fracture lines on the inner face are old. The ones on the outer face are new.',
  },

  // ---- prologue (Docking Bay 04) ----
  {
    id: 'skiff_lock',
    title: 'Skiff lock 04: blast',
    category: 'station',
    text: 'Shaped charge, set on the inner frame. The soot fans into the airlock, the metal peels outward. Whoever set it knew exactly where the umbilical seated. Not a quake. Not an accident.',
  },
  {
    id: 'depth_gauge',
    title: 'Depth gauge',
    category: 'station',
    text: 'Needle pinned at 6,120 m. The station is listed at 6,000. Either the gauge is wrong, or Erebus-9 has been sinking.',
  },
  {
    id: 'breaker_d4',
    title: 'Junction box D4',
    category: 'station',
    text: 'A tripped breaker with a burnt-out sensing coil. It didn\'t trip from overload: the coil was told it had.',
  },

  // ---- hazards ----
  {
    id: 'steam_vent',
    title: 'Pressure-relief vent',
    category: 'hazard',
    text: 'Bleeds geothermal steam off the core loop. Scalding, but regular.',
    note: 'There is a hiss about a second before each burst. Walk on the hiss, or dash through.',
  },
  {
    id: 'arc_pylon',
    title: 'Arc gate pylon',
    category: 'hazard',
    text: 'An electrical barrier for the turbine hall. Meant to stop the crew wandering into the fans. Now it stops everyone.',
    note: 'Each gate is fed from a junction box nearby. Kill the box and the arcs die.',
  },
  {
    id: 'magma',
    title: 'Vent channel',
    category: 'hazard',
    text: 'Raw vent field under a grate that isn\'t there any more. The water above it is boiling. Don\'t fall in.',
  },
  {
    id: 'black_smoker',
    title: 'Black smoker',
    category: 'hazard',
    text: 'A hydrothermal chimney, 350°C water and metal sulphides. Everything that lives down here lives around these.',
    note: 'Plumes come in waves. Count three, then run.',
  },
  {
    id: 'spore_pod',
    title: 'Spore pod',
    category: 'hazard',
    text: 'Swells under light and bursts into a cloud that clogs your filters. Mercer\'s notes call it "photo-reactive defence". I call it a trap.',
    note: 'Set them off from a distance with the lamp, or keep the beam low.',
  },

  // ---- trench life ----
  {
    id: 'vines',
    title: 'Light-shy vine',
    category: 'life',
    text: 'Grows across the corridors in the dark and pulls back from the lamp. Not a plant. Not an animal. The hydroponics crew stopped trying to cut it.',
    note: 'Hold the lamp on it and it opens a way through.',
  },
  {
    id: 'glow_moss',
    title: 'Glow moss',
    category: 'life',
    text: 'Faint, cold light. Spreads along damp seams. The colour is wrong for anything that photosynthesises, because there is nothing down here to photosynthesise.',
  },
  {
    id: 'planter',
    title: 'Hydroponic planter',
    category: 'life',
    text: 'Someone kept a garden in the hub. The stems are trench stock, grafted onto station lettuce. They lean toward people, not toward the lamps.',
  },
  {
    id: 'specimen_tank',
    title: 'Specimen tank',
    category: 'life',
    text: 'Something small and dark in nutrient fluid, tagged BATHYS-7. It turned to face the scanner. I\'d swear it did.',
  },
  {
    id: 'coral',
    title: 'Trench coral',
    category: 'life',
    text: 'Bioluminescent coral, growing in rings around the smokers. Each ring is a year. Some of these are older than the company that built the station.',
  },
  {
    id: 'vitrel',
    title: 'Vitrelis photophaga (vitrel)',
    category: 'life',
    text: 'Three hooked glass lobes spinning round a hole lined with teeth; you see the spin before you see the animal. They wash in through flooded locks in loose schools and go for anything that glows. My lamp is the brightest thing for a kilometre. Each bite is small. They don\'t stop at one.',
    note: 'Lamp off and stand still: they lose you. A welder discharge cooks every one in the burst.',
    scanTime: 2,
  },
  {
    id: 'thermopod',
    title: 'Thermopoda erebensis (thermopod)',
    category: 'life',
    text: 'A six-sided plated dome the size of my palm, walking on a fringe of twelve stilts. No head. The pores along the rim glow like a kiln: it sits on the vents and drinks the heat. It cannot see me. It can feel me. Put the lamp on it and it runs.',
    note: 'Hold the beam on one and it flips belly-up. Upright, the welder only warms it.',
    scanTime: 2,
  },
  {
    id: 'trench',
    title: 'The Calypso Trench',
    category: 'life',
    text: 'Past the shelf, the wall drops away. My lamp doesn\'t reach the bottom. Something passed below the light, slow, longer than the station is wide. I am not putting that in the report.',
  },

  // ---- records ----
  {
    id: 'vance_contract',
    title: 'Contract: Erebus-9',
    category: 'lore',
    text: '"Automated distress ping received. Recover data cores and any personnel. Do not engage station systems." Signed by a holding company I\'ve never heard of, paid in advance. Nobody pays a salvage diver in advance.',
    scanTime: 2.2,
  },
  {
    id: 'warden_memo',
    title: 'WARDEN-09 install memo',
    category: 'lore',
    text: '"Containment intelligence installed per Bathys protocol. WARDEN has override authority over all bulkheads, ballast and comms in a containment event. It may not be disabled by station staff." The signature is the Director\'s. The date is the week Bathys came up.',
    scanTime: 2.2,
    warden: true,
  },
  {
    id: 'bathys_log',
    title: 'Bathys recovery log',
    category: 'lore',
    text: '"Day 1: sample retrieved from 6,400 m, alive. Day 3: tank 2 cracked from the inside. Day 4: WARDEN installed. Day 9: Dr. Mercer requests the specimen not be moved. Request denied."',
    scanTime: 2.2,
  },
  {
    id: 'warden_core',
    title: 'WARDEN-09 core schematic',
    category: 'lore',
    text: 'Pieced together from three relay panels: WARDEN does not run from the server room. Its core sits under the Command Bridge, with a manual override panel the Director\'s clearance was supposed to protect.',
    note: 'Lets you work the bridge console\'s manual override.',
    samples: 3,
    scanTime: 2.5,
    warden: true,
  },
];

export const ENTRY: Record<string, DatabankEntry> = Object.fromEntries(DATABANK.map((e) => [e.id, e]));
