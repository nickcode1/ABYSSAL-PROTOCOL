import * as THREE from 'three';
import { stepped } from '../graphics/materials';

/** A place that emits light. Owners may animate `intensity`/`color` every frame. */
export interface LightSource {
  pos: THREE.Vector3;
  color: THREE.Color;
  intensity: number;
  distance: number;
  decay?: number;
  /** 0 = steady. Otherwise a seed: the lamp drops out briefly on a stepped clock (more often as the station fails). */
  flicker?: number;
  /** Large sources (magma, core) win ties against small wall lamps. */
  priority?: number;
}

/** Stepped flicker shared by lamps and their bulbs, so a dimming bulb and its light stay in sync. */
export function flickerDim(t: number, seed: number, stage: number): boolean {
  const st = stepped(t, 10);
  const n = Math.sin(st * 13.1 + seed) * Math.sin(st * 7.3 + seed * 2.1);
  return n > 0.93 - 0.08 * (stage - 1);
}

/**
 * The station has far more lamps than a forward renderer can light at once, so
 * a fixed pool of real PointLights is handed to whichever sources are nearest
 * the player. The light count never changes (no shader recompiles); lights
 * fade in when re-assigned so the swap at the edge of the screen never pops.
 */
export class LightPool {
  readonly lights: THREE.PointLight[] = [];
  private assigned: (LightSource | null)[] = [];
  private fade: number[] = [];
  private timer = 0;
  stageIntensity = 1;

  constructor(
    scene: THREE.Scene,
    readonly sources: LightSource[],
    count = 12,
  ) {
    for (let i = 0; i < count; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 1, 1.6);
      l.castShadow = false;
      scene.add(l);
      this.lights.push(l);
      this.assigned.push(null);
      this.fade.push(0);
    }
  }

  update(t: number, dt: number, focus: THREE.Vector3): void {
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer = 0.2;
      this.reassign(focus);
    }
    for (let i = 0; i < this.lights.length; i++) {
      const l = this.lights[i];
      const s = this.assigned[i];
      if (!s) {
        l.intensity = 0;
        continue;
      }
      this.fade[i] = Math.min(1, this.fade[i] + dt * 4);
      const dim = s.flicker ? flickerDim(t, s.flicker, this.stageIntensity) : false;
      l.intensity = s.intensity * (dim ? 0.2 : 1) * this.fade[i];
      l.color.copy(s.color);
      l.position.copy(s.pos);
    }
  }

  private reassign(focus: THREE.Vector3): void {
    const n = this.lights.length;
    const ranked = this.sources
      .filter((s) => s.intensity > 0)
      .map((s) => ({ s, d: s.pos.distanceTo(focus) - s.distance * 0.35 - (s.priority ?? 0) }))
      .filter((x) => x.d < 24)
      .sort((a, b) => a.d - b.d)
      .slice(0, n)
      .map((x) => x.s);
    const want = new Set(ranked);
    const free: number[] = [];
    for (let i = 0; i < n; i++) {
      const s = this.assigned[i];
      if (s && want.has(s)) want.delete(s);
      else {
        this.assigned[i] = null;
        free.push(i);
      }
    }
    for (const s of want) {
      const i = free.shift();
      if (i === undefined) break;
      const l = this.lights[i];
      this.assigned[i] = s;
      this.fade[i] = 0;
      l.distance = s.distance;
      l.decay = s.decay ?? 1.6;
      l.position.copy(s.pos);
    }
  }
}
