import * as THREE from 'three';
import { hdr, toon } from '../graphics/materials';
import { BurstParticles } from '../world/Particles';

export const TETHER_RANGE = 13;
const SPEED = 46;
/** Forgiving cone (~37°): facing comes from 8-way movement, so targets are rarely dead ahead. */
const AIM_COS = 0.8;
const HOLD = 0.35;

export interface TetherTarget {
  id: string;
  /** Live position of the magnetic plate (world). */
  pos: () => THREE.Vector3;
  label: string;
  enabled?: () => boolean;
  onLatch: () => void;
}

type State = 'idle' | 'out' | 'latched' | 'back';

/**
 * Mag-Tether: click to fire a magnetic grapple at whatever plate you're aiming
 * near. It snaps to the best target in a forgiving cone (aim assist), latches,
 * yanks, and reels back in. Misses fly out to full length and return empty.
 */
export class Tether {
  readonly targets: TetherTarget[] = [];
  readonly sparks: BurstParticles;
  private state: State = 'idle';
  private head: THREE.Mesh;
  private cable: THREE.Mesh;
  private headPos = new THREE.Vector3();
  private goal = new THREE.Vector3();
  private target: TetherTarget | null = null;
  private hold = 0;
  onFire?: () => void;
  onLatch?: (t: TetherTarget) => void;
  onMiss?: () => void;

  constructor(scene: THREE.Scene) {
    this.head = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), hdr(0x6e827e, 2.2));
    this.cable = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 1).translate(0, 0, 0.5), toon({ color: 0x8a744c, emissive: 0x3a2a10 }));
    this.head.visible = this.cable.visible = false;
    this.sparks = new BurstParticles(80, new THREE.Color(0xb8d4ce), 0.14, 0.5, -6);
    scene.add(this.head, this.cable, this.sparks.points);
  }

  add(t: TetherTarget): void {
    this.targets.push(t);
  }

  get busy(): boolean {
    return this.state !== 'idle';
  }

  /** Best target in the aim cone (also used for the HUD marker). */
  pick(from: THREE.Vector3, aimDir: THREE.Vector3, los: (a: THREE.Vector3, b: THREE.Vector3) => boolean): TetherTarget | null {
    let best: TetherTarget | null = null;
    let bestScore = -Infinity;
    for (const t of this.targets) {
      if (t.enabled && !t.enabled()) continue;
      const p = t.pos();
      const dx = p.x - from.x;
      const dz = p.z - from.z;
      const d = Math.hypot(dx, dz);
      if (d > TETHER_RANGE || d < 0.5) continue;
      const cos = (dx * aimDir.x + dz * aimDir.z) / d;
      if (cos < AIM_COS) continue;
      if (!los(from, p)) continue;
      const score = cos * 2 - d / TETHER_RANGE;
      if (score > bestScore) {
        bestScore = score;
        best = t;
      }
    }
    return best;
  }

  update(dt: number, fire: boolean, hand: THREE.Vector3, aimDir: THREE.Vector3, los: (a: THREE.Vector3, b: THREE.Vector3) => boolean): void {
    this.sparks.update(dt);
    if (this.state === 'idle') {
      this.head.visible = this.cable.visible = false;
      if (!fire) return;
      this.target = this.pick(hand, aimDir, los);
      this.goal.copy(this.target ? this.target.pos() : hand.clone().addScaledVector(aimDir, TETHER_RANGE).setY(hand.y));
      this.headPos.copy(hand);
      this.state = 'out';
      this.onFire?.();
    }

    if (this.state === 'out') {
      if (this.target) this.goal.copy(this.target.pos());
      const step = SPEED * dt;
      const d = this.headPos.distanceTo(this.goal);
      if (d <= step) {
        this.headPos.copy(this.goal);
        if (this.target) {
          this.state = 'latched';
          this.hold = HOLD;
          for (let i = 0; i < 16; i++) this.sparks.emit(this.goal.x, this.goal.y, this.goal.z, (Math.random() - 0.5) * 5, Math.random() * 4, (Math.random() - 0.5) * 5, 0.3 + Math.random() * 0.3);
          this.onLatch?.(this.target);
          this.target.onLatch();
        } else {
          this.state = 'back';
          this.onMiss?.();
        }
      } else this.headPos.addScaledVector(this.goal.clone().sub(this.headPos).normalize(), step);
    } else if (this.state === 'latched') {
      if (this.target) this.headPos.copy(this.target.pos());
      this.hold -= dt;
      if (this.hold <= 0) this.state = 'back';
    } else if (this.state === 'back') {
      const step = SPEED * 1.2 * dt;
      const d = this.headPos.distanceTo(hand);
      if (d <= step) {
        this.state = 'idle';
        this.target = null;
      } else this.headPos.addScaledVector(hand.clone().sub(this.headPos).normalize(), step);
    }

    // Cable from the hand to the head, plus the glowing magnet.
    this.head.visible = this.cable.visible = this.state !== 'idle';
    this.head.position.copy(this.headPos);
    this.head.rotation.y += dt * 12;
    const len = hand.distanceTo(this.headPos);
    this.cable.position.copy(hand);
    this.cable.scale.set(1, 1, Math.max(0.01, len));
    this.cable.lookAt(this.headPos);
  }

  resize(h: number): void {
    this.sparks.resize(h);
  }
}
