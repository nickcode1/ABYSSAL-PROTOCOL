import type * as THREE from 'three';
import { CELL, DOOR_CHARS, type ChunkId } from '../data/maps';
import type { Blip } from '../systems/Tracker';
import type { Station } from '../world/Station';
import { $ } from './dom';

/** Game pixels per map cell, and the visible window size (game pixels). */
const PX = 3;
const VIEW_W = 104;
const VIEW_H = 60;

/** Minimal wireframe palette (art-direction brief): dark fills, 1 px outlines, practical-light accents. */
const COL = {
  bg: '#070B0E',
  floor: '#0E171D',
  floorHi: '#0E171D',
  wall: '#566360',
  window: '#6E827E',
  pit: '#4E2A1E',
  lockedDoor: '#9E2A22',
  openDoor: '#4E9A62',
  player: '#B87D3B',
  playerCore: '#DCE8E2',
  crew: '#B8D4CE',
  water: '#17262E',
  pool: '#0E171D',
  vine: '#5e5070',
  seabed: '#0b1317',
  seabedHi: '#0b1317',
  rock: '#283333',
  coral: '#3A4443',
  camera: '#9E2A22',
  blip: '#E0453A',
  blipCore: '#FFB8A8',
  sweep: 'rgba(224, 69, 58, 0.3)',
};

/**
 * Corner minimap drawn from the station's ASCII grids as a minimal wireframe:
 * rooms are near-black fills traced by 1 px outlines. Wings appear once you've
 * set foot in them; doors show red while sealed and green once open.
 * Rendered at game-pixel resolution and upscaled with the rest of the HUD.
 */
export class Minimap {
  private canvas = $<HTMLCanvasElement>('minimap');
  private ctx: CanvasRenderingContext2D;
  private base = document.createElement('canvas');
  private bctx: CanvasRenderingContext2D;
  /** Sections appear as you enter them (the run starts in Docking Bay 04). */
  private explored = new Set<ChunkId>();
  private minC = 0;
  private minR = 0;
  private dirty = true;
  private baseTimer = 0;
  private drawTimer = 0;

  constructor(private station: Station) {
    this.canvas.width = VIEW_W;
    this.canvas.height = VIEW_H;
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.imageSmoothingEnabled = false;
    let maxC = -Infinity;
    let maxR = -Infinity;
    this.minC = Infinity;
    this.minR = Infinity;
    for (const l of station.levels) {
      this.minC = Math.min(this.minC, l.offC);
      this.minR = Math.min(this.minR, l.offR);
      maxC = Math.max(maxC, l.offC + l.cols);
      maxR = Math.max(maxR, l.offR + l.rows);
    }
    this.base.width = (maxC - this.minC) * PX;
    this.base.height = (maxR - this.minR) * PX;
    this.bctx = this.base.getContext('2d')!;
  }

  reveal(id: ChunkId): void {
    if (this.explored.has(id)) return;
    this.explored.add(id);
    this.dirty = true;
  }

  isExplored(id: ChunkId): boolean {
    return this.explored.has(id);
  }

  private drawBase(): void {
    const g = this.bctx;
    g.clearRect(0, 0, this.base.width, this.base.height);
    for (const l of this.station.levels) {
      if (!this.explored.has(l.id)) continue;
      for (let r = 0; r < l.rows; r++)
        for (let c = 0; c < l.cols; c++) {
          const ch = l.cell(c, r);
          if (ch === ' ') continue;
          const x = (c + l.offC - this.minC) * PX;
          const y = (r + l.offR - this.minR) * PX;
          let col: string | null = null;
          const outside = l.theme === 'exterior';
          if (outside) col = ch === 'r' ? COL.rock : ch === 'y' ? COL.coral : ch === '+' ? COL.wall : (c + r) % 2 ? COL.seabed : COL.seabedHi;
          else if (ch === '%' || ch === 's' || ch === 'h') col = COL.pool;
          else if (ch === '/') col = l.isSolid(c, r) ? COL.vine : COL.floor;
          else if ((ch === ':' || ch === '&') && l.flood < 2) col = ch === '&' && l.flood < 1 ? COL.pool : COL.water;
          else if (ch === '@') col = COL.camera;
          else if (!l.isSolid(c, r)) col = (c + r) % 2 ? COL.floor : COL.floorHi;
          else if (ch === '~' || ch === '_') col = COL.pit;
          else if (ch === '"') col = COL.window;
          else if (DOOR_CHARS.has(ch)) col = COL.lockedDoor;
          else if (ch === 'G') col = COL.wall;
          // Walls and windows aren't filled: they become 1 px outlines below.
          if (!col) continue;
          g.fillStyle = col;
          g.fillRect(x, y, PX, PX);
        }
      // Wireframe pass: trace every walkable cell's edge against wall, window or void.
      if (l.theme !== 'exterior') {
        for (let r = 0; r < l.rows; r++)
          for (let c = 0; c < l.cols; c++) {
            const ch = l.cell(c, r);
            if (ch === ' ' || (l.isSolid(c, r) && !DOOR_CHARS.has(ch) && ch !== '%' && ch !== 's' && ch !== 'h' && ch !== '&' && ch !== '/' && ch !== '~' && ch !== '_')) continue;
            const x = (c + l.offC - this.minC) * PX;
            const y = (r + l.offR - this.minR) * PX;
            for (const [dc, dr] of [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
            ] as const) {
              const nb = l.cell(c + dc, r + dr);
              const wall = nb === ' ' || nb === '#' || nb === 'W' || nb === 'H' || nb === '@';
              if (!wall) continue;
              g.fillStyle = nb === 'W' ? COL.window : COL.wall;
              if (dc === 1) g.fillRect(x + PX - 1, y, 1, PX);
              else if (dc === -1) g.fillRect(x, y, 1, PX);
              else if (dr === 1) g.fillRect(x, y + PX - 1, PX, 1);
              else g.fillRect(x, y, PX, 1);
            }
          }
      }
      for (const d of l.doors) {
        if (d.open < 1) continue;
        g.fillStyle = COL.openDoor;
        g.fillRect((d.local[0] + l.offC - this.minC) * PX, (d.local[1] + l.offR - this.minR) * PX, PX, PX);
      }
    }
  }

  /** Called every frame; redraws at ~12 FPS (base layer once a second or when a wing is revealed). */
  update(dt: number, player: THREE.Vector3, aim: THREE.Vector3, crew: THREE.Vector3[], noise = 0, tracker: { blips: Blip[]; range: number } | null = null): void {
    this.baseTimer -= dt;
    if (this.dirty || this.baseTimer <= 0) {
      this.drawBase();
      this.dirty = false;
      this.baseTimer = 1;
    }
    this.drawTimer -= dt;
    if (this.drawTimer > 0) return;
    this.drawTimer = 1 / 12;
    const toPx = (v: THREE.Vector3) => [(v.x / CELL - this.minC + 0.5) * PX, (v.z / CELL - this.minR + 0.5) * PX];
    const [px, py] = toPx(player);
    const ox = Math.round(Math.min(Math.max(px - VIEW_W / 2, 0), Math.max(0, this.base.width - VIEW_W)));
    const oy = Math.round(Math.min(Math.max(py - VIEW_H / 2, -VIEW_H / 4), Math.max(0, this.base.height - VIEW_H)));
    const g = this.ctx;
    g.fillStyle = COL.bg;
    g.fillRect(0, 0, VIEW_W, VIEW_H);
    g.drawImage(this.base, -ox, -oy);
    for (const p of crew) {
      const [cx, cy] = toPx(p);
      g.fillStyle = COL.crew;
      g.fillRect(Math.round(cx - ox) - 1, Math.round(cy - oy) - 1, 2, 2);
    }
    const x = Math.round(px - ox);
    const y = Math.round(py - oy);
    if (tracker) this.drawTracker(tracker, x, y, ox, oy);
    // facing tick
    g.fillStyle = COL.player;
    g.fillRect(x - 2, y - 2, 5, 5);
    g.fillRect(x + Math.round(aim.x * 4) - 1, y + Math.round(aim.z * 4) - 1, 2, 2);
    g.fillStyle = COL.playerCore;
    g.fillRect(x - 1, y - 1, 3, 3);
    if (noise > 0.02) this.drawStatic(noise);
  }

  /** Motion tracker: a faint range ring with a rotating sweep tick, and a red blip per moving return (ghosts look the same). */
  private drawTracker(tracker: { blips: Blip[]; range: number }, x: number, y: number, ox: number, oy: number): void {
    const g = this.ctx;
    const rPx = (tracker.range / CELL) * PX;
    g.fillStyle = COL.sweep;
    const steps = 48;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      g.fillRect(Math.round(x + Math.cos(a) * rPx), Math.round(y + Math.sin(a) * rPx), 1, 1);
    }
    const sweep = (performance.now() / 1000) * 2.2;
    for (let k = 1; k < rPx; k += 2) g.fillRect(Math.round(x + Math.cos(sweep) * k), Math.round(y + Math.sin(sweep) * k), 1, 1);
    for (const b of tracker.blips) {
      const bx = Math.round(((b.x / CELL - this.minC + 0.5) * PX) - ox);
      const by = Math.round(((b.z / CELL - this.minR + 0.5) * PX) - oy);
      g.globalAlpha = Math.max(0.25, b.life);
      g.fillStyle = COL.blip;
      g.fillRect(bx - 1, by - 1, 3, 3);
      if (b.life > 0.6) {
        g.fillStyle = COL.blipCore;
        g.fillRect(bx, by, 1, 1);
      }
    }
    g.globalAlpha = 1;
  }

  /** Interference: speckle, torn scanlines and, in a strong field, the map dropping out to NO SIGNAL. */
  private drawStatic(noise: number): void {
    const g = this.ctx;
    if (noise > 0.55 && Math.random() < (noise - 0.55) * 1.6) {
      g.fillStyle = COL.bg;
      g.fillRect(0, 0, VIEW_W, VIEW_H);
      g.fillStyle = COL.player;
      g.font = '8px monospace';
      g.textAlign = 'center';
      g.fillText('NO SIGNAL', VIEW_W / 2, VIEW_H / 2 + 3);
    }
    const dots = Math.round(noise * VIEW_W * VIEW_H * 0.12);
    for (let i = 0; i < dots; i++) {
      g.fillStyle = Math.random() < 0.5 ? 'rgba(184,212,206,0.55)' : 'rgba(7,11,14,0.8)';
      g.fillRect(Math.floor(Math.random() * VIEW_W), Math.floor(Math.random() * VIEW_H), 1, 1);
    }
    const tears = Math.floor(noise * 4 * Math.random());
    for (let i = 0; i < tears; i++) {
      const y = Math.floor(Math.random() * VIEW_H);
      const h = 1 + Math.floor(Math.random() * 3);
      g.drawImage(this.canvas, 0, y, VIEW_W, h, Math.round((Math.random() - 0.5) * 10 * noise), y, VIEW_W, h);
    }
  }
}
