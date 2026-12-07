import * as THREE from 'three';
import { PixelTextureGenerator as Pix } from '../graphics/PixelTextureGenerator';
import { STAGES, type ToastKind } from '../state/GameState';
import { $ } from './dom';
import { portrait } from './portraits';

export interface ToolSlot {
  name: string;
  icon: 'scanner' | 'welder' | 'tether' | 'harpoon' | 'suit';
  owned: boolean;
  /** Always-on gear (shown, never equipped). */
  passive?: boolean;
}

const MAX_TOASTS = 2;
const OBJECTIVE_QUIET_AFTER = 7;

/**
 * Heads-up display, built to stay out of the way: elements appear when they
 * matter (bars when not full, tool wheel when switching, objective bright when
 * it changes) and recede otherwise. Also owns world-anchored labels.
 */
export class Hud {
  private root = $('hud');
  private objective = $('objective');
  private objectiveText = $('objective-text');
  private station = $('station');
  private stageBar = $('stage-bar');
  private stageLabel = $('stage-label');
  private dossierNew = $('dossier-new');
  private dossierChip = $('dossier-chip');
  private toolSlots = $('tool-slots');
  private lampSlot = $('lamp-slot');
  private vO2 = $('v-o2');
  private vSuit = $('v-suit');
  private o2Fill = $('o2-fill');
  private suitFill = $('suit-fill');
  private mapArea = $('map-area');
  private toasts = $('toasts');
  private hint = $('hint');
  private fps = $('fps');
  private hurt = $('hurt');
  private cursor = $('cursor');
  private labelsRoot = $('world-labels');
  private labels = new Map<string, { el: HTMLElement; html: string; used: boolean }>();
  private v = new THREE.Vector3();
  private vw = window.innerWidth;
  private vh = window.innerHeight;
  private objectiveAge = 0;
  private stageTimer = 0;
  private dossierTimer = 0;
  private lastVitals = '';

  constructor() {
    this.stageBar.innerHTML = STAGES.map(() => '<i></i>').join('');
    const root = document.documentElement.style;
    root.setProperty('--cursor', `url(${Pix.icon('cursor')})`);
    root.setProperty('--cursor-scan', `url(${Pix.icon('cursorScan')})`);
    ($('hud-portrait') as HTMLImageElement).src = portrait('vance');
    ($('icon-lamp') as HTMLImageElement).src = Pix.icon('lamp');
    ($('icon-dossier') as HTMLImageElement).src = Pix.icon('dossier');
  }

  /** Name of the wing under the minimap. */
  setArea(name: string): void {
    if (this.mapArea.textContent !== name) this.mapArea.textContent = name;
  }

  /** On-screen size of the game canvas (it can overhang the window by < 1 game pixel). */
  setViewport(w: number, h: number): void {
    this.vw = w;
    this.vh = h;
  }

  show(visible: boolean): void {
    this.root.classList.toggle('hidden', !visible);
  }

  /** Fade gameplay-only HUD bits while a dialogue/terminal/menu is open. */
  setModal(on: boolean): void {
    this.root.classList.toggle('modal', on);
  }

  /** Per-frame timers for elements that recede after a while. */
  tick(dt: number): void {
    this.objectiveAge += dt;
    this.objective.classList.toggle('quiet', this.objectiveAge > OBJECTIVE_QUIET_AFTER);
    this.stageTimer -= dt;
    this.station.classList.toggle('alert', this.stageTimer > 0);
    this.dossierTimer -= dt;
    this.dossierChip.classList.toggle('ping', this.dossierTimer > 0);
  }

  setObjective(text: string): void {
    this.objectiveText.textContent = text;
    this.objectiveAge = 0;
    this.objective.classList.remove('flash');
    void this.objective.offsetWidth;
    this.objective.classList.add('flash');
  }

  setStage(stage: number, announce = true): void {
    [...this.stageBar.children].forEach((el, i) => {
      el.classList.toggle('on', i <= stage);
      el.classList.toggle('hot', stage >= 2);
    });
    this.stageLabel.textContent = STAGES[stage];
    this.stageLabel.style.color = stage >= 2 ? 'var(--red)' : stage >= 1 ? 'var(--amber)' : '';
    if (announce && stage > 0) this.stageTimer = 6;
  }

  /** Small badge on the dossier chip instead of a popup for every new clue. */
  dossierPing(title: string): void {
    this.dossierNew.textContent = `+ ${title}`;
    this.dossierTimer = 4;
  }

  clearDossierPing(): void {
    this.dossierTimer = 0;
    this.dossierNew.textContent = '';
  }

  private pingerKey = '';
  private medpackKey = '';

  /** Pinger count chip (hidden until the fabricator can make them). */
  setPingers(n: number, known: boolean): void {
    const key = `${n}:${known}`;
    if (key === this.pingerKey) return;
    this.pingerKey = key;
    const el = $('pinger-slot');
    el.classList.toggle('hidden', !known);
    el.classList.toggle('empty', n === 0);
    $('pinger-n').textContent = String(n);
  }

  setMedpacks(n: number, known: boolean): void {
    const key = `${n}:${known}`;
    if (key === this.medpackKey) return;
    this.medpackKey = key;
    const el = $('medpack-slot');
    el.classList.toggle('hidden', !known);
    el.classList.toggle('empty', n === 0);
    $('medpack-n').textContent = String(n);
  }

  setVitals(o2: number, suit: number, lamp: boolean): void {
    // Suit integrity is always shown (it's your health); O₂ only appears when it's being drained.
    const key = `${Math.round(o2)}|${Math.round(suit)}|${lamp}`;
    if (key === this.lastVitals) return;
    this.lastVitals = key;
    // Both bars stay up (compact suit + pressure readout); O₂ pulses once it starts draining.
    this.vO2.classList.toggle('low', o2 < 35);
    this.vSuit.classList.toggle('low', suit < 30);
    this.o2Fill.style.width = `${o2}%`;
    this.suitFill.style.width = `${suit}%`;
    this.lampSlot.classList.toggle('off', !lamp);
  }

  /** Owned tools as small icon slots under the vitals; the active one is outlined, and pulses when switched. */
  setTools(slots: ToolSlot[], active: number, announce = false): void {
    this.toolSlots.innerHTML = slots
      .map((s, i) => ({ s, i }))
      .filter((x) => x.s.owned)
      .map(({ s, i }) => `<div class="slot-i hud-frame ${i === active ? 'active' : ''} ${i === active && announce ? 'pulse' : ''}" title="${s.name}"><img src="${Pix.icon(s.icon)}" alt="" /><span class="key">${s.passive ? '·' : i + 1}</span></div>`)
      .join('');
    // The scanner-mode chip only exists once the scanner does.
    this.scanModeEl.classList.toggle('hidden', !slots[0]?.owned);
  }

  private scanModeEl = $('scan-mode');

  /** Scanner mode chip (BIO / SIG / THM); `announce` pulses it and names the mode in a tip. */
  setScanMode(tag: string, name: string, announce = false): void {
    for (const t of ['BIO', 'SIG', 'THM']) this.scanModeEl.classList.toggle(`mode-${t}`, t === tag);
    this.scanModeEl.classList.remove('pulse');
    this.scanModeEl.querySelector('.tag')!.textContent = tag;
    this.scanModeEl.title = `Scanner mode: ${name} (Q)`;
    if (announce) {
      void this.scanModeEl.offsetWidth;
      this.scanModeEl.classList.add('pulse');
      this.toast(`SCANNER · ${name}`, 'info', 1600);
    }
  }

  private noisy = false;

  /** Interference at the diver: the scanner chip stutters once the field is strong enough to matter. */
  setInterference(level: number): void {
    const on = level > 0.25;
    if (on === this.noisy) return;
    this.noisy = on;
    this.scanModeEl.classList.toggle('noisy', on);
  }

  private promptEl = $('prompt');
  private promptHtml = '';

  /** Bottom-centre [E] interaction prompt; shown only while next to something usable. */
  setPrompt(html: string | null): void {
    const next = html ?? '';
    if (next === this.promptHtml) return;
    this.promptHtml = next;
    this.promptEl.innerHTML = next;
    this.promptEl.classList.toggle('gone', !html);
  }

  /** One short contextual tip at a time (or none). */
  setHint(html: string | null): void {
    if (html === null) {
      this.hint.classList.add('gone');
      return;
    }
    this.hint.classList.remove('gone');
    if (this.hint.innerHTML !== html) this.hint.innerHTML = html;
  }

  toast(text: string, kind: ToastKind = 'info', life?: number): void {
    // Long log lines stay up long enough to read.
    const ms = life ?? Math.max(3400, Math.min(9000, text.length * 55));
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = text;
    this.toasts.appendChild(el);
    while (this.toasts.children.length > MAX_TOASTS) this.toasts.firstElementChild!.remove();
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 350);
    }, ms);
  }

  private bannerTimer: ReturnType<typeof setTimeout> | null = null;

  /** Zelda-style "item get" card. */
  itemGet(icon: Parameters<typeof Pix.icon>[0], name: string, desc: string): void {
    ($('banner-icon') as HTMLImageElement).src = Pix.icon(icon);
    $('banner-name').textContent = name;
    $('banner-desc').textContent = desc;
    const b = $('banner');
    b.classList.remove('hidden');
    if (this.bannerTimer) clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => b.classList.add('hidden'), 3600);
  }

  /** Area name card shown once when entering a wing. */
  area(name: string): void {
    const el = $('area');
    el.textContent = name;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
  }

  saved(): void {
    const el = $('saving');
    el.classList.remove('hidden');
    setTimeout(() => el.classList.add('hidden'), 1600);
  }

  fade(on: boolean, text = ''): void {
    $('fade-text').textContent = text;
    $('fade').classList.toggle('on', on);
  }

  setFps(visible: boolean, fps: number): void {
    this.fps.classList.toggle('hidden', !visible);
    if (visible) this.fps.textContent = `${fps.toFixed(0)} FPS`;
  }

  setHurt(amount: number): void {
    this.hurt.style.opacity = String(Math.min(1, amount));
  }

  setCursor(x: number, y: number, scanning: boolean, visible = true): void {
    this.cursor.style.visibility = visible ? 'visible' : 'hidden';
    this.cursor.style.left = `${x}px`;
    this.cursor.style.top = `${y}px`;
    this.cursor.classList.toggle('scan', scanning);
  }

  // ---- world labels ------------------------------------------------------

  beginLabels(): void {
    for (const l of this.labels.values()) l.used = false;
  }

  label(id: string, world: THREE.Vector3, html: string, cls: string, camera: THREE.Camera): void {
    this.v.copy(world).project(camera);
    if (this.v.z > 1) return;
    const x = Math.round((this.v.x * 0.5 + 0.5) * this.vw);
    const y = Math.round((-this.v.y * 0.5 + 0.5) * this.vh);
    let l = this.labels.get(id);
    if (!l) {
      const el = document.createElement('div');
      this.labelsRoot.appendChild(el);
      l = { el, html: '', used: true };
      this.labels.set(id, l);
    }
    if (l.html !== html) {
      l.el.innerHTML = html;
      l.html = html;
    }
    l.el.className = `wl ${cls}`;
    l.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    l.used = true;
  }

  endLabels(): void {
    for (const [id, l] of this.labels) {
      if (!l.used) {
        l.el.remove();
        this.labels.delete(id);
      }
    }
  }
}
