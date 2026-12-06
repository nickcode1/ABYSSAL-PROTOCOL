import { RESOLUTION_LABEL, type Settings } from '../state/Settings';
import { $ } from './dom';

const INTRO = [
  'STATION EREBUS-9  ·  CALYPSO TRENCH  ·  −6,000 m',
  'An automated distress ping. No voice. No reply to hails.',
  'Your tether-skiff docks at the Upper Airlock.',
  'Then — somewhere below — a charge detonates.',
  'The umbilical snaps.\nYou are not leaving the way you came.',
];

/** Title screen, intro card sequence and pause menu. */
export class Menus {
  private title = $('title');
  private intro = $('intro');
  private introText = $('intro-text');
  private pause = $('pause');
  private app = $('app');
  private introIndex = -1;
  private introTimer = 0;
  private introDone: (() => void) | null = null;

  constructor(
    private settings: Settings,
    handlers: {
      onDive: () => void;
      onContinue: () => void;
      onResume: () => void;
      onResolution: () => void;
      onToggle: (key: 'dither' | 'scanlines' | 'shadows' | 'bloom' | 'showFps') => void;
      onVolume: (v: number) => void;
    },
    seed: number,
  ) {
    $('btn-dive').addEventListener('click', () => handlers.onDive());
    $('btn-continue').addEventListener('click', () => handlers.onContinue());
    $('btn-res-title').addEventListener('click', () => handlers.onResolution());
    $('btn-resume').addEventListener('click', () => handlers.onResume());
    $('btn-res').addEventListener('click', () => handlers.onResolution());
    $('btn-dither').addEventListener('click', () => handlers.onToggle('dither'));
    $('btn-scan').addEventListener('click', () => handlers.onToggle('scanlines'));
    $('btn-shadows').addEventListener('click', () => handlers.onToggle('shadows'));
    $('btn-fps').addEventListener('click', () => handlers.onToggle('showFps'));
    $('btn-bloom').addEventListener('click', () => handlers.onToggle('bloom'));
    const vol = $<HTMLInputElement>('vol');
    vol.value = String(settings.volume);
    vol.addEventListener('input', () => handlers.onVolume(Number(vol.value)));
    $('seed-label').textContent = `Run seed ${seed}`;
    for (const id of ['title', 'pause', 'intro']) $(id).addEventListener('mousedown', (e) => e.stopPropagation());
    this.intro.addEventListener('click', () => this.skipIntro());
    this.refresh();
    this.app.classList.add('menu-cursor');
  }

  refresh(): void {
    const s = this.settings;
    const onOff = (b: boolean) => (b ? 'ON' : 'OFF');
    $('btn-res').textContent = RESOLUTION_LABEL[s.resolution];
    $('btn-res-title').textContent = RESOLUTION_LABEL[s.resolution];
    $('btn-dither').textContent = onOff(s.dither);
    $('btn-scan').textContent = onOff(s.scanlines);
    $('btn-shadows').textContent = onOff(s.shadows);
    $('btn-fps').textContent = onOff(s.showFps);
    $('btn-bloom').textContent = onOff(s.bloom);
  }

  /** Show CONTINUE (and demote DIVE to "NEW DIVE") when a checkpoint save exists. */
  setContinue(available: boolean): void {
    $('btn-continue').classList.toggle('hidden', !available);
    const dive = $('btn-dive');
    dive.textContent = available ? 'NEW DIVE' : 'DIVE';
    dive.classList.toggle('primary', !available);
  }

  /** A save from an older version exists: say why CONTINUE is missing. */
  setLegacyNotice(on: boolean): void {
    if (on) $('seed-label').textContent += ' · A save from an older version was found and cannot be continued.';
  }

  hideTitle(): void {
    this.title.classList.add('hidden');
  }

  setMenuCursor(on: boolean): void {
    this.app.classList.toggle('menu-cursor', on);
  }

  showPause(on: boolean): void {
    this.pause.classList.toggle('hidden', !on);
    this.refresh();
  }

  playIntro(done: () => void): void {
    this.introDone = done;
    this.intro.classList.remove('hidden');
    this.introIndex = -1;
    this.introTimer = 0.3;
  }

  get introActive(): boolean {
    return this.introDone !== null;
  }

  skipIntro(): void {
    if (!this.introDone) return;
    this.intro.classList.add('hidden');
    const cb = this.introDone;
    this.introDone = null;
    cb();
  }

  update(dt: number, skipPressed: boolean): void {
    if (!this.introDone) return;
    if (skipPressed) return this.skipIntro();
    this.introTimer -= dt;
    if (this.introTimer > 0) return;
    this.introIndex++;
    if (this.introIndex >= INTRO.length) return this.skipIntro();
    const line = INTRO[this.introIndex];
    this.introText.innerHTML = `<div class="line">${line.replace(/\n/g, '<br/>')}</div>`;
    this.introTimer = this.introIndex === INTRO.length - 1 ? 3.6 : 2.6;
  }
}
