import type { ChunkId } from '../data/maps';
import { $ } from './dom';

/**
 * Developer mode (`?dev`, or any `?debug` URL): a panel on [`] with shortcuts
 * for testing a playthrough quickly, and a checklist of what to confirm.
 *
 * Shortcuts never touch the save format: story jumps add the same run flags
 * a real playthrough sets, then rebuild the world from them (like a load),
 * so a jumped run saves and reloads like any other.
 *
 * The checklist lives in localStorage (not the save), so it survives new
 * runs; "Copy report" puts the ticks and notes on the clipboard.
 */

/** What the panel needs from the game (kept narrow so the panel stays a UI). */
export interface DevHost {
  readonly variant: string;
  readonly stage: number;
  readonly here: ChunkId | null;
  jump(flags: string[], stage: number, at?: { chunk: ChunkId; c: number; r: number }): void;
  teleport(chunk: ChunkId): void;
  give(what: DevItem): void;
  setStage(n: number, withEvent: boolean): void;
  forceStandoff(): string;
  spawn(kind: 'vitrel' | 'thermopod'): void;
  crackVisor(): void;
  save(): void;
  toast(text: string): void;
}

export type DevItem = 'welder' | 'suit' | 'tether' | 'harpoon' | 'tracker' | 'pingers' | 'medpacks' | 'heal';

export interface DevToggles {
  god: boolean;
  fast: boolean;
}

interface Milestone {
  id: string;
  label: string;
  flags: string[];
  stage: number;
  at?: { chunk: ChunkId; c: number; r: number };
}

/** Cumulative story checkpoints, each a superset of the last. */
function milestones(variant: string): Milestone[] {
  const m0 = ['prologue_done', 'pro_scanner', 'met_thorne'];
  const m1 = [...m0, 'console_checked', 'saw_cut_conduit', 'knows_conduit_fault', 'closet_seen', 'closet_code_known', 'closet_open', 'met_toby', 'has_welder'];
  const m2 = [...m1, 'conduit_welded', 'east_entered', 'leak_sealed', 'arcs_disabled', 'relay_solved', 'core_online', 'sato_freed', 'met_sato', 'code_beta', 'm2_reported'];
  const m3 = [...m2, 'rostova_released', 'west_entered', 'decon_done', 'met_rostova', 'biolab_entered', 'met_mercer', 'dive_open', 'has_suit', 'z_open'];
  const m4 = [...m3, 'trench_entered', 'i_open', 'dock_entered', 'has_tether', 'dock_lever', 'bram_online', 'dock_drained', 'north_equalised'];
  const m5 = [...m4, 'north_entered', 'north_power', 'n3_released', 'met_sparks', 'has_tracker', 'spike_known'];
  const parts = ['cipher', 'coupler', 'cell'].flatMap((p) => [`part_raw:${p}`, `part_fab:${p}`]);
  const m6 = [...m5, ...parts, 'spike_parts_2', 'spike_parts_3', `diagnosis:${variant}`, 'spike_assembled', `spike_cipher:${variant}`];
  const atrium = { chunk: 'atrium' as ChunkId, c: 12, r: 8 };
  return [
    { id: 'm0', label: 'Atrium, scanner in hand', flags: m0, stage: 0, at: atrium },
    { id: 'm1', label: 'Welder from closet M-1', flags: m1, stage: 1, at: atrium },
    { id: 'm2', label: 'Core online, Sato free', flags: m2, stage: 2, at: atrium },
    { id: 'm3', label: 'West Wing done, suit on', flags: m3, stage: 2, at: { chunk: 'west', c: 4, r: 18 } },
    { id: 'm4', label: 'Dock drained (standoff can fire)', flags: m4, stage: 2, at: { chunk: 'south', c: 18, r: 7 } },
    { id: 'm5', label: 'North powered, tracker, spike plan', flags: m5, stage: 3, at: { chunk: 'north', c: 12, r: 21 } },
    { id: 'm6', label: 'Spike built (right cipher)', flags: m6, stage: 3, at: atrium },
    { id: 'm7', label: 'Finale: WARDEN peaks', flags: [...m6, 'warden_peak'], stage: 4, at: atrium },
  ];
}

interface CheckItem {
  id: string;
  text: string;
}

const CHECKLIST: { group: string; items: CheckItem[] }[] = [
  {
    group: 'Main route',
    items: [
      { id: 'prologue', text: 'Prologue plays through to the Atrium' },
      { id: 'welder', text: 'Closet M-1 opens (Toby or keypad); conduit E-2 welded' },
      { id: 'east', text: 'East Wing: arcs, relay bridge, core restart, Sato freed' },
      { id: 'west', text: 'West Wing: W-1 intercom, decon, Rostova, Mercer, the suit' },
      { id: 'dock', text: 'Trench crossing on O₂; tether, drain lever, Bram, dock drained' },
      { id: 'north', text: 'North Wing: power, N-3, Sparks, pressure balanced' },
      { id: 'spike', text: 'Spike: three parts fabricated, diagnosis locked, assembled' },
      { id: 'finale', text: 'Finale: onto the bridge, spike seated, WARDEN down (or a fail)' },
      { id: 'ending', text: 'Boarding call and ending screen' },
      { id: 'save', text: 'Save and reload mid-run restores everything' },
    ],
  },
  {
    group: 'Creatures',
    items: [
      { id: 'vit_lamp', text: 'Vitrels swarm the lamp; lamp off and still loses them' },
      { id: 'vit_ping', text: 'A pinger pulls a vitrel school away' },
      { id: 'vit_burn', text: 'One welder discharge kills the vitrels in the burst' },
      { id: 'pod_scatter', text: 'Thermopods scatter from the beam (stilt patter sound)' },
      { id: 'pod_flip', text: 'A held beam flips one; welder kills it flipped, not upright' },
      { id: 'pod_bite', text: 'Thermopods bite only in the dark' },
      { id: 'stage_wake', text: 'More creatures appear as the hub stage rises, never in your room' },
    ],
  },
  {
    group: 'Gear',
    items: [
      { id: 'harpoon_take', text: 'Harpoon taken from the West Wing rack' },
      { id: 'harpoon_kill', text: 'Harpoon kills a vitrel and a flipped pod; glances off upright' },
      { id: 'harpoon_haul', text: 'Harpoon into a wall hauls you across' },
      { id: 'visor', text: 'Hard hit cracks the visor; second hit splinters; O₂ station patches' },
      { id: 'tracker', text: 'Tracker from the sonar console; blips for moving things' },
      { id: 'tracker_ghost', text: 'Tracker shows ghost blips in WARDEN interference' },
      { id: 'medpack', text: 'Med-pack made at the bench (after Rostova); [H] heals the suit' },
    ],
  },
  {
    group: 'Crew standoff',
    items: [
      { id: 'so_fire', text: 'After the dock drains, someone welds W-1 or S-1 shut' },
      { id: 'so_talk', text: 'Resolved by talking (trust 6+)' },
      { id: 'so_evidence', text: 'Resolved by showing a confirmed, true journal entry' },
      { id: 'so_around', text: 'Resolved by going round the trench and cutting the weld' },
      { id: 'so_stun', text: 'Welder stun drops them; a med-pack treats them' },
    ],
  },
  {
    group: 'WARDEN and polish',
    items: [
      { id: 'warden_lines', text: 'WARDEN speaks at its beats (cause or bystander lines)' },
      { id: 'relay_tell', text: 'Trench vitrels circle the hull relay when E3 is live' },
      { id: 'sounds', text: 'New sounds: harpoon, pods, visor, tracker ping, med-pack, weld' },
      { id: 'plates', text: 'Databank plates show for the vitrel and thermopod' },
    ],
  },
];

const CHECK_KEY = 'abyssal-checklist';
const TELEPORTS: { chunk: ChunkId; label: string }[] = [
  { chunk: 'atrium', label: 'Atrium' },
  { chunk: 'east', label: 'East' },
  { chunk: 'west', label: 'West' },
  { chunk: 'trench', label: 'Trench' },
  { chunk: 'south', label: 'Dock' },
  { chunk: 'north', label: 'North' },
];

export class DevPanel {
  readonly toggles: DevToggles = { god: false, fast: false };
  private root: HTMLDivElement;
  private chip: HTMLDivElement;
  private tab: 'tools' | 'check' = 'tools';
  private checks: { done: Record<string, boolean>; notes: string };

  constructor(private host: DevHost) {
    this.checks = this.load();
    const parent = $('dossier').parentElement ?? document.body;
    this.root = document.createElement('div');
    this.root.id = 'dev';
    this.root.className = 'hidden';
    this.root.addEventListener('mousedown', (e) => e.stopPropagation());
    this.root.addEventListener('click', (e) => this.onClick(e));
    this.root.addEventListener('change', (e) => this.onChange(e));
    this.root.addEventListener('input', (e) => this.onInput(e));
    // Typing notes must not drive the game; [`] and Esc still close the panel from anywhere else.
    this.root.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement).tagName === 'TEXTAREA' && e.code !== 'Escape') e.stopPropagation();
    });
    parent.appendChild(this.root);
    this.chip = document.createElement('div');
    this.chip.id = 'dev-chip';
    parent.appendChild(this.chip);
    this.renderChip();
  }

  get open(): boolean {
    return !this.root.classList.contains('hidden');
  }

  show(on: boolean, tab?: 'tools' | 'check'): void {
    if (tab) this.tab = tab;
    this.root.classList.toggle('hidden', !on);
    if (on) this.render();
  }

  // ---------------------------------------------------------------------------

  private load(): { done: Record<string, boolean>; notes: string } {
    try {
      const raw = localStorage.getItem(CHECK_KEY);
      if (raw) return JSON.parse(raw);
    } catch {
      /* fresh list */
    }
    return { done: {}, notes: '' };
  }

  private persist(): void {
    try {
      localStorage.setItem(CHECK_KEY, JSON.stringify(this.checks));
    } catch {
      /* storage full or blocked: ticks just won't persist */
    }
  }

  private renderChip(): void {
    const on = [this.toggles.god ? 'GOD' : '', this.toggles.fast ? 'FAST' : ''].filter(Boolean);
    const total = CHECKLIST.reduce((n, g) => n + g.items.length, 0);
    const done = CHECKLIST.reduce((n, g) => n + g.items.filter((i) => this.checks.done[i.id]).length, 0);
    this.chip.textContent = `DEV [\`] ${on.join(' ')}${on.length ? ' · ' : ''}✓ ${done}/${total}`;
  }

  private render(): void {
    const tabs = `<div class="dev-tabs"><button data-tab="tools" class="${this.tab === 'tools' ? 'on' : ''}">TOOLS</button><button data-tab="check" class="${this.tab === 'check' ? 'on' : ''}">CHECKLIST</button><span class="dev-hint">[\`] or Esc closes · game is paused</span></div>`;
    this.root.innerHTML = `<div class="dev-inner">${tabs}${this.tab === 'tools' ? this.tools() : this.checklist()}</div>`;
  }

  private tools(): string {
    const h = this.host;
    const ms = milestones(h.variant)
      .map((m, i) => `<button data-jump="${m.id}"><b>M${i}</b> ${m.label}</button>`)
      .join('');
    const tp = TELEPORTS.map((t) => `<button data-tp="${t.chunk}" class="${h.here === t.chunk ? 'on' : ''}">${t.label}</button>`).join('');
    const items: [DevItem, string][] = [
      ['welder', 'Welder'],
      ['suit', 'Suit'],
      ['tether', 'Mag-Tether'],
      ['harpoon', 'Harpoon'],
      ['tracker', 'Tracker'],
      ['pingers', 'Pingers ×2'],
      ['medpacks', 'Med-packs ×2'],
      ['heal', 'Full suit + O₂'],
    ];
    const give = items.map(([id, label]) => `<button data-give="${id}">${label}</button>`).join('');
    const tog = (k: keyof DevToggles, label: string) => `<label class="dev-tog"><input type="checkbox" data-toggle="${k}" ${this.toggles[k] ? 'checked' : ''}/> ${label}</label>`;
    return `
      <section><h3>TOGGLES</h3>${tog('god', 'God mode (no damage, no O₂ loss)')}${tog('fast', 'Fast move (×1.8)')}</section>
      <section><h3>JUMP TO MILESTONE <span class="dev-sub">adds that point's story flags; reload the page to undo</span></h3><div class="dev-grid">${ms}</div></section>
      <section><h3>TELEPORT</h3><div class="dev-row">${tp}</div></section>
      <section><h3>GIVE</h3><div class="dev-row">${give}</div></section>
      <section><h3>HUB STAGE <span class="dev-sub">now ${h.stage}</span></h3><div class="dev-row">
        ${[0, 1, 2, 3, 4].map((n) => `<button data-stage="${n}" class="${h.stage === n ? 'on' : ''}">${n}</button>`).join('')}
        <button data-stageup="1">Raise (with event)</button></div></section>
      <section><h3>M6 TRIGGERS</h3><div class="dev-row">
        <button data-act="standoff">Start standoff now</button>
        <button data-act="vitrel">Vitrels here</button>
        <button data-act="thermopod">Thermopods here</button>
        <button data-act="crack">Crack visor</button>
        <button data-act="save">Save now</button></div></section>`;
  }

  private checklist(): string {
    const groups = CHECKLIST.map(
      (g) =>
        `<section><h3>${g.group.toUpperCase()} <span class="dev-sub">${g.items.filter((i) => this.checks.done[i.id]).length}/${g.items.length}</span></h3>${g.items
          .map((i) => `<label class="dev-check${this.checks.done[i.id] ? ' done' : ''}"><input type="checkbox" data-check="${i.id}" ${this.checks.done[i.id] ? 'checked' : ''}/> ${i.text}</label>`)
          .join('')}</section>`,
    ).join('');
    return `<div class="dev-cols">${groups}</div>
      <section><h3>NOTES <span class="dev-sub">bugs, odd moments, what felt off</span></h3><textarea data-notes rows="5">${this.escape(this.checks.notes)}</textarea></section>
      <div class="dev-row"><button data-act="copy">Copy report</button><button data-act="reset">Reset checklist</button><span class="dev-sub" id="dev-copied"></span></div>`;
  }

  private escape(s: string): string {
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  }

  /** Jump to milestone `m0`…`m7` (also `?dev&devjump=m4`). False if unknown. */
  jumpTo(id: string): boolean {
    const i = milestones(this.host.variant).findIndex((x) => x.id === id);
    if (i < 0) return false;
    const m = milestones(this.host.variant)[i];
    this.host.jump(m.flags, m.stage, m.at);
    this.host.toast(`DEV: jumped to M${i} · ${m.label}`);
    return true;
  }

  report(): string {
    const lines = [`ABYSSAL PROTOCOL playtest report (variant ${this.host.variant})`, ''];
    for (const g of CHECKLIST) {
      lines.push(`## ${g.group}`);
      for (const i of g.items) lines.push(`[${this.checks.done[i.id] ? 'x' : ' '}] ${i.text}`);
      lines.push('');
    }
    if (this.checks.notes.trim()) lines.push('## Notes', this.checks.notes.trim());
    return lines.join('\n');
  }

  // ---------------------------------------------------------------------------

  private onClick(e: Event): void {
    const el = (e.target as HTMLElement).closest('button');
    if (!el) return;
    const d = el.dataset;
    const h = this.host;
    if (d.tab) this.tab = d.tab as 'tools' | 'check';
    else if (d.jump) {
      this.jumpTo(d.jump);
    } else if (d.tp) h.teleport(d.tp as ChunkId);
    else if (d.give) h.give(d.give as DevItem);
    else if (d.stage) h.setStage(Number(d.stage), false);
    else if (d.stageup) h.setStage(h.stage + 1, true);
    else if (d.act === 'standoff') h.toast(`DEV: ${h.forceStandoff()}`);
    else if (d.act === 'vitrel' || d.act === 'thermopod') h.spawn(d.act);
    else if (d.act === 'crack') h.crackVisor();
    else if (d.act === 'save') h.save();
    else if (d.act === 'copy') return this.copy();
    else if (d.act === 'reset') {
      if (!confirm('Clear every tick and the notes?')) return;
      this.checks = { done: {}, notes: '' };
      this.persist();
    }
    this.renderChip();
    this.render();
  }

  private onChange(e: Event): void {
    const el = e.target as HTMLInputElement;
    if (el.dataset.toggle) this.toggles[el.dataset.toggle as keyof DevToggles] = el.checked;
    if (el.dataset.check) {
      this.checks.done[el.dataset.check] = el.checked;
      el.parentElement?.classList.toggle('done', el.checked);
      this.persist();
    }
    this.renderChip();
  }

  private onInput(e: Event): void {
    const el = e.target as HTMLTextAreaElement;
    if (el.dataset.notes === undefined) return;
    this.checks.notes = el.value;
    this.persist();
  }

  private copy(): void {
    const text = this.report();
    const done = () => {
      const s = document.getElementById('dev-copied');
      if (s) s.textContent = 'Copied. Paste it into the chat.';
    };
    navigator.clipboard?.writeText(text).then(done, () => window.prompt('Copy the report:', text));
  }
}

/** Where a teleport lands: the chunk's first checkpoint, or a known open cell. */
export const TELEPORT_FALLBACK: Record<ChunkId, [number, number]> = {
  atrium: [12, 8],
  east: [4, 8],
  west: [21, 13],
  trench: [12, 10],
  south: [18, 7],
  north: [12, 21],
  prologue: [2, 4],
};

