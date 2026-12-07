/**
 * Cracked visor overlay (M6 §3.4): hairline cracks drawn over the view, kept
 * to the edges so the middle of the screen stays readable. Stage 1 is one
 * crack running in from the upper right; stage 2 adds an impact star low on
 * the left, more splinters and frosting at the rim. The narrower lamp cone
 * lives in `Flashlight.crack`; the state itself is the run flags
 * `visor_crack_1` / `visor_crack_2` (so it survives save/load).
 */

/** Jagged polylines in a 320×180 view box (the game's own aspect). */
const STAGE1 = [
  '320,22 296,30 284,27 270,41 262,40 251,55 243,57 236,72',
  '284,27 279,14 282,4',
  '262,40 268,52 266,63',
  '251,55 238,49 229,52',
];
const STAGE2 = [
  // impact star, low left
  '38,140 22,128 14,131 0,118',
  '38,140 30,158 33,168 27,180',
  '38,140 55,150 61,147 74,160 79,159',
  '38,140 47,124 45,113 56,100 55,92',
  '38,140 20,146 8,144',
  '38,140 60,136 72,139',
  // ring round the impact
  '30,132 36,130 44,133 47,140 44,147 37,150 31,146 29,139 30,132',
  // splinters off the first crack
  '236,72 226,84 228,92 219,104',
  '270,41 290,48 300,46 314,58',
  '243,57 252,70 249,78',
];

const svg = (lines: string[], cls: string) =>
  lines.map((p) => `<polyline class="${cls}" points="${p}" />`).join('');

export class Visor {
  private el: HTMLDivElement;
  private level = 0;
  private flashT = 0;

  constructor(after: HTMLElement) {
    this.el = document.createElement('div');
    this.el.id = 'visor';
    this.el.innerHTML =
      `<div class="visor-frost"></div>` +
      `<svg viewBox="0 0 320 180" preserveAspectRatio="none" shape-rendering="crispEdges">` +
      `<g class="v1">${svg(STAGE1, 'crack')}${svg(STAGE1, 'glint')}</g>` +
      `<g class="v2">${svg(STAGE2, 'crack')}${svg(STAGE2, 'glint')}</g>` +
      `</svg>`;
    after.insertAdjacentElement('afterend', this.el);
  }

  /** Crack stage 0–2 (from flags); a rise flashes the new cracks. */
  set(level: number, dt: number): void {
    if (level !== this.level) {
      if (level > this.level) this.flashT = 0.5;
      this.level = level;
      this.el.dataset.level = String(level);
    }
    if (this.flashT > 0) {
      this.flashT = Math.max(0, this.flashT - dt);
      this.el.style.setProperty('--visor-flash', (this.flashT * 2).toFixed(2));
    }
  }
}
