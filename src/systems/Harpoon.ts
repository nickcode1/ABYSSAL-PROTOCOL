import * as THREE from 'three';
import { hdr, toon } from '../graphics/materials';
import { BurstParticles } from '../world/Particles';

/** How far a bolt flies before the line runs out (world units). */
export const HARPOON_RANGE = 14;
const SPEED = 32;
/** Sub-step for hit tests, so a fast bolt never skips a thin wall or a small creature. */
const SUB = 0.25;
const REEL_SPEED = 40;
const RELOAD = 1.1;
/** Haul: speed, how close to the bolt it stops, and the longest a haul may last. */
export const HAUL_SPEED = 13;
export const HAUL_STOP = 0.9;
export const HAUL_MAX = 1.4;

export type HarpoonState = 'ready' | 'flying' | 'hauling' | 'reeling' | 'reload';

/** What a bolt struck along the way (answered by the game: fauna, drones, crew). */
export type BoltHit = 'kill' | 'glance' | null;

export interface HarpoonWorld {
  /** Is this point inside something solid (wall, door, rock)? */
  solid: (p: THREE.Vector3) => boolean;
  /** Creatures, drones, crew at a point: a kill (small creature), a glance (armour, drones, people) or nothing. */
  hit: (p: THREE.Vector3) => BoltHit;
}

/**
 * The harpoon (docs/M6-BASELINE-THREATS.md §3.2b): a compressed-gas bolt on
 * a line. Into a small creature it kills (a vitrel, a flipped thermopod);
 * off armour, a drone or a person it glances away harmlessly. Into a solid
 * surface it bites and the line hauls the diver across, which `Game` runs
 * through normal collision so it never skips a sealed door or a pit. Then
 * it reels in and reloads. Loud: the shot and the bite are noises.
 */
export class Harpoon {
  state: HarpoonState = 'ready';
  readonly sparks: BurstParticles;
  /** Where the bolt bit (the haul target). */
  readonly anchor = new THREE.Vector3();
  /** The last shot's outcome, for the debug readout. */
  last = '-';
  private bolt: THREE.Mesh;
  private line: THREE.Mesh;
  private pos = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private travelled = 0;
  private reload = 0;
  haulT = 0;
  onFire?: () => void;
  onBite?: (at: THREE.Vector3) => void;
  onKill?: (at: THREE.Vector3) => void;
  onGlance?: (at: THREE.Vector3) => void;
  onMiss?: () => void;
  onReady?: () => void;

  constructor(scene: THREE.Scene) {
    this.bolt = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.55).translate(0, 0, -0.27), hdr(0xd8e4e0, 1.8));
    this.line = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 1).translate(0, 0, 0.5), toon({ color: 0x9a8a6a, emissive: 0x2a2010 }));
    this.bolt.visible = this.line.visible = false;
    this.sparks = new BurstParticles(80, new THREE.Color(0xe8eef0), 0.12, 0.5, -6);
    scene.add(this.bolt, this.line, this.sparks.points);
  }

  get ready(): boolean {
    return this.state === 'ready';
  }

  get hauling(): boolean {
    return this.state === 'hauling';
  }

  fire(hand: THREE.Vector3, aimDir: THREE.Vector3): boolean {
    if (this.state !== 'ready') return false;
    this.pos.copy(hand);
    this.dir.set(aimDir.x, 0, aimDir.z).normalize();
    this.travelled = 0;
    this.state = 'flying';
    this.onFire?.();
    return true;
  }

  /** The haul is over (arrived, blocked, or timed out): reel in. */
  release(): void {
    if (this.state === 'hauling') this.state = 'reeling';
  }

  private burst(at: THREE.Vector3, n: number): void {
    for (let i = 0; i < n; i++) this.sparks.emit(at.x, at.y, at.z, (Math.random() - 0.5) * 5, Math.random() * 3, (Math.random() - 0.5) * 5, 0.25 + Math.random() * 0.3);
  }

  update(dt: number, hand: THREE.Vector3, world: HarpoonWorld): void {
    this.sparks.update(dt);
    if (this.state === 'flying') {
      let left = SPEED * dt;
      while (left > 0 && this.state === 'flying') {
        const step = Math.min(SUB, left);
        left -= step;
        const next = this.pos.clone().addScaledVector(this.dir, step);
        const hit = world.hit(next);
        if (hit) {
          this.pos.copy(next);
          this.burst(next, hit === 'kill' ? 10 : 6);
          this.last = hit;
          if (hit === 'kill') this.onKill?.(next.clone());
          else this.onGlance?.(next.clone());
          this.state = 'reeling';
          break;
        }
        if (world.solid(next)) {
          // Bit into something solid: the line goes taut and hauls you over.
          this.anchor.copy(this.pos);
          this.last = 'bite';
          this.burst(this.pos, 12);
          this.state = 'hauling';
          this.haulT = 0;
          this.onBite?.(this.anchor.clone());
          break;
        }
        this.pos.copy(next);
        this.travelled += step;
        if (this.travelled >= HARPOON_RANGE) {
          this.state = 'reeling';
          this.last = 'miss';
          this.onMiss?.();
        }
      }
    } else if (this.state === 'hauling') {
      this.haulT += dt;
    } else if (this.state === 'reeling') {
      const step = REEL_SPEED * dt;
      const d = this.pos.distanceTo(hand);
      if (d <= step) {
        this.state = 'reload';
        this.reload = RELOAD;
      } else this.pos.addScaledVector(hand.clone().sub(this.pos).normalize(), step);
    } else if (this.state === 'reload') {
      this.reload -= dt;
      if (this.reload <= 0) {
        this.state = 'ready';
        this.onReady?.();
      }
    }

    const out = this.state === 'flying' || this.state === 'hauling' || this.state === 'reeling';
    this.bolt.visible = this.line.visible = out;
    if (!out) return;
    this.bolt.position.copy(this.pos);
    this.bolt.lookAt(this.pos.clone().add(this.dir));
    const len = hand.distanceTo(this.pos);
    this.line.position.copy(hand);
    this.line.scale.set(1, 1, Math.max(0.01, len));
    this.line.lookAt(this.pos);
  }

  resize(h: number): void {
    this.sparks.resize(h);
  }
}
