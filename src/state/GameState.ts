import { EventBus } from '../core/events';
import { hashString, mulberry32, pick, type Rng } from '../core/rng';
import { CREW, SUSPECT_POOL, type CrewId } from '../data/crew';
import { Chronicle, type ChronicleData } from './Chronicle';
import { runSecrets, type RunSecrets } from '../data/truth';
import { parseCrisisOverride, seedCrisis, type CrisisOverride } from '../crisis/seed';
import type { CrisisRun } from '../crisis/types';

export interface Note {
  id: string;
  title: string;
  text: string;
  t: number;
}

export type ToastKind = 'info' | 'warn' | 'alert' | 'success' | 'warden';

export interface GameEvents {
  toast: { text: string; kind: ToastKind };
  objective: string;
  note: Note;
  stage: { stage: number; reason: string };
  flag: string;
  crew: CrewId;
}

/**
 * Station decline is EVENT-DRIVEN, never timed. Each stage is advanced by a
 * story milestone (see `advanceStage`). There is no clock that ends the game.
 */
export const STAGES = ['HOLDING', 'STRAINED', 'BUCKLING', 'FAILING', 'COLLAPSE IMMINENT'] as const;

export interface RunInfo {
  seed: number;
  /** The human hostile actor: the person whose agenda set the disaster off. */
  saboteur: CrewId;
  /** Debug override of the crisis (`?crisis=`), kept so a save reproduces the same run. */
  crisisOverride?: CrisisOverride | null;
}

/** Save format version. Older saves can't be continued (see Save.ts). */
export const SAVE_VERSION = 2;

/** Everything needed to resume a run. World state is rebuilt from flags. */
export interface SaveData {
  v: typeof SAVE_VERSION;
  run: RunInfo;
  flags: string[];
  notes: Note[];
  met: CrewId[];
  known: CrewId[];
  stage: number;
  elapsed: number;
  chronicle: ChronicleData;
  checkpoint: [number, number];
}

export class GameState {
  readonly bus = new EventBus<GameEvents>();
  readonly flags = new Set<string>();
  readonly notes: Note[] = [];
  readonly metCrew = new Set<CrewId>();
  readonly knownCrew = new Set<CrewId>();
  run: RunInfo;
  secrets: RunSecrets;
  /** The run's crisis layer (crisis, variant, planted clue, human layer). Derived from the seed. */
  crisis: CrisisRun;
  readonly rng: Rng;
  readonly chronicle: Chronicle;
  readonly debug: boolean;
  objective = '';
  stage = 0;
  elapsed = 0;

  constructor() {
    const params = new URLSearchParams(location.search);
    const seedParam = params.get('seed');
    const seed = seedParam ? (/^\d+$/.test(seedParam) ? Number(seedParam) : hashString(seedParam)) : (Math.random() * 2 ** 32) >>> 0;
    this.rng = mulberry32(seed);
    this.debug = params.has('debug');
    const crisisOverride = this.debug ? parseCrisisOverride(params.get('crisis')) : null;
    this.run = { seed, saboteur: pick(this.rng, SUSPECT_POOL), crisisOverride };
    this.secrets = runSecrets(seed);
    this.crisis = seedCrisis(seed, this.run.saboteur, crisisOverride);
    this.chronicle = new Chronicle(() => this.elapsed);
  }

  snapshot(checkpoint: [number, number]): SaveData {
    return {
      v: SAVE_VERSION,
      run: { ...this.run },
      flags: [...this.flags],
      notes: [...this.notes],
      met: [...this.metCrew],
      known: [...this.knownCrew],
      stage: this.stage,
      elapsed: this.elapsed,
      chronicle: this.chronicle.toJSON(),
      checkpoint,
    };
  }

  /** Restore a run in place (silently — no events fire). */
  restore(d: SaveData): void {
    this.run = { ...d.run };
    this.secrets = runSecrets(d.run.seed);
    this.crisis = seedCrisis(d.run.seed, d.run.saboteur, d.run.crisisOverride ?? null);
    this.flags.clear();
    d.flags.forEach((f) => this.flags.add(f));
    this.notes.splice(0, this.notes.length, ...d.notes);
    this.metCrew.clear();
    d.met.forEach((c) => this.metCrew.add(c));
    this.knownCrew.clear();
    d.known.forEach((c) => this.knownCrew.add(c));
    this.stage = d.stage;
    this.elapsed = d.elapsed;
    this.chronicle.load(d.chronicle);
  }

  has(flag: string): boolean {
    return this.flags.has(flag);
  }

  /** Remove a flag (journal marks are the only flags that can be undone). */
  clearFlag(flag: string): void {
    this.flags.delete(flag);
  }

  setFlag(flag: string): boolean {
    if (this.flags.has(flag)) return false;
    this.flags.add(flag);
    this.bus.emit('flag', flag);
    return true;
  }

  setObjective(text: string): void {
    if (text === this.objective) return;
    this.objective = text;
    this.bus.emit('objective', text);
  }

  addNote(id: string, title: string, text: string): void {
    if (this.notes.some((n) => n.id === id)) return;
    const note = { id, title, text, t: this.elapsed };
    this.notes.push(note);
    this.bus.emit('note', note);
  }

  meet(id: CrewId): void {
    this.knownCrew.add(id);
    if (this.metCrew.has(id)) return;
    this.metCrew.add(id);
    this.bus.emit('crew', id);
  }

  learnOf(id: CrewId): void {
    if (this.knownCrew.has(id)) return;
    this.knownCrew.add(id);
    this.bus.emit('crew', id);
  }

  toast(text: string, kind: ToastKind = 'info'): void {
    this.bus.emit('toast', { text, kind });
  }

  /** Advance the hub's structural decline. Only story beats should call this. */
  advanceStage(reason: string): void {
    if (this.stage >= STAGES.length - 1) return;
    this.stage++;
    this.bus.emit('stage', { stage: this.stage, reason });
  }

  isSaboteur(id: CrewId): boolean {
    return this.run.saboteur === id;
  }

  crewName(id: CrewId): string {
    return CREW[id].name;
  }
}
