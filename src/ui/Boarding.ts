import type { AudioEngine } from '../audio/AudioEngine';
import { CREW, SUSPECT_POOL, type CrewId } from '../data/crew';
import { composeEnding, HUMANS, SEATS, seatsUsed, volunteers, type Boarding as BoardingChoice, type Ending, type Fate } from '../data/endings';
import { PixelTextureGenerator as Pix } from '../graphics/PixelTextureGenerator';
import type { GameState } from '../state/GameState';
import { $, esc } from './dom';
import { portrait } from './portraits';

/**
 * The boarding call: six seats, seven people. Every human boards, boards in
 * restraints, or stays; Bram and the Bathys case each cost a seat; and you can
 * name the saboteur out loud. Volunteers say so. Then: launch.
 */
export class BoardingUI {
  private root = $('boarding');
  private choice!: BoardingChoice;
  private onDone: ((c: BoardingChoice | null) => void) | null = null;

  constructor(
    private state: GameState,
    private audio: AudioEngine,
  ) {
    this.root.addEventListener('mousedown', (e) => e.stopPropagation());
    this.root.addEventListener('click', (e) => this.click(e));
  }

  open(onDone: (c: BoardingChoice | null) => void): void {
    this.onDone = onDone;
    const crew = Object.fromEntries(HUMANS.map((id) => [id, this.taken(id) ? 'stay' : 'board'])) as Record<CrewId, Fate>;
    this.choice = { crew, vance: 'board', bram: this.state.has('bram_online'), specimen: false, accused: null };
    this.root.classList.remove('hidden');
    this.render();
  }

  /** Sealed in by WARDEN-09 after a failed spike (and WARDEN still running): can't reach the dock. */
  private taken(id: CrewId): boolean {
    return this.state.has(`warden_took:${id}`) && !this.state.has('warden_down');
  }

  get active(): boolean {
    return this.onDone !== null;
  }

  private close(c: BoardingChoice | null): void {
    this.root.classList.add('hidden');
    const cb = this.onDone;
    this.onDone = null;
    cb?.(c);
  }

  /** Esc backs out. */
  cancel(): void {
    if (this.onDone) this.close(null);
  }

  private click(e: Event): void {
    const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
    if (!el) return;
    const [act, who, val] = el.dataset.act!.split(':');
    const c = this.choice;
    if (act === 'fate') {
      if (this.taken(who as CrewId)) return this.audio.deny();
      c.crew[who as CrewId] = val as Fate;
    }
    else if (act === 'vance') c.vance = val as 'board' | 'stay';
    else if (act === 'bram') c.bram = val === '1';
    else if (act === 'spec') c.specimen = val === '1';
    else if (act === 'accuse') c.accused = c.accused === who ? null : (who as CrewId);
    else if (act === 'cancel') return this.close(null);
    else if (act === 'launch') {
      if (!this.valid()) return this.audio.deny();
      this.audio.uiConfirm();
      return this.close(c);
    }
    this.audio.uiMove();
    this.render();
  }

  private valid(): boolean {
    const used = seatsUsed(this.choice);
    const anyoneAboard = HUMANS.some((id) => this.choice.crew[id] !== 'stay') || this.choice.vance === 'board';
    return used <= SEATS && anyoneAboard;
  }

  private render(): void {
    const s = this.state;
    const c = this.choice;
    const used = seatsUsed(c);
    const vols = volunteers(s, c.specimen);
    const btn = (act: string, label: string, on: boolean, extra = '') => `<button class="bbtn ${on ? 'on' : ''} ${extra}" data-act="${act}">${label}</button>`;
    const row = (face: string, name: string, sub: string, buttons: string, note = '') =>
      `<div class="brow"><div class="bface" style="background-image:url(${face})"></div><div class="bname"><b>${esc(name)}</b><span>${esc(sub)}</span>${note}</div><div class="bbtns">${buttons}</div></div>`;
    const crewRows = HUMANS.map((id) => {
      const f = c.crew[id];
      const notes: string[] = [];
      if (vols[id]) notes.push(`<i class="vol">offers to stay — ${esc(vols[id]!)}</i>`);
      if (id === 'mercer' && !s.isSaboteur('mercer') && !c.specimen && f !== 'stay' && !vols[id]) notes.push('<i class="warnn">won\'t leave the specimen willingly</i>');
      if (c.accused === id) notes.push('<i class="acc">ACCUSED</i>');
      if (this.taken(id)) notes.push('<i class="warnn">sealed in by WARDEN-09 — cannot reach the dock</i>');
      return row(
        portrait(id),
        CREW[id].name,
        CREW[id].role,
        this.taken(id) ? '<span class="na">SEALED IN</span>' : btn(`fate:${id}:board`, 'BOARD', f === 'board') + btn(`fate:${id}:restrain`, 'RESTRAIN', f === 'restrain') + btn(`fate:${id}:stay`, 'STAY', f === 'stay', 'stay'),
        notes.join(''),
      );
    }).join('');
    this.root.innerHTML = `<div class="board-inner">
      <div class="board-head"><h2>PERSEPHONE · BOARDING</h2><span class="seats ${used > SEATS ? 'over' : ''}">SEATS ${used}/${SEATS}</span></div>
      <p class="board-sub">Seven people, six seats. Whoever stays on the dock stays with Erebus-9.</p>
      <div class="brows">
        ${row(portrait('vance'), 'Vance (you)', 'Salvage contractor', btn('vance:x:board', 'BOARD', c.vance === 'board') + btn('vance:x:stay', 'WORK THE RELEASE', c.vance === 'stay', 'stay'))}
        ${crewRows}
        ${row(portrait('bram'), 'UNIT-04 "Bram"', s.has('bram_online') ? 'Maintenance automaton · carries the corridor log' : 'Offline in the pump room', s.has('bram_online') ? btn('bram:x:1', 'BOARD', c.bram) + btn('bram:x:0', 'LEAVE', !c.bram, 'stay') : '<span class="na">—</span>')}
        ${row(Pix.icon('dossier'), 'Specimen B-1 (Bathys)', 'Mercer\'s sealed case. Takes a seat.', btn('spec:x:1', 'LOAD', c.specimen) + btn('spec:x:0', 'LEAVE', !c.specimen, 'stay'))}
      </div>
      <div class="accuse"><b>NAME THE SABOTEUR</b> ${SUSPECT_POOL.map((id) => btn(`accuse:${id}`, CREW[id].short.toUpperCase(), c.accused === id, 'acc')).join('')}<span class="hint">optional — say it out loud before the hatch closes</span></div>
      <div class="board-foot">${btn('cancel', 'NOT YET', false)}${btn('launch', 'SEAL THE HATCH', false, this.valid() ? 'go' : 'disabled')}</div>
    </div>`;
  }
}

/** Full-screen ending: beats revealed one at a time, then the epilogue. */
export class EndingUI {
  private root = $('ending');
  private ending: Ending | null = null;
  private shown = 0;
  private onRestart: (() => void) | null = null;

  constructor(private audio: AudioEngine) {
    this.root.addEventListener('mousedown', (e) => e.stopPropagation());
    this.root.addEventListener('click', (e) => {
      const el = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (el?.dataset.act === 'restart') return this.onRestart?.();
      this.advance();
    });
  }

  show(e: Ending, onRestart: () => void): void {
    this.ending = e;
    this.shown = 0;
    this.onRestart = onRestart;
    this.root.classList.remove('hidden');
    this.render();
  }

  advance(): void {
    if (!this.ending) return;
    if (this.shown <= this.ending.lines.length) {
      this.shown++;
      this.audio.beep(520 + this.shown * 30, 0.05, 0.04, 'triangle');
      this.render();
    }
  }

  private render(): void {
    const e = this.ending!;
    const beats = e.lines.slice(0, this.shown).map((l) => `<p class="beat">${esc(l)}</p>`).join('');
    const done = this.shown > e.lines.length;
    this.root.innerHTML = `<div class="ending-inner">
      <div class="eyebrow">EREBUS-9 · INCIDENT CLOSED</div>
      <h1>${esc(e.title)}</h1>
      <div class="crisis-head ${e.crisis.status}">${esc(e.crisis.text)}</div>
      <div class="beats">${beats}</div>
      ${
        done
          ? `<div class="epilogue">${e.epilogue.map((x) => `<div class="ep"><div class="bface" style="background-image:url(${portrait(x.id)})"></div><div><b>${esc(CREW[x.id].short)}</b> ${esc(x.text)}</div></div>`).join('')}</div>
             <p class="arch">They will remember you as <b>${esc(e.archetype)}</b>.</p><p class="stats">${esc(e.stats)}</p>
             <button class="btn primary big" data-act="restart">NEW DIVE</button>`
          : '<div class="skip">click / space</div>'
      }
    </div>`;
  }
}

export { composeEnding };
