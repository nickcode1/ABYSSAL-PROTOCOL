import * as THREE from 'three';
import { CELL, WALL_HEIGHT } from '../../data/maps';
import { BAYER_GLSL, hdr, occluding, stepped, toon } from '../../graphics/materials';
import { PAL, PixelCanvas, PixelTextureGenerator as Pix } from '../../graphics/PixelTextureGenerator';
import type { Level } from '../Level';

export const CAMERA_RANGE = 9;
export const CAMERA_HALF_ANGLE = 0.36;

/** Wall-mounted security camera that sweeps a vision cone across the floor. */
export interface CameraRef {
  /** Lens position (world). */
  pos: THREE.Vector3;
  /** Yaw the camera centres its sweep on (radians, atan2(x, z)). */
  baseYaw: number;
  sweep: number;
  phase: number;
  yaw: number;
  head: THREE.Object3D;
  cone: THREE.Mesh;
  coneMat: THREE.ShaderMaterial;
  lens: THREE.MeshBasicMaterial;
  /** 0..1 detection build-up while it can see you. */
  meter: number;
  active: boolean;
}

/** Laser tripwire spanning a corridor between two wall emitters. */
export interface TripwireRef {
  a: THREE.Vector3;
  b: THREE.Vector3;
  beam: THREE.Mesh;
  beamMat: THREE.MeshBasicMaterial;
  /** Seconds left of scanner reveal. */
  reveal: number;
  active: boolean;
}

/** Ground fan showing what a camera can see: an ordered-dither red wedge. */
function coneMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uColor: { value: new THREE.Color(0xff3b2a) }, uAlpha: { value: 0.35 } },
    vertexShader: /* glsl */ `varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `uniform vec3 uColor; uniform float uAlpha; varying vec2 vP; ${BAYER_GLSL}
      void main(){
        float d = length(vP) / ${CAMERA_RANGE.toFixed(1)};
        float a = uAlpha * (1.0 - d * 0.7);
        float rim = step(0.94, d);
        a = max(a, rim * uAlpha * 1.6);
        if (a < bayer4(gl_FragCoord.xy)) discard;
        gl_FragColor = vec4(uColor * (0.6 + rim), 1.0);
      }`,
  });
}

export function buildCamera(L: Level, c: number, r: number): CameraRef {
  // Face whichever side has floor (prefer the room the camera can see from the front).
  const dirs: [number, number][] = [
    [0, 1],
    [-1, 0],
    [1, 0],
    [0, -1],
  ];
  const [dc, dr] = dirs.find(([x, y]) => L.isRoom(c + x, r + y, true)) ?? [0, 1];
  const out = new THREE.Vector3(dc, 0, dr);
  const face = L.cellCenter(c, r).addScaledVector(out, CELL / 2);
  const mount = new THREE.Group();
  mount.position.copy(face).setY(WALL_HEIGHT - 0.35);
  const metal = occluding(toon({ map: Pix.plain(0x1d2627, 0.5) }));
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.08), metal);
  plate.lookAt(plate.position.clone().add(out));
  mount.add(plate);
  const head = new THREE.Group();
  head.position.addScaledVector(out, 0.28);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 0.5), toon({ color: 0x8e9c98 }));
  const lensMat = hdr(PAL.red, 2.4);
  const lens = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.06), lensMat);
  lens.position.z = 0.27;
  head.add(body, lens);
  mount.add(head);
  L.group.add(mount);
  const baseYaw = Math.atan2(out.x, out.z);
  const coneMat = coneMaterial();
  const cone = new THREE.Mesh(new THREE.CircleGeometry(CAMERA_RANGE, 14, Math.PI / 2 - CAMERA_HALF_ANGLE, CAMERA_HALF_ANGLE * 2), coneMat);
  cone.rotation.x = -Math.PI / 2;
  cone.position.set(face.x, 0.03, face.z);
  cone.renderOrder = 3;
  L.group.add(cone);
  return {
    pos: mount.position.clone().addScaledVector(out, 0.5),
    baseYaw,
    sweep: 0.85,
    phase: (L.hash(c, r) % 10) / 3,
    yaw: baseYaw,
    head,
    cone,
    coneMat,
    lens: lensMat,
    meter: 0,
    active: true,
  };
}

/** Group '|' cells into straight beams that run across the corridor. */
export function buildTripwires(L: Level, cells: [number, number][]): TripwireRef[] {
  const left = new Set(cells.map(([c, r]) => `${c},${r}`));
  const out: TripwireRef[] = [];
  const emitterMat = occluding(toon({ color: 0x121a1c }));
  for (const [c, r] of cells) {
    if (!left.has(`${c},${r}`)) continue;
    const vertical = left.has(`${c},${r + 1}`) || left.has(`${c},${r - 1}`);
    const run: [number, number][] = [];
    let k = 0;
    while (left.has(vertical ? `${c},${r + k}` : `${c + k},${r}`)) {
      run.push(vertical ? [c, r + k] : [c + k, r]);
      left.delete(vertical ? `${c},${r + k}` : `${c + k},${r}`);
      k++;
    }
    const first = L.cellCenter(run[0][0], run[0][1]);
    const last = L.cellCenter(run[run.length - 1][0], run[run.length - 1][1]);
    const half = CELL / 2;
    const a = first.clone().add(vertical ? new THREE.Vector3(0, 0.55, -half) : new THREE.Vector3(-half, 0.55, 0));
    const b = last.clone().add(vertical ? new THREE.Vector3(0, 0.55, half) : new THREE.Vector3(half, 0.55, 0));
    const len = a.distanceTo(b);
    const beamMat = hdr(0xff2a20, 2.6, { transparent: true, opacity: 0 });
    const beam = new THREE.Mesh(new THREE.BoxGeometry(vertical ? 0.04 : len, 0.04, vertical ? len : 0.04), beamMat);
    beam.position.copy(a).lerp(b, 0.5);
    L.group.add(beam);
    for (const p of [a, b]) {
      const e = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.3, 0.22), emitterMat);
      e.position.copy(p);
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.06), hdr(PAL.red, 2));
      led.position.copy(p).setY(p.y + 0.2);
      L.group.add(e, led);
    }
    out.push({ a, b, beam, beamMat, reveal: 0, active: true });
  }
  return out;
}

/** Sonar plot table: a round green CRT with a rotating sweep, redrawn at 8 FPS. */
export function buildSonar(L: Level, p: THREE.Vector3): void {
  const g = new THREE.Group();
  g.position.copy(p);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.7, 0.9, 10), toon({ map: Pix.plain(0x1d2627, 0.5) }));
  base.position.y = 0.45;
  base.castShadow = base.receiveShadow = true;
  const pc = new PixelCanvas(64);
  const tex = pc.texture();
  const screenMat = hdr(0xffffff, 1.3, { map: tex });
  const screen = new THREE.Mesh(new THREE.CircleGeometry(1.35, 16), screenMat);
  screen.rotation.x = -Math.PI / 2;
  screen.position.y = 0.92;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.08, 4, 16), toon({ color: 0x566360 }));
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.92;
  g.add(base, screen, rim);
  L.group.add(g);
  L.collision.addCircle(p.x, p.z, 1.65);
  const light = L.addLight(new THREE.Vector3(p.x, 1.8, p.z), 0x4e9a62, 0, 7, { decay: 1.6, priority: 1 });
  const blips = Array.from({ length: 6 }, (_, i) => ({ a: i * 1.3 + 0.4, d: 8 + ((i * 7) % 20) }));
  let next = 0;
  L.onUpdate((t) => {
    light.intensity = L.powered ? 6 : 1.5;
    if (t < next) return;
    next = t + 0.125;
    const sweep = stepped(t, 8) * 1.4;
    pc.fill(PAL.crt0);
    for (const rr of [10, 20, 30]) for (let i = 0; i < 64; i++) pc.px(32 + Math.cos((i / 64) * Math.PI * 2) * rr, 32 + Math.sin((i / 64) * Math.PI * 2) * rr, PAL.crt1);
    for (let k = 0; k < 30; k++) pc.px(32 + Math.cos(sweep) * k, 32 + Math.sin(sweep) * k, L.powered ? PAL.crt3 : PAL.crt2);
    for (const b of blips) {
      const age = ((sweep - b.a) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
      if (age < 2.2) pc.rect(32 + Math.cos(b.a) * b.d, 32 + Math.sin(b.a) * b.d, 2, 2, age < 0.6 ? PAL.crt3 : PAL.crt2);
    }
    tex.needsUpdate = true;
  });
}
