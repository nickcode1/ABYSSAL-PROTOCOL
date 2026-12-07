import type { CrewId } from '../data/crew';
import { seedCrisis, type CrisisOverride } from './seed';
import { SOURCE_MODE, SOURCES, seedSources } from './sources';
import { narrow, type Mark } from './journal';
import { spikeWorks } from './spike';
import { PLANNED_EVIDENCE, ROSTER, type RosterCrisis, THREATS, type ThreatDef } from './threats';
import type { CrisisDef, CrisisRun, EvidenceId } from './types';
import { CRISES } from './warden';

/**
 * Fairness rules for the evidence system (docs/M5-WARDEN-09.md §3.3, §3.6).
 * Pure checks, shared by `npm run validate` and anything else that wants them.
 *
 * Two kinds of rule:
 * - **Design rules** on a crisis definition: variants are distinguishable, no
 *   evidence type is decisive on its own, every type the crisis uses appears.
 * - **Run rules** on one seeded run: the planted clue is a false positive that
 *   can never complete a *different* variant, and the human layer is sane.
 *
 * - **Source rules** (crisis/sources.ts): every type has sources in two or
 *   more wings; each run has two live sources in different wings per true
 *   type, exactly one planted source, and no live source for a false type.
 *
 * - **Threat rules** (crisis/threats.ts): every threat appears in every
 *   crisis, and every behavioural tell is evidence that more than one crisis
 *   can produce.
 */

export interface Problem {
  rule: string;
  detail: string;
}

const key = (ev: readonly EvidenceId[]) => [...ev].sort().join('+');

/** Variants whose evidence is fully contained in `positives`. */
function matching(def: CrisisDef, positives: Set<EvidenceId>): string[] {
  return def.variants.filter((v) => v.evidence.every((e) => positives.has(e))).map((v) => v.id);
}

/** Rules on a crisis definition (independent of any seed). */
export function checkDefinition(def: CrisisDef): Problem[] {
  const out: Problem[] = [];
  const seen = new Map<string, string>();
  for (const v of def.variants) {
    if (new Set(v.evidence).size !== 3) out.push({ rule: 'three-distinct', detail: `${def.id}/${v.id} needs 3 distinct evidence types` });
    for (const e of v.evidence) if (!def.evidence.includes(e)) out.push({ rule: 'evidence-in-crisis', detail: `${def.id}/${v.id} uses ${e}, which ${def.id} doesn't list` });
    const k = key(v.evidence);
    if (seen.has(k)) out.push({ rule: 'unique-combination', detail: `${def.id}/${v.id} and ${seen.get(k)} share ${k}` });
    seen.set(k, v.id);
  }
  // Exactly one variant matches its own full evidence set (no variant's set contains another's).
  for (const v of def.variants) {
    const m = matching(def, new Set(v.evidence));
    if (m.length !== 1) out.push({ rule: 'identifiable', detail: `${def.id}/${v.id}: its evidence also matches ${m.filter((x) => x !== v.id).join(', ')}` });
  }
  for (const e of def.evidence) {
    const n = def.variants.filter((v) => v.evidence.includes(e)).length;
    if (n === 0) out.push({ rule: 'evidence-used', detail: `${def.id}: ${e} is listed but no variant uses it` });
    if (n === def.variants.length && def.variants.length > 1) out.push({ rule: 'not-decisive', detail: `${def.id}: ${e} is in every variant, so it rules nothing out` });
  }
  // Telltale evidence: with three variants of 3-of-6, some types appear in only one variant, so
  // a single find would give the answer away. That is only fair if the same type can be the
  // *planted* false positive in another variant's run, so one telltale find is never trustworthy
  // on its own. (Step 4 also places telltale sources in the hardest, most dangerous spots.)
  for (const e of def.evidence) {
    const withE = def.variants.filter((v) => v.evidence.includes(e));
    if (withE.length !== 1) continue;
    const plantableElsewhere = def.variants.some((v) => !v.evidence.includes(e));
    if (!plantableElsewhere) out.push({ rule: 'telltale-guarded', detail: `${def.id}: ${e} alone identifies ${withE[0].id} and can never be planted elsewhere` });
  }
  return out;
}

/** Design rule: every evidence type a crisis uses has sources in at least two different wings. */
export function checkSourceTable(def: CrisisDef): Problem[] {
  const out: Problem[] = [];
  for (const e of def.evidence) {
    const chunks = new Set(SOURCES.filter((s) => s.evidence === e).map((s) => s.chunk));
    if (chunks.size < 2) out.push({ rule: 'sources-two-wings', detail: `${def.id}: ${e} has sources in ${chunks.size} wing(s)` });
  }
  return out;
}

/** Run rule: 2 live sources in different wings per true type, one planted source of the planted type, nothing else positive. */
export function checkSourceRun(seed: number, run: CrisisRun): Problem[] {
  const out: Problem[] = [];
  const def = CRISES[run.crisis] as CrisisDef;
  const v = def.variants.find((x) => x.id === run.variant);
  if (!v) return out;
  const status = seedSources(seed, run);
  for (const e of v.evidence) {
    const live = SOURCES.filter((s) => s.evidence === e && status[s.id] === 'live');
    if (live.length < 2 || new Set(live.map((s) => s.chunk)).size < 2) out.push({ rule: 'live-two-wings', detail: `${run.variant}: ${e} live in ${live.map((s) => s.id).join(', ') || 'nothing'}` });
    if (live.some((s) => s.crew === run.human.actor)) out.push({ rule: 'actor-not-victim', detail: `${run.variant}: E1 reads the actor ${run.human.actor}` });
  }
  const planted = SOURCES.filter((s) => status[s.id] === 'planted');
  if (planted.length !== 1 || planted[0].evidence !== run.planted) out.push({ rule: 'one-planted-source', detail: `planted sources: ${planted.map((s) => s.id).join(', ') || 'none'} for ${run.planted}` });
  const stray = SOURCES.filter((s) => status[s.id] === 'live' && !v.evidence.includes(s.evidence));
  if (stray.length) out.push({ rule: 'no-false-live', detail: `live sources for false types: ${stray.map((s) => s.id).join(', ')}` });
  return out;
}

/** Evidence types a crisis can make true: its definition once built, its draft footprint until then. */
export function footprint(c: RosterCrisis): readonly EvidenceId[] {
  const built = (CRISES as Partial<Record<RosterCrisis, CrisisDef>>)[c];
  return built ? built.evidence : PLANNED_EVIDENCE[c as Exclude<RosterCrisis, 'warden'>];
}

/**
 * Threat rules (docs/M6-BASELINE-THREATS.md §3.7):
 * - **threat-baseline**: every threat appears in every crisis (no giveaway enemies);
 * - **tell-in-crisis**: a tell's evidence type is one its crisis can make true;
 * - **tell-shared**: that evidence type can be true in at least two crises, so
 *   seeing the behaviour never names the crisis on its own;
 * - **tell-is-evidence**: a tell is read by its evidence type's scanner mode,
 *   and once its crisis is built it is a registered source of that type.
 */
export function checkThreats(threats: readonly ThreatDef[] = THREATS): Problem[] {
  const out: Problem[] = [];
  const ids = new Set<string>();
  for (const t of threats) {
    if (ids.has(t.id)) out.push({ rule: 'threat-unique', detail: `${t.id} is registered twice` });
    ids.add(t.id);
    const missing = ROSTER.filter((c) => !t.crises.includes(c));
    if (missing.length) out.push({ rule: 'threat-baseline', detail: `${t.id} is missing from ${missing.join(', ')}: a threat that only some crises have gives the answer away` });
    for (const tell of t.tells) {
      const at = `${t.id}/${tell.crisis}/${tell.evidence}`;
      if (!footprint(tell.crisis).includes(tell.evidence)) out.push({ rule: 'tell-in-crisis', detail: `${at}: ${tell.crisis} can never make ${tell.evidence} true` });
      const shared = ROSTER.filter((c) => footprint(c).includes(tell.evidence));
      if (shared.length < 2) out.push({ rule: 'tell-shared', detail: `${at}: ${tell.evidence} is only possible in ${shared.join(', ') || 'nothing'}` });
      if (tell.mode !== SOURCE_MODE[tell.evidence]) out.push({ rule: 'tell-is-evidence', detail: `${at}: read in ${tell.mode}, but ${tell.evidence} reads in ${SOURCE_MODE[tell.evidence]}` });
      const built = tell.crisis in CRISES;
      if (built && !tell.sources?.length) out.push({ rule: 'tell-is-evidence', detail: `${at}: ${tell.crisis} is built, so the tell needs a registered source` });
      for (const id of tell.sources ?? []) {
        const src = SOURCES.find((x) => x.id === id);
        if (!src) out.push({ rule: 'tell-is-evidence', detail: `${at}: no source ${id}` });
        else if (src.evidence !== tell.evidence) out.push({ rule: 'tell-is-evidence', detail: `${at}: source ${id} is ${src.evidence}` });
      }
    }
  }
  return out;
}

/**
 * Journal rules: marking the truth narrows to the right variant, ruling out
 * everything else does too, and trusting the planted clue leaves nothing
 * standing (so the contradiction is visible, never a wrong answer).
 */
export function checkJournal(run: CrisisRun): Problem[] {
  const out: Problem[] = [];
  const def = CRISES[run.crisis] as CrisisDef;
  const v = def.variants.find((x) => x.id === run.variant);
  if (!v) return out;
  const marks: Partial<Record<EvidenceId, Mark>> = {};
  for (const e of v.evidence) marks[e] = 'confirmed';
  marks[run.planted] = 'planted';
  const truth = narrow(def, marks).filter((r) => r.standing !== 'eliminated');
  if (truth.length !== 1 || truth[0].id !== v.id || truth[0].standing !== 'match') out.push({ rule: 'journal-truth', detail: `${v.id}: confirmed truth leaves ${truth.map((r) => `${r.id}:${r.standing}`).join(', ')}` });
  const ruled: Partial<Record<EvidenceId, Mark>> = {};
  for (const e of def.evidence) if (!v.evidence.includes(e)) ruled[e] = 'ruled_out';
  const left = narrow(def, ruled).filter((r) => r.standing !== 'eliminated');
  if (left.length !== 1 || left[0].id !== v.id) out.push({ rule: 'journal-elimination', detail: `${v.id}: ruling out the rest leaves ${left.map((r) => r.id).join(', ')}` });
  // The spike works only with the true variant burned in.
  for (const x of def.variants) if (spikeWorks(run, x.id) !== (x.id === v.id)) out.push({ rule: 'spike-cipher', detail: `${v.id}: a ${x.id} cipher ${x.id === v.id ? 'fails' : 'works'}` });
  const trusted = narrow(def, { ...marks, [run.planted]: 'confirmed' }).filter((r) => r.standing !== 'eliminated');
  if (trusted.length) out.push({ rule: 'journal-planted-contradicts', detail: `${v.id}: trusting planted ${run.planted} still leaves ${trusted.map((r) => r.id).join(', ')}` });
  return out;
}

/** Evidence types that, if genuine, identify one variant on their own. */
export function telltales(def: CrisisDef): EvidenceId[] {
  return def.evidence.filter((e) => def.variants.filter((v) => v.evidence.includes(e)).length === 1);
}

/** Rules on one seeded run. */
export function checkRun(run: CrisisRun): Problem[] {
  const out: Problem[] = [];
  const def = CRISES[run.crisis] as CrisisDef;
  const v = def.variants.find((x) => x.id === run.variant);
  if (!v) return [{ rule: 'variant-exists', detail: `${run.crisis}/${run.variant} is not a variant` }];
  if (v.evidence.includes(run.planted)) out.push({ rule: 'planted-is-false', detail: `planted ${run.planted} is true evidence for ${v.id}` });
  if (!def.evidence.includes(run.planted)) out.push({ rule: 'planted-in-crisis', detail: `planted ${run.planted} can never show in ${def.id}` });
  // If the player trusts the planted clue, it must not complete a different variant (only the real one can fully match).
  const positives = new Set<EvidenceId>([...v.evidence, run.planted]);
  const m = matching(def, positives);
  if (m.length !== 1 || m[0] !== v.id) out.push({ rule: 'planted-not-misleading', detail: `with planted ${run.planted}, evidence matches ${m.join(', ')}` });
  const states = run.human.states;
  if (states[run.human.actor]) out.push({ rule: 'actor-separate', detail: `actor ${run.human.actor} also has a crew state` });
  const truthful = Object.values(states).filter((s) => s === 'truthful').length;
  if (truthful < 2) out.push({ rule: 'two-truthful', detail: `only ${truthful} truthful crew` });
  return out;
}

export interface Report {
  runs: number;
  problems: (Problem & { seed?: number })[];
  variants: Record<string, number>;
  planted: Record<string, number>;
}

/** Check every crisis definition, then `count` seeded runs (all actors, every forced variant too). */
export function validateAll(count: number, actors: CrewId[]): Report {
  const report: Report = { runs: 0, problems: [], variants: {}, planted: {} };
  for (const def of Object.values(CRISES)) for (const p of [...checkDefinition(def as CrisisDef), ...checkSourceTable(def as CrisisDef)]) report.problems.push(p);
  report.problems.push(...checkThreats());
  const plantedSeen = new Set<string>();
  const tally = (run: CrisisRun, seed: number, override: CrisisOverride | null) => {
    report.runs++;
    report.variants[run.variant] = (report.variants[run.variant] ?? 0) + 1;
    report.planted[`${run.variant}:${run.planted}`] = (report.planted[`${run.variant}:${run.planted}`] ?? 0) + 1;
    plantedSeen.add(`${run.crisis}:${run.planted}`);
    for (const p of [...checkRun(run), ...checkSourceRun(seed, run), ...checkJournal(run)]) report.problems.push({ ...p, seed });
    if (JSON.stringify(run) !== JSON.stringify(seedCrisis(seed, run.human.actor, override)))
      report.problems.push({ rule: 'deterministic', detail: 'same seed, different run', seed });
  };
  // Every seed naturally, then with each variant forced, so rare combinations are covered too.
  for (let seed = 1; seed <= count; seed++) {
    const actor = actors[seed % actors.length];
    tally(seedCrisis(seed, actor), seed, null);
    for (const def of Object.values(CRISES))
      for (const v of def.variants) {
        const o: CrisisOverride = { crisis: def.id, variant: v.id };
        tally(seedCrisis(seed, actor, o), seed, o);
      }
  }
  // Every telltale type must actually turn up as a planted clue somewhere.
  for (const def of Object.values(CRISES))
    for (const e of telltales(def as CrisisDef))
      if (!plantedSeen.has(`${def.id}:${e}`)) report.problems.push({ rule: 'telltale-planted', detail: `${def.id}: telltale ${e} was never planted in ${count} seeds` });
  return report;
}
