import * as THREE from 'three';
import { CollisionWorld } from '../core/Collision';
import { CELL, CHUNKS, type ChunkId } from '../data/maps';
import { Level } from './Level';
import type { LightSource } from './LightPool';

/**
 * The whole station: every chunk (Atrium, wings) built at its offset in one
 * continuous space with a single collision grid, so you walk between wings
 * without loading screens.
 */
export class Station {
  readonly group = new THREE.Group();
  readonly collision: CollisionWorld;
  readonly levels: Level[];

  constructor() {
    this.collision = new CollisionWorld(CELL, (c, r) => this.isSolid(c, r));
    this.levels = CHUNKS.map((def) => new Level(def, this.collision));
    for (const l of this.levels) this.group.add(l.group);
  }

  level(id: ChunkId): Level {
    return this.levels.find((l) => l.id === id)!;
  }

  /** Station-space cell query: the first chunk with a non-void cell there decides. */
  isSolid(c: number, r: number): boolean {
    for (const l of this.levels) {
      const lc = c - l.offC;
      const lr = r - l.offR;
      if (l.cell(lc, lr) !== ' ') return l.isSolid(lc, lr);
    }
    return true;
  }

  /** Which chunk the given world position is in (for objectives, ambience, saves). */
  chunkAt(p: THREE.Vector3): Level | null {
    const c = Math.round(p.x / CELL);
    const r = Math.round(p.z / CELL);
    for (const l of this.levels) if (l.cell(c - l.offC, r - l.offR) !== ' ') return l;
    return null;
  }

  /** Every light emitter in every wing (fed to the shared LightPool). */
  get lightSources(): LightSource[] {
    return this.levels.flatMap((l) => l.lightSources);
  }

  bounds(): THREE.Box2 {
    const b = new THREE.Box2();
    for (const l of this.levels) b.union(l.bounds());
    return b;
  }

  center(): THREE.Vector3 {
    const c = this.bounds().getCenter(new THREE.Vector2());
    return new THREE.Vector3(c.x, 0, c.y);
  }

  update(t: number, dt: number): void {
    for (const l of this.levels) l.update(t, dt);
  }

  set stageIntensity(v: number) {
    for (const l of this.levels) l.stageIntensity = v;
  }
}
