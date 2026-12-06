/**
 * Persistent research Databank (the cross-run codex, DESIGN.md §7).
 *
 * Lives in its own localStorage key, separate from the single run save, so
 * NEW DIVE clears the run but keeps everything Vance has ever catalogued.
 * Only completed entries persist; partial fragment progress belongs to the
 * run (it is kept in run flags, so it saves with the checkpoint).
 */
const KEY = 'abyssal.databank.v1';

export class Databank {
  private known = new Set<string>();
  /** Entries completed during this session's run (for "new" markers). */
  readonly fresh = new Set<string>();

  constructor() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) for (const id of JSON.parse(raw) as string[]) this.known.add(id);
    } catch {
      /* storage unavailable: the Databank just won't persist */
    }
  }

  has(id: string): boolean {
    return this.known.has(id);
  }

  get count(): number {
    return this.known.size;
  }

  /** Record a completed entry. Returns false if it was already known. */
  add(id: string): boolean {
    if (this.known.has(id)) return false;
    this.known.add(id);
    this.fresh.add(id);
    try {
      localStorage.setItem(KEY, JSON.stringify([...this.known]));
    } catch {
      /* non-fatal */
    }
    return true;
  }
}
