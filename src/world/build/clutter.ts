import * as THREE from 'three';
import { CELL, DOOR_CHARS } from '../../data/maps';
import { occluding, toon } from '../../graphics/materials';
import { BRIEF, PAL, PixelCanvas, PixelTextureGenerator as Pix } from '../../graphics/PixelTextureGenerator';
import type { Level } from '../Level';

/**
 * Lived-in clutter so no room reads as empty: small crate stacks, rusted
 * drums, cable spools and supply cases pushed tight against the walls the
 * camera sees, rubber cables snaking from every console to the nearest wall,
 * and stencilled plates on bare wall panels.
 *
 * Placement rules keep it out of the way: only plain floor cells against a
 * back wall, only where the room is at least three cells deep, never beside a
 * door. Props hug the wall (they never cover a cell centre), so walkways and
 * crew pathfinding stay open.
 */
export function buildClutter(L: Level): void {
  const plain = (c: number, r: number) => L.cell(c, r) === '.' || L.cell(c, r) === '=';
  const nearDoor = (c: number, r: number) => {
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) if (DOOR_CHARS.has(L.cellS(c + dc, r + dr))) return true;
    return false;
  };
  const crateMat = toon({ map: Pix.crate() });
  const drumMat = toon({ map: Pix.plain(0x4e2a1e, 0.5) });
  const bandMat = toon({ color: 0x1d2627 });
  const caseMat = toon({ map: Pix.plain(0x3a4443, 0.5) });
  const latchMat = toon({ color: 0x8a744c });
  const rubber = toon({ color: 0x14191b });
  const signs = [signTexture('warn'), signTexture('stencil'), signTexture('pressure')];

  for (let r = 0; r < L.rows; r++)
    for (let c = 0; c < L.cols; c++) {
      if (!plain(c, r) || nearDoor(c, r)) continue;
      // Which back wall (north or east) is this cell against, and is the room deep enough?
      let side: THREE.Vector3 | null = null;
      if (L.cell(c, r - 1) === '#' && L.isFloor(c, r + 1) && L.isFloor(c, r + 2)) side = new THREE.Vector3(0, 0, -1);
      else if (L.cell(c + 1, r) === '#' && L.isFloor(c - 1, r) && L.isFloor(c - 2, r)) side = new THREE.Vector3(1, 0, 0);
      if (!side) continue;
      const h = L.hash(c, r);
      const p = L.cellCenter(c, r);
      const face = p.clone().addScaledVector(side, CELL / 2);
      const tan = new THREE.Vector3(-side.z, 0, side.x);
      const rotY = Math.atan2(-side.x, -side.z);

      // Stencilled plate on the wall panel (no collision).
      if (h % 9 === 4) {
        const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.62), occluding(toon({ map: signs[(h >> 4) % signs.length], transparent: true, alphaTest: 0.5 })));
        plate.position.copy(face).addScaledVector(side, -0.03).addScaledVector(tan, 0.35).setY(1.45);
        plate.rotation.y = rotY;
        L.group.add(plate);
      }

      if (h % 3 !== 1) continue;
      const g = new THREE.Group();
      g.rotation.y = rotY;
      const kind = (h >> 3) % 4;
      let depth = 0.7;
      let width = 1.2;
      if (kind === 0) {
        // Two small crates and one on top, slightly askew.
        for (const [x, y, s, a] of [
          [-0.3, 0.3, 0.6, 0.1],
          [0.34, 0.27, 0.54, -0.15],
          [-0.15, 0.85, 0.5, 0.35],
        ] as const) {
          const box = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), crateMat);
          box.position.set(x, y, 0);
          box.rotation.y = a;
          box.castShadow = box.receiveShadow = true;
          g.add(box);
        }
      } else if (kind === 1) {
        // Rusted drums with dark bands.
        for (const x of [-0.3, 0.3]) {
          const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.86, 8), drumMat);
          drum.position.set(x, 0.43, 0);
          drum.castShadow = drum.receiveShadow = true;
          g.add(drum);
          for (const y of [0.2, 0.66]) {
            const band = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.29, 0.05, 8), bandMat);
            band.position.set(x, y, 0);
            g.add(band);
          }
        }
      } else if (kind === 2) {
        // Cable spool on its side, slack trailing along the floor.
        const spool = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.42, 10), drumMat);
        spool.rotation.z = Math.PI / 2;
        spool.position.set(0, 0.36, 0);
        const wound = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.44, 10), rubber);
        wound.rotation.z = Math.PI / 2;
        wound.position.copy(spool.position);
        g.add(spool, wound);
        g.add(cable([[0.2, 0.25, 0.1], [0.6, 0.04, 0.4], [1.2, 0.04, 0.3], [1.7, 0.04, 0.65]], rubber));
        width = 0.9;
      } else {
        // Hard-shell supply case with brass latches, a coil of cable beside it.
        const box = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.5, 0.56), caseMat);
        box.position.y = 0.25;
        box.castShadow = box.receiveShadow = true;
        g.add(box);
        for (const x of [-0.3, 0.3]) {
          const latch = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.04), latchMat);
          latch.position.set(x, 0.32, 0.29);
          g.add(latch);
        }
        g.add(cable([[-0.5, 0.04, 0.35], [-0.2, 0.04, 0.7], [0.4, 0.04, 0.6], [0.8, 0.04, 0.9]], rubber));
        depth = 0.6;
      }
      g.position.copy(face).addScaledVector(side, -(depth / 2 + 0.06)).addScaledVector(tan, (h % 3) * 0.2 - 0.2);
      L.group.add(g);
      const along = new THREE.Vector3(Math.abs(tan.x), 0, Math.abs(tan.z));
      L.collision.addBox(g.position.x, g.position.z, along.x * width + Math.abs(side.x) * depth, along.z * width + Math.abs(side.z) * depth);
    }

  // Rubber cables from every console's base out to the nearest wall.
  for (const con of L.consoles.values()) {
    const p = con.pos;
    const [c, r] = [Math.round(p.x / CELL) - L.offC, Math.round(p.z / CELL) - L.offR];
    const toWall = L.wallSide(c, r);
    const wallPt = p.clone().addScaledVector(toWall, CELL / 2);
    for (const k of [-1, 1]) {
      const start = p.clone().add(new THREE.Vector3(k * 0.6, 0.04, 0.45));
      const mid = start.clone().lerp(wallPt, 0.5).add(new THREE.Vector3(k * 0.5, 0, 0.3));
      const end = wallPt.clone().add(new THREE.Vector3(k * 0.4, 0.06, 0)).addScaledVector(toWall, -0.08);
      const curve = new THREE.CatmullRomCurve3([start, mid, end]);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.045, 5), rubber);
      L.group.add(tube);
    }
  }
}

/** A flat rubber cable lying on the floor (local coordinates). */
function cable(points: (readonly [number, number, number])[], mat: THREE.Material): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  return new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.045, 5), mat);
}

/** 32×32 wall plates: hazard triangle, faded sector stencil, pressure warning. */
function signTexture(kind: 'warn' | 'stencil' | 'pressure'): THREE.Texture {
  const p = new PixelCanvas(32);
  p.fill('rgba(0,0,0,0)');
  if (kind === 'warn') {
    p.rect(2, 2, 28, 28, PAL.metal1).box(2, 2, 28, 28, PAL.metal0);
    for (let y = 0; y < 18; y++) p.rect(16 - Math.floor(y / 1.4), 7 + y, Math.floor(y / 0.7) + 1, 1, '#8c6226');
    p.rect(15, 12, 2, 7, PAL.metal0).rect(15, 21, 2, 2, PAL.metal0);
  } else if (kind === 'stencil') {
    p.rect(1, 6, 30, 20, BRIEF.bulkhead).box(1, 6, 30, 20, PAL.metal0);
    p.text('B-4', 16, 21, '#8c8a7a', 8, 'center', false);
    p.speckle(BRIEF.bulkhead, 30);
  } else {
    p.disc(15.5, 15.5, 13, PAL.metal0).disc(15.5, 15.5, 12, BRIEF.hazard).disc(15.5, 15.5, 8, PAL.metal1);
    p.text('ATM', 16, 20, '#c9cfc2', 8, 'center', false);
  }
  return p.texture();
}
