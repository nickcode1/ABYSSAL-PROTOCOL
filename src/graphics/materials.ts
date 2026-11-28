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

export const TOON_RAMP = makeRamp([0.16, 0.42, 0.72, 1.0]);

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
