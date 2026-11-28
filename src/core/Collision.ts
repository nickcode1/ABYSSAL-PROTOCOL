import * as THREE from 'three';

/**
 * 2D collision on the X–Z ground plane. The world is a grid of solid cells plus
 * a list of static prop colliders (circles and AABBs). Actors are circles.
 */
export interface CircleCollider {
  kind: 'circle';
  x: number;
  z: number;
  r: number;
}
export interface BoxCollider {
  kind: 'box';
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}
export type StaticCollider = CircleCollider | BoxCollider;

export class CollisionWorld {
  readonly statics: StaticCollider[] = [];

  constructor(
    private readonly cellSize: number,
    private readonly isSolidCell: (col: number, row: number) => boolean,
  ) {}

  addCircle(x: number, z: number, r: number): void {
    this.statics.push({ kind: 'circle', x, z, r });
  }

  addBox(cx: number, cz: number, w: number, d: number): void {
    this.statics.push({ kind: 'box', minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2 });
  }

  /** Pushes the circle at `pos` out of all solid geometry. Mutates `pos`. Returns true if it collided. */
  resolve(pos: THREE.Vector3, radius: number): boolean {
    let hit = false;
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      const cs = this.cellSize;
      const c0 = Math.floor((pos.x - radius) / cs + 0.5);
      const c1 = Math.floor((pos.x + radius) / cs + 0.5);
      const r0 = Math.floor((pos.z - radius) / cs + 0.5);
      const r1 = Math.floor((pos.z + radius) / cs + 0.5);
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          if (!this.isSolidCell(c, r)) continue;
          const minX = c * cs - cs / 2;
          const minZ = r * cs - cs / 2;
          if (pushOutOfBox(pos, radius, minX, minZ, minX + cs, minZ + cs)) moved = true;
        }
      }
      for (const s of this.statics) {
        if (s.kind === 'circle') {
          if (pushOutOfCircle(pos, radius, s.x, s.z, s.r)) moved = true;
        } else if (pushOutOfBox(pos, radius, s.minX, s.minZ, s.maxX, s.maxZ)) moved = true;
      }
      if (!moved) break;
      hit = true;
    }
    return hit;
  }
}

function pushOutOfBox(p: THREE.Vector3, r: number, minX: number, minZ: number, maxX: number, maxZ: number): boolean {
  const cx = Math.max(minX, Math.min(p.x, maxX));
  const cz = Math.max(minZ, Math.min(p.z, maxZ));
  let dx = p.x - cx;
  let dz = p.z - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return false;
  if (d2 > 1e-8) {
    const d = Math.sqrt(d2);
    const push = r - d;
    p.x += (dx / d) * push;
    p.z += (dz / d) * push;
  } else {
    // Centre is inside the box: eject along the shallowest axis.
    const left = p.x - minX;
    const right = maxX - p.x;
    const top = p.z - minZ;
    const bottom = maxZ - p.z;
    const m = Math.min(left, right, top, bottom);
    if (m === left) p.x = minX - r;
    else if (m === right) p.x = maxX + r;
    else if (m === top) p.z = minZ - r;
    else p.z = maxZ + r;
  }
  return true;
}

function pushOutOfCircle(p: THREE.Vector3, r: number, x: number, z: number, cr: number): boolean {
  const dx = p.x - x;
  const dz = p.z - z;
  const min = r + cr;
  const d2 = dx * dx + dz * dz;
  if (d2 >= min * min) return false;
  const d = Math.sqrt(d2) || 1e-4;
  p.x = x + (dx / d) * min;
  p.z = z + (dz / d) * min;
  return true;
}

/** Circle-vs-circle separation between two moving actors (splits the correction). */
export function separateActors(a: THREE.Vector3, ar: number, b: THREE.Vector3, br: number, bMovable: boolean): void {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  const min = ar + br;
  const d2 = dx * dx + dz * dz;
  if (d2 >= min * min || d2 < 1e-8) return;
  const d = Math.sqrt(d2);
  const push = (min - d) / (bMovable ? 2 : 1);
  a.x += (dx / d) * push;
  a.z += (dz / d) * push;
  if (bMovable) {
    b.x -= (dx / d) * push;
    b.z -= (dz / d) * push;
  }
}
