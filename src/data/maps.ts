/**
 * Station layout as ASCII chunks. Each chunk is placed in station space at a
 * cell offset, so wings join seamlessly (walk straight from the Atrium into
 * the East Wing). One character = one cell (CELL world units).
 *
 *  #  steel wall            W  reinforced window
 *  .  deck plate            =  grated deck
 *  L  overhead lamp         V/v  steam vent (phase A / phase B)
 *  C  status console        T  holo-table
 *  R  relay terminal        Q  core control console
 *  B  cargo crate           k  locker bank
 *  o  pressure tank         b  bench
 *  p  glowing planter       x  fallen debris (sparks)
 *  w  welder rack           c  checkpoint
 *  O  O₂ refill station     J  arc junction box (weld to kill arcs)
 *  A  arc pylon             U  turbine fan (decor)
 *  X  geothermal core       ~  magma pit (impassable)
 *  _  retracted bridge      G  rusted grate (cut with welder)
 *  H  hull leak (wall)      P  player spawn
 *  1/2/3  NPC spawns: Thorne / Toby / Sato
 *  N/S/Y  sealed wing bulkheads   D  East bulkhead   K  closet door (keypad)
 *  (space) open water / void
 */
export const CELL = 2;
export const WALL_HEIGHT = 2.5;
/** Walls between the camera and the room are cut down so you can see inside (diorama cutaway). */
export const FRONT_WALL_HEIGHT = 0.7;

export type ChunkId = 'atrium' | 'east';

export interface ChunkDef {
  id: ChunkId;
  name: string;
  /** Cell offset of this chunk in station space. */
  offset: { c: number; r: number };
  grid: string[];
}

const ATRIUM: string[] = [
  '####WWWWW###N###WWWWW########',
  '#k.....................o#...#',
  '#k......C.......p.......K..w#',
  '#k....L...........L.....#...#',
  '#BB...........1.........##############',
  '#.......................====V====V===#',
  'Y...........T...........==L========L=D',
  '#.......................====V====V===#',
  '#...........P...........#WWWWWWWWWWWW#',
  '#.....L.........2.L.....#',
  '#........x.............B#',
  '#bbb...p.......bbb....BB#',
  '####WWWWW###S###WWWWW####',
];

/** Geothermal & Power Core. Local row 8 lines up with the Atrium corridor (station row 6). */
const EAST: string[] = [
  '            ############################',
  '            #...#.~~~~~~~~~~~~.........#',
  '            #.R.#.~~~~~~~~~~~~..Q....U.#',
  '            #...#.~~~~~~~~~~~~.........#',
  '            #...#.~~~~~~~~~~~~.........#',
  '##########H##...A.~~~~~~~~~~~~.....X...#',
  '#.....v.....#.....~~~~~~~~~~~~.........#',
  '...V.....V........~~~~~~~~~~~~.........#',
  '.c....v.......L...____________.c.......#',
  '...V.....V........~~~~~~~~~~~~....L....#',
  '#O....v...L.#.....~~~~~~~~~~~~.........#',
  '#############...A.~~~~~~~~~~~~.........#',
  '            #...#.~~~~~~~~~~~~####G#####',
  '            #...#.~~~~~~~~~~~~.........#',
  '            #...#.~~~~~~~~~~~~.........#',
  '            #J..#.~~~~~~~~~~~~....3....#',
  '            #.U.#.~~~~~~~~~~~~.......U.#',
  '            #...#.~~~~~~~~~~~~.........#',
  '            ############################',
];

export const CHUNKS: ChunkDef[] = [
  { id: 'atrium', name: 'Central Atrium', offset: { c: 0, r: 0 }, grid: ATRIUM },
  { id: 'east', name: 'East Wing — Geothermal Core', offset: { c: 38, r: -2 }, grid: EAST },
];

export interface DoorInfo {
  label: string;
  sub: string;
  sealed: string;
  /** Force which side the door faces (default: first open neighbour). */
  face?: 'n' | 's' | 'e' | 'w';
  /** Small door: no floor signage. */
  small?: boolean;
}

export const DOORS: Record<string, DoorInfo> = {
  N: { label: 'N-WING', sub: 'SONAR & COMMS', sealed: 'Sealed. Pressure differential beyond — the bulkhead refuses to cycle without an override.' },
  S: { label: 'S-WING', sub: 'SUBMERSIBLE DOCK', sealed: 'Sealed. The dock beyond is flooded to the ceiling. You can hear the sub knocking against its cradle.' },
  Y: { label: 'W-WING', sub: 'HYDROPONICS / BIO-LAB', sealed: 'Quarantine lock engaged. A biohazard glyph pulses violet behind frosted glass.' },
  D: { label: 'E-WING', sub: 'GEOTHERMAL CORE', sealed: '' },
  K: { label: 'M-1', sub: 'MAINTENANCE', sealed: '', face: 'w', small: true },
};

/** Raw map character at a station-space cell, across every chunk (' ' = open water). */
export function stationCell(c: number, r: number): string {
  for (const ch of CHUNKS) {
    const row = ch.grid[r - ch.offset.r];
    const v = row?.[c - ch.offset.c];
    if (v !== undefined && v !== ' ') return v;
  }
  return ' ';
}
