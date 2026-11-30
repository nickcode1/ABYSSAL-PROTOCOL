import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CELL } from '../../data/maps';
import { facet, hdr, stepped, toon } from '../../graphics/materials';
import { PixelTextureGenerator as Pix } from '../../graphics/PixelTextureGenerator';
import type { Level } from '../Level';

/**
 * The open trench outside the hull: silt shelves that fall away into black,
 * boulders, glowing coral, black-smoker vents and a catwalk over the chasm.
 * There are no walls out here, so the camera always sees you.
 */
export function buildExterior(L: Level): void {
  const ground: [number, number][] = [];
  const edges: [number, number][] = [];
  const rocks: [number, number][] = [];
  const corals: [number, number][] = [];
  const walk: [number, number][] = [];
  for (let r = 0; r < L.rows; r++)
    for (let c = 0; c < L.cols; c++) {
      const ch = L.cell(c, r);
      if (ch === ' ') continue;
      if (ch === '+') {
        walk.push([c, r]);
        continue;
      }
      ground.push([c, r]);
      const open = (dc: number, dr: number) => L.cell(c + dc, r + dr) === ' ' && L.cellS(c + dc, r + dr) === ' ';
      if (open(1, 0) || open(-1, 0) || open(0, 1) || open(0, -1)) edges.push([c, r]);
      if (ch === 'r') rocks.push([c, r]);
      else if (ch === 'y') corals.push([c, r]);
      else if (ch === '^') buildSmoker(L, L.cellCenter(c, r));
      else L.marker(c, r, ch);
    }

  // Silt shelves (4 variants, quarter-turned) on a deep rock skirt at the edges.
  const tile = new THREE.BoxGeometry(CELL, 0.4, CELL);
  for (let v = 0; v < 3; v++)
    L.instanced(
      tile,
      toon({ map: Pix.seabed(v) }),
      ground.filter(([c, r]) => L.hash(c, r) % 3 === v),
      -0.2,
      { turn: true, jitter: 0.12 },
    );
  L.instanced(new THREE.BoxGeometry(CELL, 7, CELL), toon({ map: Pix.rock(), color: 0x5a6a70 }), edges, -3.9, { jitter: 0.15 }).receiveShadow = false;

  buildRocks(L, rocks);
  buildCoral(L, corals);
  buildCatwalk(L, walk);
}

/** 1–3 faceted boulders per rock cell, instanced. */
function buildRocks(L: Level, cells: [number, number][]): void {
  if (!cells.length) return;
  const list: THREE.Matrix4[] = [];
  for (const [c, r] of cells) {
    const p = L.cellCenter(c, r);
    const h = L.hash(c, r);
    const n = 1 + (h % 3);
    for (let i = 0; i < n; i++) {
      const k = ((h * (i + 3)) % 89) / 89;
      const s = 0.7 + ((h >> (i + 1)) % 7) / 8 + (i === 0 ? 0.4 : 0);
      list.push(
        new THREE.Matrix4().compose(
          new THREE.Vector3(p.x + (k - 0.5) * 1.2, s * 0.35, p.z + (((h * 7 * (i + 1)) % 53) / 53 - 0.5) * 1.2),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(k * 2, h * 0.37 + i, k)),
          new THREE.Vector3(s, s * (0.6 + k * 0.6), s),
        ),
      );
    }
    L.collision.addCircle(p.x, p.z, 0.95);
  }
  L.instancedM(facet(new THREE.DodecahedronGeometry(0.8, 0)), toon({ map: Pix.rock(), color: 0x7f9298 }), list, true);
}

/** Branching coral clusters, merged per glow colour; each cluster lights its patch of seabed. */
function buildCoral(L: Level, cells: [number, number][]): void {
  if (!cells.length) return;
  const geos: [THREE.BufferGeometry[], THREE.BufferGeometry[]] = [[], []];
  const twig = new THREE.BoxGeometry(0.14, 1, 0.14).translate(0, 0.5, 0);
  const tmp = new THREE.Object3D();
  let seed = 1;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const branch = (pos: THREE.Vector3, dir: THREE.Vector3, len: number, depth: number, which: 0 | 1) => {
    tmp.position.copy(pos);
    tmp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    tmp.scale.set(1, len, 1);
    tmp.updateMatrix();
    geos[which].push(twig.clone().applyMatrix4(tmp.matrix));
    if (depth <= 0) return;
    const tip = pos.clone().addScaledVector(dir.clone().normalize(), len);
    for (let k = 0; k < 2; k++) branch(tip, dir.clone().normalize().add(new THREE.Vector3((rnd() - 0.5) * 1.6, 0.4, (rnd() - 0.5) * 1.6)).normalize(), len * 0.66, depth - 1, which);
  };
  cells.forEach(([c, r], i) => {
    const p = L.cellCenter(c, r);
    seed = L.hash(c, r) + 7;
    const which = (i % 2) as 0 | 1;
    for (let k = 0; k < 3; k++) branch(new THREE.Vector3(p.x + (rnd() - 0.5) * 1.1, 0, p.z + (rnd() - 0.5) * 1.1), new THREE.Vector3((rnd() - 0.5) * 0.4, 1, (rnd() - 0.5) * 0.4), 0.7 + rnd() * 0.5, 3, which);
    L.collision.addCircle(p.x, p.z, 0.8);
    L.addLight(new THREE.Vector3(p.x, 1.6, p.z), which ? 0x7a6a8e : 0x8fb0a8, 9, 8, { decay: 1.5, priority: 1 });
  });
  const flat = (list: THREE.BufferGeometry[]) => mergeGeometries(list.map((x) => (x.index ? x.toNonIndexed() : x)));
  const cyan = hdr(0x06a8c8, 1.0);
  const violet = hdr(0x8a2ee0, 0.95);
  if (geos[0].length) L.group.add(new THREE.Mesh(flat(geos[0]), cyan));
  if (geos[1].length) L.group.add(new THREE.Mesh(flat(geos[1]), violet));
  L.onUpdate((t) => {
    const pulse = Math.floor(stepped(t, 3) * 3) % 4 === 0;
    cyan.color.set(0x06a8c8).multiplyScalar(pulse ? 0.7 : 1.0);
  });
}

/** Black smoker: a crusted chimney that belches scalding plumes on a rhythm (hazard handled like a vent). */
function buildSmoker(L: Level, p: THREE.Vector3): void {
  const g = new THREE.Group();
  g.position.copy(p);
  const crust = toon({ map: Pix.rock(), color: 0x4a4440 });
  const parts = [
    { r0: 0.75, r1: 0.6, h: 0.7 },
    { r0: 0.55, r1: 0.45, h: 0.8 },
    { r0: 0.42, r1: 0.34, h: 0.6 },
  ];
  let y = 0;
  for (const s of parts) {
    const m = new THREE.Mesh(facet(new THREE.CylinderGeometry(s.r1, s.r0, s.h, 6)), crust);
    m.position.y = y + s.h / 2;
    m.rotation.y = y * 3;
    m.castShadow = true;
    g.add(m);
    y += s.h;
  }
  const mouth = hdr(0xff7a2a, 1.6);
  const lip = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.06, 6), mouth);
  lip.position.y = y + 0.01;
  g.add(lip);
  L.group.add(g);
  L.collision.addCircle(p.x, p.z, 0.7);
  L.vents.push({ pos: p.clone(), phase: (L.hash(Math.round(p.x), Math.round(p.z)) % 2) as 0 | 1, kind: 'smoker' });
  const src = L.addLight(new THREE.Vector3(p.x, y + 0.6, p.z), 0xff6a20, 5, 6, { decay: 1.6, priority: 1 });
  L.onUpdate((t) => {
    const hot = Math.floor(stepped(t, 4) * 4 + p.x) % 3 !== 0;
    mouth.color.set(0xff7a2a).multiplyScalar(hot ? 1.6 : 0.9);
    src.intensity = hot ? 6 : 3;
  });
}

/** Grated catwalk over the chasm, with rails on its open sides and struts dropping into the dark. */
function buildCatwalk(L: Level, cells: [number, number][]): void {
  if (!cells.length) return;
  L.instanced(new THREE.BoxGeometry(CELL, 0.2, CELL), toon({ map: Pix.grate() }), cells, -0.1, { receive: true });
  const rails: THREE.Matrix4[] = [];
  const posts: THREE.Matrix4[] = [];
  const struts: THREE.Matrix4[] = [];
  const one = new THREE.Vector3(1, 1, 1);
  for (const [c, r] of cells) {
    const p = L.cellCenter(c, r);
    for (const [dc, dr] of [
      [0, 1],
      [0, -1],
    ] as const) {
      if (L.cell(c, r + dr) === '+') continue;
      const z = p.z + (dr * CELL) / 2 - dr * 0.1;
      rails.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, 0.85, z), new THREE.Quaternion(), one));
      rails.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, 0.45, z), new THREE.Quaternion(), one));
      posts.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x - CELL / 2 + 0.1, 0.45, z), new THREE.Quaternion(), one));
      void dc;
    }
    struts.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, -2.2, p.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0.5)), one));
  }
  L.instancedM(new THREE.BoxGeometry(CELL, 0.08, 0.08), toon({ color: 0x7d5530 }), rails);
  L.instancedM(new THREE.BoxGeometry(0.1, 0.9, 0.1), toon({ color: 0x283333 }), posts, true);
  L.instancedM(new THREE.BoxGeometry(0.16, 4.2, 0.16), toon({ color: 0x1d2627 }), struts);
}
