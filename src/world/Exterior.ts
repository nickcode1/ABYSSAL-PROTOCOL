import * as THREE from 'three';
import { facet, stepped, toon } from '../graphics/materials';
import { PixelTextureGenerator as Pix } from '../graphics/PixelTextureGenerator';

/**
 * The abyssal trench outside the station: a low-poly seabed, the trench wall
 * the station is anchored to, rocks, and pulsing bioluminescent coral.
 */
export class Exterior {
  readonly group = new THREE.Group();
  private cyan: THREE.MeshToonMaterial;
  private violet: THREE.MeshToonMaterial;

  constructor(center: THREE.Vector3, footprint: THREE.Box2, rng: () => number) {
    const seabedY = -3.2;

    // Seabed
    const size = 260;
    const geo = new THREE.PlaneGeometry(size, size, 70, 70);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors: number[] = [];
    const deep = new THREE.Color(0x0b2730);
    const silt = new THREE.Color(0x1d4a52);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const h = Math.sin(x * 0.08) * 0.9 + Math.cos(z * 0.11) * 0.7 + Math.sin((x + z) * 0.21) * 0.35 + (rng() - 0.5) * 0.35;
      // the seabed drops away to the south — into the trench
      const drop = Math.max(0, z - 40) * 0.18;
      pos.setY(i, h - drop);
      const c = deep.clone().lerp(silt, THREE.MathUtils.clamp(0.5 + h * 0.3, 0, 1));
      colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const seabed = new THREE.Mesh(facet(geo), toon({ vertexColors: true, map: Pix.silt() }));
    seabed.position.set(center.x, seabedY, center.z);
    seabed.receiveShadow = true;
    this.group.add(seabed);

    // Trench wall to the north: a tall, jagged cliff the station is bolted to.
    const cliffGeo = new THREE.PlaneGeometry(220, 40, 90, 20);
    const cp = cliffGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < cp.count; i++) {
      const x = cp.getX(i);
      const y = cp.getY(i);
      cp.setZ(i, Math.sin(x * 0.3) * 1.5 + Math.sin(x * 0.07 + y * 0.2) * 3 + (rng() - 0.5) * 1.6 + (y + 20) * 0.35);
    }
    const cliffTex = Pix.rock().clone();
    cliffTex.wrapS = cliffTex.wrapT = THREE.RepeatWrapping;
    cliffTex.repeat.set(40, 8);
    cliffTex.needsUpdate = true;
    const cliff = new THREE.Mesh(facet(cliffGeo), toon({ color: 0x6f8f98, map: cliffTex }));
    cliff.position.set(center.x, seabedY + 16, footprint.min.y - 16);
    this.group.add(cliff);

    // Rocks
    const rockGeo = facet(new THREE.DodecahedronGeometry(1, 0));
    const rockMat = toon({ map: Pix.rock() });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 160);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const expanded = footprint.clone().expandByScalar(2.5);
    const randomOutside = (spread: number): THREE.Vector3 => {
      for (let tries = 0; tries < 30; tries++) {
        p.set(center.x + (rng() - 0.5) * spread, 0, center.z + (rng() - 0.5) * spread * 0.7);
        if (!expanded.containsPoint(new THREE.Vector2(p.x, p.z))) return p;
      }
      return p;
    };
    for (let i = 0; i < rocks.count; i++) {
      randomOutside(140);
      const sc = 0.4 + rng() * rng() * 3.2;
      s.set(sc * (0.8 + rng() * 0.6), sc * (0.5 + rng() * 0.5), sc * (0.8 + rng() * 0.6));
      q.setFromEuler(new THREE.Euler(rng() * 3, rng() * 3, rng() * 3));
      m.compose(new THREE.Vector3(p.x, seabedY + sc * 0.2, p.z), q, s);
      rocks.setMatrixAt(i, m);
    }
    this.group.add(rocks);

    // Bioluminescent coral: cyan tube clusters and violet anemone bulbs.
    this.cyan = toon({ color: 0x0c3a40, emissive: 0x2ec4b6, emissiveIntensity: 1.2 });
    this.violet = toon({ color: 0x2a1040, emissive: 0xa855f7, emissiveIntensity: 1.2 });
    const tube = new THREE.CylinderGeometry(0.12, 0.2, 1, 5);
    tube.translate(0, 0.5, 0);
    const bulb = new THREE.OctahedronGeometry(0.4, 0);
    const tubes = new THREE.InstancedMesh(tube, this.cyan, 260);
    const bulbs = new THREE.InstancedMesh(bulb, this.violet, 90);
    let ti = 0;
    let bi = 0;
    for (let cluster = 0; cluster < 48; cluster++) {
      const c = randomOutside(110).clone();
      const n = 3 + Math.floor(rng() * 6);
      for (let k = 0; k < n && ti < tubes.count; k++) {
        const h = 0.6 + rng() * 1.8;
        q.setFromEuler(new THREE.Euler((rng() - 0.5) * 0.5, 0, (rng() - 0.5) * 0.5));
        m.compose(new THREE.Vector3(c.x + (rng() - 0.5) * 1.6, seabedY + 0.2, c.z + (rng() - 0.5) * 1.6), q, new THREE.Vector3(1, h, 1));
        tubes.setMatrixAt(ti++, m);
      }
      for (let k = 0; k < 2 && bi < bulbs.count; k++) {
        const sc = 0.5 + rng() * 0.9;
        m.compose(new THREE.Vector3(c.x + (rng() - 0.5) * 2.5, seabedY + 0.2 + sc * 0.2, c.z + (rng() - 0.5) * 2.5), q.identity(), new THREE.Vector3(sc, sc * 0.8, sc));
        bulbs.setMatrixAt(bi++, m);
      }
    }
    tubes.count = ti;
    bulbs.count = bi;
    this.group.add(tubes, bulbs);

    // A couple of cold, distant glows to sell depth.
    for (const [dx, dz, col] of [
      [-30, 10, 0x2ef2ff],
      [50, 30, 0xb35cff],
      [10, 45, 0x2ef2ff],
    ] as const) {
      const l = new THREE.PointLight(col, 30, 30, 1.6);
      l.position.set(center.x + dx, seabedY + 2, center.z + dz);
      this.group.add(l);
    }
  }

  update(t: number): void {
    // Bioluminescence pulses in 3 hard steps at a handheld-style frame rate.
    const st = stepped(t, 6);
    this.cyan.emissiveIntensity = 0.6 + Math.round(1 + Math.sin(st * 0.9)) * 0.4;
    this.violet.emissiveIntensity = 0.6 + Math.round(1 + Math.sin(st * 0.7 + 2)) * 0.4;
  }
}
