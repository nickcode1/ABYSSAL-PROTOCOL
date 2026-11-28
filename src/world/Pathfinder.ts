import * as THREE from 'three';
import { CELL } from '../data/maps';
import type { Station } from './Station';

/**
 * Grid A* across the whole station, so crew can walk between wings. Cells are
 * blocked by solid map cells (closed doors included, so routes follow what's
 * actually open) and by props, which are rasterised once from the static
 * colliders. Paths are string-pulled into a few straight legs.
 */
export class Pathfinder {
  private propCells = new Set<string>();

  constructor(private station: Station) {
    for (const s of station.collision.statics) {
      const [minX, minZ, maxX, maxZ] = s.kind === 'box' ? [s.minX, s.minZ, s.maxX, s.maxZ] : [s.x - s.r, s.z - s.r, s.x + s.r, s.z + s.r];
      // Only cells whose centre a prop covers count as blocked (keeps narrow aisles open).
      for (let c = Math.ceil(minX / CELL - 0.5); c <= Math.floor(maxX / CELL + 0.5); c++)
        for (let r = Math.ceil(minZ / CELL - 0.5); r <= Math.floor(maxZ / CELL + 0.5); r++) {
          const x = c * CELL;
          const z = r * CELL;
          const inside = s.kind === 'box' ? x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ : Math.hypot(x - s.x, z - s.z) <= s.r + 0.2;
          if (inside) this.propCells.add(`${c},${r}`);
        }
    }
  }

  private walkable(c: number, r: number): boolean {
    return !this.station.isSolid(c, r) && !this.propCells.has(`${c},${r}`);
  }

  /** World-space waypoints from `from` to `to` (excluding the start), or null if unreachable. */
  find(from: THREE.Vector3, to: THREE.Vector3, maxExpand = 9000): THREE.Vector3[] | null {
    const sc = Math.round(from.x / CELL);
    const sr = Math.round(from.z / CELL);
    let gc = Math.round(to.x / CELL);
    let gr = Math.round(to.z / CELL);
    if (!this.walkable(gc, gr)) {
      // Snap the goal to the nearest walkable neighbour (targets beside consoles, beds…).
      const n = this.nearestWalkable(gc, gr);
      if (!n) return null;
      [gc, gr] = n;
    }
    const key = (c: number, r: number) => (c + 512) * 2048 + (r + 512);
    const open = new MinHeap();
    const g = new Map<number, number>();
    const came = new Map<number, number>();
    const start = key(sc, sr);
    const goal = key(gc, gr);
    g.set(start, 0);
    open.push(start, 0);
    const h = (c: number, r: number) => {
      const dx = Math.abs(c - gc);
      const dr = Math.abs(r - gr);
      return Math.max(dx, dr) + 0.414 * Math.min(dx, dr);
    };
    let expanded = 0;
    while (open.size) {
      const cur = open.pop();
      if (cur === goal) break;
      if (++expanded > maxExpand) return null;
      const c = Math.floor(cur / 2048) - 512;
      const r = (cur % 2048) - 512;
      const gc0 = g.get(cur)!;
      for (let dc = -1; dc <= 1; dc++)
        for (let dr = -1; dr <= 1; dr++) {
          if (!dc && !dr) continue;
          const nc = c + dc;
          const nr = r + dr;
          if (!this.walkable(nc, nr)) continue;
          // No corner cutting.
          if (dc && dr && (!this.walkable(c + dc, r) || !this.walkable(c, r + dr))) continue;
          const k = key(nc, nr);
          const ng = gc0 + (dc && dr ? 1.414 : 1);
          if (ng >= (g.get(k) ?? Infinity)) continue;
          g.set(k, ng);
          came.set(k, cur);
          open.push(k, ng + h(nc, nr));
        }
    }
    if (!g.has(goal)) return null;
    const cells: [number, number][] = [];
    for (let k: number | undefined = goal; k !== undefined && k !== start; k = came.get(k)) cells.push([Math.floor(k / 2048) - 512, (k % 2048) - 512]);
    cells.reverse();
    // String-pull: keep a cell only if the straight line from the last kept point to the next one is blocked.
    const pts: THREE.Vector3[] = [];
    let anchor: [number, number] = [sc, sr];
    for (let i = 0; i < cells.length; i++) {
      const next = cells[i + 1];
      if (!next || !this.clear(anchor, next)) {
        pts.push(new THREE.Vector3(cells[i][0] * CELL, 0, cells[i][1] * CELL));
        anchor = cells[i];
      }
    }
    if (!pts.length) return [this.walkable(Math.round(to.x / CELL), Math.round(to.z / CELL)) ? to.clone().setY(0) : new THREE.Vector3(gc * CELL, 0, gr * CELL)];
    // End exactly on the requested spot when it's walkable, else on the snapped cell.
    if (this.walkable(Math.round(to.x / CELL), Math.round(to.z / CELL))) pts[pts.length - 1].set(to.x, 0, to.z);
    else pts[pts.length - 1].set(gc * CELL, 0, gr * CELL);
    return pts;
  }

  private clear(a: [number, number], b: [number, number]): boolean {
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 3);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      // Sample a little either side of the line so legs keep clear of corners.
      for (const o of [-0.3, 0.3]) {
        const c = a[0] + (b[0] - a[0]) * t + o * Math.sign(b[1] - a[1] || 0);
        const r = a[1] + (b[1] - a[1]) * t + o * Math.sign(a[0] - b[0] || 0);
        if (!this.walkable(Math.round(c), Math.round(r))) return false;
      }
    }
    return true;
  }

  private nearestWalkable(c: number, r: number): [number, number] | null {
    for (let d = 1; d <= 2; d++) for (let dc = -d; dc <= d; dc++) for (let dr = -d; dr <= d; dr++) if (this.walkable(c + dc, r + dr)) return [c + dc, r + dr];
    return null;
  }
}

class MinHeap {
  private k: number[] = [];
  private p: number[] = [];
  get size(): number {
    return this.k.length;
  }
  push(key: number, pri: number): void {
    this.k.push(key);
    this.p.push(pri);
    let i = this.k.length - 1;
    while (i > 0) {
      const j = (i - 1) >> 1;
      if (this.p[j] <= this.p[i]) break;
      [this.k[i], this.k[j]] = [this.k[j], this.k[i]];
      [this.p[i], this.p[j]] = [this.p[j], this.p[i]];
      i = j;
    }
  }
  pop(): number {
    const top = this.k[0];
    const lk = this.k.pop()!;
    const lp = this.p.pop()!;
    if (this.k.length) {
      this.k[0] = lk;
      this.p[0] = lp;
      let i = 0;
      for (;;) {
        const a = 2 * i + 1;
        const b = a + 1;
        let m = i;
        if (a < this.k.length && this.p[a] < this.p[m]) m = a;
        if (b < this.k.length && this.p[b] < this.p[m]) m = b;
        if (m === i) break;
        [this.k[i], this.k[m]] = [this.k[m], this.k[i]];
        [this.p[i], this.p[m]] = [this.p[m], this.p[i]];
        i = m;
      }
    }
    return top;
  }
}
