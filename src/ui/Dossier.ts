import { CREW, CREW_ORDER, type CrewId } from '../data/crew';
import { heardAlibi, nightOf } from '../data/interview';
import { PLACE_NAME, verdict } from '../data/night';
import type { GameState } from '../state/GameState';
import { TRAITS } from '../state/Chronicle';
import { $, esc } from './dom';
import { portrait } from './portraits';
import { CATEGORY_NAME, DATABANK, type DatabankCategory, type DatabankEntry } from '../data/databank';
import { databankArt } from './databankArt';
import { EVIDENCE } from '../crisis/evidence';
import { MARKS, MARK_LABEL, narrow, type Mark } from '../crisis/journal';
import { SOURCES } from '../crisis/sources';
import { SPIKE_PARTS } from '../crisis/spike';
import type { CrisisDef, EvidenceId } from '../crisis/types';
import { CRISES } from '../crisis/warden';

export type DossierPage = 'field' | 'evidence' | 'databank';

/** What the Databank page needs to know (implemented by the research system + persistent store). */
export interface DatabankSource {
  has(id: string): boolean;
  /** Completed during this run (gets a NEW tag). */
  fresh(id: string): boolean;
  fragments(entry: DatabankEntry): number;
}

const MAP = `            ┌──[ N ]──┐  SONAR & COMMS
            │         │
 BIO-LAB [W]┤ ATRIUM  ├════[ E ] GEOTHERMAL
            │   (you) │
            └──[ S ]──┘  SUB DOCK`;

/** Tab/M field dossier: crew cards, clue log, map (expanded in Milestone 4). */
export class Dossier {
  private root = $('dossier');
  private crew = $('dossier-crew');
  private notes = $('dossier-notes');
  private map = $('dossier-map');
  private debug = $('dossier-debug');
  private statements = $('dossier-statements');
  private field = $('dossier-field');
  private databankEl = $('dossier-databank');
  private evidenceEl = $('dossier-evidence');
  private page: DossierPage = 'field';
  /** Research Databank source (set once the research system exists). */
  private db: DatabankSource | null = null;
  /** Extra debug lines (evidence sources), supplied by the game. */
  debugExtra: () => string = () => '';

  constructor(
    private state: GameState,
    /** Where a crew member is right now (wing name), for met crew. */
    private whereIs: (id: CrewId) => string | null = () => null,
  ) {
    this.root.addEventListener('mousedown', (e) => e.stopPropagation());
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('.dtab')) b.addEventListener('click', () => this.setPage(b.dataset.page as DossierPage));
    this.evidenceEl.addEventListener('click', (e) => {
      const lock = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-lock]');
      if (lock) return this.toggleLock(lock.dataset.lock!);
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-ev][data-mark]');
      if (!b) return;
      this.toggleMark(b.dataset.ev as EvidenceId, b.dataset.mark as Exclude<Mark, 'none'>);
    });
  }

  /** The locked diagnosis (`diagnosis:<variant>`), or null. */
  lockedVariant(): string | null {
    for (const f of this.state.flags) if (f.startsWith('diagnosis:')) return f.slice('diagnosis:'.length);
    return null;
  }

  /** Called when the diagnosis lock changes (sound, chronicle, save). */
  onLock: (variant: string | null) => void = () => {};

  /** Lock (or unlock) a diagnosis. Frozen once the spike's cipher is burned. */
  private toggleLock(variant: string): void {
    if (this.state.has('spike_assembled')) return;
    const next = this.lockedVariant() === variant ? null : variant;
    for (const f of [...this.state.flags]) if (f.startsWith('diagnosis:')) this.state.clearFlag(f);
    if (next) this.state.setFlag(`diagnosis:${next}`);
    this.onLock(next);
    this.renderEvidence();
  }

  // ---------------------------------------------------------------------------
  // Evidence journal (docs/M5-WARDEN-09.md step 5)
  // ---------------------------------------------------------------------------

  private get crisisDef(): CrisisDef {
    return CRISES[this.state.crisis.crisis] as CrisisDef;
  }

  /** The player's mark on an evidence type (stored as run flags `mark:E3:confirmed`). */
  markOf(e: EvidenceId): Mark {
    return MARKS.find((m) => this.state.has(`mark:${e}:${m}`)) ?? 'none';
  }

  /** Called when a mark changes (sound, chronicle). */
  onMark: (e: EvidenceId, mark: Mark) => void = () => {};

  private toggleMark(e: EvidenceId, mark: Exclude<Mark, 'none'>): void {
    const next: Mark = this.markOf(e) === mark ? 'none' : mark;
    for (const m of MARKS) this.state.clearFlag(`mark:${e}:${m}`);
    if (next !== 'none') this.state.setFlag(`mark:${e}:${next}`);
    this.onMark(e, next);
    this.renderEvidence();
  }

  /** What the scanner has turned up for one evidence type so far. */
  private findings(e: EvidenceId): { positive: number; clean: number; rows: string[] } {
    const s = this.state;
    let positive = 0;
    let clean = 0;
    const rows: string[] = [];
    for (const src of SOURCES.filter((x) => x.evidence === e)) {
      if (s.has(`evp:${src.id}`)) {
        positive++;
        rows.push(`<li class="ev-planted">⚠ ${esc(src.name)} — looks staged</li>`);
      } else if (s.has(`evd:${src.id}`)) {
        positive++;
        rows.push(`<li class="ev-pos">✓ ${esc(src.name)} — holds up</li>`);
      } else if (s.has(`evf:${src.id}`)) {
        positive++;
        rows.push(`<li class="ev-pos">+ ${esc(src.name)} — positive, not inspected</li>`);
      } else if (s.has(`evc:${src.id}`)) {
        clean++;
        rows.push(`<li class="ev-clean">− ${esc(src.name)} — clean</li>`);
      }
    }
    return { positive, clean, rows };
  }

  private renderEvidence(): void {
    const def = this.crisisDef;
    const marks = Object.fromEntries(def.evidence.map((e) => [e, this.markOf(e)])) as Partial<Record<EvidenceId, Mark>>;
    const modeTag = (e: EvidenceId) => (EVIDENCE[e].mode === 'BIO_VITALS' ? 'BIO' : EVIDENCE[e].mode === 'THERMAL_ENV' ? 'THM' : 'SIG');
    let anyFound = false;
    const rows = def.evidence
      .map((e) => {
        const f = this.findings(e);
        if (f.rows.length) anyFound = true;
        const m = marks[e] ?? 'none';
        const btns = MARKS.map((k) => `<button class="ev-btn ${k}${m === k ? ' on' : ''}" data-ev="${e}" data-mark="${k}">${MARK_LABEL[k]}</button>`).join('');
        const tally = f.rows.length ? `${f.positive} positive · ${f.clean} clean` : 'no readings yet';
        return `<div class="ev-row mark-${m}"><div class="ev-head"><span class="ev-id">${e}</span><b>${esc(EVIDENCE[e].name)}</b><span class="ev-mode">${modeTag(e)}</span><span class="ev-tally">${tally}</span></div><p class="ev-hint">${esc(EVIDENCE[e].hint)}</p>${
          f.rows.length ? `<ul class="ev-found">${f.rows.join('')}</ul>` : ''
        }<div class="ev-btns">${btns}</div></div>`;
      })
      .join('');

    const result = narrow(def, marks);
    const standing = result.filter((r) => r.standing !== 'eliminated');
    const anyMarked = def.evidence.some((e) => (marks[e] ?? 'none') !== 'none');
    const verdict = !anyMarked
      ? 'Mark what you find. Confirmed evidence a protocol doesn\'t produce rules it out; so does ruling out evidence it needs.'
      : standing.length === 0
        ? 'Nothing fits. Something you confirmed doesn\'t belong — check for a planted reading.'
        : standing.length === 1 && standing[0].standing === 'match'
          ? 'One protocol fits everything you\'ve confirmed.'
          : `${standing.length} protocol${standing.length === 1 ? '' : 's'} still possible.`;
    const variants = def.variants
      .map((v) => {
        const r = result.find((x) => x.id === v.id)!;
        const chips = v.evidence.map((e) => `<span class="ev-chip mark-${marks[e] ?? 'none'}">${e} ${esc(EVIDENCE[e].name)}</span>`).join('');
        const tag = r.standing === 'eliminated' ? `ELIMINATED · ${esc(r.why ?? '')}` : r.standing === 'match' ? 'MATCH' : 'POSSIBLE';
        const locked = this.lockedVariant() === v.id;
        const frozen = this.state.has('spike_assembled');
        const lockBtn = frozen
          ? locked
            ? '<span class="ev-lock on">BURNED INTO SPIKE</span>'
            : ''
          : `<button class="ev-lock${locked ? ' on' : ''}" data-lock="${v.id}">${locked ? 'LOCKED · CLICK TO UNLOCK' : 'LOCK DIAGNOSIS'}</button>`;
        return `<div class="ev-variant ${r.standing}${locked ? ' locked' : ''}"><div class="ev-head"><b>${esc(v.name)}</b><span class="ev-standing">${tag}</span></div><div class="ev-chips">${chips}</div>${lockBtn}</div>`;
      })
      .join('');

    $('ev-count').textContent = anyFound ? `${def.evidence.filter((e) => this.findings(e).positive > 0).length}` : '';
    this.evidenceEl.innerHTML = `<section><h3>EVIDENCE</h3>${rows}</section><section><h3>${esc(def.name)} · PROTOCOLS</h3>${variants}<p class="ev-verdict">${verdict}</p><p class="ev-legend">CONFIRMED: it's real · RULED OUT: it isn't happening · PLANTED?: someone faked it (ignored when narrowing)</p>${this.countermeasure()}</section>`;
  }

  /** The spike's parts and state, once Vance knows the plan. */
  private countermeasure(): string {
    const s = this.state;
    if (!s.has('spike_known')) return '';
    const state = (id: string) => (s.has(`part_fab:${id}`) ? ['FABRICATED', 'fab'] : s.has(`part_raw:${id}`) ? ['SALVAGED', 'raw'] : ['MISSING', 'missing']);
    const rows = SPIKE_PARTS.map((p) => {
      const [label, cls] = state(p.id);
      return `<li class="sp-${cls}"><b>${esc(p.name)}</b> <span>${label}</span><br/><i>${esc(p.source)}</i></li>`;
    }).join('');
    const lock = this.lockedVariant();
    const name = (id: string) => this.crisisDef.variants.find((v) => v.id === id)?.name ?? id;
    const status = s.has('spike_assembled') ? `Spike assembled. Cipher: ${esc(name(lock ?? ''))}.` : lock ? `Diagnosis locked: ${esc(name(lock))}. Assemble at the M-1 bench.` : 'Lock a diagnosis above before you assemble.';
    return `<h3 class="map-h">COUNTERMEASURE · DECRYPTION SPIKE</h3><ul class="sp-parts">${rows}</ul><p class="ev-verdict">${status}</p>`;
  }

  setDatabank(src: DatabankSource): void {
    this.db = src;
  }

  get open(): boolean {
    return !this.root.classList.contains('hidden');
  }

  show(page?: DossierPage): void {
    if (page) this.page = page;
    this.render();
    this.renderEvidence();
    this.setPage(this.page);
    this.root.classList.remove('hidden');
  }

  /** Switch between the field dossier, the evidence journal and the research Databank (1 / 2 / 3 or the tabs). */
  setPage(page: DossierPage): void {
    this.page = page;
    this.field.classList.toggle('hidden', page !== 'field');
    this.databankEl.classList.toggle('hidden', page !== 'databank');
    this.evidenceEl.classList.toggle('hidden', page !== 'evidence');
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('.dtab')) b.classList.toggle('on', b.dataset.page === page);
    if (page === 'databank') this.renderDatabank();
    if (page === 'evidence') this.renderEvidence();
  }

  private renderDatabank(): void {
    const db = this.db;
    if (!db) return;
    const total = DATABANK.length;
    const known = DATABANK.filter((e) => db.has(e.id)).length;
    $('db-count').textContent = `${known}/${total}`;
    this.databankEl.innerHTML = (Object.keys(CATEGORY_NAME) as DatabankCategory[])
      .map((cat) => {
        const entries = DATABANK.filter((e) => e.category === cat);
        const rows = entries
          .map((e) => {
            if (db.has(e.id)) {
              const art = databankArt(e.id);
              return `<div class="db-entry${db.fresh(e.id) ? ' new' : ''}${art ? ' has-art' : ''}">${art ? `<img class="db-art" alt="" src="${art}" />` : ''}<b>${esc(e.title)}</b>${db.fresh(e.id) ? ' <span class="db-new">NEW</span>' : ''}<p>${esc(e.text)}</p>${e.note ? `<p class="db-note">▸ ${esc(e.note)}</p>` : ''}</div>`;
            }
            const samples = e.samples ?? 1;
            const n = samples > 1 ? db.fragments(e) : 0;
            return `<div class="db-entry unknown"><b>${samples > 1 && n > 0 ? `${esc(e.title)} · fragment ${n}/${samples}` : '◇ UNCATALOGUED'}</b></div>`;
          })
          .join('');
        const have = entries.filter((e) => db.has(e.id)).length;
        return `<section><h3>${CATEGORY_NAME[cat]} <span class="db-tally">${have}/${entries.length}</span></h3>${rows}</section>`;
      })
      .join('');
  }

  hide(): void {
    this.root.classList.add('hidden');
  }

  private rapport(t: number): [string, string] {
    if (t >= 10) return ['Warm', 'warm'];
    if (t >= 3) return ['Cordial', 'warm'];
    if (t <= -8) return ['Hostile', 'cold'];
    if (t <= -2) return ['Guarded', 'cold'];
    return ['Neutral', ''];
  }

  private render(): void {
    const s = this.state;
    this.crew.innerHTML = CREW_ORDER.map((id) => {
      const c = CREW[id];
      const known = s.knownCrew.has(id);
      const met = s.metCrew.has(id);
      if (!known) return `<div class="crew-card unknown"><div class="chip">?</div><div><b>UNKNOWN</b><br/>No manifest data.</div></div>`;
      const [label, cls] = this.rapport(s.chronicle.trustOf(id));
      return `<div class="crew-card"><div class="chip" style="background-image:url(${portrait(id)})"></div><div><b>${esc(c.name)}</b><br/>${esc(c.role)}${
        c.holdsCode ? ` · <i>holds code ${c.holdsCode}</i>` : ''
      }<br/>${met ? `Rapport: <span class="rapport ${cls}">${label}</span>` : `<i>Not yet met — ${esc(c.manifestStatus.toLowerCase())}</i>`}${
        met && this.whereIs(id) ? `<br/><span class="where">Last seen: ${esc(this.whereIs(id)!)}</span>` : ''
      }</div></div>`;
    }).join('');

    // Alibis heard so far, each checked against the others.
    const n = nightOf(s);
    const heard = (id: CrewId) => s.has(heardAlibi(id));
    const rows = CREW_ORDER.filter(heard).map((id) => {
      const c = n.claims[id];
      const v = verdict(n, id, heard);
      return `<div class="stmt"><div class="chip" style="background-image:url(${portrait(id)})"></div><div><b>${esc(CREW[id].short)}</b>: ${esc(PLACE_NAME[c.place])}${
        c.with ? `, with ${esc(CREW[c.with].short)}` : ', alone'
      }<br/><span class="why">${esc(v.why)}</span></div><span class="tag ${v.verdict}">${v.verdict.toUpperCase()}</span></div>`;
    });
    this.statements.innerHTML = rows.length ? rows.join('') : '<div class="stmt empty">Ask the crew where they were when the blast hit. Alibis that back each other up — or don\'t — show here.</div>';

    this.notes.innerHTML = s.notes.length
      ? [...s.notes]
          .reverse()
          .map((n) => `<div class="note"><b>${esc(n.title)}</b>${esc(n.text)}</div>`)
          .join('')
      : '<div class="empty">Nothing logged yet. Talk to the crew, read terminals, scan things.</div>';

    this.map.textContent = MAP;

    this.debug.classList.toggle('hidden', !s.debug);
    if (s.debug) {
      const ch = s.chronicle;
      this.debug.textContent =
        `DEBUG (?debug)\nseed: ${s.run.seed}   saboteur: ${s.run.saboteur}   stage: ${s.stage}\n` +
        `archetype: ${ch.archetype()}\n` +
        `traits: ${TRAITS.map((t) => `${t}=${ch.traits[t]}`).join('  ')}\n` +
        `trust: ${JSON.stringify(ch.trust)}\n` +
        `night: coached=${n.coached} tobyWith=${n.tobyWith} framed=${n.framed} glimpser=${n.glimpser}\n` +
        `crisis: ${s.crisis.crisis}/${s.crisis.variant}   planted: ${s.crisis.planted}   motive: ${s.crisis.human.motive}   planter: ${s.crisis.human.planter}\n` +
        `crew states: ${Object.entries(s.crisis.human.states).map(([k, v]) => `${k}=${v}`).join('  ')}   rejoin: thorne=${s.crisis.human.rejoin.thorne} toby=${s.crisis.human.rejoin.toby}\n` +
        `evidence: ${this.debugExtra()}\n` +
        `where: ${CREW_ORDER.map((id) => `${id}=${this.whereIs(id) ?? '?'}`).join('  ')}\n` +
        `flags: ${[...s.flags].join(', ')}\n` +
        `chronicle entries: ${ch.entries.length}`;
    }
  }
}
