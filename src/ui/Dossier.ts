import { CREW, CREW_ORDER, type CrewId } from '../data/crew';
import { heardAlibi, nightOf } from '../data/interview';
import { PLACE_NAME, verdict } from '../data/night';
import type { GameState } from '../state/GameState';
import { TRAITS } from '../state/Chronicle';
import { $, esc } from './dom';
import { portrait } from './portraits';
import { CATEGORY_NAME, DATABANK, type DatabankCategory, type DatabankEntry } from '../data/databank';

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
  private page: 'field' | 'databank' = 'field';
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
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('.dtab')) b.addEventListener('click', () => this.setPage(b.dataset.page as 'field' | 'databank'));
  }

  setDatabank(src: DatabankSource): void {
    this.db = src;
  }

  get open(): boolean {
    return !this.root.classList.contains('hidden');
  }

  show(page?: 'field' | 'databank'): void {
    if (page) this.page = page;
    this.render();
    this.setPage(this.page);
    this.root.classList.remove('hidden');
  }

  /** Switch between the field dossier and the research Databank (1 / 2 or the tabs). */
  setPage(page: 'field' | 'databank'): void {
    this.page = page;
    this.field.classList.toggle('hidden', page !== 'field');
    this.databankEl.classList.toggle('hidden', page !== 'databank');
    for (const b of this.root.querySelectorAll<HTMLButtonElement>('.dtab')) b.classList.toggle('on', b.dataset.page === page);
    if (page === 'databank') this.renderDatabank();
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
            if (db.has(e.id))
              return `<div class="db-entry${db.fresh(e.id) ? ' new' : ''}"><b>${esc(e.title)}</b>${db.fresh(e.id) ? ' <span class="db-new">NEW</span>' : ''}<p>${esc(e.text)}</p>${e.note ? `<p class="db-note">▸ ${esc(e.note)}</p>` : ''}</div>`;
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
