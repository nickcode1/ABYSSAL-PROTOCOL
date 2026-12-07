import * as THREE from 'three';

/**
 * Strict art-direction palette ("Abyssal Protocol" brief). Saturation stays low
 * everywhere so practical lights and hazard indicators carry the contrast.
 * Named anchors are the brief's exact hexes; the in-between ramp steps are
 * interpolated from them so textures can still shade. Keep additions here,
 * never inline hex in draws.
 */
export const BRIEF = {
  // Void & deep trench shadows
  pitch: '#070B0E',
  silt: '#0E171D',
  midFog: '#17262E',
  // Station architecture
  bulkhead: '#283333',
  deck: '#3A4443',
  steelHi: '#566360',
  rust: '#4E2A1E',
  rustHi: '#6E3B26',
  // Lighting & practical indicators
  fluoro: '#B8D4CE',
  tungsten: '#B87D3B',
  lampCore: '#DCE8E2',
  lampSpill: '#6E827E',
  hazard: '#9E2A22',
  phosphor: '#4E9A62',
  // Worn gear
  gear0: '#2E3532',
  gear1: '#474B44',
  gear2: '#6B6559',
  // HUD
  hudBorder: '#4A5755',
} as const;

export const PAL = {
  void: BRIEF.pitch,
  abyss: BRIEF.silt,
  deep: BRIEF.midFog,
  navy: '#1e2f36',
  ink: BRIEF.pitch,
  black: '#0c1012',
  steel0: BRIEF.silt,
  steel1: BRIEF.midFog,
  steel2: BRIEF.bulkhead,
  steel3: BRIEF.deck,
  steel4: BRIEF.steelHi,
  steel5: '#8e9c98',
  white: BRIEF.lampCore,
  teal0: '#10201f',
  teal1: '#2a4844',
  teal2: BRIEF.lampSpill,
  teal3: BRIEF.fluoro,
  amber0: '#3a2714',
  amber1: '#7d5530',
  amber2: BRIEF.tungsten,
  amber3: '#d2a66a',
  rust0: BRIEF.rust,
  rust1: BRIEF.rustHi,
  red0: '#4a1510',
  red: BRIEF.hazard,
  violet0: '#231c2c',
  violet: '#5e5070',
  green0: '#16301f',
  green: BRIEF.phosphor,
  // ---- corroded olive-slate station metal (darkest → lightest) ----
  // These are surface albedos: plates average out at Deck Plating (#3A4443)
  // and bulkheads at Olive-Slate (#283333) *before* the dim, sparse lighting,
  // so on screen they land in the brief's shadow range rather than going black.
  metal0: '#0b1013',
  metal1: '#1a2224',
  metal2: BRIEF.bulkhead,
  metal3: BRIEF.deck,
  metal4: '#4a5654',
  metal5: BRIEF.steelHi,
  metal6: '#6f7d79',
  rust2: '#7f4a30',
  rust3: '#93603e',
  brass0: '#1f1a12',
  brass1: '#3a3020',
  brass2: '#5c4c32',
  brass3: '#8a744c',
  crimson0: '#3a1310',
  crimson1: '#5e1d17',
  crimson2: '#7e251e',
  crimson3: BRIEF.hazard,
  crt0: '#050d08',
  crt1: '#0f2617',
  crt2: BRIEF.phosphor,
  crt3: '#8fc49c',
  sand0: BRIEF.silt,
  sand1: BRIEF.midFog,
  sand2: BRIEF.bulkhead,
} as const;

export type Rgb = string;

/** Minimal pixel canvas: integer-only drawing helpers on a tiny offscreen canvas. */
export class PixelCanvas {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;

  constructor(
    readonly w: number,
    readonly h: number = w,
  ) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = w;
    this.canvas.height = h;
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.imageSmoothingEnabled = false;
  }

  fill(c: Rgb): this {
    return this.rect(0, 0, this.w, this.h, c);
  }

  px(x: number, y: number, c: Rgb): this {
    this.ctx.fillStyle = c;
    this.ctx.fillRect(x | 0, y | 0, 1, 1);
    return this;
  }

  rect(x: number, y: number, w: number, h: number, c: Rgb): this {
    this.ctx.fillStyle = c;
    this.ctx.fillRect(x | 0, y | 0, w | 0, h | 0);
    return this;
  }

  /** 1px outline box. */
  box(x: number, y: number, w: number, h: number, c: Rgb): this {
    this.rect(x, y, w, 1, c).rect(x, y + h - 1, w, 1, c);
    return this.rect(x, y, 1, h, c).rect(x + w - 1, y, 1, h, c);
  }

  /** Raised bevel: light top/left, dark bottom/right. */
  bevel(x: number, y: number, w: number, h: number, light: Rgb, dark: Rgb): this {
    this.rect(x, y, w, 1, light).rect(x, y, 1, h, light);
    return this.rect(x, y + h - 1, w, 1, dark).rect(x + w - 1, y, 1, h, dark);
  }

  /** Sprinkle single pixels of a colour (scuffs, rust, grime). */
  speckle(c: Rgb, count: number, rng = Math.random, x = 0, y = 0, w = this.w, h = this.h): this {
    for (let i = 0; i < count; i++) this.px(x + Math.floor(rng() * w), y + Math.floor(rng() * h), c);
    return this;
  }

  /** Ordered-dither a rectangle between transparent and a colour (pixel "glass"/haze). */
  dither(x: number, y: number, w: number, h: number, c: Rgb, density: number): this {
    const m = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (m[((y + j) % 4) * 4 + ((x + i) % 4)] / 16 < density) this.px(x + i, y + j, c);
    return this;
  }

  /**
   * Text that stays crisp: canvas text is anti-aliased, so draw it, then snap
   * every pixel to fully on/off in a single colour.
   */
  text(str: string, x: number, y: number, c: Rgb, size: number, align: CanvasTextAlign = 'left', bold = true): this {
    const tmp = new PixelCanvas(this.w, this.h);
    tmp.ctx.font = `${bold ? 'bold ' : ''}${size}px "Silkscreen", ui-monospace, monospace`;
    tmp.ctx.textAlign = align;
    tmp.ctx.textBaseline = 'alphabetic';
    tmp.ctx.fillStyle = '#fff';
    tmp.ctx.fillText(str, x, y);
    const data = tmp.ctx.getImageData(0, 0, this.w, this.h).data;
    this.ctx.fillStyle = c;
    for (let j = 0; j < this.h; j++) for (let i = 0; i < this.w; i++) if (data[(j * this.w + i) * 4 + 3] > 120) this.ctx.fillRect(i, j, 1, 1);
    return this;
  }

  /**
   * Per-pixel painter (fast path through ImageData). `fn` returns a palette
   * colour, or null to leave the pixel untouched.
   */
  paint(fn: (x: number, y: number) => Rgb | null, x0 = 0, y0 = 0, w = this.w, h = this.h): this {
    const img = this.ctx.getImageData(x0, y0, w, h);
    const d = img.data;
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const c = fn(x0 + i, y0 + j);
        if (c === null) continue;
        const [r, g, b, a] = rgba(c);
        const k = (j * w + i) * 4;
        d[k] = r;
        d[k + 1] = g;
        d[k + 2] = b;
        d[k + 3] = a;
      }
    this.ctx.putImageData(img, x0, y0);
    return this;
  }

  /** Rivet: bright head with a dark drop shadow, like hand-placed pixel art. */
  rivet(x: number, y: number, hi: Rgb = PAL.metal6, lo: Rgb = PAL.metal0): this {
    return this.px(x, y, hi).px(x + 1, y + 1, lo);
  }

  /** 1px line (Bresenham), for scratches, cables, needles. */
  line(x0: number, y0: number, x1: number, y1: number, c: Rgb): this {
    let x = Math.round(x0);
    let y = Math.round(y0);
    const ex = Math.round(x1);
    const ey = Math.round(y1);
    const dx = Math.abs(ex - x);
    const dy = -Math.abs(ey - y);
    const sx = x < ex ? 1 : -1;
    const sy = y < ey ? 1 : -1;
    let err = dx + dy;
    for (let guard = 0; guard < 512; guard++) {
      this.px(x, y, c);
      if (x === ex && y === ey) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y += sy;
      }
    }
    return this;
  }

  /** Filled pixel circle. */
  disc(cx: number, cy: number, r: number, c: Rgb): this {
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++)
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) if (Math.hypot(x - cx, y - cy) <= r) this.px(x, y, c);
    return this;
  }

  texture(repeat?: [number, number]): THREE.CanvasTexture {
    return pixelTexture(this.canvas, repeat);
  }

  dataURL(): string {
    return this.canvas.toDataURL();
  }
}

/** Wrap a canvas as a crisp, mip-free, nearest-filtered texture. */
export function pixelTexture(canvas: HTMLCanvasElement, repeat?: [number, number]): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  return t;
}

const hexStr = (n: number): string => '#' + n.toString(16).padStart(6, '0');
function shade(hex: number, k: number): string {
  const c = new THREE.Color(hex);
  if (k < 1) c.multiplyScalar(k);
  else c.lerp(new THREE.Color(1, 1, 1), k - 1);
  return '#' + c.getHexString();
}

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rgbaCache = new Map<string, [number, number, number, number]>();
function rgba(c: Rgb): [number, number, number, number] {
  let v = rgbaCache.get(c);
  if (!v) {
    if (c.startsWith('#')) {
      const n = parseInt(c.slice(1), 16);
      v = [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
    } else {
      const m = c.match(/[\d.]+/g)!.map(Number);
      v = [m[0], m[1], m[2], Math.round((m[3] ?? 1) * 255)];
    }
    rgbaCache.set(c, v);
  }
  return v;
}

/** Tileable 2D value noise on an N×N lattice (wraps every N lattice units). */
function valueNoise(seed: number, N = 16): (x: number, y: number) => number {
  const r = seeded(seed);
  const g = Array.from({ length: N * N }, () => r());
  const at = (i: number, j: number) => g[(((j % N) + N) % N) * N + (((i % N) + N) % N)];
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const u = x - xi;
    const v = y - yi;
    const su = u * u * (3 - 2 * u);
    const sv = v * v * (3 - 2 * v);
    const a = at(xi, yi);
    const b = at(xi + 1, yi);
    const c = at(xi, yi + 1);
    const d = at(xi + 1, yi + 1);
    return a + (b - a) * su + (c - a) * sv + (a - b - c + d) * su * sv;
  };
}

function fbm(n: (x: number, y: number) => number, x: number, y: number): number {
  return n(x, y) * 0.55 + n(x * 2.03 + 5.2, y * 2.03 + 1.3) * 0.3 + n(x * 4.1 + 9.7, y * 4.1 + 3.1) * 0.15;
}

/** Fractal noise that tiles seamlessly over [0, period) — for surfaces without seams (magma). */
function tileFbm(seed: number, period: number): (x: number, y: number) => number {
  const a = valueNoise(seed, period);
  const b = valueNoise(seed + 1, period * 2);
  const c = valueNoise(seed + 2, period * 4);
  return (x, y) => a(x, y) * 0.55 + b(x * 2, y * 2) * 0.3 + c(x * 4, y * 4) * 0.15;
}

const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** Pick a colour from a dark→light ramp with ordered dithering between steps (hand-shaded pixel look). */
function ramp(colors: readonly Rgb[], v: number, x: number, y: number, spread = 0.6): Rgb {
  const b = (BAYER4[(y & 3) * 4 + (x & 3)] / 16 - 0.47) * spread;
  const i = Math.round(Math.min(1, Math.max(0, v)) * (colors.length - 1) + b);
  return colors[Math.min(colors.length - 1, Math.max(0, i))];
}

const METAL = [PAL.metal0, PAL.metal1, PAL.metal2, PAL.metal3, PAL.metal4, PAL.metal5, PAL.metal6] as const;
const RUST_DULL = [PAL.metal2, PAL.rust0, PAL.rust0, PAL.rust1] as const;
/** Floor grime: brown-black stains rather than red rust. */
const GRIME = [PAL.metal1, '#1a1b18', '#2a2119', '#3a281d'] as const;

const cache = new Map<string, THREE.CanvasTexture>();
function cached(key: string, make: () => THREE.CanvasTexture): THREE.CanvasTexture {
  let t = cache.get(key);
  if (!t) cache.set(key, (t = make()));
  return t;
}

export interface PixelLook {
  suit: number;
  accent: number;
  skin: number;
  hair: number;
}

/**
 * Procedural pixel-art tiles, props, character skins and UI icons.
 * Every texture is generated at 8–64px and sampled with NearestFilter.
 */
export const PixelTextureGenerator = {
  /**
   * 64×64 riveted deck plate: mottled warm steel, rust blooms, grime pooled at
   * the seams, a bevelled edge and a rivet row on every side. Four variants.
   */
  deck(variant = 0): THREE.CanvasTexture {
    return cached(`deck-${variant}`, () => {
      const S = 64;
      const p = new PixelCanvas(S);
      const n = valueNoise(101 + variant * 17);
      const rn = valueNoise(311 + variant * 29);
      const r = seeded(7 + variant * 13);
      const rustAt = [0.82, 0.79, 0.77, 0.81][variant % 4];
      const plate = METAL.slice(1, 6);
      p.paint((x, y) => {
        const edge = Math.min(x, y, S - 1 - x, S - 1 - y);
        let v = 0.55 + (fbm(n, x / 18, y / 18) - 0.5) * 0.42;
        if (edge < 6) v -= (6 - edge) * 0.03;
        const rr = fbm(rn, x / 13 + 3, y / 13 + 7);
        if (rr > rustAt) return ramp(GRIME, (rr - rustAt) * 3 + (v - 0.4) * 0.8, x, y);
        if (rr > rustAt - 0.05) v -= 0.12;
        return ramp(plate, v, x, y);
      });
      // scratches
      for (let i = 0; i < 4; i++) {
        const x = 8 + r() * 44;
        const y = 8 + r() * 44;
        const l = 3 + r() * 6;
        p.line(x, y, x + l, y + l * (r() - 0.5), r() < 0.5 ? PAL.metal5 : PAL.metal1);
      }
      // seam + bevel
      p.box(0, 0, S, S, PAL.metal0);
      p.rect(1, 1, S - 2, 1, PAL.metal5).rect(1, 1, 1, S - 2, PAL.metal5);
      p.rect(1, S - 2, S - 2, 1, PAL.metal1).rect(S - 2, 1, 1, S - 2, PAL.metal1);
      const bolt = (x: number, y: number) => p.rect(x, y, 2, 2, PAL.metal6).px(x, y, PAL.steel5).rect(x + 1, y + 2, 2, 1, PAL.metal0).px(x + 2, y + 1, PAL.metal0);
      for (let i = 4; i < S - 4; i += 8) {
        bolt(i, 3);
        bolt(i, S - 6);
        bolt(3, i);
        bolt(S - 6, i);
      }
      return p.texture();
    });
  },

  /** 64×64 checker floor grate in a riveted frame, a faint warm glow far below. */
  grate(): THREE.CanvasTexture {
    return cached('grate', () => {
      const S = 64;
      const p = new PixelCanvas(S);
      const n = valueNoise(57);
      p.paint((x, y) => {
        const edge = Math.min(x, y, S - 1 - x, S - 1 - y);
        if (edge < 5) return ramp(METAL.slice(2, 6), 0.55 + (fbm(n, x / 6, y / 6) - 0.5) - (edge === 4 ? 0.25 : 0), x, y);
        const gx = (x - 5) % 6;
        const gy = (y - 5) % 6;
        if (gx < 2 || gy < 2) {
          // bars: lit top-left edge
          const v = gx === 0 || gy === 0 ? 0.85 : 0.5;
          return ramp(METAL.slice(2, 7), v + (fbm(n, x / 5, y / 5) - 0.5) * 0.5, x, y);
        }
        // hole: dark with a dithered ember glow
        return ramp([PAL.metal0, PAL.metal0, PAL.rust0, PAL.amber0], fbm(n, x / 14 + 4, y / 14) * 0.9, x, y, 1);
      });
      p.box(0, 0, S, S, PAL.metal0);
      p.rect(1, 1, S - 2, 1, PAL.metal5).rect(1, 1, 1, S - 2, PAL.metal5);
      for (const [x, y] of [
        [2, 2],
        [S - 4, 2],
        [2, S - 4],
        [S - 4, S - 4],
      ])
        p.rivet(x, y);
      return p.texture();
    });
  },

  /** Hazard chevrons in #d97706 / #18181b. */
  hazard(): THREE.CanvasTexture {
    return cached('hazard', () => {
      const p = new PixelCanvas(32, 8);
      p.fill(PAL.amber1);
      for (let x = -8; x < 40; x += 8) for (let y = 0; y < 8; y++) p.rect(x + y, 7 - y, 4, 1, PAL.black);
      return p.texture();
    });
  },

  /**
   * 64×80 bulkhead wall face (one cell wide, full wall height): top lip, two
   * riveted upper panels streaked with rust, a rail, ribbed wainscot and a
   * grimy baseboard. Variants add a louvre vent or a fuse panel.
   */
  wall(variant = 0): THREE.CanvasTexture {
    return cached(`wall-${variant}`, () => {
      const W = 64;
      const H = 80;
      const p = new PixelCanvas(W, H);
      const n = valueNoise(23 + variant * 7);
      const sn = valueNoise(91 + variant * 5);
      const panel = METAL.slice(1, 6);
      p.paint((x, y) => {
        let v = 0.5 + (fbm(n, x / 9, y / 12) - 0.5) * 0.9;
        v -= Math.max(0, y - 50) * 0.006;
        const streak = fbm(sn, x / 2.2, y / 26);
        if (y >= 3 && y < 48) {
          if (x % 32 === 0) return PAL.metal0;
          if (x % 32 === 1) return PAL.metal4;
          if (y === 3) return PAL.metal1;
          if (streak > 0.7 - y * 0.0012) return ramp(RUST_DULL, (streak - 0.66) * 5 + (v - 0.5) * 0.5, x, y);
          return ramp(panel, v, x, y);
        }
        if (y < 3) return [PAL.metal5, PAL.metal4, PAL.metal1][y];
        if (y < 54) return [PAL.metal5, PAL.metal4, PAL.metal4, PAL.metal4, PAL.metal3, PAL.metal0][y - 48];
        if (y < 76) {
          const k = x % 8;
          if (k === 0) return PAL.metal0;
          if (k === 1) return PAL.metal4;
          return ramp(panel, v * 0.78, x, y);
        }
        return y === 76 ? PAL.metal3 : ramp([PAL.metal0, PAL.metal1, PAL.metal2], v * 0.8, x, y);
      });
      for (const y of [6, 44]) for (const x of [4, 12, 20, 27, 36, 44, 52, 59]) p.rivet(x, y);
      for (let x = 4; x < W; x += 8) p.rivet(x, 50, PAL.metal6, PAL.metal1);
      if (variant === 1) {
        // louvre vent
        p.rect(7, 13, 19, 23, PAL.metal1).box(6, 12, 21, 25, PAL.metal4);
        for (let y = 15; y < 35; y += 3) p.rect(8, y, 17, 1, PAL.metal0).rect(8, y + 1, 17, 1, PAL.metal5);
      } else if (variant === 2) {
        // fuse panel with status LEDs and a hazard tag
        p.rect(38, 12, 18, 20, PAL.metal3).bevel(38, 12, 18, 20, PAL.metal5, PAL.metal1);
        p.rect(41, 15, 12, 6, PAL.metal1).px(42, 24, PAL.green).px(45, 24, PAL.amber2).px(48, 24, PAL.red);
        p.rect(41, 27, 12, 2, PAL.metal1);
        for (let x = 8; x < 22; x++) p.px(x, 30 + ((x >> 1) % 2), x % 4 < 2 ? PAL.amber1 : PAL.metal0);
        p.rect(8, 32, 14, 3, PAL.amber1);
        for (let x = 8; x < 22; x += 4) p.rect(x, 32, 2, 3, PAL.metal0);
      }
      return p.texture();
    });
  },

  /** Dark wall-top slab with a lit front rim (reads as thick, solid bulkheads from above). */
  wallTop(): THREE.CanvasTexture {
    return cached('wallTop', () => {
      const S = 32;
      const p = new PixelCanvas(S);
      const n = valueNoise(13);
      p.paint((x, y) => ramp([PAL.metal0, PAL.metal1, PAL.metal2], 0.45 + (fbm(n, x / 6, y / 6) - 0.5) * 0.9, x, y));
      p.box(0, 0, S, S, PAL.metal3).box(1, 1, S - 2, S - 2, PAL.metal0);
      for (const [x, y] of [
        [4, 4],
        [26, 4],
        [4, 26],
        [26, 26],
      ])
        p.rivet(x, y, PAL.metal4, PAL.metal0);
      return p.texture();
    });
  },
  /** Dithered glass: mostly transparent with a scatter of reflective pixels. */
  glass(): THREE.CanvasTexture {
    return cached('glass', () => {
      const p = new PixelCanvas(16);
      p.dither(0, 0, 16, 16, PAL.teal1, 0.35);
      for (let i = 0; i < 6; i++) p.px(3 + i, 2 + i, PAL.teal3).px(4 + i, 2 + i, PAL.white);
      p.box(0, 0, 16, 16, PAL.teal2);
      return p.texture();
    });
  },

  /** Dark, ribbed hull for the station's foundation and exterior. */
  hull(): THREE.CanvasTexture {
    return cached('hull', () => {
      const p = new PixelCanvas(32);
      const r = seeded(3);
      p.fill(PAL.steel0).speckle(PAL.steel1, 80, r).speckle(PAL.ink, 40, r);
      for (let x = 0; x < 32; x += 8) p.rect(x, 0, 1, 32, PAL.ink).rect(x + 1, 0, 1, 32, PAL.steel1);
      p.speckle(PAL.teal0, 10, r);
      return p.texture();
    });
  },

  crate(): THREE.CanvasTexture {
    return cached('crate', () => {
      const p = new PixelCanvas(32);
      p.fill(PAL.navy).box(0, 0, 32, 32, PAL.ink).bevel(1, 1, 30, 30, PAL.steel3, PAL.deep);
      p.rect(3, 3, 26, 2, PAL.deep).rect(3, 27, 26, 2, PAL.deep);
      p.rect(0, 13, 32, 6, PAL.amber1);
      for (let x = 0; x < 32; x += 4) p.rect(x, 13, 2, 6, PAL.black);
      p.text('E9', 5, 11, PAL.steel5, 8);
      return p.texture();
    });
  },

  locker(): THREE.CanvasTexture {
    return cached('locker', () => {
      const p = new PixelCanvas(16, 32);
      p.fill(PAL.teal0).bevel(0, 0, 16, 32, PAL.teal1, PAL.ink);
      for (let y = 3; y < 9; y += 2) p.rect(4, y, 8, 1, PAL.ink);
      p.rect(12, 15, 2, 4, PAL.steel4);
      p.rect(3, 24, 10, 4, PAL.steel1).text('07', 4, 28, PAL.amber2, 6);
      return p.texture();
    });
  },

  tank(): THREE.CanvasTexture {
    return cached('tank', () => {
      const p = new PixelCanvas(16, 32);
      p.fill(PAL.steel4);
      for (let x = 0; x < 16; x++) p.px(x, 0, PAL.steel5);
      p.rect(0, 0, 3, 32, PAL.steel5).rect(13, 0, 3, 32, PAL.steel2);
      p.rect(0, 8, 16, 3, PAL.amber1).rect(0, 22, 16, 3, PAL.amber1);
      p.rect(6, 14, 4, 4, PAL.ink).px(7, 15, PAL.teal3).px(8, 16, PAL.teal2);
      return p.texture();
    });
  },

  /** 64×80 heavy bulkhead door: interlocking centre seam, bands, hazard foot, status lamp. */
  door(lamp: Rgb): THREE.CanvasTexture {
    return cached(`door-${lamp}`, () => {
      const W = 64;
      const H = 80;
      const p = new PixelCanvas(W, H);
      const n = valueNoise(71);
      p.paint((x, y) => ramp(METAL.slice(2, 7), 0.5 + (fbm(n, x / 8, y / 10) - 0.5) * 0.8, x, y));
      // interlocking teeth down the middle
      for (let y = 6; y < 70; y++) {
        const off = (y >> 3) % 2 ? 3 : -3;
        p.px(31 + off, y, PAL.metal0).px(32 + off, y, PAL.metal5);
        if (y % 8 === 0) p.rect(28, y, 8, 1, PAL.metal0);
      }
      for (const y of [18, 54]) {
        p.rect(2, y, W - 4, 1, PAL.metal6).rect(2, y + 1, W - 4, 3, PAL.metal4).rect(2, y + 4, W - 4, 1, PAL.metal0);
        for (let x = 6; x < W - 4; x += 8) p.rivet(x, y + 2, PAL.metal6, PAL.metal1);
      }
      // hazard foot
      for (let y = 70; y < 77; y++) for (let x = 2; x < W - 2; x++) p.px(x, y, (x + y) % 8 < 4 ? PAL.amber1 : PAL.metal0);
      // status lamp
      p.rect(24, 6, 16, 5, PAL.metal0).rect(25, 7, 14, 3, lamp);
      p.box(0, 0, W, H, PAL.metal0).box(1, 1, W - 2, H - 2, PAL.metal1);
      return p.texture();
    });
  },

  /** Pipe skin (v runs along the pipe): flanged ends, speckled corrosion. */
  pipe(kind: 'brass' | 'iron' = 'brass'): THREE.CanvasTexture {
    return cached(`pipe-${kind}`, () => {
      const p = new PixelCanvas(8, 32);
      const r = seeded(kind === 'brass' ? 3 : 4);
      const base = kind === 'brass' ? [PAL.brass0, PAL.brass1, PAL.brass2] : [PAL.metal2, PAL.metal3, PAL.metal4];
      p.fill(base[1]).speckle(base[2], 30, r).speckle(base[0], 20, r).speckle(PAL.rust1, 8, r);
      p.rect(0, 0, 8, 3, PAL.metal1).rect(0, 1, 8, 1, PAL.metal4);
      p.rect(0, 29, 8, 3, PAL.metal1).rect(0, 30, 8, 1, PAL.metal4);
      return p.texture();
    });
  },

  /** Additive light halo: hot core, dithered falloff to black (for bloom-y lamps). */
  halo(color: Rgb = PAL.amber2): THREE.CanvasTexture {
    return cached(`halo-${color}`, () => {
      const S = 32;
      const p = new PixelCanvas(S);
      const c = new THREE.Color(color);
      const tone = (k: number) => '#' + c.clone().multiplyScalar(k).getHexString();
      const ramps = ['#000000', tone(0.18), tone(0.4), tone(0.75), tone(1.0)];
      p.paint((x, y) => {
        const d = Math.hypot(x - 15.5, y - 15.5) / 16;
        return ramp(ramps, Math.pow(Math.max(0, 1 - d), 2.2), x, y, 0.9);
      });
      return p.texture();
    });
  },

  /** Pale seabed sand for the observation domes. */
  sand(): THREE.CanvasTexture {
    return cached('sand', () => {
      const S = 32;
      const p = new PixelCanvas(S);
      const n = valueNoise(5);
      const r = seeded(15);
      p.paint((x, y) => ramp([PAL.sand0, PAL.sand1, PAL.sand2], fbm(n, x / 5, y / 5), x, y));
      p.speckle(PAL.teal1, 6, r).speckle(PAL.sand0, 20, r);
      return p.texture([3, 3]);
    });
  },

  /** 64×32 console control surface: colour button banks, toggles, a mini readout. */
  consolePanel(seed = 0): THREE.CanvasTexture {
    return cached(`cpanel-${seed}`, () => {
      const p = new PixelCanvas(64, 32);
      const r = seeded(40 + seed);
      const n = valueNoise(40 + seed);
      p.paint((x, y) => ramp([PAL.metal1, PAL.metal2, PAL.metal3], 0.5 + (fbm(n, x / 6, y / 6) - 0.5) * 0.7, x, y));
      const cols = [PAL.red, PAL.amber2, PAL.green, PAL.teal2, PAL.steel4, PAL.amber3];
      for (let row = 0; row < 3; row++)
        for (let i = 0; i < 6; i++) {
          const x = 4 + i * 5;
          const y = 4 + row * 6;
          const c = cols[Math.floor(r() * cols.length)];
          p.rect(x, y, 4, 3, PAL.metal0).rect(x, y, 3, 2, c).px(x, y, PAL.white);
        }
      p.rect(36, 4, 24, 12, PAL.metal0).rect(37, 5, 22, 10, PAL.crt1);
      for (let i = 0; i < 4; i++) p.rect(38, 6 + i * 2, 6 + Math.floor(r() * 14), 1, PAL.crt2);
      for (let i = 0; i < 5; i++) p.rect(37 + i * 5, 21, 2, 6, PAL.metal0).rect(37 + i * 5, 21 + (r() < 0.5 ? 0 : 3), 2, 3, PAL.metal5);
      p.rect(4, 24, 26, 4, PAL.metal0);
      for (let x = 5; x < 29; x += 3) p.rect(x, 25, 2, 2, PAL.metal4);
      p.box(0, 0, 64, 32, PAL.metal0);
      return p.texture();
    });
  },

  /** 32×32 twin analogue gauges (pale faces, red needles). */
  gauges(): THREE.CanvasTexture {
    return cached('gauges', () => {
      const p = new PixelCanvas(32);
      p.fill(PAL.metal2).bevel(0, 0, 32, 32, PAL.metal4, PAL.metal0);
      for (const [cx, cy, a] of [
        [9, 10, -0.6],
        [23, 10, 0.9],
      ] as const) {
        p.disc(cx, cy, 7, PAL.metal0).disc(cx, cy, 6, PAL.brass2).disc(cx, cy, 5, '#cfd8b8');
        for (let k = 0; k < 5; k++) {
          const t = Math.PI * (0.8 + k * 0.35);
          p.px(cx + Math.cos(t) * 4, cy + Math.sin(t) * 4, PAL.metal1);
        }
        p.line(cx, cy, cx + Math.cos(a - Math.PI / 2) * 4, cy + Math.sin(a - Math.PI / 2) * 4, PAL.red).px(cx, cy, PAL.metal0);
      }
      p.rect(4, 21, 24, 7, PAL.metal0);
      for (let i = 0; i < 4; i++) p.rect(6 + i * 6, 23, 3, 3, [PAL.green, PAL.amber2, PAL.green, PAL.red][i]);
      return p.texture();
    });
  },

  /** 16×16 wall-mounted junction / fuse box face. */
  wallBox(kind: 0 | 1 = 0): THREE.CanvasTexture {
    return cached(`wallbox-${kind}`, () => {
      const p = new PixelCanvas(16);
      p.fill(kind ? PAL.metal3 : '#3a4434').bevel(0, 0, 16, 16, PAL.metal5, PAL.metal0);
      if (kind) for (let y = 3; y < 13; y += 2) p.rect(3, y, 10, 1, PAL.metal0);
      else p.rect(3, 3, 10, 3, PAL.amber1).rect(3, 3, 2, 3, PAL.metal0).px(4, 10, PAL.green).px(7, 10, PAL.red).rect(10, 9, 3, 4, PAL.metal1);
      return p.texture();
    });
  },
  /** 32×32 vine bark: knotted dark green with violet veins. */
  vine(): THREE.CanvasTexture {
    return cached('vine', () => {
      const p = new PixelCanvas(32);
      const n = valueNoise(61);
      p.paint((x, y) => {
        const v = fbm(n, x / 4, y / 7);
        if (Math.abs(Math.sin(y * 0.55 + x * 0.2) + (v - 0.5) * 2) < 0.12) return '#7b3fa8';
        return ramp(['#10201a', '#1c3a2a', '#2c5a3a', '#3f7a4a'], v, x, y);
      });
      return p.texture();
    });
  },

  /** 32×32 bioluminescent moss blot with a transparent edge (floor decal). */
  moss(): THREE.CanvasTexture {
    return cached('moss', () => {
      const p = new PixelCanvas(32);
      const n = valueNoise(83);
      p.paint((x, y) => {
        const d = Math.hypot(x - 15.5, y - 15.5) / 16;
        const v = fbm(n, x / 4, y / 4) - d * 0.9;
        if (v < 0.05) return null;
        return v > 0.3 ? (v > 0.4 ? PAL.teal3 : '#8fb0a8') : v > 0.18 ? PAL.teal2 : PAL.teal1;
      });
      return p.texture();
    });
  },

  /** 32×32 water surface: dark teal with dithered ripple bands; two frames for a stepped shimmer. */
  water(frame = 0): THREE.CanvasTexture {
    return cached(`water-${frame}`, () => {
      const p = new PixelCanvas(32);
      const n = tileFbm(41 + frame * 7, 2);
      p.paint((x, y) => {
        const v = n((x / 32) * 2, (y / 32) * 2);
        const band = Math.sin((x + y * 0.6) * 0.45 + v * 5 + frame * 1.7) * (0.6 + v * 0.6);
        if (band > 0.95) return '#8fb0a8';
        if (band > 0.86) return '#3e6863';
        return ramp([PAL.void, '#0b161b', '#0f2026', '#17303a'], v, x, y);
      });
      return p.texture();
    });
  },

  /** 32×32 seabed silt with drifts and pebbles. */
  seabed(variant = 0): THREE.CanvasTexture {
    return cached(`seabed-${variant}`, () => {
      const p = new PixelCanvas(32);
      const n = valueNoise(17 + variant * 5);
      const r = seeded(29 + variant);
      p.paint((x, y) => ramp(['#1c2c2c', '#28403c', '#36544c', '#46685c'], fbm(n, x / 6, y / 6) + Math.sin(x * 0.3 + y * 0.15) * 0.08, x, y));
      for (let i = 0; i < 5; i++) {
        const x = Math.floor(r() * 30);
        const y = Math.floor(r() * 30);
        p.rect(x, y, 2, 2, '#58786a').px(x, y, '#7a9a88').px(x + 1, y + 1, '#16201f');
      }
      p.speckle(PAL.teal1, 2, r);
      return p.texture();
    });
  },

  /** 64×64 riveted sub hull plating: dented yellow-orange with a black hazard band. */
  subHull(): THREE.CanvasTexture {
    return cached('subhull', () => {
      const S = 64;
      const p = new PixelCanvas(S);
      const n = valueNoise(123);
      p.paint((x, y) => {
        const v = 0.55 + (fbm(n, x / 9, y / 9) - 0.5) * 0.7;
        if (y > 40 && y < 48) return (Math.floor((x + y) / 4) % 2 ? PAL.black : PAL.amber1);
        return ramp(['#5e3a12', '#8a5a1e', '#b8792a', '#d99a3a'], v, x, y);
      });
      for (let x = 2; x < S; x += 8) {
        p.rivet(x, 3);
        p.rivet(x, 36);
        p.rivet(x, 52);
      }
      p.rect(0, 0, S, 1, PAL.metal0).rect(0, 33, S, 1, PAL.metal0);
      return p.texture();
    });
  },

  /** 32×32 yellow/black hazard paint for gantries and drain levers. */
  hazardPaint(): THREE.CanvasTexture {
    return cached('hazpaint', () => {
      const p = new PixelCanvas(32);
      p.paint((x, y) => (Math.floor((x + y) / 6) % 2 ? PAL.metal1 : PAL.amber1));
      p.dither(0, 0, 32, 32, PAL.rust0, 0.12);
      return p.texture();
    });
  },

  /** Short silt tile for the seabed (repeated). */
  silt(): THREE.CanvasTexture {
    return cached('silt', () => {
      const p = new PixelCanvas(16);
      const r = seeded(9);
      p.fill('#141f24').speckle('#1b2a30', 40, r).speckle('#0c151a', 40, r).speckle(PAL.teal1, 3, r);
      return p.texture([90, 90]);
    });
  },

  rock(): THREE.CanvasTexture {
    return cached('rock', () => {
      const p = new PixelCanvas(16);
      const r = seeded(21);
      p.fill('#1d2a2e').speckle('#283538', 50, r).speckle('#111a1e', 50, r).speckle(PAL.teal1, 2, r);
      return p.texture();
    });
  },

  /** 64×64 seamless magma: dark cooled crust broken by thin glowing cracks; two frames for a stepped churn. */
  magma(frame = 0): THREE.CanvasTexture {
    return cached(`magma-${frame}`, () => {
      const S = 64;
      const p = new PixelCanvas(S);
      const crackN = tileFbm(77 + frame * 3, 4);
      const heatN = tileFbm(90, 2);
      const hot = [PAL.rust1, PAL.amber1, PAL.amber2, PAL.amber3, PAL.white];
      const crust = [PAL.metal0, PAL.metal1, '#2a1610', PAL.rust0];
      p.paint((x, y) => {
        const f = Math.min(1, Math.max(0, (crackN((x / S) * 4, (y / S) * 4) - 0.3) / 0.4));
        const heat = heatN((x / S) * 2, (y / S) * 2);
        const d = Math.abs(f - 0.5);
        if (d < 0.03 + heat * 0.02) return ramp(hot, 0.55 + heat * 0.6, x, y);
        if (d < 0.07 + heat * 0.03) return ramp(hot, heat * 0.5 - 0.1, x, y);
        return ramp(crust, 0.25 + (f - 0.5) * 0.8 + (heat - 0.5) * 0.8, x, y);
      });
      return p.texture();
    });
  },

  /** Hairline hull crack with a wet stain (hull-leak decal). */
  crack(): THREE.CanvasTexture {
    return cached('crack', () => {
      const p = new PixelCanvas(16);
      p.fill('rgba(0,0,0,0)');
      p.dither(2, 6, 12, 10, PAL.teal0, 0.5);
      let x = 8;
      for (let y = 1; y < 15; y++) {
        p.px(x, y, PAL.ink).px(x + 1, y, PAL.steel0);
        x += y % 3 === 0 ? (y % 2 ? 1 : -1) : 0;
      }
      p.px(7, 4, PAL.ink).px(6, 5, PAL.ink).px(10, 9, PAL.ink).px(11, 10, PAL.ink);
      return p.texture();
    });
  },

  /** Bevelled pad used for cushions, planter pots etc. */
  plain(color: number, border = 0.6): THREE.CanvasTexture {
    return cached(`plain-${color}-${border}`, () => {
      const p = new PixelCanvas(16);
      p.fill(hexStr(color)).bevel(0, 0, 16, 16, shade(color, 1.25), shade(color, border));
      return p.texture();
    });
  },

  /** Floor signage. Low-res so the lettering is chunky. */
  label(title: string, sub: string, color: Rgb): THREE.CanvasTexture {
    return cached(`label-${title}-${color}`, () => {
      // Silkscreen is drawn on an 8 px grid, so title/sub sit at 16 px and 8 px exactly.
      const p = new PixelCanvas(128, 40);
      p.box(0, 0, 128, 40, color).box(2, 2, 124, 36, color);
      p.text(title, 64, 21, color, 16, 'center', false);
      p.text(sub, 64, 33, color, 8, 'center', false);
      return p.texture();
    });
  },

  /** Analogue depth gauge with a cracked face, needle pinned past 6,000 m. */
  depthGauge(): THREE.CanvasTexture {
    return cached('depth-gauge', () => {
      const S = 48;
      const p = new PixelCanvas(S);
      p.fill(PAL.metal1);
      p.disc(23.5, 21.5, 19, PAL.metal0).disc(23.5, 21.5, 18, PAL.metal5).disc(23.5, 21.5, 16, '#c9cfc2');
      // Tick ring: green, amber, then a red crush band at the top end.
      for (let i = 0; i <= 20; i++) {
        const a = Math.PI * 0.8 + (i / 20) * Math.PI * 1.4;
        const col = i > 16 ? PAL.red : i > 12 ? PAL.amber2 : PAL.metal2;
        p.line(23.5 + Math.cos(a) * 13, 21.5 + Math.sin(a) * 13, 23.5 + Math.cos(a) * 15.5, 21.5 + Math.sin(a) * 15.5, col);
      }
      const na = Math.PI * 0.8 + (17.6 / 20) * Math.PI * 1.4;
      p.line(23.5, 21.5, 23.5 + Math.cos(na) * 14, 21.5 + Math.sin(na) * 14, PAL.red);
      p.disc(23.5, 21.5, 1.6, PAL.metal0);
      p.text('6,120', 24, 32, PAL.metal0, 8, 'center', false);
      p.text('M', 24, 39, PAL.metal2, 8, 'center', false);
      // Cracked glass: a star of 1px fractures.
      const cx = 31;
      const cy = 14;
      for (const [dx, dy] of [[-9, -6], [7, -8], [10, 4], [-6, 9], [2, 11], [-11, 1]] as const) p.line(cx, cy, cx + dx, cy + dy, '#f2f6ef');
      p.px(cx, cy, PAL.white);
      return p.texture();
    });
  },

  /** Blast scorch: soot fanned out from a hot centre, alpha-cut at the edges. */
  scorch(): THREE.CanvasTexture {
    return cached('scorch', () => {
      const S = 48;
      const p = new PixelCanvas(S);
      const n = valueNoise(71);
      p.paint((x, y) => {
        const dx = x - 23.5;
        const dy = y - 23.5;
        const d = Math.hypot(dx, dy) / 24;
        const streak = Math.abs(Math.sin(Math.atan2(dy, dx) * 7)) * 0.25;
        const v = 1 - d + (fbm(n, x / 5, y / 5) - 0.5) * 0.7 + streak - 0.25;
        if (v < 0.12) return null;
        return ramp(['#141210', '#0c0b0a', PAL.metal0, '#2a140c'], v, x, y);
      });
      return p.texture();
    });
  },

  /** Breaker panel: a row of switches with the main breaker thrown and its cover blackened. */
  breaker(tripped: boolean): THREE.CanvasTexture {
    return cached(`breaker-${tripped}`, () => {
      const S = 32;
      const p = new PixelCanvas(S);
      p.fill(PAL.metal3).bevel(0, 0, S, S, PAL.metal5, PAL.metal0).box(2, 2, 28, 28, PAL.metal1);
      p.rect(4, 4, 24, 3, PAL.amber1).text('D4', 16, 13, PAL.metal0, 8, 'center', false);
      for (let i = 0; i < 4; i++) {
        const x = 5 + i * 6;
        p.rect(x, 16, 4, 10, PAL.metal1);
        const up = i === 3 ? !tripped : true;
        p.rect(x + 1, up ? 17 : 21, 2, 4, i === 3 ? (tripped ? PAL.red : PAL.green) : PAL.metal5);
      }
      if (tripped) p.dither(14, 10, 18, 20, '#0c0b0a', 0.55).speckle(PAL.rust1, 6, seeded(4), 16, 12, 14, 16);
      return p.texture();
    });
  },

  /** Ring inlay around the Atrium holo-table. */
  emblem(): THREE.CanvasTexture {
    return cached('emblem', () => {
      const S = 128;
      const p = new PixelCanvas(S);
      const g = p.ctx;
      const tmp = new PixelCanvas(S);
      const t = tmp.ctx;
      t.translate(S / 2, S / 2);
      t.strokeStyle = '#fff';
      t.lineWidth = 3;
      t.beginPath();
      t.arc(0, 0, 60, 0, Math.PI * 2);
      t.stroke();
      t.lineWidth = 1;
      t.beginPath();
      t.arc(0, 0, 49, 0, Math.PI * 2);
      t.stroke();
      t.fillStyle = '#fff';
      for (let i = 0; i < 48; i++) {
        t.save();
        t.rotate((i / 48) * Math.PI * 2);
        t.fillRect(-0.5, -58, 1, i % 4 === 0 ? 5 : 2);
        t.restore();
      }
      const txt = 'EREBUS-9 · ATRIUM · 6012M · ';
      t.font = 'bold 8px "Pixelify Sans", monospace';
      t.textAlign = 'center';
      for (let i = 0; i < txt.length; i++) {
        t.save();
        t.rotate((i / txt.length) * Math.PI * 2);
        t.fillText(txt[i], 0, -51);
        t.restore();
      }
      const d = t.getImageData(0, 0, S, S).data;
      g.fillStyle = PAL.amber1;
      for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) if (d[(j * S + i) * 4 + 3] > 110) g.fillRect(i, j, 1, 1);
      return p.texture();
    });
  },

  /** Hard-edged pixel blob shadow. */
  blob(): THREE.CanvasTexture {
    return cached('blob', () => {
      const p = new PixelCanvas(16);
      for (let y = 0; y < 16; y++)
        for (let x = 0; x < 16; x++) {
          const d = Math.hypot(x - 7.5, y - 7.5);
          if (d < 7.2) p.px(x, y, d < 5 ? 'rgba(0,0,0,0.75)' : 'rgba(0,0,0,0.45)');
        }
      return p.texture();
    });
  },

  // ---- characters --------------------------------------------------------

  /** 16×16 face for a box head. Second frame has eyes closed (for stepped blinks). */
  face(look: PixelLook, blink = false, glasses = false): THREE.CanvasTexture {
    return cached(`face-${look.skin}-${look.hair}-${blink}-${glasses}`, () => {
      const p = new PixelCanvas(16);
      p.fill(hexStr(look.skin));
      p.rect(0, 0, 16, 4, hexStr(look.hair)).rect(0, 4, 2, 3, hexStr(look.hair)).rect(14, 4, 2, 3, hexStr(look.hair));
      p.rect(0, 15, 16, 1, shade(look.skin, 0.75));
      if (blink) p.rect(4, 8, 2, 1, PAL.ink).rect(10, 8, 2, 1, PAL.ink);
      else p.rect(4, 7, 2, 3, PAL.ink).rect(10, 7, 2, 3, PAL.ink).px(4, 7, PAL.white).px(10, 7, PAL.white);
      if (glasses) p.box(3, 6, 4, 5, PAL.steel5).box(9, 6, 4, 5, PAL.steel5).rect(7, 7, 2, 1, PAL.steel5);
      p.px(3, 11, shade(look.skin, 0.85)).px(12, 11, shade(look.skin, 0.85));
      p.rect(7, 12, 2, 1, shade(look.skin, 0.55));
      return p.texture();
    });
  },

  /** Hair texture for top/sides/back of the head. */
  hair(look: PixelLook): THREE.CanvasTexture {
    return cached(`hair-${look.hair}`, () => {
      const p = new PixelCanvas(16);
      p.fill(hexStr(look.hair));
      for (let y = 1; y < 16; y += 3) for (let x = (y % 2) * 2; x < 16; x += 4) p.px(x, y, shade(look.hair, 1.25));
      p.rect(0, 15, 16, 1, shade(look.hair, 0.6));
      return p.texture();
    });
  },

  /** Jumpsuit front: collar, zip, chest badge, belt. */
  suitFront(look: PixelLook): THREE.CanvasTexture {
    return cached(`suitF-${look.suit}-${look.accent}`, () => {
      const p = new PixelCanvas(16);
      p.fill(hexStr(look.suit));
      p.rect(0, 0, 16, 2, hexStr(look.accent)).rect(5, 2, 6, 1, hexStr(look.accent));
      p.rect(7, 2, 2, 10, shade(look.suit, 0.7)).px(7, 4, PAL.steel5);
      p.rect(10, 4, 3, 2, hexStr(look.accent)).px(11, 4, PAL.white);
      p.rect(0, 12, 16, 2, hexStr(look.accent)).rect(7, 12, 2, 2, PAL.amber3);
      p.rect(0, 14, 16, 2, shade(look.suit, 0.8));
      p.rect(0, 0, 1, 16, shade(look.suit, 1.2)).rect(15, 0, 1, 16, shade(look.suit, 0.65));
      return p.texture();
    });
  },

  suitPlain(look: PixelLook): THREE.CanvasTexture {
    return cached(`suitP-${look.suit}-${look.accent}`, () => {
      const p = new PixelCanvas(16);
      p.fill(hexStr(look.suit));
      p.rect(0, 0, 16, 2, hexStr(look.accent)).rect(0, 12, 16, 2, hexStr(look.accent));
      p.rect(0, 0, 1, 16, shade(look.suit, 1.2)).rect(15, 0, 1, 16, shade(look.suit, 0.65));
      p.rect(0, 15, 16, 1, shade(look.suit, 0.6));
      return p.texture();
    });
  },

  /** Brass diving-helmet shell: hammered brass, a rivet ring and a weld band (player). */
  helmet(): THREE.CanvasTexture {
    return cached('helmet', () => {
      const S = 32;
      const p = new PixelCanvas(S);
      const n = valueNoise(33);
      const brass = [PAL.brass0, PAL.brass1, PAL.brass2, PAL.brass3];
      p.paint((x, y) => ramp(brass, 0.42 - y * 0.008 + (fbm(n, x / 4, y / 4) - 0.5) * 0.6, x, y));
      p.rect(0, 22, S, 2, PAL.brass0).rect(0, 21, S, 1, PAL.brass3);
      for (let x = 1; x < S; x += 4) p.rivet(x, 26, PAL.brass3, PAL.brass0);
      p.speckle(PAL.rust1, 10, seeded(8));
      return p.texture();
    });
  },

  // ---- UI -------------------------------------------------------------------

  /** 32×32 bust portrait drawn from a crew palette, as a data URL for the HUD. */
  portrait(look: PixelLook, opts: { helmet?: boolean; bot?: boolean; hat?: 'cap' | 'bun' | 'none'; glasses?: boolean } = {}): string {
    const p = new PixelCanvas(32);
    p.fill(PAL.deep);
    p.dither(0, 0, 32, 32, PAL.navy, 0.5);
    const suit = hexStr(look.suit);
    const acc = hexStr(look.accent);
    p.rect(4, 24, 24, 8, suit).rect(4, 24, 24, 2, acc).rect(15, 26, 2, 6, shade(look.suit, 0.6));
    if (opts.helmet) {
      // Brass dive helmet with a big cyan porthole, red suit and brass collar.
      p.fill(PAL.metal1).dither(0, 0, 32, 32, PAL.metal2, 0.35);
      p.rect(3, 25, 26, 7, PAL.crimson1).rect(3, 25, 26, 1, PAL.crimson3).rect(3, 30, 26, 2, PAL.crimson0);
      p.rect(9, 23, 14, 3, PAL.brass1).rect(9, 23, 14, 1, PAL.brass3);
      for (let y = 3; y < 25; y++)
        for (let x = 4; x < 28; x++) {
          const d = Math.hypot(x - 15.5, y - 13.5);
          if (d > 11.2) continue;
          const lit = (15.5 - x) * 0.05 + (13.5 - y) * 0.06;
          p.px(x, y, ramp([PAL.brass0, PAL.brass1, PAL.brass2, PAL.brass3], 0.45 + lit - (d > 10 ? 0.3 : 0), x, y));
        }
      p.disc(16.5, 14, 6.6, PAL.brass0).disc(16.5, 14, 5.6, PAL.teal0);
      for (let y = 9; y < 20; y++)
        for (let x = 11; x < 22; x++) if (Math.hypot(x - 16.5, y - 14) < 5.2) p.px(x, y, ramp([PAL.teal0, PAL.teal1, PAL.teal2], 0.25 + (19 - y) * 0.05, x, y));
      p.rect(13, 10, 2, 2, PAL.teal3).px(15, 10, PAL.white).px(13, 12, PAL.teal3);
      p.rivet(7, 9, PAL.brass3, PAL.brass0).rivet(24, 9, PAL.brass3, PAL.brass0).rivet(6, 17, PAL.brass3, PAL.brass0).rivet(25, 17, PAL.brass3, PAL.brass0);
      p.box(0, 0, 32, 32, PAL.ink);
      return p.dataURL();
    }
    if (opts.bot) {
      // UNIT-04: grey periscope head, single amber eye, hazard-striped shoulders.
      p.fill(PAL.steel0).dither(0, 0, 32, 32, PAL.steel1, 0.4);
      p.rect(3, 24, 26, 8, PAL.steel3);
      for (let x = 3; x < 29; x++) if (Math.floor(x / 3) % 2) p.rect(x, 24, 1, 3, PAL.amber1);
      p.rect(14, 18, 4, 6, PAL.metal1);
      p.rect(7, 6, 18, 13, PAL.steel3).rect(7, 6, 18, 1, PAL.steel5).rect(7, 18, 18, 1, PAL.steel1).rect(24, 6, 1, 13, PAL.steel1);
      p.disc(16, 12, 4.2, PAL.metal0).disc(16, 12, 3, '#f2994a').disc(16, 12, 1.4, PAL.amber3).px(15, 11, PAL.white);
      p.rect(9, 3, 1, 4, PAL.metal1).px(9, 2, PAL.red);
      p.rect(9, 15, 3, 1, PAL.green).rect(20, 15, 3, 1, PAL.steel1);
      p.box(0, 0, 32, 32, PAL.ink);
      return p.dataURL();
    }
    const skin = hexStr(look.skin);
    const hair = hexStr(look.hair);
    p.rect(9, 8, 14, 15, skin).rect(9, 22, 14, 1, shade(look.skin, 0.7));
    p.rect(8, 5, 16, 5, hair).rect(8, 10, 2, 5, hair).rect(22, 10, 2, 5, hair);
    p.rect(12, 14, 2, 3, PAL.ink).rect(18, 14, 2, 3, PAL.ink).px(12, 14, PAL.white).px(18, 14, PAL.white);
    p.rect(15, 19, 3, 1, shade(look.skin, 0.55));
    if (opts.glasses) p.box(11, 13, 4, 5, PAL.steel5).box(17, 13, 4, 5, PAL.steel5);
    if (opts.hat === 'cap') p.rect(7, 4, 18, 5, acc).rect(14, 8, 12, 2, shade(look.accent, 0.7));
    if (opts.hat === 'bun') p.rect(13, 1, 6, 5, hair);
    p.box(0, 0, 32, 32, PAL.ink);
    return p.dataURL();
  },

  /** 16×16 tool / HUD icons as data URLs. */
  icon(name: 'scanner' | 'welder' | 'tether' | 'harpoon' | 'tracker' | 'suit' | 'lock' | 'cursor' | 'cursorScan' | 'heart' | 'lamp' | 'o2' | 'dossier'): string {
    const p = new PixelCanvas(16);
    const c = PAL;
    switch (name) {
      case 'scanner':
        p.rect(3, 6, 8, 7, c.steel3).box(3, 6, 8, 7, c.ink).rect(4, 7, 6, 4, c.teal1).px(5, 8, c.teal3);
        p.rect(11, 8, 3, 3, c.steel4).rect(5, 13, 3, 2, c.steel2);
        for (let i = 0; i < 3; i++) p.px(9 + i * 2, 4 - i, c.teal3).px(10 + i * 2, 3 - i, c.teal2);
        break;
      case 'welder':
        p.rect(2, 9, 8, 4, c.amber1).box(2, 9, 8, 4, c.ink).rect(10, 10, 3, 2, c.steel4);
        p.px(13, 9, c.white).px(14, 8, c.amber3).px(14, 11, c.amber3).px(15, 10, c.white);
        break;
      case 'tether':
        p.rect(3, 4, 3, 9, c.red).rect(10, 4, 3, 9, c.red).rect(3, 11, 10, 3, c.red).box(3, 4, 10, 10, c.ink);
        p.rect(3, 4, 3, 2, c.steel5).rect(10, 4, 3, 2, c.steel5);
        break;
      case 'harpoon':
        // Gas bottle and stock, a long barrel, a barbed bolt tip.
        p.rect(1, 9, 3, 4, c.amber1).box(1, 9, 3, 4, c.ink).rect(4, 9, 5, 3, c.steel3).box(4, 9, 5, 3, c.ink).rect(5, 12, 2, 2, c.steel2);
        p.rect(9, 10, 4, 1, c.steel4).px(13, 10, c.white).px(14, 10, c.white).px(13, 9, c.steel5).px(13, 11, c.steel5).px(15, 10, c.teal3);
        break;
      case 'tracker':
        // A round sonar scope: ring, sweep arm, one red return.
        p.rect(3, 3, 10, 10, c.ink).rect(4, 4, 8, 8, c.steel2).box(3, 3, 10, 10, c.steel4);
        p.px(8, 8, c.teal3).px(9, 7, c.teal3).px(10, 6, c.teal3).px(11, 5, c.teal2);
        p.px(6, 10, '#e0453a').px(5, 10, '#9e2a22');
        p.rect(7, 13, 2, 2, c.steel3);
        break;
      case 'suit':
        p.rect(4, 2, 8, 7, '#d6dde3').rect(6, 4, 4, 3, c.teal1).rect(3, 9, 10, 6, c.amber1).box(4, 2, 8, 7, c.ink);
        break;
      case 'heart': {
        const art = [
          '................',
          '..oooo...oooo...',
          '.ohhXXo.oXXXXo..',
          'ohhXXXXoXXXXXdo.',
          'ohXXXXXXXXXXXdo.',
          'oXXXXXXXXXXXXdo.',
          'oXXXXXXXXXXXddo.',
          '.oXXXXXXXXXXdo..',
          '..oXXXXXXXXdo...',
          '...oXXXXXXdo....',
          '....oXXXXdo.....',
          '.....oXXdo......',
          '......odo.......',
          '.......o........',
        ];
        const pal: Record<string, string> = { o: c.ink, X: c.red, h: '#ffb3a8', d: c.crimson1 };
        art.forEach((row, y) => [...row].forEach((k, x) => pal[k] && p.px(x, y + 1, pal[k])));
        break;
      }
      case 'lamp':
        p.rect(5, 3, 6, 10, c.metal4).box(5, 3, 6, 10, c.ink).rect(6, 4, 4, 3, c.amber3).px(6, 4, c.white);
        p.rect(6, 9, 4, 1, c.metal2).rect(6, 11, 4, 1, c.metal2).rect(7, 13, 2, 2, c.metal3);
        break;
      case 'o2':
        p.rect(5, 2, 6, 12, c.steel4).box(5, 2, 6, 12, c.ink).rect(6, 3, 4, 2, c.white).rect(6, 7, 4, 3, c.teal2);
        p.rect(7, 0, 2, 2, c.steel3);
        break;
      case 'dossier':
        p.rect(3, 2, 10, 12, c.brass2).box(3, 2, 10, 12, c.ink).rect(5, 5, 6, 1, c.metal1).rect(5, 8, 6, 1, c.metal1).rect(5, 11, 4, 1, c.metal1);
        p.rect(6, 1, 4, 2, c.metal4);
        break;
      case 'lock':
        p.box(5, 3, 6, 6, c.steel3).rect(4, 8, 8, 6, c.steel3).box(4, 8, 8, 6, c.ink).px(7, 10, c.ink).px(8, 10, c.ink).px(7, 11, c.ink);
        break;
      case 'cursor':
      case 'cursorScan': {
        const col = name === 'cursor' ? c.amber3 : c.teal3;
        p.rect(7, 1, 2, 4, col).rect(7, 11, 2, 4, col).rect(1, 7, 4, 2, col).rect(11, 7, 4, 2, col).rect(7, 7, 2, 2, c.white);
        break;
      }
    }
    return p.dataURL();
  },
};

export { hexStr, shade };
