/**
 * Databank plates (docs/M6-BASELINE-THREATS.md step 11): small pixel
 * illustrations for the creature entries, drawn on a scanner-green field at
 * 96×56 and shown scaled up with crisp pixels. Pure canvas, no assets; each
 * plate is drawn once and cached as a data URL.
 */

type Rgb = string;

const W = 96;
const H = 56;

const FIELD = '#0b1614';
const GRID = '#12241f';
const SCAN = '#0e1c19';
const INK = '#5fae9c';

class Plate {
  readonly canvas = document.createElement('canvas');
  readonly ctx: CanvasRenderingContext2D;

  constructor() {
    this.canvas.width = W;
    this.canvas.height = H;
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.imageSmoothingEnabled = false;
  }

  px(x: number, y: number, c: Rgb): void {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    this.ctx.fillStyle = c;
    this.ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
  }

  rect(x: number, y: number, w: number, h: number, c: Rgb): void {
    this.ctx.fillStyle = c;
    this.ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  /** Filled pixel disc (no antialiasing). */
  disc(cx: number, cy: number, r: number, c: Rgb): void {
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r * 0.6) this.px(cx + x, cy + y, c);
  }

  ring(cx: number, cy: number, r: number, c: Rgb): void {
    for (let a = 0; a < Math.PI * 2; a += 0.5 / Math.max(1, r)) this.px(cx + Math.cos(a) * r, cy + Math.sin(a) * r, c);
  }

  line(x0: number, y0: number, x1: number, y1: number, c: Rgb): void {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= n; i++) this.px(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, c);
  }

  /** Scanner field: grid, scanlines, corner ticks and a scale bar. */
  field(label: string): void {
    this.rect(0, 0, W, H, FIELD);
    for (let x = 0; x < W; x += 8) this.rect(x, 0, 1, H, GRID);
    for (let y = 0; y < H; y += 8) this.rect(0, y, W, 1, GRID);
    for (let y = 1; y < H; y += 2) this.rect(0, y, W, 1, SCAN);
    for (const [x, y, dx, dy] of [
      [1, 1, 1, 1],
      [W - 2, 1, -1, 1],
      [1, H - 2, 1, -1],
      [W - 2, H - 2, -1, -1],
    ]) {
      this.line(x, y, x + dx * 4, y, INK);
      this.line(x, y, x, y + dy * 4, INK);
    }
    // Scale bar: 10 px = 5 cm.
    this.rect(W - 16, H - 5, 10, 1, INK);
    this.rect(W - 16, H - 6, 1, 3, INK);
    this.rect(W - 7, H - 6, 1, 3, INK);
    this.tag(label);
  }

  /** Tiny 3×5 caps for the plate tag. */
  private tag(text: string): void {
    const G: Record<string, number[]> = {
      A: [7, 5, 7, 5, 5], B: [6, 5, 6, 5, 6], C: [7, 4, 4, 4, 7], D: [6, 5, 5, 5, 6], E: [7, 4, 6, 4, 7], F: [7, 4, 6, 4, 4],
      G: [7, 4, 5, 5, 7], H: [5, 5, 7, 5, 5], I: [7, 2, 2, 2, 7], L: [4, 4, 4, 4, 7], M: [5, 7, 7, 5, 5], N: [6, 5, 5, 5, 5],
      O: [7, 5, 5, 5, 7], P: [7, 5, 7, 4, 4], R: [6, 5, 6, 5, 5], S: [7, 4, 7, 1, 7], T: [7, 2, 2, 2, 2], U: [5, 5, 5, 5, 7],
      V: [5, 5, 5, 5, 2], X: [5, 5, 2, 5, 5], Y: [5, 5, 2, 2, 2], '-': [0, 0, 7, 0, 0], '.': [0, 0, 0, 0, 2], ' ': [0, 0, 0, 0, 0],
      '0': [7, 5, 5, 5, 7], '1': [2, 6, 2, 2, 7], '2': [7, 1, 7, 4, 7], '3': [7, 1, 3, 1, 7], '4': [5, 5, 7, 1, 1], '5': [7, 4, 7, 1, 7], '6': [7, 4, 7, 5, 7], '7': [7, 1, 1, 1, 1], '8': [7, 5, 7, 5, 7], '9': [7, 5, 7, 1, 7],
    };
    let x = 4;
    for (const ch of text.toUpperCase()) {
      const g = G[ch] ?? G[' '];
      g.forEach((row, y) => {
        for (let b = 0; b < 3; b++) if (row & (4 >> b)) this.px(x + b, H - 8 + y, INK);
      });
      x += 4;
    }
  }

  url(): string {
    return this.canvas.toDataURL();
  }
}

/** Vitrel: three hooked glass lobes round a toothed mouth, a teal gut glowing through. */
function vitrel(): string {
  const p = new Plate();
  p.field('VITRELIS P.');
  const cx = 40;
  const cy = 26;
  const glass = '#7fc4bc';
  const glassHi = '#c9f2ec';
  const glassLo = '#3b6e69';
  // Spin trail: faint arcs behind the lobes.
  for (let k = 0; k < 3; k++) for (let a = 0; a < 1.1; a += 0.04) p.px(cx + Math.cos(k * 2.09 + a + 0.6) * 19, cy + Math.sin(k * 2.09 + a + 0.6) * 15, '#173330');
  // Three lobes: a tapering crescent curling into a hook.
  for (let k = 0; k < 3; k++) {
    const base = k * ((Math.PI * 2) / 3) - 0.4;
    for (let i = 0; i <= 26; i++) {
      const f = i / 26;
      const a = base + f * 1.5;
      const r = 6 + f * 11;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r * 0.8;
      const w = Math.max(0, Math.round(3.2 * (1 - f) + 0.6));
      p.disc(x, y, w, glassLo);
      if (w > 0) p.disc(x, y, w - 1, glass);
      p.px(x - 1, y - 1, glassHi);
    }
    // The hook: a short barb curling back.
    const tip = base + 1.5;
    const tx = cx + Math.cos(tip) * 17;
    const ty = cy + Math.sin(tip) * 17 * 0.8;
    p.line(tx, ty, tx + Math.cos(tip + 2.4) * 4, ty + Math.sin(tip + 2.4) * 4, glassHi);
  }
  // Mouth: a dark hole lined with teeth, the gut glowing behind it.
  p.disc(cx, cy, 6, '#0a1a18');
  p.disc(cx, cy, 4, '#1f6f63');
  p.disc(cx, cy, 2, '#5ff0d4');
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 6) {
    p.px(cx + Math.cos(a) * 6, cy + Math.sin(a) * 6, '#eef7f5');
    p.px(cx + Math.cos(a) * 5, cy + Math.sin(a) * 5, '#eef7f5');
  }
  // Annotation: a leader line to the mouth and a lamp glyph (what it hunts).
  p.line(cx + 7, cy - 3, 66, 12, INK);
  p.rect(66, 12, 6, 1, INK);
  p.disc(82, 30, 3, '#f2d48a');
  p.ring(82, 30, 6, '#6e6040');
  p.ring(82, 30, 9, '#3d3624');
  return p.url();
}

/** Thermopod: a hex dome on twelve stilts, ember pores glowing; inset of the flipped belly. */
function thermopod(): string {
  const p = new Plate();
  p.field('THERMOPODA E.');
  const cx = 34;
  const cy = 24;
  const shell = '#2a211c';
  const plate = '#4a3a2f';
  const plateHi = '#6b5545';
  const leg = '#5a4438';
  const ember = '#ff8a3d';
  // Stilts: twelve, splayed, with a knee.
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const rx = cx + Math.cos(a) * 12;
    const ry = cy + 4 + Math.sin(a) * 5;
    const kx = cx + Math.cos(a) * 19;
    const ky = cy + Math.sin(a) * 7 - 2;
    const fx = cx + Math.cos(a) * 22;
    const fy = cy + 14 + Math.sin(a) * 6;
    p.line(rx, ry, kx, ky, leg);
    p.line(kx, ky, fx, fy, leg);
  }
  // Hex dome, flattened for the view.
  const hex = (r: number, c: Rgb, dy = 0) => {
    for (let y = -r; y <= r; y++) {
      const half = Math.round(r * 1.25 - Math.abs(y) * 0.6);
      p.rect(cx - half, cy + dy + y * 0.6, half * 2 + 1, 1, c);
    }
  };
  hex(12, shell, 1);
  hex(11, plate);
  hex(7, plateHi, -2);
  // Plate seams.
  p.line(cx - 13, cy, cx + 13, cy, shell);
  p.line(cx - 5, cy - 7, cx - 8, cy + 6, shell);
  p.line(cx + 5, cy - 7, cx + 8, cy + 6, shell);
  // Ember pores round the rim.
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const x = cx + Math.cos(a) * 12;
    const y = cy + Math.sin(a) * 6 + 1;
    p.px(x, y, ember);
    p.px(x, y - 1, '#ffd2a0');
  }
  // Heat shimmer above it.
  for (let k = 0; k < 3; k++) for (let y = 0; y < 8; y++) p.px(cx - 6 + k * 6 + Math.round(Math.sin(y * 0.9 + k) * 1.2), cy - 12 - y, y % 2 ? '#3a2a20' : '#5a3c28');
  // Inset: the belly, flipped (pale lattice, one soft red core).
  const ix = 76;
  const iy = 24;
  p.rect(ix - 14, iy - 14, 28, 28, '#0e1a18');
  for (let i = 0; i < 28; i++) {
    p.px(ix - 14 + i, iy - 14, INK);
    p.px(ix - 14 + i, iy + 13, INK);
    p.px(ix - 14, iy - 14 + i, INK);
    p.px(ix + 13, iy - 14 + i, INK);
  }
  p.disc(ix, iy, 9, '#bfb3a6');
  p.disc(ix, iy, 8, '#e9ddd0');
  for (let a = 0; a < Math.PI; a += Math.PI / 3) p.line(ix - Math.cos(a) * 8, iy - Math.sin(a) * 8, ix + Math.cos(a) * 8, iy + Math.sin(a) * 8, '#9fd0ff');
  p.disc(ix, iy, 2, '#c84a3a');
  p.px(ix - 1, iy - 1, '#ff9a8a');
  p.line(cx + 14, cy, ix - 15, iy, '#2c4a44');
  return p.url();
}

const DRAW: Record<string, () => string> = { vitrel, thermopod };
const cache = new Map<string, string>();

/** The plate for a Databank entry, or null if it has none. */
export function databankArt(id: string): string | null {
  const draw = DRAW[id];
  if (!draw) return null;
  if (!cache.has(id)) cache.set(id, draw());
  return cache.get(id)!;
}
