import type { AudioEngine } from '../audio/AudioEngine';
import type { Input } from '../core/Input';
import { $ } from './dom';

export interface KeypadOptions {
  title: string;
  /** Per-digit wear (0..1) revealed by scanning; shown as residue glow on keys. */
  wear?: Record<string, number> | null;
  check: (code: string) => boolean;
  onClose: (opened: boolean) => void;
}

/** 4-digit keypad modal. Number keys / clicks enter digits; Enter submits. */
export class Keypad {
  private root = $('keypad');
  private display = $('keypad-display');
  private title = $('keypad-title');
  private keys = $('keypad-keys');
  private msg = $('keypad-msg');
  private entry = '';
  private opts: KeypadOptions | null = null;
  private closeAt = 0;
  private t = 0;

  constructor(private audio: AudioEngine) {
    this.root.addEventListener('mousedown', (e) => e.stopPropagation());
  }

  get active(): boolean {
    return !!this.opts;
  }

  open(opts: KeypadOptions): void {
    this.opts = opts;
    this.entry = '';
    this.closeAt = 0;
    this.title.textContent = opts.title;
    this.msg.textContent = opts.wear ? 'Residue fades with time: the faintest key was pressed first.' : 'ENTER 4-DIGIT MAINTENANCE CODE';
    const layout = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '<', '0', '#'];
    this.keys.innerHTML = layout
      .map((k) => {
        const wear = opts.wear?.[k] ?? 0;
        const style = wear ? ` style="--wear:${wear.toFixed(2)}"` : '';
        return `<button class="kp-key ${wear ? 'worn' : ''}" data-k="${k}"${style}>${k === '<' ? '◀' : k === '#' ? 'OK' : k}</button>`;
      })
      .join('');
    this.keys.querySelectorAll<HTMLButtonElement>('.kp-key').forEach((b) => b.addEventListener('click', () => this.press(b.dataset.k!)));
    this.render();
    this.root.classList.remove('hidden');
    this.audio.beep(660, 0.06, 0.06);
  }

  private render(): void {
    this.display.textContent = (this.entry + '____').slice(0, 4).split('').join(' ');
  }

  private press(k: string): void {
    if (!this.opts || this.closeAt) return;
    if (k === '<') this.entry = this.entry.slice(0, -1);
    else if (k === '#') return this.submit();
    else if (this.entry.length < 4) this.entry += k;
    this.audio.beep(900 + Number(k || 0) * 40, 0.04, 0.05, 'square');
    this.render();
    if (this.entry.length === 4) this.submit();
  }

  private submit(): void {
    if (!this.opts || this.entry.length < 4) return;
    if (this.opts.check(this.entry)) {
      this.display.classList.add('ok');
      this.msg.textContent = 'ACCESS GRANTED';
      this.audio.uiConfirm();
      this.closeAt = this.t + 0.7;
    } else {
      this.display.classList.add('bad');
      this.msg.textContent = 'INVALID CODE';
      this.audio.deny();
      setTimeout(() => {
        this.display.classList.remove('bad');
        this.entry = '';
        this.render();
      }, 450);
    }
  }

  private close(opened: boolean): void {
    this.root.classList.add('hidden');
    this.display.classList.remove('ok', 'bad');
    const cb = this.opts?.onClose;
    this.opts = null;
    cb?.(opened);
  }

  update(dt: number, input: Input): void {
    if (!this.opts) return;
    this.t += dt;
    if (this.closeAt) {
      if (this.t >= this.closeAt) this.close(true);
      return;
    }
    for (let d = 0; d <= 9; d++) if (input.wasPressed(`Digit${d}`, `Numpad${d}`)) this.press(String(d));
    if (input.wasPressed('Backspace')) this.press('<');
    if (input.wasPressed('Enter', 'NumpadEnter')) this.press('#');
    if (input.wasPressed('Escape')) this.close(false);
  }
}
