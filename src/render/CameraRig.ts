import * as THREE from 'three';

/** Camera yaw: looking in from the south-west, so corridors run diagonally like an isometric diorama. */
export const VIEW_YAW = Math.PI / 4;
const HORIZ = 13.6;
const HEIGHT = 14.0;
/**
 * World units visible top-to-bottom. At the default 540-line render this is
 * ~32 px per world unit, i.e. one 64-texel floor tile (2 units) spans ~64
 * pixels, so pixel-art textures land close to 1:1.
 */
export const VIEW_HEIGHT = 17;

/**
 * Orthographic isometric follow camera (45° yaw, ~46° pitch): grid-aligned
 * walls, tiles and pipes form clean diagonals with even pixel stepping. Leads
 * slightly toward the aim point so you can see where you're shining the lamp,
 * with trauma-based shake.
 */
export class CameraRig {
  readonly camera: THREE.OrthographicCamera;
  private readonly offset = new THREE.Vector3(-Math.sin(VIEW_YAW) * HORIZ, HEIGHT, Math.cos(VIEW_YAW) * HORIZ);
  /** Ground-plane directions of screen-right and screen-down (for camera-relative movement). */
  readonly right = new THREE.Vector2(Math.cos(VIEW_YAW), Math.sin(VIEW_YAW));
  readonly down = new THREE.Vector2(-Math.sin(VIEW_YAW), Math.cos(VIEW_YAW));
  private readonly focus = new THREE.Vector3();
  private readonly desired = new THREE.Vector3();
  private trauma = 0;
  private time = 0;
  /** Title-screen orbit mode. */
  attract = false;

  constructor() {
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
    this.setAspect(window.innerWidth / window.innerHeight);
  }

  /** Fit the frustum to the render target's aspect (VIEW_HEIGHT units tall). */
  setAspect(aspect: number): void {
    const h = VIEW_HEIGHT / 2;
    this.camera.top = h;
    this.camera.bottom = -h;
    this.camera.left = -h * aspect;
    this.camera.right = h * aspect;
    this.camera.updateProjectionMatrix();
  }

  snapTo(p: THREE.Vector3): void {
    this.focus.copy(p);
    this.camera.position.copy(p).add(this.offset);
    this.camera.lookAt(p);
  }

  shake(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  update(dt: number, target: THREE.Vector3, aimPoint: THREE.Vector3 | null): void {
    this.time += dt;
    if (this.attract) {
      const a = this.time * 0.06;
      this.focus.lerp(target, 1 - Math.exp(-dt * 1.2));
      this.camera.position.set(this.focus.x + Math.sin(a) * 20, 21, this.focus.z + Math.cos(a) * 20);
      this.camera.lookAt(this.focus);
      return;
    }
    this.desired.copy(target);
    if (aimPoint) {
      const lead = aimPoint.clone().sub(target).setY(0);
      const len = lead.length();
      if (len > 0) lead.multiplyScalar(Math.min(len, 10) / len).multiplyScalar(0.18);
      this.desired.add(lead);
    }
    this.focus.lerp(this.desired, 1 - Math.exp(-dt * 5));
    this.camera.position.copy(this.focus).add(this.offset);
    this.camera.lookAt(this.focus);

    if (this.trauma > 0) {
      const s = this.trauma * this.trauma;
      const t = this.time * 30;
      this.camera.position.x += Math.sin(t * 1.1) * 0.45 * s;
      this.camera.position.y += Math.sin(t * 1.7 + 1) * 0.3 * s;
      this.camera.position.z += Math.sin(t * 1.3 + 2) * 0.45 * s;
      this.camera.rotation.z += Math.sin(t * 0.9) * 0.02 * s;
      this.trauma = Math.max(0, this.trauma - dt * 0.9);
    }
  }
}
