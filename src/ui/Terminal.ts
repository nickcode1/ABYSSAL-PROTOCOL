import type { AudioEngine } from '../audio/AudioEngine';
import type { Input } from '../core/Input';
import { $, esc } from './dom';

export interface TermLine {
  text: string;
  cls?: 'warn' | 'bad' | 'dimln';
}
export interface TermItem {
  label: string;
  run: () => TermLine[];
}
export interface TermMenu {
  title: string;
  items: TermItem[];
  /** WARDEN-09's own consoles: red CRT, glitching title, its own login banner. */
  theme?: 'warden';
}

/** Retro CRT station terminal: a menu of commands that print typed-out reports. */
export class Terminal {
  private root = $('terminal');
  private body = $('term-body');
  private title = $('term-title');
  private menu: TermMenu | null = null;
  private sel = 0;
  private view: 'menu' | 'page' = 'menu';
  private lines: TermLine[] = [];
  private shownLines = 0;
  private lineTimer = 0;
  private onClose: (() => void) | null = null;
  /** A line stamped on every ordinary terminal while WARDEN-09 is watching (set by the game). */
  watermark: () => string | null = () => null;

  constructor(private audio: AudioEngine) {
    this.root.addEventListener('mousedown', (e) => e.stopPropagation());
  }

  get active(): boolean {
    return !!this.menu;
  }

  open(menu: TermMenu, onClose: () => void): void {
    this.menu = menu;
    this.onClose = onClose;
    this.sel = 0;
    this.title.textContent = menu.title;
    this.root.classList.toggle('warden', menu.theme === 'warden');
    this.root.classList.remove('hidden');
    this.audio.beep(520, 0.12, 0.08, 'square');
    this.showMenu();
  }

  private showMenu(): void {
    this.view = 'menu';
    const m = this.menu!;
    this.body.innerHTML =
      this.banner() +
      m.items.map((it, i) => `<div class="item ${i === this.sel ? 'sel' : ''}" data-i="${i}">[${i + 1}] ${esc(it.label)}</div>`).join('') +
      `<div class="item ${this.sel === m.items.length ? 'sel' : ''}" data-i="${m.items.length}">[X] LOG OFF</div>`;
    this.body.querySelectorAll<HTMLElement>('.item').forEach((el) => {
      el.addEventListener('click', () => this.activate(Number(el.dataset.i)));
      el.addEventListener('mouseenter', () => {
        this.sel = Number(el.dataset.i);
        this.refreshSel();
      });
    });
  }

  /** Login lines above the menu; WARDEN's consoles greet you differently, and it watches the rest. */
  private banner(): string {
    if (this.menu?.theme === 'warden') return `<div class="dimln">&gt; LOGIN: CONTRACTOR — NOT AUTHORISED\n&gt; MANUAL OVERRIDE PORT: OPEN\n</div>\n`;
    const wm = this.watermark();
    return `${wm ? `<div class="wm">▌${esc(wm)}</div>` : ''}<div class="dimln">&gt; LOGIN: GUEST/CONTRACTOR (CLEARANCE 1)\n&gt; AUX POWER ONLY — LIMITED FUNCTIONS\n</div>\n`;
  }

  private refreshSel(): void {
    this.body.querySelectorAll<HTMLElement>('.item').forEach((el) => el.classList.toggle('sel', Number(el.dataset.i) === this.sel));
  }

  private activate(i: number): void {
    const m = this.menu!;
    if (i >= m.items.length) return this.close();
    this.audio.uiConfirm();
    this.lines = [{ text: `> ${m.items[i].label}`, cls: 'dimln' }, { text: '' }, ...m.items[i].run(), { text: '' }, { text: '[ESC] BACK', cls: 'dimln' }];
    this.shownLines = 0;
    this.lineTimer = 0;
    this.view = 'page';
    this.body.innerHTML = '';
  }

  private appendLine(withSound: boolean): void {
    const l = this.lines[this.shownLines++];
    const div = document.createElement('div');
    if (l.cls) div.className = l.cls;
    div.textContent = l.text || ' ';
    this.body.appendChild(div);
    this.body.scrollTop = this.body.scrollHeight;
    if (withSound && l.text.trim()) this.audio.beep(1400 + Math.random() * 300, 0.015, 0.025, 'square');
  }

  private close(): void {
    this.root.classList.add('hidden');
    this.menu = null;
    this.audio.beep(300, 0.1, 0.06, 'square');
    const cb = this.onClose;
    this.onClose = null;
    cb?.();
  }

  update(dt: number, input: Input): void {
    if (!this.menu) return;
    if (this.view === 'page') {
      if (this.shownLines < this.lines.length) {
        if (input.wasPressed('Enter', 'Space', 'KeyE')) {
          while (this.shownLines < this.lines.length) this.appendLine(false);
        } else {
          this.lineTimer -= dt;
          if (this.lineTimer <= 0) {
            this.lineTimer = 0.045;
            this.appendLine(true);
          }
        }
      } else if (input.wasPressed('Escape', 'Backspace', 'Enter', 'KeyE')) {
        this.showMenu();
      }
      return;
    }
    const n = this.menu.items.length + 1;
    if (input.wasPressed('ArrowDown', 'KeyS')) {
      this.sel = (this.sel + 1) % n;
      this.refreshSel();
      this.audio.uiMove();
    }
    if (input.wasPressed('ArrowUp', 'KeyW')) {
      this.sel = (this.sel + n - 1) % n;
      this.refreshSel();
      this.audio.uiMove();
    }
    for (let i = 0; i < this.menu.items.length; i++) if (input.wasPressed(`Digit${i + 1}`)) return this.activate(i);
    if (input.wasPressed('Enter', 'KeyE')) this.activate(this.sel);
    else if (input.wasPressed('Escape', 'KeyX')) this.close();
  }
}
