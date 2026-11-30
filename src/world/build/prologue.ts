import * as THREE from 'three';
import { CELL } from '../../data/maps';
import { BAYER_GLSL, glow, hdr, occluding, stepped, toon } from '../../graphics/materials';
import { BRIEF, PAL, PixelTextureGenerator as Pix } from '../../graphics/PixelTextureGenerator';
import type { Level } from '../Level';
import type { LightSource } from '../LightPool';
import type { Pickup } from './bio';

/**
 * Props for the isolated opening on the upper docking ring (Docking Bay 04):
 * the wrecked airlock, the flooded observation catwalk and the security
 * checkpoint. Everything that the Prologue story module needs to touch at
 * runtime is collected in `PrologueRefs`.
 */
export interface PrologueRefs {
  /** Wall face in front of the cracked depth gauge. */
  gauge: THREE.Vector3 | null;
  /** Blown junction box + breaker feeding bulkhead D4-2. */
  breaker: { pos: THREE.Vector3; face: THREE.Mesh; lamp: THREE.MeshBasicMaterial; spark: THREE.Vector3; reset: boolean } | null;
  /** The hidden power line from the breaker to D4-2 (revealed by the scanner). */
  conduit: { group: THREE.Group; material: THREE.MeshBasicMaterial; points: THREE.Vector3[]; reveal: number; label: THREE.Vector3 } | null;
  /** Guard desk with the cooling coffee. */
  desk: THREE.Vector3 | null;
  /** Pressure wheel on the Atrium hatch (spin it while cycling). */
  wheel: { group: THREE.Group; spin: number } | null;
  /** Scorched inner frame of the severed skiff lock. */
  scorch: THREE.Vector3 | null;
  /** Hairline fracture in the catwalk glass. */
  fracture: THREE.Vector3 | null;
  beacon: LightSource | null;
}

const REFS = new WeakMap<Level, PrologueRefs>();

export function prologueRefs(L: Level): PrologueRefs {
  let r = REFS.get(L);
  if (!r) {
    r = { gauge: null, breaker: null, conduit: null, desk: null, wheel: null, scorch: null, fracture: null, beacon: null };
    REFS.set(L, r);
  }
  return r;
}

/** Wall-mounted group: origin on the wall face behind cell (c, r), local +z into the room. */
function onWall(L: Level, c: number, r: number, p: THREE.Vector3): { g: THREE.Group; side: THREE.Vector3 } {
  const side = L.wallSide(c, r);
  const g = new THREE.Group();
  g.position.copy(p).addScaledVector(side, CELL / 2 - 0.02);
  g.rotation.y = Math.atan2(-side.x, -side.z);
  L.group.add(g);
  return { g, side };
}

function decal(tex: THREE.Texture, w: number, h: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), toon({ map: tex, transparent: true, alphaTest: 0.5, depthWrite: false }));
  m.receiveShadow = true;
  return m;
}

/** Additive dithered light shaft (beacon sweep). */
function shaftMaterial(color: number, opacity: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform vec3 uColor; uniform float uOpacity; varying vec2 vUv; ${BAYER_GLSL}
      void main(){ float a = uOpacity * pow(clamp(vUv.y, 0.0, 1.0), 1.4);
        if (a < bayer4(gl_FragCoord.xy)) discard;
        gl_FragColor = vec4(uColor * 0.4, 1.0); }`,
  });
}

/** Floating 1 px dust motes inside a room box (settling after the blast). */
function dustMotes(L: Level, min: THREE.Vector3, max: THREE.Vector3, count: number): void {
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = THREE.MathUtils.lerp(min.x, max.x, Math.random());
    pos[i * 3 + 1] = THREE.MathUtils.lerp(0.2, 2.6, Math.random());
    pos[i * 3 + 2] = THREE.MathUtils.lerp(min.z, max.z, Math.random());
    seed[i] = Math.random() * 100;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    depthWrite: false,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(BRIEF.lampSpill) } },
    vertexShader: /* glsl */ `attribute float aSeed; uniform float uTime; varying float vA;
      void main(){
        vec3 p = position; float t = floor(uTime * 10.0) / 10.0;
        p.x += sin(t * 0.3 + aSeed) * 0.35; p.z += cos(t * 0.23 + aSeed * 1.7) * 0.35;
        p.y = 0.2 + mod(p.y - 0.2 - t * 0.05 * fract(aSeed), 2.4);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        gl_PointSize = 1.0; vA = 0.25 + 0.5 * fract(aSeed * 3.3);
      }`,
    fragmentShader: /* glsl */ `uniform vec3 uColor; varying float vA; ${BAYER_GLSL}
      void main(){ if (vA < bayer4(gl_FragCoord.xy)) discard; gl_FragColor = vec4(uColor * 0.8, 1.0); }`,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  L.group.add(pts);
  L.onUpdate((t) => (mat.uniforms.uTime.value = t));
}

// ---------------------------------------------------------------------------
// Marker props
// ---------------------------------------------------------------------------

/** Emergency locker hanging open, the Diagnostic Scanner clipped inside. */
export function buildScannerLocker(L: Level, c: number, r: number, p: THREE.Vector3): Pickup {
  const { g, side } = onWall(L, c, r, p);
  g.position.addScaledVector(side, -0.36);
  const shell = toon({ map: Pix.plain(0x283333, 0.5) });
  const inside = toon({ color: 0x0c1012 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.9, 0.6), [shell, shell, shell, shell, inside, shell]);
  body.position.y = 0.95;
  body.castShadow = body.receiveShadow = true;
  g.add(body);
  // Hazard stripe across the top and a red EMERGENCY bar.
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.12, 0.62), toon({ map: Pix.hazardPaint() }));
  stripe.position.y = 1.78;
  g.add(stripe);
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.86, 1.8, 0.05), toon({ map: Pix.locker() }));
  door.geometry.translate(-0.43, 0, 0);
  door.position.set(0.45, 0.95, 0.32);
  door.rotation.y = -1.9;
  g.add(door);
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.05, 0.5), shell);
  shelf.position.set(0, 1.05, 0.02);
  g.add(shelf);
  // The scanner: grip, head, a dim screen.
  const tool = new THREE.Group();
  tool.position.set(0, 1.2, 0.1);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.3, 0.12), toon({ color: 0x1d2627 }));
  grip.position.y = -0.05;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.16, 0.18), toon({ color: 0x566360 }));
  head.position.y = 0.14;
  const screen = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.08, 0.02), glow(PAL.teal3));
  screen.position.set(0, 0.15, 0.1);
  tool.add(grip, head, screen);
  g.add(tool);
  // Emergency-locker status lamp on top: the one steady practical in the wrecked airlock.
  const status = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.12), hdr(BRIEF.tungsten, 2));
  status.position.set(0, 1.98, 0.22);
  g.add(status);
  L.onUpdate((t) => screen.material.color.set(Math.floor(stepped(t, 2) * 2) % 2 ? PAL.teal3 : PAL.teal1));
  L.collision.addBox(g.position.x, g.position.z, side.x !== 0 ? 0.7 : 1.0, side.x !== 0 ? 1.0 : 0.7);
  L.addLight(g.position.clone().setY(1.6).addScaledVector(side, -1.0), BRIEF.tungsten, 8, 6, { decay: 1.6, priority: 2 });
  return { pos: p.clone(), object: tool };
}

/** Cracked analogue depth gauge, needle pinned at 6,120 m. */
export function buildDepthGauge(L: Level, c: number, r: number, p: THREE.Vector3): void {
  const { g } = onWall(L, c, r, p);
  const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.14, 10), occluding(toon({ map: Pix.plain(0x3a4443, 0.5) })));
  housing.rotation.x = Math.PI / 2;
  housing.position.set(0, 1.55, 0.07);
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.36, 16), occluding(toon({ map: Pix.depthGauge() })));
  face.position.set(0, 1.55, 0.15);
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.2, 6), occluding(toon({ map: Pix.pipe('iron') })));
  pipe.position.set(0, 0.85, 0.06);
  g.add(housing, face, pipe);
  prologueRefs(L).gauge = p.clone();
}

/** Blown junction box: breaker panel, soot, sparks. Reset by the player. */
export function buildBreaker(L: Level, c: number, r: number, p: THREE.Vector3): void {
  const { g } = onWall(L, c, r, p);
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.9, 0.34), toon({ map: Pix.plain(0x283333, 0.5) }));
  box.position.set(0, 1.25, 0.17);
  box.castShadow = true;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.66), toon({ map: Pix.breaker(true) }));
  face.position.set(0, 1.25, 0.345);
  const lamp = glow(PAL.red);
  const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.06), lamp);
  bulb.position.set(0, 1.78, 0.2);
  const soot = decal(Pix.scorch(), 1.9, 1.9);
  soot.position.set(0.1, 1.35, 0.01);
  const riser = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.85, 0.08), toon({ color: 0x1d2627 }));
  riser.position.set(0.3, 0.42, 0.05);
  g.add(soot, box, face, bulb, riser);
  g.updateMatrixWorld(true);
  const spark = g.localToWorld(new THREE.Vector3(0.2, 1.45, 0.4));
  L.sparkSources.push(spark);
  prologueRefs(L).breaker = { pos: p.clone(), face, lamp, spark, reset: false };
  L.onUpdate((t) => {
    const b = prologueRefs(L).breaker!;
    if (b.reset) return;
    lamp.color.set(Math.floor(stepped(t, 3) * 3) % 3 === 0 ? PAL.red0 : PAL.red);
  });
}

/** Abandoned guard desk: chair pushed back, clipboard, a mug still steaming. */
export function buildGuardDesk(L: Level, _c: number, _r: number, p: THREE.Vector3): void {
  const g = new THREE.Group();
  g.position.copy(p).add(new THREE.Vector3(0, 0, -0.3));
  const top = toon({ map: Pix.plain(0x3a4443, 0.5) });
  const desk = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.08, 0.9), top);
  desk.position.y = 0.82;
  desk.castShadow = desk.receiveShadow = true;
  const front = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.78, 0.06), toon({ map: Pix.plain(0x1d2627, 0.5) }));
  front.position.set(0, 0.4, 0.42);
  const clip = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.02, 0.44), toon({ color: 0x8e9c98 }));
  clip.position.set(-0.4, 0.87, 0);
  clip.rotation.y = 0.3;
  const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.07, 0.17, 8), toon({ color: 0x6b6559 }));
  mug.position.set(0.45, 0.95, 0.05);
  const coffee = new THREE.Mesh(new THREE.CircleGeometry(0.065, 8), toon({ color: 0x1e120a }));
  coffee.rotation.x = -Math.PI / 2;
  coffee.position.set(0.45, 1.03, 0.05);
  const chair = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.08, 0.55), toon({ color: 0x1d2627 }));
  chair.position.set(-0.2, 0.48, 0.95);
  chair.rotation.y = 0.5;
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.6, 0.06), toon({ color: 0x1d2627 }));
  back.position.set(-0.05, 0.8, 1.2);
  back.rotation.y = 0.5;
  g.add(desk, front, clip, mug, coffee, chair, back);
  // Steam: three pixel wisps rising off the mug on a stepped clock.
  const steamMat = glow(PAL.steel4, { transparent: true, opacity: 0.6, depthWrite: false });
  const wisps = [0, 1, 2].map((i) => {
    const w = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.06, 0.03), steamMat);
    w.userData.phase = i / 3;
    g.add(w);
    return w;
  });
  L.onUpdate((t) => {
    const st = stepped(t, 6);
    for (const w of wisps) {
      const k = (st * 0.5 + (w.userData.phase as number)) % 1;
      w.position.set(0.45 + Math.round(Math.sin(k * 9 + (w.userData.phase as number) * 6) * 2) * 0.02, 1.08 + k * 0.45, 0.05);
      w.visible = k < 0.85;
    }
  });
  L.group.add(g);
  L.collision.addBox(g.position.x, g.position.z, 1.8, 1.0);
  prologueRefs(L).desk = g.position.clone();
}

/** Access ladder bolted to the Atrium's north wall: where you come down from the upper ring. */
export function buildLadder(L: Level, c: number, r: number, p: THREE.Vector3): void {
  const { g, side } = onWall(L, c, r, p);
  const metal = occluding(toon({ map: Pix.plain(0x566360, 0.5) }));
  for (const x of [-0.34, 0.34]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.11, 7, 0.11), metal);
    rail.position.set(x, 3.5, 0.32);
    rail.castShadow = true;
    g.add(rail);
  }
  for (let y = 0.35; y < 7; y += 0.42) {
    const rung = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.07, 0.07), metal);
    rung.position.set(0, y, 0.32);
    g.add(rung);
  }
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.08, 4, 10), occluding(toon({ map: Pix.hazardPaint() })));
  ring.rotation.x = Math.PI / 2;
  ring.position.set(0, 4.6, 0.35);
  g.add(ring);
  // Caged tungsten lamp over the landing, so the arrival point reads from across the hall.
  const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.24, 0.15), occluding(hdr(BRIEF.tungsten, 2.2)));
  bulb.position.set(0.75, 2.1, 0.14);
  g.add(bulb);
  L.addLight(g.position.clone().setY(2.0).addScaledVector(side, -1.0), BRIEF.tungsten, 12, 8, { decay: 1.5, flicker: 7.7 });
}

// ---------------------------------------------------------------------------
// Room dressing that depends on doors and windows (run after the grid is built)
// ---------------------------------------------------------------------------

export function decoratePrologue(L: Level): void {
  const refs = prologueRefs(L);

  // ---- Room 1: wrecked airlock -------------------------------------------
  const skiff = L.doors.find((d) => d.ch === '!');
  if (skiff) {
    // Soot fans out *into* the room from the inner frame: the charge was on this side.
    const wallFace = skiff.pos.clone().addScaledVector(skiff.facing, CELL / 2 + 0.03);
    const rot = Math.atan2(skiff.facing.x, skiff.facing.z);
    for (const [dx, y, s] of [
      [0, 1.3, 3.4],
      [-1.4, 0.9, 2.0],
      [1.5, 1.6, 2.2],
    ] as const) {
      const d = decal(Pix.scorch(), s, s);
      const tan = new THREE.Vector3(Math.cos(rot), 0, -Math.sin(rot));
      d.position.copy(wallFace).addScaledVector(tan, dx).setY(y);
      d.rotation.y = rot;
      L.group.add(d);
    }
    const floor = decal(Pix.scorch(), 2.4, 2.4);
    floor.rotation.x = -Math.PI / 2;
    floor.position.copy(skiff.pos).addScaledVector(skiff.facing, CELL * 0.8).setY(0.014);
    L.group.add(floor);
    refs.scorch = skiff.pos.clone().addScaledVector(skiff.facing, CELL * 0.9);
    // Sparks from the severed umbilical seam.
    L.sparkSources.push(skiff.pos.clone().addScaledVector(skiff.facing, CELL / 2 + 0.15).setY(1.9));

    // Dying red emergency beacon over the hatch: slow sweep that keeps cutting out.
    const beacon = new THREE.Group();
    beacon.position.copy(wallFace).addScaledVector(skiff.facing, 0.25).setY(2.35);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.12, 6), toon({ color: 0x1d2627 }));
    const domeMat = hdr(BRIEF.hazard, 2);
    const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.15, 0.18, 6), domeMat);
    dome.position.y = 0.14;
    const beam = new THREE.Mesh(new THREE.ConeGeometry(0.6, 2.6, 8, 1, true), shaftMaterial(0x9e2a22, 0.45));
    beam.geometry.translate(0, -1.3, 0);
    beam.geometry.rotateZ(Math.PI / 2 + 0.15);
    const spinner = new THREE.Group();
    spinner.position.y = 0.14;
    spinner.add(beam);
    beacon.add(base, dome, spinner);
    L.group.add(beacon);
    const src = L.addLight(beacon.position.clone().addScaledVector(skiff.facing, 1.2).setY(2.0), 0xb0302a, 16, 12, { decay: 1.4, priority: 4 });
    refs.beacon = src;
    const red = new THREE.Color(BRIEF.hazard).multiplyScalar(2);
    const dead = new THREE.Color(PAL.red0).multiplyScalar(0.6);
    L.onUpdate((t) => {
      const st = stepped(t, 10);
      spinner.rotation.y = st * 1.6;
      // Failing: drops out in short, irregular stutters.
      const n = Math.sin(st * 2.3) * Math.sin(st * 0.71 + 1.3);
      const out = n > 0.8 || Math.floor(st * 10) % 23 === 0;
      const lit = !out && Math.floor(st * 2) % 2 === 0;
      src.intensity = out ? 1 : lit ? 18 : 8;
      domeMat.color.copy(out ? dead : red);
      spinner.visible = !out;
    });
  }

  // Emergency strobes: ankle-height red strips on the walls, blinking out of step.
  // (Airlock and catwalk only; the checkpoint has its own CRT and cage lamp.)
  const strips: { c: number; r: number }[] = [
    { c: 6, r: 3 },
    { c: 1, r: 7 },
    { c: 10, r: 4 },
    { c: 19, r: 4 },
  ];
  strips.forEach(({ c, r }, i) => {
    if (!L.isFloor(c, r)) return;
    const p = L.cellCenter(c, r);
    const side = L.wallSide(c, r);
    const face = p.clone().addScaledVector(side, CELL / 2 - 0.04);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(side.x !== 0 ? 0.06 : 1.3, 0.07, side.x !== 0 ? 1.3 : 0.06), hdr(BRIEF.hazard, 1.4));
    bar.position.copy(face).setY(0.32);
    L.group.add(bar);
    const src = L.addLight(face.clone().addScaledVector(side, -0.9).setY(0.6), 0xb0302a, 7, 8, { decay: 1.5 });
    const mat = bar.material as THREE.MeshBasicMaterial;
    const on = new THREE.Color(BRIEF.hazard).multiplyScalar(1.6);
    const off = new THREE.Color(BRIEF.hazard).multiplyScalar(0.3);
    L.onUpdate((t) => {
      const lit = Math.floor(stepped(t, 4) * 4 + i * 1.5) % 4 < 3;
      src.intensity = lit ? 9 : 2;
      mat.color.copy(lit ? on : off);
    });
  });

  // Fluorescent tubes on the catwalk's solid wall sections: one steady-ish, one sputtering.
  [
    { c: 8, r: 3, sputter: 0.35 },
    { c: 14, r: 3, sputter: 0.8 },
  ].forEach((tubeCell) => {
    if (!L.isFloor(tubeCell.c, tubeCell.r)) return;
    const p = L.cellCenter(tubeCell.c, tubeCell.r);
    const side = L.wallSide(tubeCell.c, tubeCell.r);
    const face = p.clone().addScaledVector(side, CELL / 2 - 0.02);
    const g = new THREE.Group();
    g.position.copy(face);
    g.rotation.y = Math.atan2(-side.x, -side.z);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.1, 0.16), occluding(toon({ map: Pix.plain(0x1d2627, 0.5) })));
    housing.position.set(0, 1.98, 0.1);
    const tubeMat = occluding(hdr(BRIEF.fluoro, 1.6));
    const tube = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.06, 0.06), tubeMat);
    tube.position.set(0, 1.9, 0.17);
    g.add(housing, tube);
    L.group.add(g);
    const src = L.addLight(face.clone().addScaledVector(side, -1.0).setY(1.8), BRIEF.fluoro, 14, 10, { decay: 1.5, priority: 2 });
    const on = new THREE.Color(BRIEF.fluoro).multiplyScalar(1.6);
    const off = new THREE.Color(BRIEF.fluoro).multiplyScalar(0.2);
    L.onUpdate((t) => {
      const st = stepped(t, 12);
      const dead = Math.sin(st * 3.7 + tubeCell.c) * Math.sin(st * 1.3 + 0.7) > tubeCell.sputter || Math.floor(st * 12 + tubeCell.c) % 31 === 0;
      src.intensity = dead ? 0.5 : 14;
      tubeMat.color.copy(dead ? off : on);
    });
  });

  // The catwalk flood is lit only by what's around it: keep its surface dark.
  for (const mesh of [L.water?.shallowMesh, L.water?.deepMesh]) {
    const u = (mesh?.material as THREE.ShaderMaterial | undefined)?.uniforms;
    if (u?.uGain) u.uGain.value = 0.32;
  }

  // Dust motes settling in the airlock.
  const lockCells: [number, number][] = [];
  for (let r = 0; r < L.rows; r++) for (let c = 0; c < 8; c++) if (L.isFloor(c, r)) lockCells.push([c, r]);
  if (lockCells.length) {
    const min = new THREE.Vector3(Infinity, 0, Infinity);
    const max = new THREE.Vector3(-Infinity, 0, -Infinity);
    for (const [c, r] of lockCells) {
      min.x = Math.min(min.x, L.wx(c) - 1);
      min.z = Math.min(min.z, L.wz(r) - 1);
      max.x = Math.max(max.x, L.wx(c) + 1);
      max.z = Math.max(max.z, L.wz(r) + 1);
    }
    dustMotes(L, min, max, 140);
  }

  // ---- Room 2: flooded observation catwalk ---------------------------------
  const vp = [...L.viewports].sort((a, b) => b.center.x - a.center.x)[0];
  if (vp) {
    // Hairline fracture on the inner face of the glass, seeping.
    const inner = vp.center.clone().addScaledVector(vp.out, -CELL / 2 - 0.04);
    const crack = decal(Pix.crack(), 1.3, 1.3);
    crack.position.copy(inner).setY(1.55);
    crack.rotation.y = Math.atan2(-vp.out.x, -vp.out.z);
    L.group.add(crack);
    refs.fracture = inner.clone().setY(0);
    const dripMat = glow(PAL.teal2, { transparent: true, opacity: 0.8, depthWrite: false });
    const drips = [0, 1, 2, 3].map((i) => {
      const d = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.08, 0.03), dripMat);
      d.userData.phase = i / 4;
      d.userData.dx = (i - 1.5) * 0.12;
      L.group.add(d);
      return d;
    });
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 1.0), glow(PAL.teal1, { transparent: true, opacity: 0.55, depthWrite: false }));
    sheet.position.copy(inner).addScaledVector(vp.out, -0.01).setY(1.0);
    sheet.rotation.y = crack.rotation.y;
    L.group.add(sheet);
    L.onUpdate((t) => {
      const st = stepped(t, 12);
      for (const d of drips) {
        const k = (st * 0.7 + (d.userData.phase as number)) % 1;
        d.position.copy(inner).addScaledVector(vp.out, -0.08);
        d.position.x += (d.userData.dx as number) * Math.abs(vp.out.z);
        d.position.z += (d.userData.dx as number) * Math.abs(vp.out.x);
        d.position.y = 1.4 - k * k * 1.4;
      }
    });
  }

  // Hidden feed for D4-2: runs under the glass from the bulkhead back to the junction box.
  const d42 = L.doors.find((d) => d.ch === '9');
  const breaker = refs.breaker;
  if (d42 && breaker) {
    const [dc, dr] = d42.local;
    // North wall face of the catwalk (the window/sill line).
    const z = L.wz(dr - 1) + CELL / 2 + 0.06;
    const x0 = L.wx(dc) - CELL / 2 - 0.05;
    const x1 = breaker.pos.x + 0.3;
    const material = glow(PAL.teal3, { transparent: true, opacity: 0, depthWrite: false });
    const group = new THREE.Group();
    for (const y of [0.24, 0.36]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(x0 - x1, 0.05, 0.03), material);
      m.position.set((x0 + x1) / 2, y, z);
      group.add(m);
    }
    const riser = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.8, 0.03), material);
    riser.position.set(x1, 0.7, z);
    const doorRiser = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.4, 0.03), material);
    doorRiser.position.set(x0, 0.95, z);
    group.add(riser, doorRiser);
    for (let x = x1 + 1.2; x < x0 - 0.4; x += 2.4) {
      const j = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.04), material);
      j.position.set(x, 0.3, z);
      group.add(j);
    }
    group.visible = false;
    L.group.add(group);
    const points: THREE.Vector3[] = [];
    for (let x = x1; x <= x0; x += 0.9) points.push(new THREE.Vector3(x, 0, z));
    refs.conduit = { group, material, points, reveal: 0, label: new THREE.Vector3((x0 + x1) / 2, 1.2, z) };
  }

  // ---- Room 3: security checkpoint -----------------------------------------
  const hatch = L.doors.find((d) => d.ch === '0');
  if (hatch) {
    // Big manual pressure wheel on the hatch panel (slides away with it).
    const wheel = new THREE.Group();
    wheel.position.set(0, 1.05, 0.2);
    const brass = toon({ map: Pix.plain(0x5c4c32, 0.5) });
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.055, 4, 12), brass);
    wheel.add(rim);
    for (let i = 0; i < 4; i++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.06, 0.05), brass);
      spoke.rotation.z = (i / 4) * Math.PI;
      wheel.add(spoke);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.12, 8), toon({ color: 0x1d2627 }));
    hub.rotation.x = Math.PI / 2;
    wheel.add(hub);
    hatch.panel.add(wheel);
    refs.wheel = { group: wheel, spin: 0 };
    L.onUpdate((_t, dt) => {
      const w = prologueRefs(L).wheel!;
      if (w.spin > 0) {
        w.spin = Math.max(0, w.spin - dt);
        w.group.rotation.z = Math.round((w.group.rotation.z - dt * 2.4) / 0.2) * 0.2;
      }
    });
  }

  // The checkpoint CRT is on its last legs: its spill light keeps dropping out.
  const crt = L.consoles.get('C');
  if (crt) {
    L.onUpdate((t) => {
      const st = stepped(t, 10);
      if (Math.sin(st * 5.1) * Math.sin(st * 1.7 + 0.4) > 0.6) crt.light.intensity = 0.8;
    });
  }
}
