import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CELL, WALL_HEIGHT } from '../../data/maps';
import { BAYER_GLSL, hdr, occluding, stepped, toon } from '../../graphics/materials';
import { PAL, PixelTextureGenerator as Pix } from '../../graphics/PixelTextureGenerator';
import type { Level } from '../Level';

/** Light-shy overgrowth filling one cell. Recoils while your lamp is on it. */
export interface VineRef {
  local: [number, number];
  pos: THREE.Vector3;
  /** 0 = fully grown (solid), 1 = recoiled (walkable). */
  open: number;
  /** Seconds the recoil holds after the light leaves. */
  hold: number;
  stalks: { index: number; base: THREE.Matrix4; lean: THREE.Vector3 }[];
}

/** Spore pod: swells on a slow cycle and bursts early when lit. */
export interface PodRef {
  pos: THREE.Vector3;
  bulb: THREE.Mesh;
  petals: THREE.Object3D[];
  spots: THREE.MeshBasicMaterial;
  /** Seconds into the swell cycle. */
  phase: number;
  /** Lamp exposure accumulator. */
  lit: number;
  cooldown: number;
}

export interface Pickup {
  pos: THREE.Vector3;
  object: THREE.Object3D;
}

const VINE_STALKS = 13;

/** Screen-door glass shared by partitions and specimen tanks. */
export function glassMaterial(color = 0x7fe8f0, base = 0.12): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color(color) }, uBase: { value: base } },
    vertexShader: /* glsl */ `varying vec3 vN; varying vec3 vW;
      void main(){ vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `uniform vec3 uColor; uniform float uBase; varying vec3 vN; varying vec3 vW; ${BAYER_GLSL}
      void main(){
        vec3 V = normalize(cameraPosition - vW);
        float f = 1.0 - abs(dot(normalize(vN), V));
        float glint = step(0.93, fract(vW.x * 0.5 + vW.y * 0.9 - vW.z * 0.4));
        float a = uBase + pow(f, 2.0) * 0.45 + glint * 0.35;
        if (a < bayer4(gl_FragCoord.xy)) discard;
        gl_FragColor = vec4(mix(uColor * 0.45, vec3(0.85, 1.0, 1.0), glint * 0.7 + f * 0.25), 1.0);
      }`,
  });
}

/** One curved stalk (three tapering segments), base at the origin, ~1 unit tall. */
function stalkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  let y = 0;
  let x = 0;
  const seg = [
    { h: 0.42, w: 0.24, bend: 0.05 },
    { h: 0.34, w: 0.17, bend: 0.14 },
    { h: 0.26, w: 0.1, bend: 0.24 },
  ];
  for (const s of seg) {
    const g = new THREE.BoxGeometry(s.w, s.h, s.w);
    g.translate(0, s.h / 2, 0);
    g.rotateZ(-s.bend);
    g.translate(x, y, 0);
    parts.push(g);
    y += s.h * Math.cos(s.bend);
    x += s.h * Math.sin(s.bend);
  }
  return mergeGeometries(parts);
}

/**
 * Every vine cell in the chunk shares two instanced meshes (stalks + glowing
 * buds), so a whole overgrown hall costs two draw calls.
 */
export function buildVines(L: Level, cells: [number, number][]): VineRef[] {
  if (!cells.length) return [];
  const n = cells.length * VINE_STALKS;
  const stalks = new THREE.InstancedMesh(stalkGeometry(), toon({ map: Pix.vine() }), n);
  const buds = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.14, 0), hdr(0xc77dff, 1.5), n);
  stalks.castShadow = true;
  stalks.receiveShadow = true;
  const refs: VineRef[] = [];
  let k = 0;
  for (const [c, r] of cells) {
    const pos = L.cellCenter(c, r);
    let seed = L.hash(c, r) + 1;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const ref: VineRef = { local: [c, r], pos, open: 0, hold: 0, stalks: [] };
    for (let i = 0; i < VINE_STALKS; i++) {
      const ox = (rnd() - 0.5) * CELL * 0.85;
      const oz = (rnd() - 0.5) * CELL * 0.85;
      const h = 1.7 + rnd() * 1.0;
      const yaw = rnd() * Math.PI * 2;
      const base = new THREE.Matrix4().compose(
        new THREE.Vector3(pos.x + ox, 0, pos.z + oz),
        new THREE.Quaternion().setFromEuler(new THREE.Euler((rnd() - 0.5) * 0.4, yaw, (rnd() - 0.5) * 0.4)),
        new THREE.Vector3(1 + rnd() * 0.5, h, 1 + rnd() * 0.5),
      );
      const lean = new THREE.Vector3(ox, 0, oz).normalize();
      ref.stalks.push({ index: k, base, lean });
      k++;
    }
    refs.push(ref);
  }
  L.group.add(stalks, buds);
  const m = new THREE.Matrix4();
  const tip = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const tilt = new THREE.Matrix4();
  const lastOpen = new Map<VineRef, number>();
  const write = (t: number) => {
    const wiggle = stepped(t, 6);
    let dirty = false;
    for (const v of refs) {
      // Quantise the recoil so it reads as a few hand-drawn frames.
      const o = Math.round(v.open * 4) / 4;
      if (lastOpen.get(v) === o && o > 0) continue;
      lastOpen.set(v, o);
      dirty = true;
      for (const st of v.stalks) {
        st.base.decompose(p, q, s);
        const sway = o === 0 ? Math.round(Math.sin(wiggle * 2 + st.index) * 2) * 0.03 : 0;
        // Recoiling stalks shrink and splay outwards, away from the light.
        tilt.makeRotationAxis(new THREE.Vector3(st.lean.z, 0, -st.lean.x).normalize(), -o * 1.05 + sway);
        const shrink = 1 - o * 0.72;
        m.compose(p, q, s.clone().setY(s.y * shrink));
        m.premultiply(new THREE.Matrix4().makeTranslation(-p.x, 0, -p.z)).premultiply(tilt).premultiply(new THREE.Matrix4().makeTranslation(p.x, 0, p.z));
        stalks.setMatrixAt(st.index, m);
        tip.set(0.12, 1.0, 0).applyMatrix4(m);
        buds.setMatrixAt(st.index, new THREE.Matrix4().makeTranslation(tip.x, tip.y, tip.z));
      }
    }
    if (dirty) {
      stalks.instanceMatrix.needsUpdate = true;
      buds.instanceMatrix.needsUpdate = true;
    }
  };
  write(0);
  L.onUpdate((t) => write(t));
  return refs;
}

/** Bulbous pod on a stalk, ringed with petals that peel open when it bursts. */
export function buildPod(L: Level, p: THREE.Vector3): PodRef {
  const g = new THREE.Group();
  g.position.copy(p);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.18, 0.5, 5), toon({ map: Pix.vine() }));
  stem.position.y = 0.25;
  const bulb = new THREE.Mesh(new THREE.DodecahedronGeometry(0.42, 0), toon({ color: 0x5b2a7a, emissive: 0x2a0a40 }));
  bulb.position.y = 0.72;
  bulb.castShadow = true;
  const spots = hdr(0xd08cff, 1.4);
  const spotGeo = new THREE.BoxGeometry(0.08, 0.08, 0.08);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const dot = new THREE.Mesh(spotGeo, spots);
    dot.position.set(Math.cos(a) * 0.38, (i % 2 ? 0.1 : -0.06), Math.sin(a) * 0.38);
    bulb.add(dot);
  }
  const petals: THREE.Object3D[] = [];
  const petalMat = toon({ color: 0x2c5a3a });
  for (let i = 0; i < 5; i++) {
    const pivot = new THREE.Group();
    pivot.rotation.y = (i / 5) * Math.PI * 2;
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.06, 0.7), petalMat);
    leaf.position.set(0, 0, 0.36);
    const arm = new THREE.Group();
    arm.position.y = 0.42;
    arm.rotation.x = -0.9;
    arm.add(leaf);
    pivot.add(arm);
    g.add(pivot);
    petals.push(arm);
  }
  g.add(stem, bulb);
  L.group.add(g);
  L.collision.addCircle(p.x, p.z, 0.5);
  return { pos: p.clone(), bulb, petals, spots, phase: (L.hash(Math.round(p.x), Math.round(p.z)) % 60) / 10, lit: 0, cooldown: 0 };
}

/** Interior glass partition: low sill, dithered pane, posts at every cell edge. */
export function buildGlass(L: Level, cells: [number, number][]): void {
  if (!cells.length) return;
  const sill = toon({ map: Pix.plain(0x403830, 0.5) });
  L.instanced(new THREE.BoxGeometry(CELL, 0.6, CELL), sill, cells, 0.3, { cast: true });
  L.instanced(new THREE.BoxGeometry(CELL, 0.14, CELL), sill, cells, WALL_HEIGHT - 0.07);
  const pane = glassMaterial(0x9ff0ff, 0.1);
  const posts: THREE.Matrix4[] = [];
  for (const [c, r] of cells) {
    const p = L.cellCenter(c, r);
    // pane runs along whichever axis the partition does
    const alongX = L.cell(c - 1, r) === '"' || L.cell(c + 1, r) === '"';
    const g = new THREE.Mesh(new THREE.PlaneGeometry(CELL, WALL_HEIGHT - 0.74), pane);
    g.position.set(p.x, 0.6 + (WALL_HEIGHT - 0.74) / 2, p.z);
    if (!alongX) g.rotation.y = Math.PI / 2;
    L.group.add(g);
    posts.push(new THREE.Matrix4().makeTranslation(p.x + (alongX ? CELL / 2 : 0), WALL_HEIGHT / 2, p.z + (alongX ? 0 : CELL / 2)));
  }
  L.instancedM(new THREE.BoxGeometry(0.14, WALL_HEIGHT, 0.14), occluding(toon({ color: 0x2e2823 })), posts, true);
}

/** Specimen tank: glass cylinder of glowing fluid with something curled up inside. */
export function buildSpecimenTank(L: Level, p: THREE.Vector3): void {
  const g = new THREE.Group();
  g.position.copy(p);
  const metal = toon({ map: Pix.plain(0x403830, 0.5) });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.8, 0.36, 8), metal);
  base.position.y = 0.18;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.72, 0.3, 8), metal);
  cap.position.y = 2.25;
  const fluid = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.54, 1.74, 8), hdr(0x1e8f8a, 0.55, { transparent: true, opacity: 0.85 }));
  fluid.position.y = 1.23;
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 1.8, 10, 1, true), glassMaterial(0x7fe8f0, 0.06));
  glass.position.y = 1.26;
  // specimen: faceted curled shape with a glowing lure
  const body = new THREE.Mesh(new THREE.IcosahedronGeometry(0.28, 0), toon({ color: 0x1a1420 }));
  body.scale.set(1, 0.7, 1.4);
  body.position.y = 1.2;
  const lure = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), hdr(0xfff1a0, 2));
  lure.position.set(0, 1.55, 0.25);
  g.add(base, cap, fluid, body, lure, glass);
  base.castShadow = cap.castShadow = true;
  L.group.add(g);
  L.collision.addCircle(p.x, p.z, 0.78);
  L.addLight(new THREE.Vector3(p.x, 1.4, p.z + 0.8), 0x2ee8d8, 3, 5, { decay: 1.6 });
  const seed = p.x * 0.7;
  L.onUpdate((t) => {
    const st = stepped(t, 4);
    body.rotation.y = st * 0.4 + seed;
    body.position.y = 1.2 + (Math.floor(st * 2 + seed) % 2) * 0.04;
    lure.visible = Math.floor(st * 3 + seed) % 5 !== 0;
  });
}

/** Hydroponic troughs: instanced beds with glowing crops (all beds in one chunk = 3 draw calls). */
export function buildGrowBeds(L: Level, cells: [number, number][]): void {
  if (!cells.length) return;
  L.instanced(new THREE.BoxGeometry(CELL * 0.92, 0.6, CELL * 0.92), toon({ map: Pix.plain(0x2e3a30, 0.5) }), cells, 0.3, { cast: true });
  L.instanced(new THREE.BoxGeometry(CELL * 0.8, 0.04, CELL * 0.8), toon({ color: 0x1b140e }), cells, 0.62);
  const leaf = new THREE.BoxGeometry(0.09, 0.5, 0.09).translate(0, 0.25, 0);
  const crops: THREE.BufferGeometry[] = [];
  const pods: THREE.BufferGeometry[] = [];
  const pod = new THREE.OctahedronGeometry(0.09, 0);
  for (let i = 0; i < 5; i++) {
    const x = ((i * 0.37) % 1) * 1.2 - 0.6;
    const z = ((i * 0.61 + 0.2) % 1) * 1.2 - 0.6;
    const h = 0.6 + ((i * 7) % 5) * 0.12;
    crops.push(leaf.clone().scale(1, h, 1).rotateZ((i - 2) * 0.12).translate(x, 0.64, z));
    pods.push(pod.clone().translate(x + (i - 2) * 0.04, 0.64 + h * 0.5, z));
  }
  L.instanced(mergeGeometries(crops), toon({ color: 0x3f7a4a }), cells, 0, { turn: true, cast: true });
  L.instanced(mergeGeometries(pods), hdr(0x7ef9b0, 1.1), cells, 0, { turn: true });
  for (const [c, r] of cells) {
    const p = L.cellCenter(c, r);
    L.collision.addBox(p.x, p.z, CELL * 0.92, CELL * 0.92);
  }
  // One soft grow-light per bed cluster (every fourth bed) keeps the pool small.
  cells.forEach(([c, r], i) => {
    if (i % 4 === 0) L.addLight(L.cellCenter(c, r, 1.6), 0x8affc0, 3.5, 5, { decay: 1.6 });
  });
}

export function buildMedBed(L: Level, c: number, r: number, p: THREE.Vector3): void {
  const side = L.wallSide(c, r);
  const g = new THREE.Group();
  g.position.copy(p).addScaledVector(side, 0.25);
  g.rotation.y = Math.atan2(-side.x, -side.z) + Math.PI / 2;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.5, 0.9), toon({ map: Pix.plain(0x564b40, 0.5) }));
  frame.position.y = 0.3;
  const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.16, 0.82), toon({ color: 0xc9d6dc }));
  mattress.position.y = 0.62;
  const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.6), toon({ color: 0xe8eef2 }));
  pillow.position.set(-0.68, 0.74, 0);
  const sheet = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.06, 0.86), toon({ color: 0x6c8fa0 }));
  sheet.position.set(0.35, 0.72, 0);
  const pole = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.6, 0.06), toon({ color: 0x8f7f6a }));
  pole.position.set(-0.95, 0.8, 0.5);
  const screen = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.26, 0.06), hdr(0x4ade80, 1.2));
  screen.position.set(-0.95, 1.5, 0.5);
  frame.castShadow = mattress.castShadow = true;
  g.add(frame, mattress, pillow, sheet, pole, screen);
  L.group.add(g);
  const along = Math.abs(side.x) > 0 ? 'z' : 'x';
  L.collision.addBox(g.position.x, g.position.z, along === 'x' ? 1.95 : 0.95, along === 'x' ? 0.95 : 1.95);
  L.onUpdate((t) => (screen.visible = Math.floor(stepped(t, 3) * 3 + p.z) % 4 !== 0));
}

/** The specimen-collection hardsuit, hung on a rack. Taken when you pick it up. */
export function buildSuitRack(L: Level, c: number, r: number, p: THREE.Vector3): Pickup {
  const side = L.wallSide(c, r);
  const g = new THREE.Group();
  g.position.copy(p).addScaledVector(side, 0.5);
  g.rotation.y = Math.atan2(-side.x, -side.z);
  const frame = toon({ map: Pix.plain(0x2e2823, 0.5) });
  const back = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.2, 0.12), frame);
  back.position.y = 1.1;
  g.add(back);
  const suit = new THREE.Group();
  suit.position.set(0, 0, 0.32);
  const plate = toon({ color: 0x2f6f74 });
  const brass = toon({ map: Pix.helmet() });
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.75, 0.5), plate);
  torso.position.y = 1.35;
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.14, 8), brass);
  collar.position.y = 1.8;
  const helm = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 1), brass);
  helm.position.y = 2.06;
  const port = new THREE.Mesh(new THREE.CircleGeometry(0.2, 8), hdr(0x34b8c8, 1.0));
  port.position.set(0, 2.06, 0.33);
  const legs = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.7, 0.4), plate);
  legs.position.y = 0.62;
  const lights = hdr(0x7ef9e6, 1.6);
  for (const x of [-0.25, 0.25]) {
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.04), lights);
    l.position.set(x, 1.45, 0.26);
    suit.add(l);
  }
  suit.add(torso, collar, helm, port, legs);
  torso.castShadow = helm.castShadow = true;
  g.add(suit);
  L.group.add(g);
  L.collision.addBox(g.position.x, g.position.z, side.x !== 0 ? 0.8 : 1.7, side.x !== 0 ? 1.7 : 0.8);
  L.addLight(g.position.clone().setY(1.6).addScaledVector(side, -1), 0x7ef9e6, 3, 4.5, { decay: 1.6 });
  return { pos: p.clone(), object: suit };
}

/** Glowing moss on the deck. */
export function buildMoss(L: Level, cells: [number, number][]): void {
  if (!cells.length) return;
  const mat = hdr(0x9fdccf, 0.42, { map: Pix.moss(), transparent: true, alphaTest: 0.5, depthWrite: false });
  const geo = new THREE.PlaneGeometry(CELL * 0.9, CELL * 0.9).rotateX(-Math.PI / 2);
  L.instanced(geo, mat, cells, 0.02, { turn: true, receive: false });
}

/**
 * Overgrowth creeping down the walls we look at: hanging tendrils with buds.
 * Instanced across the whole wing.
 */
export function buildWallGrowth(L: Level, faces: { pos: THREE.Vector3; tan: THREE.Vector3; out: THREE.Vector3; seed: number }[]): void {
  if (!faces.length) return;
  const tendrils: THREE.Matrix4[] = [];
  const buds: THREE.Matrix4[] = [];
  const one = new THREE.Vector3(1, 1, 1);
  for (const f of faces) {
    const count = 2 + (f.seed % 3);
    for (let i = 0; i < count; i++) {
      const k = ((f.seed * (i + 3)) % 97) / 97;
      const len = 0.6 + ((f.seed * (i + 7)) % 13) / 10;
      const p = f.pos.clone().addScaledVector(f.tan, (k - 0.5) * CELL * 0.9).addScaledVector(f.out, 0.08);
      p.y = WALL_HEIGHT - len / 2;
      tendrils.push(new THREE.Matrix4().compose(p, new THREE.Quaternion(), new THREE.Vector3(1, len, 1)));
      buds.push(new THREE.Matrix4().compose(p.clone().setY(WALL_HEIGHT - len), new THREE.Quaternion(), one));
    }
  }
  L.instancedM(new THREE.BoxGeometry(0.08, 1, 0.08), occluding(toon({ color: 0x2c5a3a })), tendrils);
  L.instancedM(new THREE.OctahedronGeometry(0.08, 0), occluding(hdr(0xc77dff, 1.3)), buds);
}

export const BIO_COLORS = { vine: PAL.violet, moss: PAL.teal3 };
