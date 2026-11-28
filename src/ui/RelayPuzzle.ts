import type { AudioEngine } from '../audio/AudioEngine';
import type { Input } from '../core/Input';
import { PAL, PixelCanvas } from '../graphics/PixelTextureGenerator';
import { $ } from './dom';

/** Port bits: N=1 E=2 S=4 W=8. */
type TileType = 'S' | 'T' | 'I' | 'L' | 'Y' | '.';
interface Tile {
  type: TileType;
  rot: number;
  fixed: boolean;
}

const BASE_PORTS: Record<TileType, number> = { S: 2, T: 8, I: 1 | 4, L: 1 | 2, Y: 1 | 2 | 4, '.': 0 };
const DIRS = [
  [0, -1, 1, 4],
  [1, 0, 2, 8],
  [0, 1, 4, 1],
  [-1, 0, 8, 2],
] as const;

function rotPorts(p: number, rot: number): number {
  for (let i = 0; i < rot; i++) p = ((p << 1) | (p >> 3)) & 15;
  return p;
}

/**
 * Hand-authored route from the core feed (S) to the bridge relay (T). Rotations
 * are scrambled per run; decoy tiles fill the rest. Solution path:
 * S(0,0)→L(1,0)→I(1,1)→L(1,2)→Y(2,2)→L(3,2)→L(3,3)→I(4,3)→T(5,3)
 */
const LAYOUT: { type: TileType; rot: number }[][] = [
  [{ type: 'S', rot: 0 }, { type: 'L', rot: 2 }, { type: 'I', rot: 0 }, { type: 'L', rot: 0 }, { type: 'Y', rot: 0 }, { type: 'L', rot: 1 }],
  [{ type: 'L', rot: 0 }, { type: 'I', rot: 0 }, { type: 'L', rot: 3 }, { type: 'I', rot: 1 }, { type: 'L', rot: 2 }, { type: 'I', rot: 0 }],
  [{ type: 'I', rot: 1 }, { type: 'L', rot: 0 }, { type: 'Y', rot: 1 }, { type: 'L', rot: 2 }, { type: 'I', rot: 0 }, { type: 'L', rot: 3 }],
  [{ type: 'L', rot: 1 }, { type: 'Y', rot: 2 }, { type: 'I', rot: 1 }, { type: 'L', rot: 0 }, { type: 'I', rot: 1 }, { type: 'T', rot: 0 }],
];

const iconCache = new Map<string, string>();
function tileIcon(t: Tile, powered: boolean): string {
  const key = `${t.type}${t.rot}${powered}`;
  let url = iconCache.get(key);
  if (url) return url;
  const p = new PixelCanvas(16);
  p.fill(PAL.ink).box(0, 0, 16, 16, PAL.steel1);
  const col = powered ? PAL.teal3 : PAL.steel3;
  const ports = rotPorts(BASE_PORTS[t.type], t.rot);
  if (ports) p.rect(6, 6, 4, 4, col);
  if (ports & 1) p.rect(7, 0, 2, 7, col);
  if (ports & 2) p.rect(9, 7, 7, 2, col);
  if (ports & 4) p.rect(7, 9, 2, 7, col);
  if (ports & 8) p.rect(0, 7, 7, 2, col);
  if (t.type === 'S') p.rect(4, 4, 8, 8, PAL.amber2).rect(6, 6, 4, 4, PAL.amber3);
  if (t.type === 'T') p.box(4, 4, 8, 8, powered ? PAL.green : PAL.red).rect(6, 6, 4, 4, powered ? PAL.green : PAL.red0);
  url = p.dataURL();
  iconCache.set(key, url);
  return url;
}

/** Rotate-the-relays power routing puzzle shown on the Turbine Hall terminal. */
export class RelayPuzzle {
  private root = $('relay');
  private grid = $('relay-grid');
  private status = $('relay-status');
  private tiles: Tile[][] = [];
  private cursor = [0, 0];
  private onClose: ((solved: boolean) => void) | null = null;
  private solved = false;
  private closeTimer = 0;

  constructor(
    private audio: AudioEngine,
    rng: () => number,
  ) {
    this.root.addEventListener('mousedown', (e) => e.stopPropagation());
    this.tiles = LAYOUT.map((row) =>
      row.map((t) => ({ type: t.type, rot: t.type === 'S' || t.type === 'T' ? t.rot : Math.floor(rng() * 4), fixed: t.type === 'S' || t.type === 'T' })),
    );
    // Never start already solved.
    if (this.powered().has('5,3')) this.tiles[1][1].rot = (this.tiles[1][1].rot + 1) % 4;
  }

  get active(): boolean {
    return !!this.onClose;
  }

  open(onClose: (solved: boolean) => void): void {
    this.onClose = onClose;
    this.solved = false;
    this.closeTimer = 0;
    this.root.classList.remove('hidden');
    this.render();
  }

  /** BFS from the source through mutually-connected ports. */
  private powered(): Set<string> {
    const seen = new Set<string>(['0,0']);
    const q = [[0, 0]];
    while (q.length) {
      const [x, y] = q.shift()!;
      const t = this.tiles[y][x];
      const ports = rotPorts(BASE_PORTS[t.type], t.rot);
      for (const [dx, dy, out, back] of DIRS) {
        if (!(ports & out)) continue;
        const nx = x + dx;
        const ny = y + dy;
        const n = this.tiles[ny]?.[nx];
        if (!n || seen.has(`${nx},${ny}`)) continue;
        if (!(rotPorts(BASE_PORTS[n.type], n.rot) & back)) continue;
        seen.add(`${nx},${ny}`);
        q.push([nx, ny]);
      }
    }
    return seen;
  }

  private render(): void {
    const lit = this.powered();
    this.grid.innerHTML = this.tiles
      .map((row, y) =>
        row
          .map(
            (t, x) =>
              `<button class="relay-tile ${t.fixed ? 'fixed' : ''} ${this.cursor[0] === x && this.cursor[1] === y ? 'cur' : ''}" data-x="${x}" data-y="${y}"><img src="${tileIcon(t, lit.has(`${x},${y}`))}" alt="" /></button>`,
          )
          .join(''),
      )
      .join('');
    this.grid.querySelectorAll<HTMLButtonElement>('.relay-tile').forEach((b) =>
      b.addEventListener('click', () => {
        this.cursor = [Number(b.dataset.x), Number(b.dataset.y)];
        this.rotate();
      }),
    );
    this.solved = lit.has('5,3');
    this.status.textContent = this.solved ? 'BRIDGE RELAY POWERED — EXTENDING' : 'ROUTE CORE FEED ▶ BRIDGE RELAY  ·  click / SPACE rotates  ·  ESC exit';
    this.status.classList.toggle('ok', this.solved);
  }

  private rotate(): void {
    if (this.solved) return;
    const t = this.tiles[this.cursor[1]][this.cursor[0]];
    if (t.fixed) return this.audio.deny();
    t.rot = (t.rot + 1) % 4;
    this.audio.beep(1200, 0.03, 0.05, 'square');
    this.render();
    if (this.solved) {
      this.audio.discovery();
      this.closeTimer = 1.4;
    }
  }

  private close(): void {
    this.root.classList.add('hidden');
    const cb = this.onClose;
    this.onClose = null;
    cb?.(this.solved);
  }

  update(dt: number, input: Input): void {
    if (!this.onClose) return;
    if (this.closeTimer > 0) {
      this.closeTimer -= dt;
      if (this.closeTimer <= 0) this.close();
      return;
    }
    const [x, y] = this.cursor;
    const move = (dx: number, dy: number) => {
      this.cursor = [Math.max(0, Math.min(5, x + dx)), Math.max(0, Math.min(3, y + dy))];
      this.audio.uiMove();
      this.render();
    };
    if (input.wasPressed('ArrowLeft', 'KeyA')) move(-1, 0);
    if (input.wasPressed('ArrowRight', 'KeyD')) move(1, 0);
    if (input.wasPressed('ArrowUp', 'KeyW')) move(0, -1);
    if (input.wasPressed('ArrowDown', 'KeyS')) move(0, 1);
    if (input.wasPressed('Space', 'Enter', 'KeyE')) this.rotate();
    if (input.wasPressed('Escape')) this.close();
  }
}
