import * as THREE from 'three';
import { BAYER_GLSL } from '../graphics/materials';

/** Narrow cone: the lamp is the player's main light source, so it should cut, not flood. */
const FLASH_ANGLE = 0.34;
const SCAN_ANGLE = 0.5;
const MIN_REACH = 3;
const MAX_REACH = 12;
/** Cracked visor (stage 0–2): the lamp cone narrows and falls short (M6 §3.4). */
const CRACK_ANGLE = [1, 0.75, 0.55];
const CRACK_REACH = [1, 0.85, 0.7];
export const SCAN_RANGE = 10;

/** Flashlight core (#DCE8E2) for the real light; spill (#6E827E) for the visible beam haze. */
const CORE = new THREE.Color(0xdce8e2);
const SPILL = new THREE.Color(0x6e827e);
/** Scanner sweep: cold fluorescent (#B8D4CE). */
const SCAN = new THREE.Color(0xb8d4ce);

/**
 * Mouse-aimed suit lamp (independent of which way the diver walks). A real SpotLight lights the scene (and casts shadows on
 * High quality) while an additive cone mesh fakes the volumetric beam. Holding
 * the scanner morphs it into a wider, colder sweep.
 */
export class Flashlight {
  readonly spot: THREE.SpotLight;
  readonly beam: THREE.Mesh;
  private beamMat: THREE.ShaderMaterial;
  private origin = new THREE.Vector3();
  private dir = new THREE.Vector3(0, 0, -1);
  on = true;
  scanBlend = 0;
  /** Sweep colour for the active scanner mode (set by the game each frame). */
  readonly scanTint = SCAN.clone();
  private power = 1;
  /** Interference field strength at the diver (0–1), set by the game each frame. */
  interference = 0;
  private dropout = 0;
  /** Visor crack stage (0–2), set by the game each frame. */
  crack = 0;

  constructor(scene: THREE.Scene) {
    this.spot = new THREE.SpotLight(0xdce8e2, 34, 22, FLASH_ANGLE, 0.4, 1.25);
    this.spot.shadow.mapSize.set(1024, 1024);
    this.spot.shadow.camera.near = 1.0;
    this.spot.shadow.camera.far = 24;
    this.spot.shadow.bias = -0.0006;
    this.spot.shadow.normalBias = 0.03;
    scene.add(this.spot, this.spot.target);

    const geo = new THREE.ConeGeometry(1, 1, 10, 1, true);
    geo.translate(0, -0.5, 0);
    geo.rotateX(-Math.PI / 2);
    this.beamMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: SPILL.clone() },
        uOpacity: { value: 0.12 },
        uTime: { value: 0 },
        uScan: { value: 0 },
      },
      vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      // Soft volumetric beam: additive, fading with distance from the lamp.
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uOpacity; uniform float uTime; uniform float uScan; varying vec2 vUv;
        ${BAYER_GLSL}
        void main(){
          float along = clamp(vUv.y, 0.0, 1.0); // 1 at the lamp, 0 at the far end
          float a = uOpacity * pow(along, 1.1);
          float t = floor(uTime * 10.0) / 10.0;   // stepped scan bands
          float band = step(0.8, fract(along * 5.0 + t * 1.6));
          a += uScan * band * 0.5;
          // Smooth additive haze (no dither pattern): bright at the lamp, fading out along the beam.
          gl_FragColor = vec4(uColor * a * 0.45, 1.0);
        }`,
    });
    this.beam = new THREE.Mesh(geo, this.beamMat);
    this.beam.frustumCulled = false;
    this.beam.renderOrder = 5;
    scene.add(this.beam);
  }

  setShadows(enabled: boolean): void {
    this.spot.castShadow = enabled;
  }

  update(dt: number, t: number, playerPos: THREE.Vector3, aimDir: THREE.Vector3, aimPoint: THREE.Vector3 | null, scanning: boolean): void {
    this.scanBlend += ((scanning ? 1 : 0) - this.scanBlend) * (1 - Math.exp(-10 * dt));
    this.power += ((this.on || scanning ? 1 : 0) - this.power) * (1 - Math.exp(-14 * dt));
    this.dir.copy(aimDir);
    this.origin.set(playerPos.x + aimDir.x * 0.65, 1.55, playerPos.z + aimDir.z * 0.65);

    let reach = MAX_REACH * 0.7;
    const maxReach = MAX_REACH * CRACK_REACH[this.crack];
    if (aimPoint) reach = THREE.MathUtils.clamp(Math.hypot(aimPoint.x - playerPos.x, aimPoint.z - playerPos.z), MIN_REACH, maxReach);
    reach = Math.min(reach, maxReach);
    const target = new THREE.Vector3(playerPos.x + aimDir.x * reach, 0, playerPos.z + aimDir.z * reach);

    this.spot.position.copy(this.origin);
    this.spot.target.position.copy(target);
    this.spot.angle = THREE.MathUtils.lerp(FLASH_ANGLE * CRACK_ANGLE[this.crack], SCAN_ANGLE, this.scanBlend);
    this.spot.color.copy(CORE).lerp(this.scanTint, this.scanBlend);
    // subtle handheld flicker
    let flick = 1 - (Math.sin(t * 37) * Math.sin(t * 11) > 0.985 ? 0.3 : 0);
    // Interference: a jittery beam, and short dropouts that get longer and more frequent with strength.
    const k = this.interference;
    if (k > 0.01) {
      this.dropout = Math.max(0, this.dropout - dt);
      if (this.dropout <= 0 && Math.random() < k * k * dt * 5) this.dropout = 0.04 + Math.random() * 0.22 * k;
      flick *= this.dropout > 0 ? 0.08 : 1 - k * 0.45 * Math.random();
    }
    this.spot.intensity = 34 * this.power * flick;
    this.spot.visible = this.power > 0.02;

    const len = this.origin.distanceTo(target);
    this.beam.position.copy(this.origin);
    this.beam.lookAt(target);
    const r = len * Math.tan(this.spot.angle) * 0.9;
    this.beam.scale.set(r, r, len);
    this.beam.visible = this.power > 0.02;
    const u = this.beamMat.uniforms;
    (u.uColor.value as THREE.Color).copy(SPILL).lerp(this.scanTint, this.scanBlend);
    u.uOpacity.value = (0.42 + this.scanBlend * 0.15) * this.power * (0.35 + 0.65 * flick);
    u.uTime.value = t;
    u.uScan.value = this.scanBlend;
  }

  /** Is a ground-plane point lit by the lamp right now (current beam angle, lamp or scanner on)? */
  inBeam(p: THREE.Vector3, playerPos: THREE.Vector3, range: number): boolean {
    if (this.power < 0.5) return false;
    const dx = p.x - playerPos.x;
    const dz = p.z - playerPos.z;
    const d = Math.hypot(dx, dz);
    if (d > range) return false;
    if (d < 1.0) return true;
    const cos = (dx * this.dir.x + dz * this.dir.z) / d;
    // A cell-sized target counts as lit if any of it is in the cone.
    return cos > Math.cos(this.spot.angle + Math.atan2(0.9, d));
  }

  /** Is a ground-plane point inside the scanner cone? */
  inScanCone(p: THREE.Vector3, playerPos: THREE.Vector3, range = SCAN_RANGE): boolean {
    const dx = p.x - playerPos.x;
    const dz = p.z - playerPos.z;
    const d = Math.hypot(dx, dz);
    if (d > range) return false;
    if (d < 0.8) return true;
    const cos = (dx * this.dir.x + dz * this.dir.z) / d;
    return cos > Math.cos(SCAN_ANGLE + 0.08);
  }
}
