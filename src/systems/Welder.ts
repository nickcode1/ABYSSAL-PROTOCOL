import * as THREE from 'three';
import { BurstParticles } from '../world/Particles';

export interface WeldPoint {
  id: string;
  pos: THREE.Vector3;
  label: string;
  /** Seconds of in-zone heat needed to finish. */
  work: number;
  progress: number;
  done: boolean;
  enabled?: () => boolean;
  onComplete: () => void;
}

/** Heat must sit inside this band for the weld to progress. */
export const SWEET_MIN = 0.42;
export const SWEET_MAX = 0.86;
const HEAT_UP = 0.55;
const COOL_DOWN = 0.95;
const REACH = 2.7;

export interface WeldStatus {
  target: WeldPoint | null;
  welding: boolean;
  heat: number;
  inZone: boolean;
}

/**
 * Arc Welder. Hold LMB on a weld point: heat climbs; progress only accrues while
 * heat is in the sweet band, so you feather the trigger. Overheating throws
 * sparks and stings the suit. Repairs conduits, seals leaks, cuts grates.
 */
export class Welder {
  readonly points: WeldPoint[] = [];
  heat = 0;
  private cooldown = 0;
  private sparks: BurstParticles;
  private light: THREE.PointLight;
  private flare: THREE.Mesh;
  private flareMat: THREE.MeshBasicMaterial;
  onOverheat?: (p: WeldPoint) => void;
  onComplete?: (p: WeldPoint) => void;

  constructor(scene: THREE.Scene) {
    this.sparks = new BurstParticles(260, new THREE.Color(0xffd27a), 0.14, 0.6, -10);
    scene.add(this.sparks.points);
    // Always present (intensity 0 when idle) so the light count never changes → no shader recompiles.
    this.light = new THREE.PointLight(0xbfe8ff, 0, 9, 1.6);
    scene.add(this.light);
    this.flareMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.flare = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), this.flareMat);
    this.flare.visible = false;
    scene.add(this.flare);
  }

  get particles(): BurstParticles {
    return this.sparks;
  }

  /**
   * Emergency discharge into something at arm's reach (a drone, a small
   * creature): a burst of sparks and a big jump on the heat needle. Past the
   * top it overheats and the welder locks out while it cools.
   */
  discharge(at: THREE.Vector3): 'ok' | 'overheat' | 'cooling' {
    if (this.cooldown > 0) return 'cooling';
    this.heat += 0.45;
    for (let i = 0; i < 26; i++) this.sparks.emit(at.x, at.y, at.z, (Math.random() - 0.5) * 7, Math.random() * 4, (Math.random() - 0.5) * 7, 0.3 + Math.random() * 0.4);
    if (this.heat < 1) return 'ok';
    this.heat = 0.25;
    this.cooldown = 2.2;
    return 'overheat';
  }

  /** Not locked out by an overheat. */
  heatOk(): boolean {
    return this.cooldown <= 0;
  }

  add(p: Omit<WeldPoint, 'progress' | 'done'> & { done?: boolean }): WeldPoint {
    const wp: WeldPoint = { progress: 0, ...p, done: p.done ?? false };
    this.points.push(wp);
    return wp;
  }

  find(id: string): WeldPoint | undefined {
    return this.points.find((p) => p.id === id);
  }

  /** Nearest unfinished weld point within reach that the player is roughly facing. */
  target(playerPos: THREE.Vector3, aimDir: THREE.Vector3): WeldPoint | null {
    let best: WeldPoint | null = null;
    let bestD = Infinity;
    for (const p of this.points) {
      if (p.done || (p.enabled && !p.enabled())) continue;
      const dx = p.pos.x - playerPos.x;
      const dz = p.pos.z - playerPos.z;
      const d = Math.hypot(dx, dz);
      if (d > REACH) continue;
      const facing = d > 0.3 ? (dx * aimDir.x + dz * aimDir.z) / d : 1;
      if (facing < 0.2) continue;
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  update(dt: number, t: number, equipped: boolean, holding: boolean, playerPos: THREE.Vector3, aimDir: THREE.Vector3): WeldStatus {
    const target = equipped ? this.target(playerPos, aimDir) : null;
    this.cooldown = Math.max(0, this.cooldown - dt);
    const welding = !!target && holding && this.cooldown <= 0;
    if (welding) this.heat += dt * HEAT_UP;
    else this.heat = Math.max(0, this.heat - dt * COOL_DOWN);
    const inZone = this.heat >= SWEET_MIN && this.heat <= SWEET_MAX;

    if (welding && target) {
      if (inZone) target.progress = Math.min(1, target.progress + dt / target.work);
      // Stepped spark bursts + flickering arc light.
      if (Math.floor(t * 20) !== Math.floor((t - dt) * 20)) {
        const n = inZone ? 5 : 2;
        for (let i = 0; i < n; i++)
          this.sparks.emit(target.pos.x, target.pos.y, target.pos.z, (Math.random() - 0.5) * 4, Math.random() * 3, (Math.random() - 0.5) * 4, 0.3 + Math.random() * 0.35);
      }
      this.light.position.copy(target.pos);
      this.light.intensity = Math.floor(t * 15) % 2 ? 14 : 22;
      this.flare.position.copy(target.pos);
      this.flare.visible = true;
      this.flareMat.color.set(inZone ? 0xffffff : 0xffb050);
      if (this.heat >= 1) {
        this.heat = 0.25;
        this.cooldown = 1.1;
        for (let i = 0; i < 30; i++)
          this.sparks.emit(target.pos.x, target.pos.y, target.pos.z, (Math.random() - 0.5) * 8, 1 + Math.random() * 5, (Math.random() - 0.5) * 8, 0.6 + Math.random() * 0.4);
        this.onOverheat?.(target);
      }
      if (target.progress >= 1 && !target.done) {
        target.done = true;
        this.heat = 0;
        this.onComplete?.(target);
        target.onComplete();
      }
    } else {
      this.light.intensity = 0;
      this.flare.visible = false;
    }
    this.sparks.update(dt);
    return { target, welding, heat: this.heat, inZone };
  }
}
