import { CHUNKS, DOOR_CHARS, stationLookup, type ChunkId } from './maps';

export type StandoffSite = 'y' | 's';

export interface StandoffSiteDef {
  /** The Atrium bulkhead that gets welded. */
  door: 'Y' | 'S';
  /** Atrium cell the crew member guards, and which way they face (0 = +z, π/2 = +x). */
  stand: [number, number];
  face: number;
  /** Atrium cells for the shoved-over crate stack. */
  crates: [number, number][];
  /** A cell just through the door on the far side (the soft-lock test walks here the long way). */
  far: { chunk: ChunkId; at: [number, number] };
}

/**
 * Both sites are Atrium bulkheads that sit on a loop once the dock is drained:
 * W-1 (Atrium ↔ West Wing) and S-1 (Atrium ↔ Dock). The long way round is
 * always open (West Wing → specimen airlock → trench → dock airlock), so a
 * standoff only ever blocks a shortcut. `npm run validate` checks that walk.
 */
export const STANDOFF_SITES: Record<StandoffSite, StandoffSiteDef> = {
  y: { door: 'Y', stand: [2, 6], face: Math.PI / 2, crates: [[1, 4.6], [1.3, 7.5]], far: { chunk: 'west', at: [31, 11] } },
  s: { door: 'S', stand: [12, 10], face: Math.PI, crates: [[10.6, 11], [13.4, 11.2]], far: { chunk: 'south', at: [12, 6] } },
};

/**
 * Doors and cells open by the time a standoff can start (Rostova released,
 * suit taken, both airlocks cycled, dock drained): the welded door is then
 * closed on top of this.
 */
export const STANDOFF_OPEN_CHARS = ['Y', 'S', 'Z', 'I', 'M', 'E', 'D', 'K', '&'];

/** Cells that block walking (mirrors world/Level SOLID, kept pure so the validator can run in Node). */
const BLOCKING = new Set(['#', 'W', '~', '_', 'G', 'H', '"', '/', '%', '&', 'r', 'y', 'h', 's', '@', ...DOOR_CHARS]);

/**
 * Soft-lock test, one per site: with every door open that is open by the
 * time a standoff can start, and the site's door welded, can you still walk
 * from where the guard stands to the far side? Returns problems (empty = ok).
 */
export function standoffSoftLocks(openChars: readonly string[] = STANDOFF_OPEN_CHARS): string[] {
  const problems: string[] = [];
  const atrium = CHUNKS.find((c) => c.id === 'atrium')!;
  for (const [id, site] of Object.entries(STANDOFF_SITES)) {
    const far = CHUNKS.find((c) => c.id === site.far.chunk)!;
    const from: [number, number] = [site.stand[0] + atrium.offset.c, site.stand[1] + atrium.offset.r];
    const to = `${site.far.at[0] + far.offset.c},${site.far.at[1] + far.offset.r}`;
    const welded = walkDistance(from, to, new Set(openChars.filter((ch) => ch !== site.door)));
    const shortcut = walkDistance(from, to, new Set(openChars));
    if (welded < 0) problems.push(`site ${id}: with ${site.door} welded there is no way round to ${site.far.chunk} ${site.far.at.join(',')}`);
    else if (shortcut < 0 || shortcut >= welded) problems.push(`site ${id}: ${site.door} is not a shortcut (${shortcut} vs ${welded} cells)`);
  }
  return problems;
}

/** Breadth-first walk in station cells; -1 when unreachable. */
function walkDistance(from: [number, number], to: string, open: Set<string>): number {
  const walk = (c: number, r: number): boolean => {
    const hit = stationLookup(c, r);
    if (!hit || hit.chunk.id === 'prologue') return false;
    return open.has(hit.ch) || !BLOCKING.has(hit.ch);
  };
  if (!walk(...from)) return -1;
  const dist = new Map([[from.join(','), 0]]);
  const queue = [from];
  while (queue.length) {
    const [c, r] = queue.shift()!;
    const d = dist.get(`${c},${r}`)!;
    if (`${c},${r}` === to) return d;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = `${c + dc},${r + dr}`;
      if (dist.has(k) || !walk(c + dc, r + dr)) continue;
      dist.set(k, d + 1);
      queue.push([c + dc, r + dr]);
    }
  }
  return -1;
}
