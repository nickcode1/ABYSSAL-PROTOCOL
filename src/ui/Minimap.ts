import type * as THREE from 'three';
import { CELL, DOOR_CHARS, type ChunkId } from '../data/maps';
import type { Station } from '../world/Station';
import { $ } from './dom';

/** Game pixels per map cell, and the visible window size (game pixels). */
const PX = 3;
const VIEW_W = 120;
const VIEW_H = 70;

const COL = {
  bg: '#07101a',
  floor: '#3c5874',
  floorHi: '#4b6b8a',
  wall: '#7f9db6',
  window: '#5fd2e6',
  pit: '#4a1e10',
  lockedDoor: '#e0453a',
  openDoor: '#4ade80',
  player: '#ffb347',
  playerCore: '#ffffff',
  crew: '#7ef9e6',
  water: '#1d5a78',
  pool: '#0c2c44',
  vine: '#7b3fa8',
  seabed: '#24403c',
  seabedHi: '#2c4a44',
  rock: '#13201f',
  coral: '#3ef0ff',
  camera: '#ff3b2a',
};

/**
 * Corner minimap drawn from the station's ASCII grids. Wings appear once
 * you've set foot in them; doors show red while sealed and green once open.
 * Rendered at game-pixel resolution and upscaled with the rest of the HUD.
 */
export class Minimap {
  private canvas = $<HTMLCanvasElement>('minimap');
  private ctx: CanvasRenderingContext2D;
  private base = document.createElement('canvas');
  private bctx: CanvasRenderingContext2D;
  private explored = new Set<ChunkId>(['atrium']);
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
          else if (ch === 'W' || ch === '"') col = COL.window;
          else if (DOOR_CHARS.has(ch)) col = COL.lockedDoor;
          else if (ch === 'G') col = COL.wall;
          else {
            // only draw walls that border something walkable (clean outlines)
            let edge = false;
            for (let dr = -1; dr <= 1 && !edge; dr++) for (let dc = -1; dc <= 1 && !edge; dc++) if (l.cell(c + dc, r + dr) !== ' ' && !l.isSolid(c + dc, r + dr)) edge = true;
            if (edge) col = COL.wall;
          }
          if (!col) continue;
          g.fillStyle = col;
          g.fillRect(x, y, PX, PX);
        }
      for (const d of l.doors) {
        if (d.open < 1) continue;
        g.fillStyle = COL.openDoor;
        g.fillRect((d.local[0] + l.offC - this.minC) * PX, (d.local[1] + l.offR - this.minR) * PX, PX, PX);
      }
    }
  }

  /** Called every frame; redraws at ~12 FPS (base layer once a second or when a wing is revealed). */
  update(dt: number, player: THREE.Vector3, aim: THREE.Vector3, crew: THREE.Vector3[]): void {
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
    // facing tick
    g.fillStyle = COL.player;
    g.fillRect(x - 2, y - 2, 5, 5);
    g.fillRect(x + Math.round(aim.x * 4) - 1, y + Math.round(aim.z * 4) - 1, 2, 2);
    g.fillStyle = COL.playerCore;
    g.fillRect(x - 1, y - 1, 3, 3);
  }
}
