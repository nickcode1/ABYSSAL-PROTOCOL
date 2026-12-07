import * as THREE from 'three';
import type { Input } from '../core/Input';
import type { CollisionWorld } from '../core/Collision';
import { CharacterModel } from './CharacterModel';

const SPEED = 5.4;
const ACCEL = 38;
const DASH_SPEED = 15;
const DASH_TIME = 0.17;
const DASH_COOLDOWN = 0.75;

/** Vance — salvage contractor in a pressure suit. */
export class Player {
  // Scuffed canvas-and-rubber dive suit (#474B44), worn trim (#6B6559).
  readonly model = new CharacterModel({ suit: 0x474b44, accent: 0x6b6559, skin: 0, hair: 0, diver: true, height: 1.02 });
  readonly position: THREE.Vector3;
  readonly velocity = new THREE.Vector3();
  readonly radius = 0.42;
  /**
   * Twin-stick control: the body and the tools point independently.
   * `heading` is where the body wants to face (the last direction walked, or
   * toward someone you're talking to); `lookDir` is the body's smoothed actual
   * facing; `aimDir` is where the lamp and tools point (the mouse).
   */
  readonly heading = new THREE.Vector3(0, 0, -1);
  readonly lookDir = new THREE.Vector3(0, 0, -1);
  readonly aimDir = new THREE.Vector3(0, 0, -1);
  facing = Math.PI;
  dashTimer = 0;
  dashCooldown = 0;
  private dashDir = new THREE.Vector3();
  private move = new THREE.Vector2();
  private stepTimer = 0;
  integrity = 100;
  oxygen = 100;
  /** Movement multiplier (wading through flood water). */
  speedScale = 1;
  /** Developer god mode: knocks still push, but do no damage. */
  god = false;
  hurtFlash = 0;
  /** Any knock that hurt (the game cracks the visor on hard ones). */
  onHit?: (damage: number) => void;
  /** Screen-right / screen-down on the ground plane, so WASD follows the camera's view. */
  viewRight = new THREE.Vector2(1, 0);
  viewDown = new THREE.Vector2(0, 1);
  onFootstep?: () => void;
  onDash?: (p: THREE.Vector3, dir: THREE.Vector3) => void;

  constructor(spawn: THREE.Vector3) {
    this.position = this.model.root.position;
    // Read clearly at the orthographic zoom (concept-art proportions).
    this.model.root.scale.setScalar(1.2);
    this.position.copy(spawn);
  }

  get isDashing(): boolean {
    return this.dashTimer > 0;
  }

  update(dt: number, input: Input | null, aimPoint: THREE.Vector3 | null, world: CollisionWorld): void {
    const axis = input ? input.moveAxis(this.move) : this.move.set(0, 0);
    if (axis.lengthSq() > 0) {
      const sx = axis.x;
      const sy = axis.y;
      axis.set(sx * this.viewRight.x + sy * this.viewDown.x, sx * this.viewRight.y + sy * this.viewDown.y);
    }

    // The body faces where you walk (standing still keeps the last heading)...
    if (axis.lengthSq() > 0) this.heading.set(axis.x, 0, axis.y).normalize();
    // ...while the lamp and tools follow the mouse. No mouse aim: tools point where the body faces.
    if (aimPoint && Math.hypot(aimPoint.x - this.position.x, aimPoint.z - this.position.z) > 0.3)
      this.aimDir.set(aimPoint.x - this.position.x, 0, aimPoint.z - this.position.z).normalize();
    else if (!aimPoint) this.aimDir.copy(this.lookDir);

    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    if (input && this.dashCooldown <= 0 && input.wasPressed('Space')) {
      if (axis.lengthSq() > 0) this.dashDir.set(axis.x, 0, axis.y).normalize();
      else this.dashDir.copy(this.lookDir);
      this.dashTimer = DASH_TIME;
      this.dashCooldown = DASH_COOLDOWN;
      this.onDash?.(this.position, this.dashDir);
    }

    if (this.dashTimer > 0) {
      this.dashTimer -= dt;
      this.velocity.copy(this.dashDir).multiplyScalar(DASH_SPEED);
    } else {
      const tx = axis.x * SPEED * this.speedScale;
      const tz = axis.y * SPEED * this.speedScale;
      const k = 1 - Math.exp(-ACCEL * dt * 0.25);
      this.velocity.x += (tx - this.velocity.x) * k;
      this.velocity.z += (tz - this.velocity.z) * k;
    }

    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    world.resolve(this.position, this.radius);

    // Turn smoothly toward the heading; the chest lamp swings with the body.
    const target = Math.atan2(this.heading.x, this.heading.z);
    let d = target - this.facing;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.facing += d * (1 - Math.exp(-16 * dt));
    this.lookDir.set(Math.sin(this.facing), 0, Math.cos(this.facing));
    this.model.setFacing(this.facing);

    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    this.model.animate(dt, speed / SPEED);
    this.model.body.scale.set(1.02, this.isDashing ? 0.86 : 1.02, this.isDashing ? 1.18 : 1.02);

    if (speed > 1 && !this.isDashing) {
      this.stepTimer -= dt * (speed / SPEED);
      if (this.stepTimer <= 0) {
        this.stepTimer = 0.32;
        this.onFootstep?.();
      }
    }
    this.hurtFlash = Math.max(0, this.hurtFlash - dt);
    // Suit slowly self-seals minor damage.
    if (this.hurtFlash <= 0 && this.integrity > 0) this.integrity = Math.min(100, this.integrity + dt * 1.5);
  }

  knockback(from: THREE.Vector3, force: number, damage: number): void {
    const dir = this.position.clone().sub(from).setY(0);
    if (dir.lengthSq() < 1e-4) dir.set(0, 0, 1);
    dir.normalize();
    this.velocity.addScaledVector(dir, force);
    if (this.god) damage = 0;
    this.integrity = Math.max(0, this.integrity - damage);
    this.hurtFlash = 1.2;
    this.onHit?.(damage);
  }
}
