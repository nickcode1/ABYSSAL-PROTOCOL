import { CREW, CREW_ORDER } from '../data/crew';
import type { GameState } from '../state/GameState';
import { TRAITS } from '../state/Chronicle';
import { $, esc } from './dom';
import { portrait } from './portraits';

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

  constructor(private state: GameState) {
    this.root.addEventListener('mousedown', (e) => e.stopPropagation());
  }

  get open(): boolean {
    return !this.root.classList.contains('hidden');
  }

  show(): void {
    this.render();
    this.root.classList.remove('hidden');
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
      }<br/>${met ? `Rapport: <span class="rapport ${cls}">${label}</span>` : `<i>Not yet met — ${esc(c.manifestStatus.toLowerCase())}</i>`}</div></div>`;
    }).join('');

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
        `trust: ${JSON.stringify(ch.trust)}\nflags: ${[...s.flags].join(', ')}\n` +
        `chronicle entries: ${ch.entries.length}`;
    }
  }
}
