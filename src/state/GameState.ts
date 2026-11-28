import { EventBus } from '../core/events';
import { hashString, mulberry32, pick, type Rng } from '../core/rng';
import { CREW, SUSPECT_POOL, type CrewId } from '../data/crew';
import { Chronicle, type ChronicleData } from './Chronicle';
import { runSecrets, type RunSecrets } from '../data/truth';

export interface Note {
  id: string;
  title: string;
  text: string;
  t: number;
}

export type ToastKind = 'info' | 'warn' | 'alert' | 'success';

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
  saboteur: CrewId;
}

/** Everything needed to resume a run. World state is rebuilt from flags. */
export interface SaveData {
  v: 1;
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
    this.run = { seed, saboteur: pick(this.rng, SUSPECT_POOL) };
    this.secrets = runSecrets(seed);
    this.debug = params.has('debug');
    this.chronicle = new Chronicle(() => this.elapsed);
  }

  snapshot(checkpoint: [number, number]): SaveData {
    return {
      v: 1,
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
