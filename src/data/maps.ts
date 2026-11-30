/**
 * Station layout as ASCII chunks. Each chunk is placed in station space at a
 * cell offset, so wings join seamlessly (walk straight from the Atrium into
 * any wing). One character = one cell (CELL world units).
 *
 *  #  steel wall            W  window (back walls open onto a glass dome)
 *  .  deck plate            =  grated deck
 *  L  overhead lamp         V/v  steam vent (phase A / phase B)
 *  C/R/Q/d/e  consoles (style per chunk, see ChunkDef.consoles)
 *  T  holo-table            B  cargo crate         k  locker bank
 *  o  pressure tank         b  bench               p  glowing planter
 *  x  fallen debris         w  welder rack         c  checkpoint
 *  O  O₂ refill station     J  arc junction box    A  arc pylon
 *  U  turbine fan           X  geothermal core     ~  magma pit
 *  _  retracted bridge      G  rusted grate        H  hull leak (wall)
 *  P  player spawn          1–7  crew spawns (Thorne, Toby, Sato, Rostova, Mercer, Sparks, Bram)
 *
 *  Bio-Lab:   /  light-shy vines (open while lit)    *  spore pod (puffs when lit)
 *             "  glass partition    t  specimen tank   g  grow bed   m  med bed
 *             f  glowing moss        u  hydro-suit rack
 *  Dock:      %  moon pool   &  deep flood (blocked until drained)   :  shallow flood (slow)
 *             j  mag-tether rig      h  drain lever (cradle gantry)    s  escape sub
 *  Security:  @  security camera (wall)   |  laser tripwire   8  security drone   z  sonar plot
 *  Trench:    ,  seabed   +  catwalk   r  rock   y  coral   ^  black smoker
 *  Prologue:  ?  open emergency locker (Diagnostic Scanner)   ;  cracked depth gauge (wall)
 *             <  blown junction box + breaker (wall)            (  guard desk, cooling coffee
 *             l  access ladder down from the upper docking ring (Atrium arrival point)
 *
 *  Doors: N/S/Y wing bulkheads · D East · K closet · E decon · M dive locker
 *         Z specimen airlock · I dock airlock · n N-3 · F bridge
 *         ! severed skiff lock · q MAINT-04 · 9 bulkhead D4-2 · 0 pressure-wheel hatch · $ sealed emergency bulkhead
 *  (space) open water / void
 */
export const CELL = 2;
export const WALL_HEIGHT = 2.5;
/** Walls between the camera and the room are cut down so you can see inside (diorama cutaway). */
export const FRONT_WALL_HEIGHT = 0.7;

export type ChunkId = 'atrium' | 'east' | 'west' | 'trench' | 'south' | 'north' | 'prologue';

/** Wing dressing: wall/lamp style, ambient level and the special builders a chunk uses. */
export type Theme = 'station' | 'bio' | 'dock' | 'security' | 'exterior' | 'prologue';

/** What a console's screen shows and how it's tinted. */
export type ConsoleStyle = 'status' | 'relay' | 'core' | 'bio' | 'med' | 'pump' | 'cctv' | 'sonar' | 'log';

export interface ChunkDef {
  id: ChunkId;
  name: string;
  /** Cell offset of this chunk in station space. */
  offset: { c: number; r: number };
  grid: string[];
  theme?: Theme;
  /** Console char → screen style (defaults: C status, R relay, Q core). */
  consoles?: Record<string, ConsoleStyle>;
}

const ATRIUM: string[] = [
  '####WWWWW###N###WWWWW########',
  '#k...................l.o#...#',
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

/** Hydroponics & Bio-Lab. Local row 11 meets the Atrium corridor (station row 6). */
const WEST: string[] = [
  '###WWWWWWW############WWWWW#####',
  '#.........C"..Q..##m........R..#',
  '#....L.....".5...##............#',
  '#..........".....##m.....4.....#',
  '#.t.t.t.t..""""""##............#',
  '#................##m.....L....k#',
  '#.f...........f..##............#',
  '#######///############...#######',
  '#...*..///..*..f..#p........####',
  '#.ggg..........ggg#.........####',
  '#.ggg...*......ggg......L...#...',
  '#....Lf......L..............E...',
  '#...........f...............#...',
  '#.ggg.ggg/ggg.ggg.#..c......####',
  '#.ggg.ggg/ggg.ggg.#........B#',
  '#########.........###########',
  '#...L..k#.f.....*.#',
  '#u......#..ggg.ggg#',
  '#...c...M..ggg.ggg#',
  '#.......#....L....#',
  '#O......#....*..f.#',
  '#####Z#############',
];

/** Exterior trench walkway between the Bio-Lab airlock and the Sub Dock. */
const TRENCH: string[] = [
  '    rr,,,,,,,rr',
  '   r,,,y,,,,,,,r',
  '   r,,,,,,,,,^,,r',
  '  r,,^,,,,,,,,,,,r',
  '  r,,,,,,,,,,,,,,r     rrrrr',
  '  ry,,,,,,,,,,y,,r    r,,y,,rrr',
  '   r,,,,,,^,,,,,,r   r,,,,,,,,,r',
  '   r,,,,,,,,,,,,,,r rr,,,,,,^,,,r',
  '    r,,,y,,,,,,,,,r r,,,,,,,,,,,,r',
  '    r,,,,,,,,,,,,,+++++,,,O,,,,,,,r',
  '    r,,,,,,,,,,,,,+++++,,c,,,,,,,,r',
  '     r,,,,,,,,,,,,r   r,,,,,,,,y,,r',
  '     r,,^,,,,,,,,r    r,,,,,^,,,,,,r',
  '      r,,,,,,,,,r     ry,,,,,,,,,,,,',
  '      r,,,,,,y,r      r,,,,,,,,,,,,,',
  '       r,,,,,,r       r,,,,^,,,,,,,,',
  '        rr,,rr         r,,,,,,,,,y,r',
  '          rr           r,,,,y,,,,,,r',
  '                        r,,,,,,,,,r',
  '                        r,y,,,,,,rr',
  '                         rr,,,,rr',
  '                           rrrr',
];

/** Submersible Dock. Flooded: & deep, : shallow, % moon pool. */
const SOUTH: string[] = [
  '          #&&&#',
  '          #&&&#',
  '          #&&&#',
  '          #&&&#',
  '          #&&&#',
  '##WWWWWW###&&&####WWWWWWW############',
  '#:::::::k#.................#::::C:::#',
  '#j:::::::#.................#::::::::#',
  '#::::::::#::::L::::::::L:::#:::L::::#',
  '#::::L:::#::::::::::::::::&&::::::::#',
  '#...:::B:#::::::::::::::::&&::::::::#',
  '#...:::::#:::%%%%%%%%%%%%%:#:::7::::#',
  '####::####:::%%%%%%h%%%%%%:#::::::o:#',
  '#::::::::::::%%%%%%%%%%%%%:#:o::::::#',
  '#::::::::::::%%%%%%%%%%%%%:##########',
  '#::::::::::::%%%%%%s%%%%%%::::::::::#',
  '#...L::::::::%%%%%%%%%%%%%::::::::::#',
  '#....::::::::%%%%%%%%%%%%%::::::::::#',
  'I..c.::::::::%%%%%%%%%%%%%::::B:B:::#',
  '#....::::::::%%%%%%%%%%%%%::::::::::#',
  '#O...::::::::%%%%%%%%%%%%%::::::::::#',
  '#:::::::::::::::::::::::::::::L::B::#',
  '#::::::::B::x::::::::::::::::B::::::#',
  '#::::::B::::::::::L:::::::::::::::::#',
  '#:::::::::::::::::::::::::::::::::::#',
  '#####################################',
];

/**
 * Prologue — Upper Docking Ring, Bay 04. A single sealed route on the upper
 * deck, minutes after the blast: wrecked airlock (west) → flooded observation
 * catwalk (glass on the north wall, trench beyond) → security checkpoint
 * (east) → pressure-wheel hatch and ladder down to the Central Atrium.
 * Deliberately not joined to the station grid: the hatch is a fade transition.
 */
const PROLOGUE: string[] = [
  '                      ####0####',
  '###!####              #.C...(.#',
  '#====;=##WWWWW###WWWW##.......#',
  '#=x====#=======<=::::=9.......#',
  '#======q=========::::=#...c...$',
  '#=P====#####$##########..L....#',
  '#=====?#              #......B#',
  '#======#              #########',
  '###$####',
];

/** Sonar & Comms. Dark until Sparks restores power. */
const NORTH: string[] = [
  '############ #WWWWWWWWW# ############',
  '#.R.....Q..# #.e.......# #....C...d.#',
  '#..........# #.........# #..........#',
  '#..........# #....T....# #..........#',
  '#....z.....# #.........# #..........#',
  '#..........# #.........# #.....6....#',
  '#..........# #.........# #.........k#',
  '#........k.# #.........# #.B........#',
  '#..........# #.........# #..........#',
  '####...##@########F#####@#####n######',
  '#...............|..........|........#',
  '#...............|..........|........@',
  '#..k............|....8.....|........#',
  '#...............|..........|........#',
  '###########...#######################',
  '          #...#',
  '          #...#',
  '     ###@##...######',
  '     #.B...........#',
  '     #.............#',
  '     #.............#',
  '     #.............#',
  '     #......c......#',
  '     #...........B.#',
  '     #B............#',
  '     ######...######',
  '          #...#',
  '          #...#',
  '          #...#',
  '          #...#',
];

export const CHUNKS: ChunkDef[] = [
  { id: 'atrium', name: 'Central Atrium', offset: { c: 0, r: 0 }, grid: ATRIUM },
  { id: 'east', name: 'East Wing — Geothermal Core', offset: { c: 38, r: -2 }, grid: EAST },
  { id: 'west', name: 'West Wing — Hydroponics & Bio-Lab', offset: { c: -32, r: -5 }, grid: WEST, theme: 'bio', consoles: { C: 'bio', Q: 'log', R: 'med' } },
  { id: 'trench', name: 'Calypso Trench — Exterior', offset: { c: -36, r: 17 }, grid: TRENCH, theme: 'exterior' },
  { id: 'south', name: 'South Wing — Submersible Dock', offset: { c: 0, r: 13 }, grid: SOUTH, theme: 'dock', consoles: { C: 'pump' } },
  { id: 'north', name: 'North Wing — Sonar & Comms', offset: { c: 0, r: -30 }, grid: NORTH, theme: 'security', consoles: { C: 'cctv', R: 'log', Q: 'sonar', d: 'log', e: 'status' } },
  // Upper deck, far from the lower wings: nothing else is ever drawn beyond its glass.
  { id: 'prologue', name: 'Docking Bay 04 — Upper Ring', offset: { c: 46, r: -34 }, grid: PROLOGUE, theme: 'prologue', consoles: { C: 'log' } },
];

export interface DoorInfo {
  label: string;
  sub: string;
  sealed: string;
  /** Force which side the door faces (default: first open neighbour). */
  face?: 'n' | 's' | 'e' | 'w';
  /** Small door: no floor signage. */
  small?: boolean;
  /** Status lamp colour over the door. */
  lamp?: string;
}

export const DOORS: Record<string, DoorInfo> = {
  N: { label: 'N-WING', sub: 'SONAR & COMMS', sealed: 'Sealed. Pressure differential beyond — the bulkhead refuses to cycle without an override.' },
  S: { label: 'S-WING', sub: 'SUBMERSIBLE DOCK', sealed: 'Sealed. The dock beyond is flooded to the ceiling. You can hear the sub knocking against its cradle.' },
  Y: { label: 'W-WING', sub: 'HYDROPONICS / BIO-LAB', sealed: 'Quarantine lock engaged. A biohazard glyph pulses violet behind frosted glass.' },
  D: { label: 'E-WING', sub: 'GEOTHERMAL CORE', sealed: '' },
  K: { label: 'M-1', sub: 'MAINTENANCE', sealed: '', face: 'w', small: true },
  E: { label: 'W-2', sub: 'DECONTAMINATION', sealed: 'The inner decon door stays shut until the chamber finishes its cycle.', small: true, lamp: '#b483ff' },
  M: { label: 'W-3', sub: 'DIVE LOCKER', sealed: 'Containment lock engaged. The release is on the Bio-Lab office console — Mercer\'s side of the glass.', small: true, lamp: '#b483ff' },
  Z: { label: 'W-X', sub: 'SPECIMEN AIRLOCK', sealed: 'EXTERNAL PRESSURE 612 ATM. Your contractor suit is rated for 40. The airlock refuses to cycle.', small: true, lamp: '#2ec4b6' },
  I: { label: 'S-X', sub: 'DOCK AIRLOCK', sealed: '', small: true, lamp: '#2ec4b6' },
  n: { label: 'N-3', sub: 'COMMS & SECURITY', sealed: 'Sealed by hand during the surge. Clearance [CORRUPTED]. Something heavy is wedged against it from inside.', small: true, lamp: '#e0453a' },
  F: { label: 'BRIDGE', sub: 'COMMAND', sealed: 'COMMAND BRIDGE LOCKDOWN — DIRECTOR CLEARANCE REQUIRED.', small: true, lamp: '#e0453a' },
  // ---- Prologue: Docking Bay 04 ----
  '!': { label: 'SKIFF LOCK', sub: 'UMBILICAL 04', sealed: '', small: true, lamp: '#9E2A22' },
  q: {
    label: 'MAINT-04',
    sub: 'SERVICE ROUTE',
    sealed: 'MAINT-04 is in emergency mode: "DIAGNOSTIC TOOL REQUIRED TO CYCLE." There is an emergency locker hanging open by the east wall.',
    face: 'w',
    small: true,
    lamp: '#B87D3B',
  },
  '9': { label: 'D4-2', sub: 'SECURITY CHECKPOINT', sealed: 'No power. The servo does not even click.', face: 'w', lamp: '#9E2A22' },
  '0': { label: 'HATCH', sub: 'ATRIUM DESCENT', sealed: '', small: true, lamp: '#9E2A22' },
  $: {
    label: 'SEALED',
    sub: 'EMERGENCY BULKHEAD',
    sealed: 'EMERGENCY BULKHEAD — SEALED AFTER BREACH EVENT. It will not cycle until this deck re-pressurises.',
    small: true,
    lamp: '#9E2A22',
  },
};

export const DOOR_CHARS = new Set(Object.keys(DOORS));

/** Floor chars that only exist outside the hull (they never count as "inside" for walls and dressing). */
export const EXTERIOR_CHARS = new Set([',', '+', 'r', 'y', '^']);

/** Raw map character at a station-space cell, across every chunk (' ' = open water). */
export function stationCell(c: number, r: number): string {
  return stationLookup(c, r)?.ch ?? ' ';
}

/** The chunk that owns a station-space cell, and its char. */
export function stationLookup(c: number, r: number): { chunk: ChunkDef; ch: string } | null {
  for (const chunk of CHUNKS) {
    const row = chunk.grid[r - chunk.offset.r];
    const v = row?.[c - chunk.offset.c];
    if (v !== undefined && v !== ' ') return { chunk, ch: v };
  }
  return null;
}
