import * as THREE from 'three';

/**
 * Deep-sea palette shared by every generated texture, so the whole game reads
 * as one cohesive retro image. Keep additions here, never inline hex in draws.
 */
export const PAL = {
  void: '#050b14',
  abyss: '#0a1626',
  deep: '#10243a',
  navy: '#173453',
  ink: '#0b0f14',
  black: '#18181b',
  steel0: '#1b2430',
  steel1: '#2a3646',
  steel2: '#3d4b5e',
  steel3: '#5a6b80',
  steel4: '#8597ab',
  steel5: '#c3d0dc',
  white: '#f4f8fb',
  teal0: '#0b3b45',
  teal1: '#137a7f',
  teal2: '#2ec4b6',
  teal3: '#7ef9e6',
  amber0: '#7a3d0a',
  amber1: '#d97706',
  amber2: '#f59e0b',
  amber3: '#fcd34d',
  rust0: '#4a2a1a',
  rust1: '#8b4a2b',
  red0: '#7a1a14',
  red: '#e0453a',
  violet0: '#4c1d95',
  violet: '#a855f7',
  green0: '#14532d',
  green: '#4ade80',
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
    tmp.ctx.font = `${bold ? 'bold ' : ''}${size}px "Pixelify Sans", ui-monospace, monospace`;
    tmp.ctx.textAlign = align;
    tmp.ctx.textBaseline = 'alphabetic';
    tmp.ctx.fillStyle = '#fff';
    tmp.ctx.fillText(str, x, y);
    const data = tmp.ctx.getImageData(0, 0, this.w, this.h).data;
    this.ctx.fillStyle = c;
    for (let j = 0; j < this.h; j++) for (let i = 0; i < this.w; i++) if (data[(j * this.w + i) * 4 + 3] > 120) this.ctx.fillRect(i, j, 1, 1);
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
  /** 32×32 riveted deck plate with scuffs and a little rust. */
  deck(variant = 0): THREE.CanvasTexture {
    return cached(`deck-${variant}`, () => {
      const p = new PixelCanvas(32);
      const r = seeded(11 + variant * 31);
      p.fill(PAL.steel2);
      // A few large scuff patches read better at 360p than per-pixel noise.
      if (variant === 1) p.rect(6, 18, 5, 2, PAL.steel3).rect(20, 8, 4, 2, PAL.steel3).rect(14, 25, 6, 1, PAL.steel1);
      p.speckle(PAL.steel3, 10, r, 3, 3, 26, 26).speckle(PAL.steel1, 8, r, 3, 3, 26, 26);
      p.box(0, 0, 32, 32, PAL.steel0);
      p.bevel(1, 1, 30, 30, PAL.steel4, PAL.steel1);
      // diamond tread
      for (let y = 6; y < 27; y += 5) for (let x = 6 + ((y / 5) % 2) * 2; x < 27; x += 5) p.px(x, y, PAL.steel1).px(x + 1, y, PAL.steel3);
      for (const [x, y] of [
        [3, 3],
        [28, 3],
        [3, 28],
        [28, 28],
      ])
        p.px(x, y, PAL.steel5).px(x + 1, y + 1, PAL.steel0);
      if (variant === 2) p.rect(22, 21, 3, 2, PAL.rust1).px(23, 23, PAL.rust0).px(24, 20, PAL.rust0).rect(5, 8, 2, 1, PAL.rust1);
      return p.texture();
    });
  },

  /** 32×32 drainage grate glowing faintly from beneath. */
  grate(): THREE.CanvasTexture {
    return cached('grate', () => {
      const p = new PixelCanvas(32);
      p.fill(PAL.rust0);
      for (let y = 3; y < 30; y += 4) p.rect(3, y, 26, 2, PAL.amber0);
      for (let y = 3; y < 30; y += 4) p.rect(3, y, 26, 1, PAL.ink);
      for (let x = 2; x < 31; x += 7) p.rect(x, 2, 2, 28, PAL.steel3);
      p.box(0, 0, 32, 32, PAL.steel0).bevel(1, 1, 30, 30, PAL.steel4, PAL.steel1);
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

  /** 32×32 hull panel: recessed seams, bolts, one indicator LED. */
  wall(): THREE.CanvasTexture {
    return cached('wall', () => {
      const p = new PixelCanvas(32);
      const r = seeded(5);
      p.fill(PAL.steel2);
      p.speckle(PAL.steel3, 10, r).speckle(PAL.steel1, 8, r);
      p.rect(0, 10, 32, 1, PAL.steel0).rect(0, 11, 32, 1, PAL.steel4);
      p.rect(0, 23, 32, 1, PAL.steel0).rect(0, 24, 32, 1, PAL.steel4);
      p.rect(15, 0, 1, 32, PAL.steel0).rect(16, 0, 1, 32, PAL.steel3);
      for (const y of [2, 13, 26]) for (const x of [2, 12, 19, 29]) p.px(x, y, PAL.steel5).px(x, y + 1, PAL.steel0);
      // vent slats
      for (let i = 0; i < 4; i++) p.rect(4, 15 + i * 2, 8, 1, PAL.ink);
      p.rect(22, 16, 3, 2, PAL.teal2).px(22, 16, PAL.teal3);
      p.box(0, 0, 32, 32, PAL.steel1);
      return p.texture();
    });
  },

  wallTop(): THREE.CanvasTexture {
    return cached('wallTop', () => {
      const p = new PixelCanvas(16);
      p.fill(PAL.steel2).bevel(0, 0, 16, 16, PAL.steel3, PAL.steel0);
      for (let x = 2; x < 14; x += 4) p.px(x, 7, PAL.steel0).px(x, 8, PAL.steel4);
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

  /** Door panel with seam, warning stripe and a status lamp row. */
  door(lamp: Rgb): THREE.CanvasTexture {
    return cached(`door-${lamp}`, () => {
      const p = new PixelCanvas(32);
      p.fill(PAL.steel3).bevel(0, 0, 32, 32, PAL.steel4, PAL.steel1);
      p.rect(15, 0, 2, 32, PAL.ink);
      for (let x = 0; x < 32; x++) p.px(x, 24 + ((x >> 2) % 2), x % 4 < 2 ? PAL.amber1 : PAL.black);
      p.rect(0, 25, 32, 4, PAL.amber1);
      for (let x = 0; x < 32; x += 6) p.rect(x, 25, 3, 4, PAL.black);
      p.rect(11, 3, 10, 2, lamp);
      p.rect(6, 9, 4, 10, PAL.steel2).rect(22, 9, 4, 10, PAL.steel2);
      return p.texture();
    });
  },

  /** Short silt tile for the seabed (repeated). */
  silt(): THREE.CanvasTexture {
    return cached('silt', () => {
      const p = new PixelCanvas(16);
      const r = seeded(9);
      p.fill('#123540').speckle('#1a4652', 40, r).speckle('#0c2730', 40, r).speckle(PAL.teal1, 3, r);
      return p.texture([90, 90]);
    });
  },

  rock(): THREE.CanvasTexture {
    return cached('rock', () => {
      const p = new PixelCanvas(16);
      const r = seeded(21);
      p.fill('#1f3b42').speckle('#2a4d55', 50, r).speckle('#13282e', 50, r).speckle(PAL.teal1, 2, r);
      return p.texture();
    });
  },

  /** 32×32 magma, two frames for a stepped bubbling animation. */
  magma(frame = 0): THREE.CanvasTexture {
    return cached(`magma-${frame}`, () => {
      const p = new PixelCanvas(32);
      const r = seeded(77 + frame * 13);
      p.fill(PAL.rust1);
      for (let i = 0; i < 9; i++) {
        const x = Math.floor(r() * 28);
        const y = Math.floor(r() * 28);
        p.rect(x, y, 4 + Math.floor(r() * 4), 2 + Math.floor(r() * 3), PAL.amber1);
      }
      p.speckle(PAL.amber2, 40, r).speckle(PAL.amber3, 14, r).speckle(PAL.red0, 30, r);
      // dark cooled crust veins
      for (let i = 0; i < 3; i++) {
        let x = Math.floor(r() * 32);
        for (let y = 0; y < 32; y++) {
          p.px(x, y, PAL.rust0);
          x = (x + (r() < 0.5 ? -1 : 1) + 32) % 32;
        }
      }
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
      const p = new PixelCanvas(96, 30);
      p.box(0, 0, 96, 30, color).box(2, 2, 92, 26, color);
      p.text(title, 48, 16, color, 13, 'center');
      p.text(sub, 48, 25, color, 7, 'center', false);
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

  /** Brass diving-helmet shell with rivets (player). */
  helmet(): THREE.CanvasTexture {
    return cached('helmet', () => {
      const p = new PixelCanvas(16);
      p.fill('#d6dde3');
      p.rect(0, 0, 16, 2, PAL.white).rect(0, 13, 16, 3, PAL.steel4);
      for (let x = 1; x < 16; x += 3) p.px(x, 11, PAL.amber1);
      p.rect(0, 6, 16, 1, PAL.steel4);
      return p.texture();
    });
  },

  // ---- UI -------------------------------------------------------------------

  /** 32×32 bust portrait drawn from a crew palette, as a data URL for the HUD. */
  portrait(look: PixelLook, opts: { helmet?: boolean; hat?: 'cap' | 'bun' | 'none'; glasses?: boolean } = {}): string {
    const p = new PixelCanvas(32);
    p.fill(PAL.deep);
    p.dither(0, 0, 32, 32, PAL.navy, 0.5);
    const suit = hexStr(look.suit);
    const acc = hexStr(look.accent);
    p.rect(4, 24, 24, 8, suit).rect(4, 24, 24, 2, acc).rect(15, 26, 2, 6, shade(look.suit, 0.6));
    if (opts.helmet) {
      p.rect(7, 5, 18, 18, '#d6dde3').box(7, 5, 18, 18, PAL.steel3);
      p.rect(10, 9, 12, 10, PAL.teal0).box(10, 9, 12, 10, PAL.amber1).rect(12, 11, 3, 2, PAL.teal3);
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
  icon(name: 'scanner' | 'welder' | 'tether' | 'suit' | 'lock' | 'cursor' | 'cursorScan'): string {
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
      case 'suit':
        p.rect(4, 2, 8, 7, '#d6dde3').rect(6, 4, 4, 3, c.teal1).rect(3, 9, 10, 6, c.amber1).box(4, 2, 8, 7, c.ink);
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
