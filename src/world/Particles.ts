import * as THREE from 'three';
import { BAYER_GLSL } from '../graphics/materials';

/**
 * GPU-animated "marine snow": square 1–2 px motes drifting through the water.
 * All motion is computed in the vertex shader from a stepped time uniform.
 */
export class MarineSnow {
  readonly points: THREE.Points;
  private material: THREE.ShaderMaterial;

  constructor(center: THREE.Vector3, extent: THREE.Vector3, count: number) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = center.x + (Math.random() - 0.5) * extent.x;
      pos[i * 3 + 1] = -3 + Math.random() * extent.y;
      pos[i * 3 + 2] = center.z + (Math.random() - 0.5) * extent.z;
      seed[i] = Math.random() * 100;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uHeight: { value: extent.y }, uScale: { value: 180 } },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        uniform float uTime; uniform float uHeight; uniform float uScale;
        varying float vTint; varying float vFade;
        void main(){
          vec3 p = position;
          float t = floor(uTime * 12.0) / 12.0;
          p.x += sin(t * 0.21 + aSeed) * 0.8;
          p.z += cos(t * 0.17 + aSeed * 1.3) * 0.8;
          p.y = -3.0 + mod(p.y + 3.0 - t * (0.12 + fract(aSeed) * 0.1), uHeight);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          // Whole-pixel sizes only: 1px far away, 2px close up.
          gl_PointSize = (fract(aSeed * 7.13) > 0.7 && -mv.z < 26.0) ? 2.0 : 1.0;
          vTint = fract(aSeed * 11.0);
          vFade = smoothstep(55.0, 18.0, -mv.z) * (0.35 + 0.5 * fract(aSeed * 3.7));
        }`,
      fragmentShader: /* glsl */ `
        varying float vTint; varying float vFade;
        ${BAYER_GLSL}
        void main(){
          if (vFade < bayer4(gl_FragCoord.xy)) discard;
          vec3 col = vTint > 0.94 ? vec3(0.43, 0.51, 0.49) : vec3(0.34, 0.39, 0.38);
          gl_FragColor = vec4(col * 0.8, 1.0);
        }`,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
  }

  update(t: number): void {
    this.material.uniforms.uTime.value = t;
  }

  /** `h` is the internal render height in pixels. */
  resize(h: number): void {
    this.material.uniforms.uScale.value = h / 2;
  }
}

/** Small CPU particle pool for bursts (steam, sparks, dash dust) drawn as chunky square pixels. */
export class BurstParticles {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private vel: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private alpha: Float32Array;
  private next = 0;
  private material: THREE.ShaderMaterial;

  constructor(
    private readonly capacity: number,
    color: THREE.Color,
    size: number,
    private readonly drag = 1.5,
    private readonly gravity = 0,
    /** Additive suits sparks; opaque dithered puffs suit steam/dust (overlaps don't blow out to white). */
    additive = true,
  ) {
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity).fill(1);
    this.alpha = new Float32Array(capacity);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uColor: { value: color }, uSize: { value: size }, uScale: { value: 180 } },
      vertexShader: /* glsl */ `
        attribute float aAlpha; uniform float uSize; uniform float uScale; varying float vA;
        void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = max(1.0, floor(uSize * (1.5 - aAlpha * 0.5) * uScale / -mv.z)); vA = aAlpha; }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; varying float vA;
        ${BAYER_GLSL}
        void main(){ if (vA < bayer4(gl_FragCoord.xy) || vA <= 0.0) discard; gl_FragColor = vec4(uColor * 0.75, 1.0); }`,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number): void {
    const i = this.next;
    this.next = (this.next + 1) % this.capacity;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.life[i] = life;
    this.maxLife[i] = life;
  }

  update(dt: number): void {
    const damp = Math.exp(-this.drag * dt);
    for (let i = 0; i < this.capacity; i++) {
      if (this.life[i] <= 0) {
        this.alpha[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const k = i * 3;
      this.vel[k] *= damp;
      this.vel[k + 1] = this.vel[k + 1] * damp + this.gravity * dt;
      this.vel[k + 2] *= damp;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] += this.vel[k + 1] * dt;
      this.pos[k + 2] += this.vel[k + 2] * dt;
      this.alpha[i] = Math.max(0, Math.min(1, (this.life[i] / this.maxLife[i]) * 1.4)) * 0.85;
    }
    (this.points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.points.geometry.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
  }

  resize(h: number): void {
    this.material.uniforms.uScale.value = h / 2;
  }
}
