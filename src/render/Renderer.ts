import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { OutlineRenderPass } from './OutlinePass';
import { VIEW_HEIGHT, type CameraRig } from './CameraRig';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { BAYER_GLSL, setPixelsPerUnit } from '../graphics/materials';
import type { Settings } from '../state/Settings';

/** Fixed internal pixel grids (game pixels tall). Width follows the window so nothing is stretched. */
const TARGET_HEIGHT = { hd: 540, retro: 360 } as const;

/**
 * Retro post pass: ordered 4×4 Bayer dither + per-channel quantisation, applied
 * after tone mapping so banding happens in display space like real 16/32-bit
 * hardware. Runs at the low internal resolution, so it's nearly free.
 */
const RetroShader = {
  name: 'RetroShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uLevels: { value: 14.0 },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uLevels; varying vec2 vUv;
    ${BAYER_GLSL}
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float b = bayer4(gl_FragCoord.xy) - 0.5;
      vec3 q = floor(c * uLevels + 0.5 + b) / uLevels;
      gl_FragColor = vec4(clamp(q, 0.0, 1.0), 1.0);
    }`,
};

/**
 * Colour grade in display space. Pulls saturation down so practical lights
 * and hazard reds carry the colour, cools the shadows slightly, sinks the
 * screen edges with a heavy vignette, and lifts true black to the palette's
 * Abyssal Pitch Black (#070B0E) so shadow reads as deep water, not a void in
 * the monitor.
 */
const GradeShader = {
  name: 'GradeShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uAspect: { value: 1.6 },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uAspect; varying vec2 vUv;
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      vec3 shadowTint = vec3(0.9, 1.0, 1.06);
      vec3 lightTint = vec3(1.02, 1.0, 0.97);
      c *= mix(shadowTint, lightTint, smoothstep(0.08, 0.6, l));
      // Low saturation everywhere; only strong light keeps its colour.
      c = mix(vec3(l), c, mix(0.72, 0.95, smoothstep(0.35, 0.85, l)));
      c = (c - 0.5) * 1.06 + 0.5;
      vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
      float v = smoothstep(1.15, 0.45, length(p * vec2(0.82, 1.0)));
      c *= mix(0.35, 1.0, v);
      vec3 pitch = vec3(0.027, 0.043, 0.055);
      c = pitch + max(c, 0.0) * (1.0 - pitch);
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};

/**
 * Renders the scene into a low-resolution buffer and lets the browser upscale
 * the canvas with `image-rendering: pixelated`. The upscale factor is always a
 * whole number so every game pixel is the same size on screen.
 */
export class Renderer {
  readonly gl: THREE.WebGLRenderer;
  private composer!: EffectComposer;
  private retroPass!: ShaderPass;
  private gradePass!: ShaderPass;
  private bloomPass!: UnrealBloomPass;
  private settings: Settings;
  /** Screen pixels per game pixel (always a whole number). */
  scale = 1;
  readonly internal = { w: 1, h: 1 };
  onResize?: (internalW: number, internalH: number, scale: number) => void;

  constructor(
    container: HTMLElement,
    private scene: THREE.Scene,
    private rig: CameraRig,
    settings: Settings,
  ) {
    this.settings = settings;
    // No MSAA: hard aliased edges are part of the look (and cheaper).
    this.gl = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1.1;
    // Basic (unfiltered) shadow maps give hard, pixel-edged shadows.
    this.gl.shadowMap.type = THREE.BasicShadowMap;
    this.gl.domElement.classList.add('game-canvas');
    container.appendChild(this.gl.domElement);
    this.buildComposer();
    window.addEventListener('resize', () => this.resize());
    this.apply(settings);
  }

  private buildComposer(): void {
    const target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
    });
    this.composer = new EffectComposer(this.gl, target);
    // Scene + 1-px ink outlines from the depth buffer (the illustrated look of the concept art).
    this.composer.addPass(new OutlineRenderPass(this.scene, this.rig.camera));
    // Soft halos around lamps, bulbs and screens.
    // Kept low: practical lights should glow, not turn into glossy neon.
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.5, 0.55, 0.92);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
    this.gradePass = new ShaderPass(GradeShader);
    this.composer.addPass(this.gradePass);
    this.retroPass = new ShaderPass(RetroShader);
    this.composer.addPass(this.retroPass);
  }

  apply(settings: Settings): void {
    const shadowsChanged = this.gl.shadowMap.enabled !== settings.shadows;
    this.settings = settings;
    this.gl.shadowMap.enabled = settings.shadows;
    this.retroPass.enabled = settings.dither;
    this.bloomPass.enabled = settings.bloom;
    // Optional retro filter: gentle enough that dark gradients don't break into checkerboard.
    this.retroPass.uniforms.uLevels.value = 40;
    document.body.classList.toggle('scanlines', settings.scanlines);
    if (shadowsChanged) {
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (m) (Array.isArray(m) ? m : [m]).forEach((mm) => (mm.needsUpdate = true));
      });
    }
    this.resize();
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const canvas = this.gl.domElement;
    this.scale = Math.max(1, Math.round(h / TARGET_HEIGHT[this.settings.resolution]));
    const iw = Math.ceil(w / this.scale);
    const ih = Math.ceil(h / this.scale);
    this.gl.setPixelRatio(1);
    this.gl.setSize(iw, ih, false);
    canvas.style.width = `${iw * this.scale}px`;
    canvas.style.height = `${ih * this.scale}px`;
    this.composer.setPixelRatio(1);
    this.composer.setSize(iw, ih);
    this.internal.w = iw;
    this.internal.h = ih;
    this.rig.setAspect(iw / ih);
    setPixelsPerUnit(ih / VIEW_HEIGHT);
    this.gradePass.uniforms.uAspect.value = iw / ih;
    document.documentElement.style.setProperty('--px', `${this.scale}px`);
    this.onResize?.(iw, ih, this.scale);
  }

  render(): void {
    this.composer.render();
  }
}
