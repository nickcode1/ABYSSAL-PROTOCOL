import type { CrewId } from '../data/crew';

/**
 * The Chronicle is a quiet ledger of HOW the player plays. Nothing here is shown
 * directly during play; endings, NPC attitudes and late-game events read it so
 * that different players get genuinely different runs.
 *
 * Every system that represents a player decision should call `record()`.
 */
export type Trait =
  | 'empathy' // comforting, checking on people, keeping promises
  | 'pressure' // blunt, intimidating, demanding
  | 'suspicion' // accusing, probing alibis
  | 'curiosity' // inspecting, reading logs, exploring optional areas
  | 'invasive' // scanning crew without consent, reading private files
  | 'diligence' // repairing, finishing tasks thoroughly
  | 'levity' // humour, defusing tension
  | 'recklessness'; // ignoring hazards, rushing

export const TRAITS: Trait[] = ['empathy', 'pressure', 'suspicion', 'curiosity', 'invasive', 'diligence', 'levity', 'recklessness'];

export interface ChronicleEntry {
  t: number;
  kind: string;
  detail: string;
  traits: Partial<Record<Trait, number>>;
  npc?: CrewId;
}

export interface RecordOptions {
  npc?: CrewId;
  trust?: number;
  /** If set, this record is only ever applied once per run. */
  once?: string;
}

export interface ChronicleData {
  traits: Record<Trait, number>;
  trust: Partial<Record<CrewId, number>>;
  entries: ChronicleEntry[];
  once: string[];
}

export class Chronicle {
  readonly traits: Record<Trait, number> = Object.fromEntries(TRAITS.map((t) => [t, 0])) as Record<Trait, number>;
  readonly trust: Partial<Record<CrewId, number>> = {};
  readonly entries: ChronicleEntry[] = [];
  private onceKeys = new Set<string>();

  constructor(private readonly clock: () => number) {}

  record(kind: string, detail: string, traits: Partial<Record<Trait, number>> = {}, opts: RecordOptions = {}): boolean {
    if (opts.once) {
      if (this.onceKeys.has(opts.once)) return false;
      this.onceKeys.add(opts.once);
    }
    for (const [k, v] of Object.entries(traits) as [Trait, number][]) this.traits[k] += v;
    if (opts.npc && opts.trust) this.adjustTrust(opts.npc, opts.trust);
    this.entries.push({ t: this.clock(), kind, detail, traits, npc: opts.npc });
    return true;
  }

  toJSON(): ChronicleData {
    return { traits: { ...this.traits }, trust: { ...this.trust }, entries: [...this.entries], once: [...this.onceKeys] };
  }

  load(d: ChronicleData): void {
    Object.assign(this.traits, d.traits);
    Object.assign(this.trust, d.trust);
    this.entries.splice(0, this.entries.length, ...d.entries);
    this.onceKeys = new Set(d.once);
  }

  adjustTrust(npc: CrewId, amount: number): void {
    this.trust[npc] = Math.max(-100, Math.min(100, (this.trust[npc] ?? 0) + amount));
  }

  trustOf(npc: CrewId): number {
    return this.trust[npc] ?? 0;
  }

  /** Traits sorted strongest-first (ties broken by declaration order). */
  dominant(): Trait[] {
    return [...TRAITS].filter((t) => this.traits[t] > 0).sort((a, b) => this.traits[b] - this.traits[a]);
  }

  /**
   * A coarse read of the player's style, used by the ending composer later.
   * Pairs of dominant traits map onto named archetypes.
   */
  archetype(): string {
    const [a, b] = this.dominant();
    if (!a) return 'The Unknown Quantity';
    const pair = new Set([a, b]);
    if (pair.has('empathy') && pair.has('levity')) return 'The Lifeline';
    if (pair.has('empathy') && pair.has('suspicion')) return 'The Confessor';
    if (pair.has('pressure') && pair.has('suspicion')) return 'The Interrogator';
    if (pair.has('invasive') && pair.has('curiosity')) return 'The Voyeur';
    if (pair.has('curiosity') && pair.has('diligence')) return 'The Archivist';
    if (pair.has('recklessness')) return 'The Live Wire';
    const single: Record<Trait, string> = {
      empathy: 'The Shepherd',
      pressure: 'The Hammer',
      suspicion: 'The Skeptic',
      curiosity: 'The Investigator',
      invasive: 'The Watcher',
      diligence: 'The Mechanic',
      levity: 'The Morale Officer',
      recklessness: 'The Live Wire',
    };
    return single[a];
  }
}
