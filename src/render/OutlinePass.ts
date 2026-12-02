import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * Scene render + 1-pixel ink outlines (replaces RenderPass).
 *
 * The scene is drawn into a private target that keeps its depth buffer. A
 * full-screen pass then runs a Laplacian over the (orthographic, therefore
 * linear) depth: where a pixel is clearly nearer than its neighbours it sits
 * on the silhouette of something in front, and gets inked dark (#090D10).
 * Flat or evenly sloped surfaces give a zero Laplacian, so floors and walls
 * stay clean; only real breaks (prop on floor, wall top against the void,
 * the diver against the deck) are outlined. Things that don't write depth
 * (beams, glass, decals, particles, labels) never get lines.
 */
export class OutlineRenderPass extends Pass {
  private rt: THREE.WebGLRenderTarget;
  private quad: FullScreenQuad;
  private mat: THREE.ShaderMaterial;

  constructor(
    private scene: THREE.Scene,
    private camera: THREE.OrthographicCamera,
  ) {
    super();
    this.needsSwap = false;
    this.rt = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
      depthTexture: new THREE.DepthTexture(1, 1),
    });
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: this.rt.texture },
        tDepth: { value: this.rt.depthTexture },
        uTexel: { value: new THREE.Vector2(1, 1) },
        uRange: { value: 200 },
        uThreshold: { value: 0.45 },
        uInk: { value: new THREE.Color(0x090d10) },
        uStrength: { value: 0.88 },
      },
      vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tColor; uniform sampler2D tDepth; uniform vec2 uTexel;
        uniform float uRange; uniform float uThreshold; uniform vec3 uInk; uniform float uStrength;
        varying vec2 vUv;
        float D(vec2 uv){ return texture2D(tDepth, uv).x * uRange; }
        void main(){
          vec4 c = texture2D(tColor, vUv);
          float d = D(vUv);
          float l = D(vUv - vec2(uTexel.x, 0.0));
          float r = D(vUv + vec2(uTexel.x, 0.0));
          float u = D(vUv + vec2(0.0, uTexel.y));
          float b = D(vUv - vec2(0.0, uTexel.y));
          // Positive when this pixel is in front of its surroundings (a silhouette edge).
          float lap = (l + r + u + b) - 4.0 * d;
          float edge = step(uThreshold, lap);
          c.rgb = mix(c.rgb, uInk, edge * uStrength);
          gl_FragColor = c;
        }`,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.mat);
  }

  setSize(width: number, height: number): void {
    this.rt.setSize(width, height);
    (this.mat.uniforms.uTexel.value as THREE.Vector2).set(1 / width, 1 / height);
  }

  render(renderer: THREE.WebGLRenderer, _writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    renderer.setRenderTarget(this.rt);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    this.mat.uniforms.uRange.value = this.camera.far - this.camera.near;
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    this.quad.render(renderer);
  }

  dispose(): void {
    this.rt.dispose();
    this.mat.dispose();
    this.quad.dispose();
  }
}
