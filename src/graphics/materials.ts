import * as THREE from 'three';

/**
 * 4-step toon ramp. Light breaks into crisp bands instead of smooth plastic
 * shading. NearestFilter is what makes the steps hard.
 */
function makeRamp(steps: number[]): THREE.DataTexture {
  const data = new Uint8Array(steps.map((v) => Math.round(v * 255)));
  const t = new THREE.DataTexture(data, steps.length, 1, THREE.RedFormat);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

export const TOON_RAMP = makeRamp([0.3, 0.52, 0.78, 1.0]);

export type ToonParams = THREE.MeshToonMaterialParameters;

export function toon(params: ToonParams = {}): THREE.MeshToonMaterial {
  return new THREE.MeshToonMaterial({ gradientMap: TOON_RAMP, ...params });
}

/** Unlit, for screens/LEDs/glows. Never tone-mapped so pixel colours stay exact. */
export function glow(color: THREE.ColorRepresentation, params: THREE.MeshBasicMaterialParameters = {}): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color, toneMapped: false, ...params });
}

/**
 * Snap a continuous time to a stepped frame clock (default 10 FPS), so props and
 * characters animate like classic handheld sprites while the camera stays smooth.
 */
export function stepped(t: number, fps = 10): number {
  return Math.floor(t * fps) / fps;
}

/** Faceted low-poly look for any geometry (toon material has no flatShading flag). */
export function facet<T extends THREE.BufferGeometry>(geo: T): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.computeVertexNormals();
  return g;
}

/** Shared bayer-dither GLSL used by the beam/shaft shaders and the retro post pass. */
export const BAYER_GLSL = /* glsl */ `
  float bayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
  float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
  float bayer8(vec2 a) { return bayer4(0.5 * a) * 0.25 + bayer2(a); }
`;

/** HDR unlit glow: colour pushed above 1.0 so the bloom pass picks it up (bulbs, coral, screens). */
export function hdr(color: THREE.ColorRepresentation, intensity = 2.2, params: THREE.MeshBasicMaterialParameters = {}): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ toneMapped: false, ...params });
  m.color.set(color).multiplyScalar(intensity);
  return m;
}

/**
 * Shared uniforms for the "see-through walls" cutout: anything between the
 * camera and the player dissolves in an ordered-dither hole, so tall bulkheads
 * never hide you. Updated once per frame by the game.
 */
export const OCCLUSION = {
  uOccTarget: { value: new THREE.Vector3(0, -1000, 0) },
  uOccCam: { value: new THREE.Vector3(0, 10, 0) },
  uOccRadius: { value: 1.6 },
};

/** Patch a lit material so it dithers away where it occludes the player. */
export function occluding<T extends THREE.Material>(mat: T): T {
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, OCCLUSION);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOccW;').replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      vec4 occW = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        occW = instanceMatrix * occW;
      #endif
      vOccW = (modelMatrix * occW).xyz;`,
    );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
      varying vec3 vOccW; uniform vec3 uOccTarget; uniform vec3 uOccCam; uniform float uOccRadius;
      ${BAYER_GLSL}`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
      {
        vec3 od = uOccTarget - uOccCam; float oL = length(od); od /= oL;
        vec3 ov = vOccW - uOccCam; float ot = dot(ov, od);
        if (ot < oL - 0.8 && vOccW.y > 0.28) {
          float operp = length(ov - od * ot);
          float ok = 1.0 - smoothstep(uOccRadius * 0.5, uOccRadius, operp);
          if (ok > bayer4(gl_FragCoord.xy) * 0.999) discard;
        }
      }`,
      );
  };
  mat.customProgramCacheKey = () => 'occluding';
  return mat;
}

/**
 * Point sprites sized in world units. The orthographic camera has no
 * perspective size attenuation, so these are re-sized in pixels whenever the
 * render resolution changes (`setPixelsPerUnit`).
 */
const WORLD_POINTS: { mat: THREE.PointsMaterial; size: number }[] = [];
let pixelsPerUnit = 32;

export function worldSizedPoints(params: THREE.PointsMaterialParameters & { size: number }): THREE.PointsMaterial {
  const mat = new THREE.PointsMaterial({ ...params, sizeAttenuation: false, size: params.size * pixelsPerUnit });
  WORLD_POINTS.push({ mat, size: params.size });
  return mat;
}

export function setPixelsPerUnit(ppu: number): void {
  pixelsPerUnit = ppu;
  for (const p of WORLD_POINTS) p.mat.size = p.size * ppu;
}
