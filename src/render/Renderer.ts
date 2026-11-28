import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { BAYER_GLSL } from '../graphics/materials';
import type { Settings } from '../state/Settings';

const TARGET_HEIGHT = { retro: 360, crisp: 540 } as const;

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
 * Renders the scene into a low-resolution buffer and lets the browser upscale
 * the canvas with `image-rendering: pixelated`. The upscale factor is always a
 * whole number so every game pixel is the same size on screen.
 */
export class Renderer {
  readonly gl: THREE.WebGLRenderer;
  private composer!: EffectComposer;
  private retroPass!: ShaderPass;
  private settings: Settings;
  /** Screen pixels per game pixel (1 in native mode). */
  scale = 1;
  readonly internal = { w: 1, h: 1 };
  onResize?: (internalW: number, internalH: number, scale: number) => void;

  constructor(
    container: HTMLElement,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
    settings: Settings,
  ) {
    this.settings = settings;
    // No MSAA: hard aliased edges are part of the look (and cheaper).
    this.gl = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1.25;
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
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(new OutputPass());
    this.retroPass = new ShaderPass(RetroShader);
    this.composer.addPass(this.retroPass);
  }

  apply(settings: Settings): void {
    const shadowsChanged = this.gl.shadowMap.enabled !== settings.shadows;
    this.settings = settings;
    this.gl.shadowMap.enabled = settings.shadows;
    this.retroPass.enabled = settings.dither;
    // Native res gets a gentler quantisation so it doesn't look broken.
    this.retroPass.uniforms.uLevels.value = settings.resolution === 'native' ? 24 : 14;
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
    let iw: number;
    let ih: number;
    if (this.settings.resolution === 'native') {
      const pr = Math.min(window.devicePixelRatio, 1.5);
      this.scale = 1;
      iw = Math.round(w * pr);
      ih = Math.round(h * pr);
      this.gl.setPixelRatio(pr);
      this.gl.setSize(w, h);
      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
    } else {
      this.scale = Math.max(1, Math.round(h / TARGET_HEIGHT[this.settings.resolution]));
      iw = Math.ceil(w / this.scale);
      ih = Math.ceil(h / this.scale);
      this.gl.setPixelRatio(1);
      this.gl.setSize(iw, ih, false);
      canvas.style.width = `${iw * this.scale}px`;
      canvas.style.height = `${ih * this.scale}px`;
      this.composer.setPixelRatio(1);
      this.composer.setSize(iw, ih);
    }
    this.internal.w = iw;
    this.internal.h = ih;
    this.camera.aspect = iw / ih;
    this.camera.updateProjectionMatrix();
    document.documentElement.style.setProperty('--px', `${this.scale}px`);
    this.onResize?.(iw, ih, this.scale);
  }

  render(): void {
    this.composer.render();
  }
}
