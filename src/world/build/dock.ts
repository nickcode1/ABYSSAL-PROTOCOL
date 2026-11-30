import * as THREE from 'three';
import { CELL } from '../../data/maps';
import { BAYER_GLSL, facet, hdr, stepped, toon } from '../../graphics/materials';
import { PAL, PixelTextureGenerator as Pix } from '../../graphics/PixelTextureGenerator';
import type { Level } from '../Level';
import type { Pickup } from './bio';

/**
 * Flood water in the dock. Flood level 0: shallow cells knee-deep, deep cells
 * over your head (impassable). Level 1: everything knee-deep. Level 2: drained.
 */
export interface WaterRef {
  shallow: [number, number][];
  deep: [number, number][];
  shallowMesh: THREE.InstancedMesh | null;
  deepMesh: THREE.InstancedMesh | null;
  /** Rendered surface heights, eased toward the flood level's targets. */
  hShallow: number;
  hDeep: number;
}

export interface LeverRef {
  pos: THREE.Vector3;
  /** Magnetic plate the tether latches onto. */
  plate: THREE.Vector3;
  arm: THREE.Object3D;
  lamp: THREE.MeshBasicMaterial;
  pulled: boolean;
}

export interface SubRef {
  pos: THREE.Vector3;
  group: THREE.Group;
  lights: THREE.MeshBasicMaterial;
}

const SURFACE = { shallow: [0.34, 0.34, -0.05], deep: [2.05, 0.34, -0.05] };

/** Dithered water volume: ripple texture in world space, see-through like the dome glass. */
function waterMaterial(alpha: number): THREE.ShaderMaterial {
  const frames = [Pix.water(0), Pix.water(1)];
  const mat = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: frames[0] }, uAlpha: { value: alpha }, uTime: { value: 0 }, uGain: { value: 1 } },
    vertexShader: /* glsl */ `varying vec3 vW; varying vec3 vN;
      void main(){ vec4 w = modelMatrix * vec4(position, 1.0);
        #ifdef USE_INSTANCING
          w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        #endif
        vW = w.xyz; vN = normal; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `uniform sampler2D uMap; uniform float uAlpha; uniform float uGain; varying vec3 vW; varying vec3 vN; ${BAYER_GLSL}
      void main(){
        float top = step(0.5, vN.y);
        vec2 uv = top > 0.5 ? vW.xz / 4.0 : vec2(vW.x + vW.z, vW.y) / 4.0;
        vec3 c = texture2D(uMap, uv).rgb;
        float a = top > 0.5 ? uAlpha : uAlpha * 0.75;
        if (a < bayer4(gl_FragCoord.xy)) discard;
        gl_FragColor = vec4(c * (top > 0.5 ? 1.35 : 0.9) * uGain, 1.0);
      }`,
  });
  mat.userData.frames = frames;
  return mat;
}

export function buildWater(L: Level, shallow: [number, number][], deep: [number, number][]): WaterRef {
  const mk = (cells: [number, number][], alpha: number) => {
    if (!cells.length) return null;
    const geo = new THREE.BoxGeometry(CELL, 1, CELL).translate(0, -0.5, 0);
    const mesh = L.instanced(geo, waterMaterial(alpha), cells, 0, { receive: false });
    mesh.renderOrder = 2;
    return mesh;
  };
  const ref: WaterRef = { shallow, deep, shallowMesh: mk(shallow, 0.42), deepMesh: mk(deep, 0.72), hShallow: -1, hDeep: -1 };
  const m = new THREE.Matrix4();
  const place = (mesh: THREE.InstancedMesh | null, cells: [number, number][], h: number) => {
    if (!mesh) return;
    mesh.visible = h > 0;
    if (h <= 0) return;
    cells.forEach(([c, r], i) => mesh.setMatrixAt(i, m.makeTranslation(L.wx(c), h, L.wz(r)).multiply(new THREE.Matrix4().makeScale(1, h, 1))));
    mesh.instanceMatrix.needsUpdate = true;
  };
  L.onUpdate((t, dt) => {
    const f = L.flood;
    const ts = SURFACE.shallow[f];
    const td = SURFACE.deep[f];
    // Drain in stepped gulps rather than a smooth slide.
    const tick = Math.floor(t * 8) !== Math.floor((t - dt) * 8);
    const ease = (cur: number, to: number) => (cur < -0.5 ? to : tick ? cur + Math.sign(to - cur) * Math.min(Math.abs(to - cur), 0.06) : cur);
    const ns = ease(ref.hShallow, ts);
    const nd = ease(ref.hDeep, td);
    if (ns !== ref.hShallow) place(ref.shallowMesh, shallow, (ref.hShallow = ns));
    if (nd !== ref.hDeep) place(ref.deepMesh, deep, (ref.hDeep = nd));
    for (const mesh of [ref.shallowMesh, ref.deepMesh]) {
      if (!mesh) continue;
      const mat = mesh.material as THREE.ShaderMaterial;
      const frames = mat.userData.frames as THREE.Texture[];
      mat.uniforms.uMap.value = frames[Math.floor(stepped(t, 3) * 3) % 2];
    }
  });
  return ref;
}

/** Moon pool: a sunken well of black water ringed by a hazard-striped lip. */
export function buildPool(L: Level, cells: [number, number][]): void {
  if (!cells.length) return;
  L.instanced(new THREE.BoxGeometry(CELL, 2.4, CELL), toon({ map: Pix.hull(), color: 0x2a3036 }), cells, -3.4).receiveShadow = false;
  const frames = [Pix.water(0), Pix.water(1)];
  const surf = hdr(0xffffff, 0.32, { map: frames[0] });
  L.instanced(new THREE.BoxGeometry(CELL, 0.1, CELL), surf, cells, -0.55, { receive: false });
  // Lip: hazard stripes on pool-edge cells' neighbours.
  const lip: THREE.Matrix4[] = [];
  const isPool = (c: number, r: number) => L.cell(c, r) === '%' || L.cell(c, r) === 's' || L.cell(c, r) === 'h';
  for (const [c, r] of cells)
    for (const [dc, dr] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      if (isPool(c + dc, r + dr)) continue;
      const p = L.cellCenter(c, r);
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), dc !== 0 ? Math.PI / 2 : 0);
      lip.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x + (dc * CELL) / 2, 0.04, p.z + (dr * CELL) / 2), q, new THREE.Vector3(1, 1, 1)));
    }
  L.instancedM(new THREE.BoxGeometry(CELL, 0.12, 0.3), toon({ map: Pix.hazardPaint() }), lip);
  L.onUpdate((t) => {
    const f = frames[Math.floor(stepped(t, 2) * 2) % 2];
    if (surf.map !== f) {
      surf.map = f;
      surf.needsUpdate = true;
    }
  });
}

/** Wall rack holding the Mag-Tether: a brass gauntlet launcher with a coiled cable. */
export function buildTetherRig(L: Level, c: number, r: number, p: THREE.Vector3): Pickup {
  const side = L.wallSide(c, r);
  const g = new THREE.Group();
  g.position.copy(p).addScaledVector(side, 0.55);
  g.rotation.y = Math.atan2(-side.x, -side.z);
  const board = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.5, 0.12), toon({ map: Pix.hazardPaint() }));
  board.position.y = 1.2;
  const bench = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.7, 0.8), toon({ map: Pix.plain(0x283333, 0.5) }));
  bench.position.set(0, 0.35, 0.32);
  bench.castShadow = true;
  g.add(board, bench);
  const tool = new THREE.Group();
  tool.position.set(0, 1.1, 0.3);
  const brass = toon({ map: Pix.helmet() });
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.8, 6).rotateZ(Math.PI / 2), brass);
  const coil = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.07, 4, 10), toon({ color: 0x1d2627 }));
  coil.position.x = -0.25;
  const head = new THREE.Mesh(new THREE.OctahedronGeometry(0.15, 0), hdr(0x6e827e, 1.6));
  head.position.x = 0.48;
  tool.add(barrel, coil, head);
  g.add(tool);
  L.group.add(g);
  L.collision.addBox(g.position.x + side.x * 0.1, g.position.z + side.z * 0.1, side.x !== 0 ? 1.0 : 1.9, side.x !== 0 ? 1.9 : 1.0);
  L.addLight(g.position.clone().setY(1.5).addScaledVector(side, -1.1), 0x6e827e, 3, 4.5, { decay: 1.6 });
  L.onUpdate((t) => (head.visible = Math.floor(stepped(t, 3) * 3) % 3 !== 0));
  return { pos: p.clone(), object: tool };
}

/** Drain lever on a striped gantry out over the moon pool, too far to reach by hand. */
export function buildLever(L: Level, p: THREE.Vector3): LeverRef {
  const g = new THREE.Group();
  g.position.copy(p);
  const paint = toon({ map: Pix.hazardPaint() });
  const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.7, 3.0, 0.7), toon({ map: Pix.plain(0x283333, 0.5) }));
  pillar.position.y = -1.2;
  const deck = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.2, 1.5), paint);
  deck.position.y = 0.4;
  deck.castShadow = deck.receiveShadow = true;
  const housing = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.8, 0.5), toon({ map: Pix.plain(0x3a4443, 0.5) }));
  housing.position.y = 0.9;
  const arm = new THREE.Group();
  arm.position.set(0, 1.1, 0.26);
  const rod = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.9, 0.1), toon({ color: 0x566360 }));
  rod.position.y = 0.45;
  const plateMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.1, 6).rotateX(Math.PI / 2), toon({ map: Pix.hazardPaint() }));
  plateMesh.position.y = 0.92;
  arm.add(rod, plateMesh);
  arm.rotation.x = -0.5;
  const lamp = hdr(PAL.red, 2.2);
  const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.12), lamp);
  bulb.position.set(0, 1.36, 0);
  g.add(pillar, deck, housing, arm, bulb);
  L.group.add(g);
  const src = L.addLight(new THREE.Vector3(p.x, 1.6, p.z + 0.6), 0xb0302a, 4, 6, { decay: 1.6, priority: 1 });
  const ref: LeverRef = { pos: p.clone(), plate: new THREE.Vector3(p.x, 2.0, p.z + 0.3), arm, lamp, pulled: false };
  L.onUpdate((t) => {
    if (ref.pulled) {
      arm.rotation.x = Math.max(0.6, arm.rotation.x);
      lamp.color.set(PAL.green).multiplyScalar(2.2);
      src.color.set(0x4e9a62);
    } else {
      const on = Math.floor(stepped(t, 4) * 4) % 2 === 0;
      lamp.color.set(on ? PAL.red : PAL.red0).multiplyScalar(2.2);
    }
  });
  return ref;
}

/** Throw the lever: the arm snaps forward over a few stepped frames. */
export function pullLever(L: Level, ref: LeverRef): void {
  if (ref.pulled) return;
  ref.pulled = true;
  for (let i = 1; i <= 4; i++) L.later(i * 0.06, () => (ref.arm.rotation.x = -0.5 + i * 0.3));
}

/**
 * The escape submersible, half-sunk in its cradle: a faceted hull with a
 * conning tower, cyan viewports and floodlights. Bobs on a stepped clock.
 */
export function buildSub(L: Level, p: THREE.Vector3): SubRef {
  const g = new THREE.Group();
  g.position.set(p.x, -0.35, p.z);
  const hull = toon({ map: Pix.subHull() });
  const dark = toon({ map: Pix.plain(0x1d2627, 0.5) });
  const body = new THREE.Mesh(facet(new THREE.CylinderGeometry(2.1, 2.1, 8.4, 8).rotateZ(Math.PI / 2)), hull);
  body.position.y = 0.9;
  body.castShadow = true;
  const nose = new THREE.Mesh(facet(new THREE.SphereGeometry(2.1, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2).rotateZ(-Math.PI / 2)), hull);
  nose.position.set(4.2, 0.9, 0);
  const tail = new THREE.Mesh(facet(new THREE.ConeGeometry(2.1, 2.6, 8).rotateZ(Math.PI / 2)), hull);
  tail.position.set(-5.5, 0.9, 0);
  const tower = new THREE.Mesh(facet(new THREE.CylinderGeometry(1.0, 1.3, 1.4, 8)), hull);
  tower.position.set(0.6, 3.4, 0);
  tower.castShadow = true;
  const hatch = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.16, 8), dark);
  hatch.position.set(0.6, 4.18, 0);
  const lights = hdr(0x6e827e, 1.6);
  const ports: THREE.Mesh[] = [];
  for (const x of [-2.4, -0.8, 0.8, 2.4]) {
    const port = new THREE.Mesh(new THREE.CircleGeometry(0.34, 8), lights);
    port.position.set(x, 1.4, 2.08);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.07, 4, 8), dark);
    ring.position.copy(port.position);
    ports.push(port);
    g.add(port, ring);
  }
  const visor = new THREE.Mesh(new THREE.SphereGeometry(1.2, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).rotateZ(-Math.PI / 2), hdr(0x4a6e70, 1.0));
  visor.position.set(5.4, 1.2, 0);
  visor.scale.set(0.6, 0.8, 0.8);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.6, 0.14), dark);
  fin.position.set(-5.8, 2.4, 0);
  const prop = new THREE.Group();
  prop.position.set(-6.9, 0.9, 0);
  for (let i = 0; i < 4; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.4, 0.3), dark);
    blade.rotation.x = (i / 4) * Math.PI * 2;
    blade.position.set(0, 0, 0);
    prop.add(blade);
  }
  const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.22), hdr(PAL.amber2, 2.4));
  beacon.position.set(0.6, 4.4, 0);
  g.add(body, nose, tail, tower, hatch, visor, fin, prop, beacon);
  // cradle gantry beams spanning the pool
  const paint = toon({ map: Pix.hazardPaint() });
  for (const x of [-3, 3]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 9.5), paint);
    beam.position.set(p.x + x, 0.25, p.z);
    beam.castShadow = true;
    L.group.add(beam);
  }
  L.group.add(g);
  L.addLight(new THREE.Vector3(p.x + 5, 2, p.z + 2.5), 0x6e827e, 8, 10, { decay: 1.5, priority: 2 });
  L.addLight(new THREE.Vector3(p.x + 0.6, 5.2, p.z), 0xb87d3b, 6, 8, { decay: 1.6, priority: 1, flicker: 5.3 });
  L.onUpdate((t) => {
    const st = stepped(t, 6);
    g.position.y = -0.35 + (Math.floor(st * 1.2) % 2) * 0.05;
    g.rotation.x = Math.round(Math.sin(st * 0.7) * 2) * 0.006;
    beacon.visible = Math.floor(st * 2) % 2 === 0;
    prop.rotation.x = st * 0.5;
  });
  return { pos: p.clone(), group: g, lights };
}
