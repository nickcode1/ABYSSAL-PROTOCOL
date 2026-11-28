import * as THREE from 'three';
import type { CollisionWorld } from '../core/Collision';
import { CELL, DOORS, FRONT_WALL_HEIGHT, WALL_HEIGHT, type ChunkDef, type ChunkId, type DoorInfo } from '../data/maps';
import { BAYER_GLSL, glow, stepped, toon } from '../graphics/materials';
import { PAL, PixelCanvas, PixelTextureGenerator as Pix } from '../graphics/PixelTextureGenerator';

/** Cells that block movement unless opened at runtime (doors, bridge, grates). */
const SOLID = new Set(['#', 'W', 'N', 'S', 'Y', 'D', 'K', ' ', '~', '_', 'G', 'H']);
const DOOR_CHARS = new Set(['N', 'S', 'Y', 'D', 'K']);
const GRATE_FLOOR = new Set(['=', 'V', 'v']);
const PIT = new Set(['~', '_']);

export interface DoorRef {
  ch: string;
  info: DoorInfo;
  pos: THREE.Vector3;
  /** Unit vector pointing from the door into the walkable room. */
  facing: THREE.Vector3;
  local: [number, number];
  panel: THREE.Mesh;
  panelBase: THREE.Vector3;
  open: number;
  target: number;
  powered: boolean;
}

export interface Conduit {
  group: THREE.Group;
  material: THREE.MeshBasicMaterial;
  sparkMaterial: THREE.MeshBasicMaterial;
  /** Patch shown once the cut is welded. */
  patch: THREE.Mesh;
  points: THREE.Vector3[];
  cutPos: THREE.Vector3;
  reveal: number;
}

export interface Leak {
  /** Point on the wall face where water sprays in (world, y≈1.2). */
  pos: THREE.Vector3;
  /** Direction into the room. */
  dir: THREE.Vector3;
  sealed: boolean;
  patch: THREE.Mesh;
}

export interface Pylon {
  pos: THREE.Vector3;
  coil: THREE.MeshBasicMaterial;
}

export interface ConsoleRef {
  ch: string;
  pos: THREE.Vector3;
  mode: 'idle' | 'alert' | 'ok';
  p: PixelCanvas;
  tex: THREE.CanvasTexture;
  next: number;
}

type Updater = (t: number, dt: number) => void;

/** Additive light shaft rendered as an ordered-dither pattern rather than a smooth gradient. */
function ditherShaftMaterial(color: number, opacity: number): THREE.ShaderMaterial {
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
        gl_FragColor = vec4(uColor * 0.32, 1.0); }`,
  });
}

/**
 * One chunk of the station, built as a retro diorama from an ASCII grid and
 * placed in station space at its cell offset. Chunky boxes, pixel textures,
 * toon lighting; repeated geometry is instanced. Cells such as doors, the
 * bridge and grates can be opened at runtime.
 */
export class Level {
  readonly id: ChunkId;
  readonly group = new THREE.Group();
  readonly grid: string[];
  readonly cols: number;
  readonly rows: number;
  readonly offC: number;
  readonly offR: number;
  readonly spawns: Record<string, THREE.Vector3> = {};
  readonly doors: DoorRef[] = [];
  readonly vents: { pos: THREE.Vector3; phase: 0 | 1 }[] = [];
  readonly lamps: THREE.PointLight[] = [];
  readonly sparkSources: THREE.Vector3[] = [];
  readonly consoles = new Map<string, ConsoleRef>();
  readonly pylons: Pylon[] = [];
  readonly junctions: { pos: THREE.Vector3; mat: THREE.MeshBasicMaterial }[] = [];
  readonly o2Stations: THREE.Vector3[] = [];
  readonly checkpoints: THREE.Vector3[] = [];
  readonly leaks: Leak[] = [];
  readonly grates = new Map<string, { local: [number, number]; pos: THREE.Vector3; group: THREE.Group }>();
  tablePos = new THREE.Vector3();
  corePos: THREE.Vector3 | null = null;
  welderRack: { pos: THREE.Vector3; tool: THREE.Object3D } | null = null;
  conduit: Conduit | null = null;
  coreOnline = false;
  bridgeExtended = false;
  /** Raised by the station-stage system: more flicker, faster alarms. */
  stageIntensity = 1;
  private openCells = new Set<string>();
  private bridgeSegments: { local: [number, number]; mesh: THREE.Group }[] = [];
  private updaters: Updater[] = [];
  private pending: { at: number; fn: () => void }[] = [];
  private time = 0;

  constructor(
    def: ChunkDef,
    private readonly collision: CollisionWorld,
  ) {
    this.id = def.id;
    const width = Math.max(...def.grid.map((r) => r.length));
    this.grid = def.grid.map((r) => r.padEnd(width, ' '));
    this.cols = width;
    this.rows = def.grid.length;
    this.offC = def.offset.c;
    this.offR = def.offset.r;
    this.build();
  }

  // ---- coordinates & queries (local cell coords) ----------------------------

  wx(c: number): number {
    return (c + this.offC) * CELL;
  }

  wz(r: number): number {
    return (r + this.offR) * CELL;
  }

  cell(c: number, r: number): string {
    if (r < 0 || r >= this.rows || c < 0 || c >= this.cols) return ' ';
    return this.grid[r][c];
  }

  isSolid(c: number, r: number): boolean {
    if (this.openCells.has(`${c},${r}`)) return false;
    return SOLID.has(this.cell(c, r));
  }

  isFloor(c: number, r: number): boolean {
    return !this.isSolid(c, r);
  }

  /** Walkable at build time, or will become walkable (so walls/trim treat it as floor). */
  private isRoom(c: number, r: number): boolean {
    const ch = this.cell(c, r);
    return !SOLID.has(ch) || ch === '_' || ch === 'G';
  }

  /** A "front" wall sits between the camera and a room (room to its north, none to its south). */
  isFront(c: number, r: number): boolean {
    if (this.isRoom(c, r + 1)) return false;
    return this.isRoom(c, r - 1) || this.isRoom(c - 1, r - 1) || this.isRoom(c + 1, r - 1);
  }

  cellCenter(c: number, r: number, y = 0): THREE.Vector3 {
    return new THREE.Vector3(this.wx(c), y, this.wz(r));
  }

  /** Station-space bounds of this chunk (world units). */
  bounds(): THREE.Box2 {
    return new THREE.Box2(new THREE.Vector2(this.wx(0) - CELL, this.wz(0) - CELL), new THREE.Vector2(this.wx(this.cols), this.wz(this.rows)));
  }

  update(t: number, dt: number): void {
    this.time = t;
    for (const u of this.updaters) u(t, dt);
    if (this.pending.length) {
      const due = this.pending.filter((p) => p.at <= t);
      this.pending = this.pending.filter((p) => p.at > t);
      for (const p of due) p.fn();
    }
  }

  private later(delay: number, fn: () => void): void {
    this.pending.push({ at: this.time + delay, fn });
  }

  // ---- runtime state changes -------------------------------------------------

  openDoor(ch: string, instant = false): void {
    const d = this.doors.find((x) => x.ch === ch);
    if (!d) return;
    d.powered = true;
    d.target = 1;
    if (instant) d.open = 1;
    this.openCells.add(`${d.local[0]},${d.local[1]}`);
  }

  /** Bridge segments slide out one by one (stepped), opening each cell as it lands. */
  extendBridge(instant = false): void {
    if (this.bridgeExtended) return;
    this.bridgeExtended = true;
    this.bridgeSegments.forEach((s, i) => {
      const land = () => {
        s.mesh.visible = true;
        this.openCells.add(`${s.local[0]},${s.local[1]}`);
      };
      if (instant) land();
      else this.later(0.12 * i, land);
    });
  }

  cutGrate(key: string): void {
    const g = this.grates.get(key);
    if (!g) return;
    g.group.visible = false;
    this.openCells.add(`${g.local[0]},${g.local[1]}`);
  }

  sealLeak(i: number): void {
    const l = this.leaks[i];
    if (!l) return;
    l.sealed = true;
    l.patch.visible = true;
  }

  takeWelder(): void {
    if (this.welderRack) this.welderRack.tool.visible = false;
  }

  repairConduit(): void {
    if (this.conduit) this.conduit.patch.visible = true;
  }

  setCoreOnline(): void {
    this.coreOnline = true;
  }

  // -------------------------------------------------------------------------

  private build(): void {
    const floors: [number, number][] = [];
    const grateFloors: [number, number][] = [];
    const walls: [number, number][] = [];
    const frontWalls: [number, number][] = [];
    const windows: [number, number][] = [];
    const frontWindows: [number, number][] = [];
    const foundation: [number, number][] = [];
    const pits: [number, number][] = [];

    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const ch = this.cell(c, r);
        if (ch === ' ') continue;
        if (PIT.has(ch)) {
          pits.push([c, r]);
          if (ch === '_') this.buildBridgeSegment(c, r);
          continue;
        }
        foundation.push([c, r]);
        if (ch === '#' || ch === 'H') {
          if (this.touchesRoom(c, r)) (this.isFront(c, r) ? frontWalls : walls).push([c, r]);
          if (ch === 'H') this.buildLeak(c, r);
        } else if (ch === 'W') (this.isFront(c, r) ? frontWindows : windows).push([c, r]);
        else if (DOOR_CHARS.has(ch)) this.buildDoor(c, r, ch);
        else if (ch === 'G') {
          floors.push([c, r]);
          this.buildGrate(c, r);
        } else {
          (GRATE_FLOOR.has(ch) ? grateFloors : floors).push([c, r]);
          this.buildMarker(c, r, ch);
        }
      }
    }

    this.buildFoundation(foundation);
    this.buildPits(pits);
    this.buildFloors(floors, grateFloors);
    this.buildWalls(walls, WALL_HEIGHT);
    this.buildWalls(frontWalls, FRONT_WALL_HEIGHT);
    this.buildWindows(windows, false);
    this.buildWindows(frontWindows, true);
    this.buildTrim();
    if (this.id === 'atrium') this.buildConduit();
    this.updaters.push((t) => this.animateDoors(t));
  }

  private touchesRoom(c: number, r: number): boolean {
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (this.isRoom(c + dc, r + dr)) return true;
    return false;
  }

  private instanced(
    geo: THREE.BufferGeometry,
    mat: THREE.Material | THREE.Material[],
    cells: [number, number][],
    y: number,
    opts: { jitter?: number; cast?: boolean; receive?: boolean } = {},
  ): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, cells.length));
    mesh.count = cells.length;
    const m = new THREE.Matrix4();
    const col = new THREE.Color();
    cells.forEach(([c, r], i) => {
      mesh.setMatrixAt(i, m.makeTranslation(this.wx(c), y, this.wz(r)));
      // Quantised tint variation (3 levels) keeps the palette tight.
      if (opts.jitter) mesh.setColorAt(i, col.setScalar(1 - ((((c + this.offC) * 7 + (r + this.offR) * 13) % 3 + 3) % 3) * (opts.jitter / 2)));
    });
    mesh.castShadow = opts.cast ?? false;
    mesh.receiveShadow = opts.receive ?? true;
    this.group.add(mesh);
    return mesh;
  }

  private buildFoundation(cells: [number, number][]): void {
    const mesh = this.instanced(new THREE.BoxGeometry(CELL, 3, CELL), toon({ map: Pix.hull(), color: 0x8090a0 }), cells, -1.75);
    mesh.receiveShadow = false;
  }

  /** Magma pit: a short foundation sunk below the deck with a glowing, stepped-animated surface. */
  private buildPits(cells: [number, number][]): void {
    if (!cells.length) return;
    this.instanced(new THREE.BoxGeometry(CELL, 1.6, CELL), toon({ map: Pix.hull(), color: 0x6a5048 }), cells, -2.4).receiveShadow = false;
    const frames = [Pix.magma(0), Pix.magma(1)];
    const mat = glow(0xffffff, { map: frames[0] });
    this.instanced(new THREE.BoxGeometry(CELL, 0.1, CELL), mat, cells, -1.6).receiveShadow = false;
    this.updaters.push((t) => {
      const f = frames[Math.floor(stepped(t, 3) * 3) % 2];
      if (mat.map !== f) {
        mat.map = f;
        mat.needsUpdate = true;
      }
    });
    // Heat glow from below, one light for the whole pit.
    let cx = 0;
    let cz = 0;
    for (const [c, r] of cells) {
      cx += this.wx(c);
      cz += this.wz(r);
    }
    const light = new THREE.PointLight(0xff6a20, 40, 22, 1.4);
    light.position.set(cx / cells.length, -0.6, cz / cells.length);
    this.group.add(light);
    this.updaters.push((t) => (light.intensity = Math.floor(stepped(t, 4) * 4) % 3 === 0 ? 34 : 42));
  }

  private buildBridgeSegment(c: number, r: number): void {
    const g = new THREE.Group();
    g.position.set(this.wx(c), 0, this.wz(r));
    const deck = new THREE.Mesh(new THREE.BoxGeometry(CELL, 0.24, CELL * 0.8), toon({ map: Pix.grate() }));
    deck.position.y = -0.12;
    deck.receiveShadow = true;
    g.add(deck);
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(CELL, 0.08, 0.08), toon({ color: 0xd97706 }));
      rail.position.set(0, 0.7, side * CELL * 0.4);
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.7, 0.08), toon({ color: 0x3d4b5e }));
      post.position.set(-CELL / 2 + 0.1, 0.35, side * CELL * 0.4);
      g.add(rail, post);
    }
    g.visible = false;
    this.group.add(g);
    this.bridgeSegments.push({ local: [c, r], mesh: g });
    this.bridgeSegments.sort((a, b) => a.local[0] - b.local[0]);
  }

  private buildFloors(floors: [number, number][], grates: [number, number][]): void {
    const geo = new THREE.BoxGeometry(CELL - 0.04, 0.24, CELL - 0.04);
    // Three plate variants (clean / scuffed / rusted) scattered by cell hash so no pattern repeats visibly.
    const variant = ([c, r]: [number, number]) => {
      const h = ((c + this.offC) * 73856093) ^ ((r + this.offR) * 19349663);
      return (h >>> 0) % 7 === 0 ? 2 : (h >>> 0) % 3 === 0 ? 1 : 0;
    };
    for (let v = 0; v < 3; v++) this.instanced(geo, toon({ map: Pix.deck(v) }), floors.filter((f) => variant(f) === v), -0.12, { jitter: 0.1 });
    this.instanced(geo, toon({ map: Pix.grate(), emissive: 0x2a0e02 }), grates, -0.12, { jitter: 0.08 });
  }

  private buildWalls(walls: [number, number][], height: number): void {
    if (!walls.length) return;
    const side = Pix.wall().clone();
    side.wrapT = THREE.RepeatWrapping;
    side.repeat.set(1, height / WALL_HEIGHT);
    side.needsUpdate = true;
    const sideMat = toon({ map: side });
    const topMat = toon({ map: Pix.wallTop() });
    this.instanced(new THREE.BoxGeometry(CELL, height, CELL), [sideMat, sideMat, topMat, topMat, sideMat, sideMat], walls, height / 2, { jitter: 0.1, cast: true });
  }

  private buildWindows(cells: [number, number][], front: boolean): void {
    if (!cells.length) return;
    const top = front ? FRONT_WALL_HEIGHT + 0.35 : WALL_HEIGHT;
    const frameMat = toon({ map: Pix.plain(0x3d4b5e) });
    this.instanced(new THREE.BoxGeometry(CELL, 0.55, CELL * 0.8), frameMat, cells, 0.275, { cast: true });
    if (!front) this.instanced(new THREE.BoxGeometry(CELL, 0.18, CELL * 0.8), frameMat, cells, WALL_HEIGHT, { cast: true });
    const mull = new THREE.InstancedMesh(new THREE.BoxGeometry(0.18, top, CELL * 0.7), toon({ color: 0x2a3646 }), cells.length);
    const m = new THREE.Matrix4();
    cells.forEach(([c, r], i) => mull.setMatrixAt(i, m.makeTranslation(this.wx(c) - CELL / 2, top / 2, this.wz(r))));
    mull.castShadow = true;
    this.group.add(mull);
    const glassTex = Pix.glass().clone();
    glassTex.wrapS = glassTex.wrapT = THREE.RepeatWrapping;
    glassTex.repeat.set(2, 2);
    glassTex.needsUpdate = true;
    const glass = this.instanced(new THREE.BoxGeometry(CELL, top - 0.6, 0.06), glow(0xffffff, { map: glassTex, alphaTest: 0.5 }), cells, 0.55 + (top - 0.6) / 2);
    glass.receiveShadow = false;
    const sill = new THREE.InstancedMesh(new THREE.BoxGeometry(CELL * 0.95, 0.05, 0.12), glow(PAL.teal2), cells.length);
    cells.forEach(([c, r], i) => sill.setMatrixAt(i, m.makeTranslation(this.wx(c), 0.58, this.wz(r))));
    this.group.add(sill);
  }

  /** Amber emergency strips, bulkhead ribs and pipe runs on every wall face that borders the deck. */
  private buildTrim(): void {
    const strips: THREE.Matrix4[] = [];
    const ribs: THREE.Matrix4[] = [];
    const pipes: THREE.Matrix4[] = [];
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    const s = new THREE.Vector3(1, 1, 1);
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const ch = this.cell(c, r);
        if (ch !== '#' && ch !== 'H') continue;
        for (const [dc, dr] of dirs) {
          const n = this.cell(c + dc, r + dr);
          if (SOLID.has(n)) continue;
          const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), dc !== 0 ? Math.PI / 2 : 0);
          const p = new THREE.Vector3(this.wx(c) + (dc * CELL) / 2, 0.22, this.wz(r) + (dr * CELL) / 2);
          strips.push(new THREE.Matrix4().compose(p.clone().add(new THREE.Vector3(dc * 0.03, 0, dr * 0.03)), q, s));
          if (this.isFront(c, r) || ch === 'H') continue;
          if ((c + r) % 2 === 0) ribs.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x + dc * 0.07, WALL_HEIGHT / 2, p.z + dr * 0.07), q, s));
          for (const [y, off] of [
            [1.32, 0.13],
            [1.52, 0.11],
          ])
            pipes.push(new THREE.Matrix4().compose(new THREE.Vector3(p.x + dc * off, y, p.z + dr * off), q, s));
        }
      }
    }
    const stripMat = glow(PAL.amber2);
    const stripMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(CELL * 0.86, 0.08, 0.06), stripMat, Math.max(1, strips.length));
    strips.forEach((m, i) => stripMesh.setMatrixAt(i, m));
    stripMesh.count = strips.length;
    this.group.add(stripMesh);
    const amberA = new THREE.Color(PAL.amber2);
    const amberB = new THREE.Color(PAL.amber1);
    this.updaters.push((t) => stripMat.color.copy(Math.floor(stepped(t, 2) * 2) % 2 === 0 || this.stageIntensity < 1.5 ? amberA : amberB));

    const pipeGeo = new THREE.CylinderGeometry(0.07, 0.07, CELL, 6);
    pipeGeo.rotateZ(Math.PI / 2);
    const pipeMesh = new THREE.InstancedMesh(pipeGeo, toon({ color: 0xb07a48 }), Math.max(1, pipes.length));
    pipes.forEach((m, i) => pipeMesh.setMatrixAt(i, m));
    pipeMesh.count = pipes.length;
    this.group.add(pipeMesh);

    const ribMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.36, WALL_HEIGHT * 0.98, 0.16), toon({ map: Pix.plain(0x5a6b80, 0.5) }), Math.max(1, ribs.length));
    ribs.forEach((m, i) => ribMesh.setMatrixAt(i, m));
    ribMesh.count = ribs.length;
    ribMesh.castShadow = ribMesh.receiveShadow = true;
    this.group.add(ribMesh);
  }

  private buildDoor(c: number, r: number, ch: string): void {
    const info = DOORS[ch];
    const pos = this.cellCenter(c, r);
    const facing = new THREE.Vector3();
    const faces: Record<string, [number, number]> = { e: [1, 0], w: [-1, 0], s: [0, 1], n: [0, -1] };
    if (info.face) facing.set(faces[info.face][0], 0, faces[info.face][1]);
    else if (!SOLID.has(this.cell(c + 1, r))) facing.set(1, 0, 0);
    else if (!SOLID.has(this.cell(c - 1, r))) facing.set(-1, 0, 0);
    else if (!SOLID.has(this.cell(c, r + 1))) facing.set(0, 0, 1);
    else facing.set(0, 0, -1);
    // Doors in a camera-facing wall are cut down like the wall itself.
    const H = facing.z < 0 ? FRONT_WALL_HEIGHT + 0.15 : WALL_HEIGHT;
    const isEast = ch === 'D';
    const door = new THREE.Group();
    door.position.copy(pos);
    door.rotation.y = Math.atan2(facing.x, facing.z);

    // Frame: two jambs + lintel, so the opening is real when the panel slides away.
    const frameMat = toon({ map: Pix.plain(0x2a3646, 0.5) });
    for (const side of [-1, 1]) {
      const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.3, H + 0.2, CELL), frameMat);
      jamb.position.set(side * (CELL / 2 - 0.15), (H + 0.2) / 2, 0);
      jamb.castShadow = jamb.receiveShadow = true;
      door.add(jamb);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(CELL, 0.3, CELL), frameMat);
    lintel.position.y = H + 0.05;
    lintel.castShadow = true;
    door.add(lintel);
    const lamp = isEast ? PAL.red : ch === 'K' ? PAL.teal2 : PAL.amber2;
    const panel = new THREE.Mesh(new THREE.BoxGeometry(CELL * 0.8, H * 0.95, CELL * 0.9), toon({ map: Pix.door(lamp), color: isEast ? 0xd9a080 : 0xffffff }));
    panel.position.set(0, (H * 0.95) / 2, 0);
    panel.castShadow = panel.receiveShadow = true;
    door.add(panel);

    const ref: DoorRef = { ch, info, pos, facing, local: [c, r], panel, panelBase: panel.position.clone(), open: 0, target: 0, powered: false };

    if (isEast) {
      // Rotating hazard beacon on top of the unpowered East bulkhead.
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.16, 6), toon({ color: 0x2a3646 }));
      base.position.set(0, H + 0.28, CELL * 0.25);
      door.add(base);
      const domeMat = glow(PAL.red);
      const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 0.22, 6), domeMat);
      dome.position.set(0, H + 0.46, CELL * 0.25);
      door.add(dome);
      const beam = new THREE.Mesh(new THREE.ConeGeometry(0.9, 3.2, 8, 1, true), ditherShaftMaterial(0xff3020, 0.55));
      beam.geometry.translate(0, -1.6, 0);
      beam.geometry.rotateZ(Math.PI / 2);
      const spinner = new THREE.Group();
      spinner.position.copy(dome.position);
      spinner.add(beam);
      door.add(spinner);
      const light = new THREE.PointLight(0xff2a2a, 10, 12, 1.6);
      light.position.set(0, H + 0.6, CELL * 0.9);
      door.add(light);
      this.updaters.push((t) => {
        if (ref.powered) {
          // Powered: beacon stops, lamp goes steady green.
          spinner.visible = false;
          domeMat.color.set(PAL.green);
          light.color.set(0x4ade80);
          light.intensity = 4;
          return;
        }
        const st = stepped(t, 12);
        spinner.rotation.y = st * 3.2;
        const on = Math.floor(st * 4) % 2 === 0;
        light.intensity = on ? 16 : 5;
        domeMat.color.set(on ? PAL.red : PAL.red0);
      });
    }
    this.group.add(door);

    if (!info.small) {
      const label = new THREE.Mesh(
        new THREE.PlaneGeometry(3.2, 1.0),
        glow(0xffffff, { map: Pix.label(info.label, info.sub, isEast ? PAL.red : PAL.amber2), transparent: true, alphaTest: 0.5, depthWrite: false }),
      );
      label.rotation.x = -Math.PI / 2;
      const off = facing.clone().multiplyScalar(CELL * (facing.x !== 0 ? 1.4 : 1.0));
      label.position.set(pos.x + off.x, 0.02, pos.z + off.z);
      this.group.add(label);
    }
    this.doors.push(ref);
  }

  /** Doors slide sideways in stepped increments (snappy, handheld-style). */
  private animateDoors(t: number): void {
    const st = stepped(t, 12);
    for (const d of this.doors) {
      if (d.open === d.target) continue;
      if (st === (d as DoorRef & { _st?: number })._st) continue;
      (d as DoorRef & { _st?: number })._st = st;
      d.open = Math.min(d.target, d.open + 1 / 6);
      d.panel.position.x = d.panelBase.x + d.open * CELL * 0.78;
    }
    for (const d of this.doors) if (d.open >= 1) d.panel.position.x = d.panelBase.x + CELL * 0.78;
  }

  private buildMarker(c: number, r: number, ch: string): void {
    const p = this.cellCenter(c, r);
    switch (ch) {
      case 'P':
      case '1':
      case '2':
      case '3':
        this.spawns[ch] = p;
        break;
      case 'L':
        this.buildLamp(p);
        break;
      case 'C':
      case 'R':
      case 'Q':
        this.buildConsole(p, ch);
        break;
      case 'T':
        this.buildHoloTable(p);
        break;
      case 'B':
        this.buildCrate(p);
        break;
      case 'V':
      case 'v':
        this.buildVent(p, ch === 'V' ? 0 : 1);
        break;
      case 'k':
        this.buildLockers(c, r, p);
        break;
      case 'o':
        this.buildTank(p);
        break;
      case 'b':
        this.buildBench(c, r, p);
        break;
      case 'p':
        this.buildPlanter(p);
        break;
      case 'x':
        this.buildDebris(p);
        break;
      case 'w':
        this.buildWelderRack(c, r, p);
        break;
      case 'c':
        this.buildCheckpoint(p);
        break;
      case 'O':
        this.buildO2Station(p);
        break;
      case 'A':
        this.buildPylon(p);
        break;
      case 'J':
        this.buildJunction(c, r, p);
        break;
      case 'X':
        this.buildCore(p);
        break;
      case 'U':
        this.buildTurbine(p);
        break;
    }
  }

  /** Overhead lamp: implied by a warm light pool and a dithered light shaft (no ceiling in a diorama). */
  private buildLamp(p: THREE.Vector3): void {
    const light = new THREE.PointLight(0xffa860, 46, 16, 1.5);
    light.position.set(p.x, 3.4, p.z);
    this.group.add(light);
    this.lamps.push(light);
    const shaftMat = ditherShaftMaterial(0xffa860, 0.32);
    const shaft = new THREE.Mesh(new THREE.ConeGeometry(1.5, 3.7, 8, 1, true), shaftMat);
    shaft.position.set(p.x, 3.7 / 2, p.z);
    this.group.add(shaft);
    const base = light.intensity;
    const seed = (p.x * 13.7 + p.z * 3.1) % 17;
    this.updaters.push((t) => {
      const st = stepped(t, 10);
      const n = Math.sin(st * 13.1 + seed) * Math.sin(st * 7.3 + seed * 2.1);
      const dim = n > 0.93 - 0.08 * (this.stageIntensity - 1);
      light.intensity = dim ? base * 0.25 : base;
      shaftMat.uniforms.uOpacity.value = dim ? 0.08 : 0.32;
    });
  }

  /** Direction from this cell toward the nearest adjacent wall (for wall-mounted props). */
  private wallSide(c: number, r: number): THREE.Vector3 {
    if (SOLID.has(this.cell(c - 1, r))) return new THREE.Vector3(-1, 0, 0);
    if (SOLID.has(this.cell(c + 1, r))) return new THREE.Vector3(1, 0, 0);
    if (SOLID.has(this.cell(c, r - 1))) return new THREE.Vector3(0, 0, -1);
    return new THREE.Vector3(0, 0, 1);
  }

  private buildLockers(c: number, r: number, p: THREE.Vector3): void {
    const side = this.wallSide(c, r);
    const g = new THREE.Group();
    g.position.copy(p).addScaledVector(side, CELL / 2 - 0.42);
    g.rotation.y = Math.atan2(-side.x, -side.z);
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.95, 0.8), toon({ color: 0x0b3b45 }));
    body.position.y = 0.975;
    body.castShadow = body.receiveShadow = true;
    g.add(body);
    const doorMat = toon({ map: Pix.locker() });
    for (let i = -1; i <= 1; i++) {
      const d = new THREE.Mesh(new THREE.BoxGeometry(0.58, 1.84, 0.06), doorMat);
      d.geometry.translate(0.29, 0, 0);
      d.position.set(i * 0.62 - 0.29, 0.98, 0.42);
      if (i === 1 && (c + r) % 3 === 0) d.rotation.y = -1.1;
      g.add(d);
    }
    this.group.add(g);
    this.collision.addBox(g.position.x, g.position.z, side.x !== 0 ? 0.9 : 1.95, side.x !== 0 ? 1.95 : 0.9);
  }

  private buildTank(p: THREE.Vector3): void {
    const g = new THREE.Group();
    g.position.copy(p);
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 2.0, 8), toon({ map: Pix.tank() }));
    tank.position.y = 1.0;
    tank.castShadow = tank.receiveShadow = true;
    g.add(tank);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.62, 0.3, 8), toon({ color: 0x8597ab }));
    cap.position.y = 2.15;
    g.add(cap);
    const valve = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.3), toon({ color: 0xe0453a }));
    valve.position.y = 2.36;
    g.add(valve);
    this.group.add(g);
    this.collision.addCircle(p.x, p.z, 0.72);
  }

  private buildBench(c: number, r: number, p: THREE.Vector3): void {
    const side = this.wallSide(c, r);
    const g = new THREE.Group();
    g.position.copy(p).addScaledVector(side, 0.45);
    g.rotation.y = Math.atan2(-side.x, -side.z);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.18, 0.7), toon({ map: Pix.plain(0x8b3a2e, 0.55) }));
    seat.position.y = 0.5;
    seat.castShadow = seat.receiveShadow = true;
    g.add(seat);
    for (const x of [-0.8, 0.8]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.45, 0.55), toon({ color: 0x2a3646 }));
      leg.position.set(x, 0.22, 0);
      g.add(leg);
    }
    this.group.add(g);
    this.collision.addBox(g.position.x, g.position.z, side.x !== 0 ? 0.8 : 1.95, side.x !== 0 ? 1.95 : 0.8);
  }

  private buildPlanter(p: THREE.Vector3): void {
    const g = new THREE.Group();
    g.position.copy(p);
    const pot = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.6, 1.5), toon({ map: Pix.plain(0x5a6b80, 0.45) }));
    pot.position.y = 0.3;
    pot.castShadow = pot.receiveShadow = true;
    g.add(pot);
    const soil = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.05, 1.3), toon({ color: 0x1e1712 }));
    soil.position.y = 0.6;
    g.add(soil);
    const stemMat = toon({ color: 0x245a4a });
    const glowA = glow(PAL.teal3);
    const glowB = glow(PAL.violet);
    const stems: THREE.Group[] = [];
    for (let i = 0; i < 6; i++) {
      const stem = new THREE.Group();
      stem.position.set(((i * 37) % 10) / 10 - 0.5, 0.6, ((i * 53) % 10) / 10 - 0.5);
      const h = 0.5 + ((i * 29) % 8) / 10;
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.06, h, 0.06), stemMat);
      s.position.y = h / 2;
      stem.add(s);
      const bulb = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), i % 2 ? glowA : glowB);
      bulb.position.y = h;
      stem.add(bulb);
      g.add(stem);
      stems.push(stem);
    }
    this.group.add(g);
    this.collision.addBox(p.x, p.z, 1.55, 1.55);
    const seed = p.x % 7;
    this.updaters.push((t) => {
      const st = stepped(t, 6);
      stems.forEach((sm, i) => (sm.rotation.z = Math.round(Math.sin(st * 1.5 + i + seed) * 2) * 0.07));
      const on = Math.floor(st * 2 + seed) % 3 !== 0;
      glowA.color.set(on ? PAL.teal3 : PAL.teal2);
      glowB.color.set(on ? PAL.violet : PAL.violet0);
    });
  }

  private buildDebris(p: THREE.Vector3): void {
    const mat = toon({ map: Pix.plain(0x3d4b5e, 0.5) });
    const panel = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.08, 1.4), mat);
    panel.position.set(p.x, 0.35, p.z);
    panel.rotation.set(0.35, 0.4, 0.2);
    panel.castShadow = panel.receiveShadow = true;
    this.group.add(panel);
    for (let i = 0; i < 5; i++) {
      const chunk = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.14, 0.18), mat);
      chunk.position.set(p.x + ((i * 0.37) % 1) * 2 - 1, 0.07, p.z + ((i * 0.61) % 1) * 2 - 1);
      chunk.rotation.y = i;
      this.group.add(chunk);
    }
    const cable = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.8, 0.06), toon({ color: 0x18181b }));
    cable.position.set(p.x + 0.4, 2.6, p.z - 0.3);
    cable.rotation.z = 0.15;
    this.group.add(cable);
    this.sparkSources.push(new THREE.Vector3(p.x + 0.2, 1.25, p.z - 0.3));
    this.collision.addBox(p.x, p.z, 1.4, 1.2);
  }

  private buildConsole(p: THREE.Vector3, ch: string): void {
    const g = new THREE.Group();
    g.position.copy(p);
    const bodyMat = toon({ map: Pix.plain(ch === 'Q' ? 0x4a2a1a : 0x2a3646, 0.5) });
    const desk = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.9, 1.0), bodyMat);
    desk.position.y = 0.45;
    desk.castShadow = desk.receiveShadow = true;
    g.add(desk);
    const back = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.1, 0.25), bodyMat);
    back.position.set(0, 1.2, -0.38);
    back.rotation.x = -0.35;
    back.castShadow = true;
    g.add(back);
    const pc = new PixelCanvas(64, 32);
    const tex = pc.texture();
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 0.88), glow(0xffffff, { map: tex }));
    screen.position.set(0, 1.22, -0.24);
    screen.rotation.x = -0.35;
    g.add(screen);
    const keys = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.04, 0.3), glow(ch === 'Q' ? PAL.amber1 : PAL.teal1));
    keys.position.set(0, 0.92, 0.18);
    g.add(keys);
    this.group.add(g);
    this.collision.addBox(p.x, p.z - 0.1, 2.1, 1.2);
    const ref: ConsoleRef = { ch, pos: p.clone(), mode: ch === 'C' ? 'idle' : 'alert', p: pc, tex, next: 0 };
    this.consoles.set(ch, ref);
    this.updaters.push((t) => this.drawConsole(ref, t));
  }

  /** 64×32 screen redrawn at 8 FPS. Each console type has its own readout. */
  private drawConsole(s: ConsoleRef, t: number): void {
    if (t < s.next) return;
    s.next = t + 0.125;
    const p = s.p;
    const fg = s.mode === 'alert' ? PAL.red : s.mode === 'ok' ? PAL.green : PAL.teal3;
    const head = s.mode === 'alert' ? PAL.red0 : s.mode === 'ok' ? PAL.green0 : PAL.teal0;
    const blinkOn = Math.floor(t * 2) % 2 === 0;
    p.fill(PAL.ink).rect(0, 0, 64, 6, head).rect(2, 2, 26, 2, fg);
    if (s.ch === 'R') {
      // relay grid
      for (let y = 0; y < 3; y++)
        for (let x = 0; x < 5; x++) {
          const lit = s.mode === 'ok' || (x + y + Math.floor(t * 4)) % 5 === 0;
          p.rect(4 + x * 12, 9 + y * 7, 8, 5, lit ? fg : PAL.steel1);
        }
    } else if (s.ch === 'Q') {
      // core temperature gauge
      const level = s.mode === 'ok' ? 26 : 4 + (blinkOn ? 2 : 0);
      p.box(4, 9, 12, 20, PAL.steel2).rect(5, 28 - level * 0.7, 10, level * 0.7, fg);
      for (let i = 0; i < 4; i++) p.rect(22, 10 + i * 5, 36 - i * 6, 2, i === 0 && !blinkOn ? PAL.ink : fg);
    } else {
      [20, 26, 22, 18, 24].forEach((w, i) => {
        const blink = i === 1 && blinkOn && s.mode === 'alert';
        p.rect(2, 9 + i * 4, 8, 2, PAL.teal1).rect(12, 9 + i * 4, w - 10, 2, blink ? PAL.ink : i === 1 && s.mode !== 'ok' ? PAL.red : fg);
      });
      for (let x = 0; x < 22; x++) p.px(40 + x, 18 + Math.round(Math.sin(x * 0.6 + Math.floor(t * 8)) * 5), fg);
    }
    if (blinkOn) p.rect(2, 28, 3, 2, fg);
    s.tex.needsUpdate = true;
  }

  private buildHoloTable(p: THREE.Vector3): void {
    this.tablePos.copy(p);
    const g = new THREE.Group();
    g.position.copy(p);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.65, 0.85, 10), toon({ map: Pix.plain(0x2a3646, 0.5) }));
    base.position.y = 0.425;
    base.castShadow = base.receiveShadow = true;
    g.add(base);
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(1.48, 1.48, 0.08, 10, 1, true), glow(PAL.teal2, { side: THREE.DoubleSide }));
    rim.position.y = 0.86;
    g.add(rim);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 0.04, 10), glow(PAL.teal0));
    top.position.y = 0.87;
    g.add(top);
    const holoMat = glow(PAL.teal3, { wireframe: true });
    const holo = new THREE.Group();
    holo.position.y = 1.55;
    holo.add(new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.24, 6), holoMat));
    const wingCols = [PAL.teal3, PAL.red, PAL.violet, PAL.teal3];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const m = glow(wingCols[i], { wireframe: true });
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.5), m);
      arm.position.set(Math.sin(a) * 0.55, 0, Math.cos(a) * 0.55);
      arm.rotation.y = a;
      holo.add(arm);
      const pod = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), m);
      pod.position.set(Math.sin(a) * 0.95, 0, Math.cos(a) * 0.95);
      holo.add(pod);
    }
    g.add(holo);
    const light = new THREE.PointLight(0x3ee8ff, 7, 8, 1.6);
    light.position.y = 1.8;
    g.add(light);
    this.group.add(g);
    const emblem = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), toon({ map: Pix.emblem(), transparent: true, alphaTest: 0.5, depthWrite: false }));
    emblem.receiveShadow = true;
    emblem.rotation.x = -Math.PI / 2;
    emblem.position.set(p.x, 0.012, p.z);
    this.group.add(emblem);
    this.collision.addCircle(p.x, p.z, 1.6);
    this.updaters.push((t) => {
      const st = stepped(t, 8);
      holo.rotation.y = st * 0.5;
      holo.position.y = 1.55 + (Math.floor(st * 2) % 2) * 0.04;
      holo.visible = Math.sin(st * 23.0) < 0.97;
    });
  }

  private buildCrate(p: THREE.Vector3): void {
    const mat = toon({ map: Pix.crate() });
    const a = new THREE.Mesh(new THREE.BoxGeometry(1.55, 1.1, 1.55), mat);
    a.position.set(p.x, 0.55, p.z);
    a.rotation.y = (((p.x + p.z) % 5) - 2) * 0.08;
    a.castShadow = a.receiveShadow = true;
    this.group.add(a);
    if ((p.x + p.z) % 4 !== 0) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.75, 1.0), mat);
      b.position.set(p.x + 0.1, 1.47, p.z - 0.1);
      b.rotation.y = 0.5;
      b.castShadow = b.receiveShadow = true;
      this.group.add(b);
    }
    this.collision.addBox(p.x, p.z, 1.7, 1.7);
  }

  private buildVent(p: THREE.Vector3, phase: 0 | 1): void {
    this.vents.push({ pos: p.clone(), phase });
    const grill = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.78, 0.08, 8), toon({ color: 0x2a2f35 }));
    grill.position.set(p.x, 0.03, p.z);
    grill.receiveShadow = true;
    this.group.add(grill);
    const slotMat = glow(PAL.amber1);
    for (let i = -2; i <= 2; i++) {
      const slot = new THREE.Mesh(new THREE.BoxGeometry(1.0 - Math.abs(i) * 0.18, 0.02, 0.08), slotMat);
      slot.position.set(p.x, 0.08, p.z + i * 0.2);
      this.group.add(slot);
    }
    const seed = p.x;
    this.updaters.push((t) => slotMat.color.set(Math.floor(stepped(t, 4) * 3 + seed) % 3 === 0 ? PAL.amber2 : PAL.amber1));
  }

  // ---- Milestone 2 props ----------------------------------------------------

  private buildWelderRack(c: number, r: number, p: THREE.Vector3): void {
    const side = this.wallSide(c, r);
    const g = new THREE.Group();
    g.position.copy(p).addScaledVector(side, 0.5);
    g.rotation.y = Math.atan2(-side.x, -side.z);
    const board = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, 0.12), toon({ map: Pix.plain(0x3d4b5e, 0.5) }));
    board.position.y = 1.1;
    g.add(board);
    for (const x of [-0.5, 0.5]) {
      const hook = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.3), toon({ color: 0x8597ab }));
      hook.position.set(x, 1.3, 0.15);
      g.add(hook);
    }
    // The welder itself: amber body, steel nozzle, teal power cell.
    const tool = new THREE.Group();
    tool.position.set(0, 1.15, 0.3);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.3, 0.26), toon({ color: 0xd97706 }));
    const nozzle = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.1, 0.1), toon({ color: 0xc3d0dc }));
    nozzle.position.x = 0.62;
    const cell = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.18, 0.28), glow(PAL.teal2));
    cell.position.x = -0.3;
    tool.add(body, nozzle, cell);
    g.add(tool);
    const bench = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.7, 0.8), toon({ map: Pix.plain(0x4a2a1a, 0.5) }));
    bench.position.set(0, 0.35, 0.3);
    bench.castShadow = true;
    g.add(bench);
    this.group.add(g);
    this.collision.addBox(g.position.x + side.x * 0.1, g.position.z + side.z * 0.1, side.x !== 0 ? 1.0 : 1.9, side.x !== 0 ? 1.9 : 1.0);
    this.welderRack = { pos: p.clone(), tool };
    this.updaters.push((t) => cell.material.color.set(Math.floor(stepped(t, 3) * 3) % 2 ? PAL.teal2 : PAL.teal3));
  }

  private buildCheckpoint(p: THREE.Vector3): void {
    this.checkpoints.push(p.clone());
    const ring = new PixelCanvas(32);
    for (let y = 0; y < 32; y++)
      for (let x = 0; x < 32; x++) {
        const d = Math.hypot(x - 15.5, y - 15.5);
        if (d > 12 && d < 15) ring.px(x, y, PAL.teal1);
      }
    ring.rect(14, 2, 4, 4, PAL.teal2).rect(14, 26, 4, 4, PAL.teal2);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.8), glow(0xffffff, { map: ring.texture(), transparent: true, alphaTest: 0.5, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(p.x, 0.015, p.z);
    this.group.add(m);
  }

  private buildO2Station(p: THREE.Vector3): void {
    this.o2Stations.push(p.clone());
    const g = new THREE.Group();
    g.position.copy(p);
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.6, 8), toon({ color: 0xc3d0dc }));
    tank.position.y = 0.8;
    tank.castShadow = true;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.47, 0.47, 0.18, 8), glow(PAL.teal2));
    band.position.y = 1.1;
    const mask = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.24, 0.16), toon({ color: 0x18181b }));
    mask.position.set(0.45, 0.9, 0);
    g.add(tank, band, mask);
    this.group.add(g);
    this.collision.addCircle(p.x, p.z, 0.55);
    this.updaters.push((t) => band.material.color.set(Math.floor(stepped(t, 2) * 2) % 2 ? PAL.teal2 : PAL.teal3));
  }

  private buildPylon(p: THREE.Vector3): void {
    const g = new THREE.Group();
    g.position.copy(p);
    const tower = new THREE.Mesh(new THREE.BoxGeometry(0.5, 2.2, 0.5), toon({ map: Pix.plain(0x3d4b5e, 0.5) }));
    tower.position.y = 1.1;
    tower.castShadow = true;
    g.add(tower);
    const coil = glow(PAL.teal3);
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.08, 0.7), coil);
      ring.position.y = 1.4 + i * 0.25;
      g.add(ring);
    }
    const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), coil);
    cap.position.y = 2.35;
    g.add(cap);
    this.group.add(g);
    this.collision.addCircle(p.x, p.z, 0.45);
    this.pylons.push({ pos: p.clone(), coil });
  }

  private buildJunction(c: number, r: number, p: THREE.Vector3): void {
    const side = this.wallSide(c, r);
    const g = new THREE.Group();
    g.position.copy(p).addScaledVector(side, 0.55);
    g.rotation.y = Math.atan2(-side.x, -side.z);
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.1, 0.5), toon({ map: Pix.door(PAL.teal2) }));
    box.position.y = 0.75;
    box.castShadow = true;
    const mat = glow(PAL.teal3);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, 0.06), mat);
    lamp.position.set(0, 1.15, 0.27);
    g.add(box, lamp);
    this.group.add(g);
    this.collision.addCircle(g.position.x, g.position.z, 0.5);
    this.junctions.push({ pos: g.position.clone(), mat });
  }

  /** Geothermal core: stacked cylinder with rings that only spin once it's back online. */
  private buildCore(p: THREE.Vector3): void {
    this.corePos = p.clone();
    const g = new THREE.Group();
    g.position.copy(p);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.3, 0.6, 10), toon({ map: Pix.plain(0x2a3646, 0.5) }));
    base.position.y = 0.3;
    base.castShadow = base.receiveShadow = true;
    const coreMat = glow(PAL.rust0);
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 3.2, 8), coreMat);
    column.position.y = 2.1;
    // Small cap so the glowing column stays visible from the high camera angle.
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 1.0, 0.35, 8), toon({ map: Pix.plain(0x3d4b5e, 0.5) }));
    cap.position.y = 3.85;
    cap.castShadow = true;
    g.add(base, column, cap);
    const rings: THREE.Mesh[] = [];
    const ringMat = toon({ color: 0xb07a48 });
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 0.1, 8, 1, true), ringMat);
      ring.material.side = THREE.DoubleSide;
      ring.position.y = 1.2 + i * 0.9;
      g.add(ring);
      rings.push(ring);
    }
    const light = new THREE.PointLight(0xff8a30, 0, 20, 1.4);
    light.position.y = 2.2;
    g.add(light);
    this.group.add(g);
    this.collision.addCircle(p.x, p.z, 2.2);
    this.updaters.push((t) => {
      const st = stepped(t, 8);
      if (this.coreOnline) {
        rings.forEach((r, i) => (r.rotation.y = st * (i % 2 ? -1.6 : 1.6)));
        const hot = Math.floor(st * 4) % 2 === 0;
        coreMat.color.set(hot ? PAL.amber3 : PAL.amber2);
        light.intensity = hot ? 40 : 34;
      } else {
        coreMat.color.set(Math.floor(st * 0.5) % 2 ? PAL.rust0 : PAL.red0);
        light.intensity = 0;
      }
    });
  }

  private buildTurbine(p: THREE.Vector3): void {
    const g = new THREE.Group();
    g.position.copy(p);
    const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.5, 8, 1, true), toon({ color: 0x3d4b5e }));
    housing.material.side = THREE.DoubleSide;
    housing.position.y = 0.3;
    const hub = new THREE.Group();
    hub.position.y = 0.35;
    for (let i = 0; i < 4; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.05, 0.22), toon({ color: 0x8597ab }));
      blade.position.x = 0.38;
      const arm = new THREE.Group();
      arm.rotation.y = (i / 4) * Math.PI * 2;
      arm.add(blade);
      hub.add(arm);
    }
    g.add(housing, hub);
    this.group.add(g);
    this.collision.addCircle(p.x, p.z, 0.9);
    this.updaters.push((t) => (hub.rotation.y = stepped(t, 10) * (this.coreOnline ? 9 : 0.6)));
  }

  private buildGrate(c: number, r: number): void {
    const p = this.cellCenter(c, r);
    const g = new THREE.Group();
    g.position.copy(p);
    const along = SOLID.has(this.cell(c - 1, r)) && SOLID.has(this.cell(c + 1, r)) ? 'x' : 'z';
    g.rotation.y = along === 'x' ? 0 : Math.PI / 2;
    const rust = toon({ map: Pix.plain(0x8b4a2b, 0.45) });
    for (let i = -3; i <= 3; i++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.12, WALL_HEIGHT, 0.12), rust);
      bar.position.set(i * 0.27, WALL_HEIGHT / 2, 0);
      bar.castShadow = true;
      g.add(bar);
    }
    for (const y of [0.3, WALL_HEIGHT - 0.1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(CELL, 0.14, 0.18), rust);
      rail.position.y = y;
      g.add(rail);
    }
    this.group.add(g);
    this.grates.set(`${this.id}:${c},${r}`, { local: [c, r], pos: p.clone(), group: g });
  }

  private buildLeak(c: number, r: number): void {
    // Spray comes out of whichever face borders the room.
    const dir = new THREE.Vector3();
    if (this.isRoom(c, r + 1)) dir.set(0, 0, 1);
    else if (this.isRoom(c, r - 1)) dir.set(0, 0, -1);
    else if (this.isRoom(c + 1, r)) dir.set(1, 0, 0);
    else dir.set(-1, 0, 0);
    const pos = this.cellCenter(c, r, 1.2).addScaledVector(dir, CELL / 2 + 0.04);
    const crack = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), toon({ map: Pix.crack(), transparent: true, alphaTest: 0.5 }));
    crack.position.copy(pos);
    crack.lookAt(pos.clone().add(dir));
    this.group.add(crack);
    const patch = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.08), toon({ map: Pix.plain(0xb07a48, 0.5) }));
    patch.position.copy(pos).addScaledVector(dir, 0.04);
    patch.lookAt(patch.position.clone().add(dir));
    patch.visible = false;
    this.group.add(patch);
    this.leaks.push({ pos, dir, sealed: false, patch });
  }

  /**
   * Hidden power conduit E-2 running along the corridor's north wall. Invisible
   * until swept by the scanner; the gap where it was cut is the first clue.
   */
  private buildConduit(): void {
    const group = new THREE.Group();
    const material = glow(PAL.teal3, { transparent: true, opacity: 0, depthWrite: false });
    const sparkMaterial = glow(PAL.amber3, { transparent: true, opacity: 0, depthWrite: false });
    const z = this.wz(4) + CELL / 2 + 0.05;
    const x0 = this.wx(24) - CELL / 2 + 0.1;
    const x1 = this.wx(37) - CELL / 2 - 0.1;
    const cutA = this.wx(31) - 0.6;
    const cutB = this.wx(31) + 0.5;
    const seg = (a: number, b: number, y: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(b - a, 0.08, 0.04), material);
      m.position.set((a + b) / 2, y, z);
      group.add(m);
    };
    for (const y of [0.95, 1.12]) {
      seg(x0, cutA, y);
      seg(cutB, x1, y);
    }
    for (let x = x0 + 1.5; x < x1; x += 4) {
      if (x > cutA - 0.5 && x < cutB + 0.5) continue;
      const j = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.4, 0.05), material);
      j.position.set(x, 1.03, z);
      group.add(j);
    }
    for (const x of [cutA, cutB]) {
      const s = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), sparkMaterial);
      s.position.set(x, 1.03, z + 0.04);
      group.add(s);
    }
    group.visible = false;
    this.group.add(group);
    // Visible weld patch, shown once repaired (stays visible without scanning).
    const patch = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.34, 0.08), toon({ map: Pix.plain(0xb07a48, 0.5) }));
    patch.position.set((cutA + cutB) / 2, 1.03, z + 0.04);
    patch.visible = false;
    this.group.add(patch);
    const points: THREE.Vector3[] = [];
    for (let x = x0; x <= x1; x += 1) points.push(new THREE.Vector3(x, 0, z));
    this.conduit = { group, material, sparkMaterial, patch, points, cutPos: new THREE.Vector3((cutA + cutB) / 2, 1.03, z), reveal: 0 };
  }
}
