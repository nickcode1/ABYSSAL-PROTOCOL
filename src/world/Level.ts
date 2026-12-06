import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CollisionWorld } from '../core/Collision';
import { mulberry32 } from '../core/rng';
import { CELL, DOOR_CHARS, DOORS, EXTERIOR_CHARS, FRONT_WALL_HEIGHT, WALL_HEIGHT, stationLookup, type ChunkDef, type ChunkId, type ConsoleStyle, type DoorInfo, type Theme } from '../data/maps';
import { BAYER_GLSL, glow, hdr, occluding, stepped, toon, worldSizedPoints } from '../graphics/materials';
import { BRIEF, PAL, PixelCanvas, PixelTextureGenerator as Pix } from '../graphics/PixelTextureGenerator';
import { flickerDim, type LightSource } from './LightPool';
import { buildBreaker, buildDepthGauge, buildGuardDesk, buildLadder, buildScannerLocker, decoratePrologue } from './build/prologue';
import { buildGlass, buildGrowBeds, buildMedBed, buildMoss, buildPod, buildSpecimenTank, buildSuitRack, buildVines, buildWallGrowth, type Pickup, type PodRef, type VineRef } from './build/bio';
import { buildLever, buildPool, buildSub, buildTetherRig, buildWater, type LeverRef, type SubRef, type WaterRef } from './build/dock';
import { buildClutter } from './build/clutter';
import { buildExterior } from './build/exterior';
import { buildCamera, buildSonar, buildTripwires, type CameraRef, type TripwireRef } from './build/security';

/** Cells that block movement unless opened at runtime (doors, bridge, grates, vines, flood). */
export const SOLID = new Set(['#', 'W', ' ', '~', '_', 'G', 'H', '"', '/', '%', '&', 'r', 'y', 'h', 's', '@', ...DOOR_CHARS]);
/** Solid now, walkable later: walls treat these as part of the room. */
const FUTURE_ROOM = new Set(['_', 'G', '&', '/']);
/** Wall-like cells (built as bulkheads, decorated). */
const WALLS = new Set(['#', 'H', '@']);
const PIT = new Set(['~', '_']);
/** Floor cells with nothing standing on them (safe spots for wall lamps and floor grates). */
export const PLAIN_FLOOR = new Set(['.', '=', 'P', '1', '2', '3', '4', '5', '6', '7', 'c', 'L', ':', 'f', '|', '8']);
/** Console marker chars (screen style comes from the chunk). */
const CONSOLE_CHARS = new Set(['C', 'R', 'Q', 'd', 'e']);
const DEFAULT_STYLE: Record<string, ConsoleStyle> = { C: 'status', R: 'relay', Q: 'core', d: 'log', e: 'log' };

/** Dim cage lamp, tungsten filament (#B87D3B). */
const AMBER_LAMP = new THREE.Color(0xb87d3b);
/** Cold fluorescent tube (#B8D4CE). */
const FLUORO_LAMP = new THREE.Color(0xb8d4ce);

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
  style: ConsoleStyle;
  pos: THREE.Vector3;
  mode: 'idle' | 'alert' | 'ok';
  p: PixelCanvas;
  tex: THREE.CanvasTexture;
  next: number;
  light: LightSource;
}

export type Updater = (t: number, dt: number) => void;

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
        gl_FragColor = vec4(uColor * 0.32 * a, 1.0); }`,
  });
}

/**
 * Observation glass: a faint cold tint, brighter toward the top of the pane,
 * with thin diagonal glints. Smooth alpha (no dither) and no depth write, so it
 * never gets ink outlines and the trench shows through cleanly.
 */
function viewportGlassMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    uniforms: { uColor: { value: new THREE.Color(0x6e827e) } },
    vertexShader: /* glsl */ `varying vec3 vW; varying vec2 vUv;
      void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `uniform vec3 uColor; varying vec3 vW; varying vec2 vUv;
      void main(){
        float glint = smoothstep(0.86, 0.97, fract(vW.x * 0.45 + vW.y * 0.8 + vW.z * 0.3));
        float a = 0.08 + vUv.y * 0.1 + glint * 0.18;
        gl_FragColor = vec4(mix(uColor * 0.45, vec3(0.72, 0.83, 0.81), glint * 0.6), a);
      }`,
  });
}

/** Bulkhead opening outline: a rectangle with chamfered top corners. */
function openingPath(w: number, h: number, ch: number, path: THREE.Path | THREE.Shape): void {
  path.moveTo(-w / 2, 0);
  path.lineTo(w / 2, 0);
  path.lineTo(w / 2, h - ch);
  path.lineTo(w / 2 - ch, h);
  path.lineTo(-w / 2 + ch, h);
  path.lineTo(-w / 2, h - ch);
  path.lineTo(-w / 2, 0);
}

/** Texture clone mapped so one full image spans (w × h) world units of a shape's planar UVs. */
function spanTexture(src: THREE.Texture, w: number, h: number, ox = 0.5, oy = 0): THREE.Texture {
  const t = src.clone();
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / w, 1 / h);
  t.offset.set(ox, oy);
  t.needsUpdate = true;
  return t;
}

/**
 * One chunk of the station, built as a retro diorama from an ASCII grid and
 * placed in station space at its cell offset. Rusted bulkheads, pipe runs and
 * caged lamps on every wall the camera can see; pixel textures and toon
 * lighting throughout; repeated geometry is instanced. Cells such as doors,
 * the bridge and grates can be opened at runtime.
 */
export class Level {
  readonly id: ChunkId;
  readonly name: string;
  readonly theme: Theme;
  readonly group = new THREE.Group();
  readonly grid: string[];
  readonly cols: number;
  readonly rows: number;
  readonly offC: number;
  readonly offR: number;
  readonly spawns: Record<string, THREE.Vector3> = {};
  readonly doors: DoorRef[] = [];
  readonly vents: { pos: THREE.Vector3; phase: 0 | 1; kind?: 'steam' | 'smoker' }[] = [];
  /** Everything here that emits light; the shared LightPool lights the nearest ones. */
  readonly lightSources: LightSource[] = [];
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
  /** Observation-glass runs (outer face centre, outward normal, width), for cracks and drips. */
  readonly viewports: { center: THREE.Vector3; out: THREE.Vector3; width: number }[] = [];
  coreOnline = false;
  bridgeExtended = false;
  // ---- wing systems (filled by the theme builders in ./build) ----
  vines: VineRef[] = [];
  readonly pods: PodRef[] = [];
  /** Collectable kit: 'suit', 'tether'. */
  readonly pickups = new Map<string, Pickup>();
  water: WaterRef | null = null;
  readonly levers: LeverRef[] = [];
  sub: SubRef | null = null;
  readonly cameras: CameraRef[] = [];
  tripwires: TripwireRef[] = [];
  readonly droneSpawns: { pos: THREE.Vector3; light: LightSource }[] = [];
  /** Dock flood level: 0 flooded, 1 knee-deep everywhere, 2 drained. */
  flood = 0;
  /** Wall lamps that only light once the wing has power (North Wing). */
  private darkLamps: { src: LightSource; on: number }[] = [];
  private emergency: LightSource[] = [];
  private lampMats: { mat: THREE.MeshBasicMaterial; on: THREE.Color }[] = [];
  powered = true;
  /** Lights cut by WARDEN-09 (escalation beat 3). */
  blackedOut = false;
  private blackoutSaved: number[] = [];
  /** Raised by the station-stage system: more flicker, faster alarms. */
  stageIntensity = 1;
  private openCells = new Set<string>();
  private bridgeSegments: { local: [number, number]; mesh: THREE.Group }[] = [];
  private updaters: Updater[] = [];
  private pending: { at: number; fn: () => void }[] = [];
  private time = 0;

  constructor(
    readonly def: ChunkDef,
    readonly collision: CollisionWorld,
  ) {
    this.id = def.id;
    this.name = def.name;
    this.theme = def.theme ?? 'station';
    this.powered = this.theme !== 'security';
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

  /** Like `cell`, but looks across chunk seams into neighbouring wings. */
  cellS(c: number, r: number): string {
    const ch = this.cell(c, r);
    return ch === ' ' ? (stationLookup(c + this.offC, r + this.offR)?.ch ?? ' ') : ch;
  }

  isSolid(c: number, r: number): boolean {
    if (this.openCells.has(`${c},${r}`)) return false;
    return SOLID.has(this.cell(c, r));
  }

  isFloor(c: number, r: number): boolean {
    return !this.isSolid(c, r);
  }

  /** Open a single cell at runtime (vines recoiling, flood draining). */
  setCellOpen(c: number, r: number, open: boolean): void {
    const k = `${c},${r}`;
    if (open) this.openCells.add(k);
    else this.openCells.delete(k);
  }

  /**
   * Walkable at build time, or will become walkable (so walls/trim treat it as
   * floor). The open seabed outside never counts: hull walls facing the trench
   * are cut down so you can always see into the wing. `ownOnly` ignores
   * neighbouring chunks.
   */
  isRoom(c: number, r: number, ownOnly = false): boolean {
    let ch = this.cell(c, r);
    if (ch === ' ') {
      if (ownOnly || this.theme === 'exterior') return false;
      const hit = stationLookup(c + this.offC, r + this.offR);
      if (!hit || hit.chunk.theme === 'exterior') return false;
      ch = hit.ch;
    }
    if (EXTERIOR_CHARS.has(ch)) return false;
    return !SOLID.has(ch) || FUTURE_ROOM.has(ch);
  }

  /**
   * The camera looks in from the south-west, so a wall whose room lies only to
   * its north/east sits between the camera and the room: it's cut down to a
   * low "front" wall (diorama cutaway). Walls we look *at* stay full height.
   * Only this chunk's own rooms can make a wall full height, so the wall
   * between two wings never towers over the one you're standing in.
   */
  isFront(c: number, r: number): boolean {
    const own = (dc: number, dr: number) => this.isRoom(c + dc, r + dr, true);
    if (own(0, 1) || own(-1, 0) || own(-1, 1) || own(1, 1) || own(-1, -1)) return false;
    return this.isRoom(c, r - 1) || this.isRoom(c + 1, r) || this.isRoom(c + 1, r - 1) || this.isRoom(c, r + 1) || this.isRoom(c - 1, r);
  }

  hash(c: number, r: number): number {
    return ((((c + this.offC) * 73856093) ^ ((r + this.offR) * 19349663)) >>> 0) % 9973;
  }

  cellCenter(c: number, r: number, y = 0): THREE.Vector3 {
    return new THREE.Vector3(this.wx(c), y, this.wz(r));
  }

  /** Station-space bounds of this chunk (world units). */
  bounds(): THREE.Box2 {
    return new THREE.Box2(new THREE.Vector2(this.wx(0) - CELL, this.wz(0) - CELL), new THREE.Vector2(this.wx(this.cols), this.wz(this.rows)));
  }

  /** Register a per-frame animation for something this chunk built. */
  onUpdate(fn: Updater): void {
    this.updaters.push(fn);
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

  later(delay: number, fn: () => void): void {
    this.pending.push({ at: this.time + delay, fn });
  }

  addLight(pos: THREE.Vector3, color: THREE.ColorRepresentation, intensity: number, distance: number, opts: Partial<LightSource> = {}): LightSource {
    const s: LightSource = { pos: pos.clone(), color: new THREE.Color(color), intensity, distance, ...opts };
    this.lightSources.push(s);
    return s;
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

  /** Slam a door shut (WARDEN-09 sealing a bulkhead). It blocks at once; the panel slides closed. */
  closeDoor(ch: string, instant = false): void {
    const d = this.doors.find((x) => x.ch === ch);
    if (!d) return;
    d.powered = false;
    d.target = 0;
    if (instant) {
      d.open = 0;
      d.panel.position.x = d.panelBase.x;
    }
    this.openCells.delete(`${d.local[0]},${d.local[1]}`);
  }

  /** WARDEN-09 cuts a wing's lights: every lamp drops to a sliver (on) or comes back (off). */
  setBlackout(on: boolean): void {
    if (on === this.blackedOut) return;
    this.blackedOut = on;
    if (on) this.blackoutSaved = this.lightSources.map((l) => l.intensity);
    this.lightSources.forEach((l, i) => (l.intensity = on ? l.intensity * 0.12 : (this.blackoutSaved[i] ?? l.intensity)));
    for (const m of this.lampMats) m.mat.color.copy(on ? new THREE.Color(0x1a0f08) : m.on);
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

  /** Drain the dock one stage. Deep cells become wadeable at 1; everything dries at 2. */
  setFlood(level: number): void {
    this.flood = level;
    if (!this.water) return;
    for (const [c, r] of this.water.deep) this.setCellOpen(c, r, level >= 1);
  }

  /** Knee-deep water at this local cell (slows the diver). */
  isWading(c: number, r: number): boolean {
    if (!this.water || this.flood >= 2) return false;
    const ch = this.cell(c, r);
    return ch === ':' || ch === '&';
  }

  /** Wing power (North Wing): wall lamps and bulbs come on, the red emergency strips go out. */
  setPowered(on: boolean): void {
    this.powered = on;
    for (const l of this.darkLamps) l.src.intensity = on ? l.on : 0;
    for (const e of this.emergency) e.intensity = on ? 0 : 7;
    for (const m of this.lampMats) m.mat.color.copy(on ? m.on : new THREE.Color(0x1a0f08));
  }

  // -------------------------------------------------------------------------

  private build(): void {
    if (this.theme === 'exterior') {
      buildExterior(this);
      return;
    }
    type Cells = [number, number][];
    const L = () => [] as Cells;
    const floors = L();
    const grateFloors = L();
    const walls = L();
    const frontWalls = L();
    const windows = L();
    const foundation = L();
    const pits = L();
    const glass = L();
    const vines = L();
    const shallow = L();
    const deep = L();
    const pool = L();
    const beds = L();
    const moss = L();
    const trips = L();
    const cams = L();

    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const ch = this.cell(c, r);
        if (ch === ' ') continue;
        if (PIT.has(ch)) {
          pits.push([c, r]);
          if (ch === '_') this.buildBridgeSegment(c, r);
          continue;
        }
        if (ch === '%' || ch === 's' || ch === 'h') {
          pool.push([c, r]);
          if (ch === 's') this.sub = buildSub(this, this.cellCenter(c, r));
          if (ch === 'h') this.levers.push(buildLever(this, this.cellCenter(c, r)));
          continue;
        }
        foundation.push([c, r]);
        if (WALLS.has(ch)) {
          if (this.touchesRoom(c, r)) (this.isFront(c, r) ? frontWalls : walls).push([c, r]);
          if (ch === 'H') this.buildLeak(c, r);
          if (ch === '@') cams.push([c, r]);
        } else if (ch === 'W') (this.isFront(c, r) ? frontWalls : windows).push([c, r]);
        else if (DOOR_CHARS.has(ch)) this.buildDoor(c, r, ch);
        else if (ch === 'G') {
          floors.push([c, r]);
          this.buildGrate(c, r);
        } else if (ch === '"') glass.push([c, r]);
        else {
          if (ch === '/') vines.push([c, r]);
          else if (ch === ':') shallow.push([c, r]);
          else if (ch === '&') deep.push([c, r]);
          else if (ch === 'g') beds.push([c, r]);
          else if (ch === 'f') moss.push([c, r]);
          else if (ch === '|') trips.push([c, r]);
          // A few plain plates beside back walls become drain grates, like a real deck.
          const besideWall = this.cell(c, r - 1) === '#' || this.cell(c + 1, r) === '#';
          const grate = ch === 'V' || ch === 'v' || (ch === '=' && this.hash(c, r) % 3 === 0) || (ch === '.' && besideWall && this.hash(c, r) % 6 === 0);
          (grate ? grateFloors : floors).push([c, r]);
          this.marker(c, r, ch);
        }
      }
    }

    this.buildFoundation(foundation);
    this.buildPits(pits);
    this.buildFloors(floors, grateFloors);
    this.buildWalls(walls);
    this.buildFrontWalls(frontWalls);
    this.buildViewports(windows);
    this.buildDressing();
    buildClutter(this);
    buildGlass(this, glass);
    this.vines = buildVines(this, vines);
    buildGrowBeds(this, beds);
    buildMoss(this, moss);
    if (shallow.length || deep.length) this.water = buildWater(this, shallow, deep);
    buildPool(this, pool);
    this.tripwires = buildTripwires(this, trips);
    for (const [c, r] of cams) this.cameras.push(buildCamera(this, c, r));
    if (!this.powered) this.setPowered(false);
    if (this.id === 'atrium') this.buildConduit();
    if (this.theme === 'prologue') decoratePrologue(this);
    this.updaters.push((t) => this.animateDoors(t));
  }

  /** Per-wing material tint: green-tinged rot in the Bio-Lab, wet blue in the dock, cold steel up north. */
  private get tint(): { floor: number; wall: number } {
    switch (this.theme) {
      case 'bio':
        return { floor: 0xc4d6be, wall: 0xb6ccb2 };
      case 'dock':
        return { floor: 0xaebccc, wall: 0xa6b6c6 };
      case 'security':
        return { floor: 0xb4bac8, wall: 0x9ea8ba };
      case 'prologue':
        // Blast-scorched upper ring: a shade darker and greyer than the hub.
        return { floor: 0xc8cccc, wall: 0xb8bebe };
      default:
        return { floor: 0xffffff, wall: 0xffffff };
    }
  }

  private touchesRoom(c: number, r: number): boolean {
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (this.isRoom(c + dc, r + dr)) return true;
    return false;
  }

  instanced(
    geo: THREE.BufferGeometry,
    mat: THREE.Material | THREE.Material[],
    cells: [number, number][],
    y: number,
    opts: { jitter?: number; cast?: boolean; receive?: boolean; turn?: boolean } = {},
  ): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, cells.length));
    mesh.count = cells.length;
    const m = new THREE.Matrix4();
    const r90 = new THREE.Matrix4();
    const col = new THREE.Color();
    cells.forEach(([c, r], i) => {
      m.makeTranslation(this.wx(c), y, this.wz(r));
      // Quarter-turns per cell break up texture repetition on floors.
      if (opts.turn) m.multiply(r90.makeRotationY((this.hash(c, r) % 4) * (Math.PI / 2)));
      mesh.setMatrixAt(i, m);
      // Quantised tint variation (3 levels) keeps the palette tight.
      if (opts.jitter) mesh.setColorAt(i, col.setScalar(1 - ((((c + this.offC) * 7 + (r + this.offR) * 13) % 3) + 3) % 3 * (opts.jitter / 2)));
    });
    mesh.castShadow = opts.cast ?? false;
    mesh.receiveShadow = opts.receive ?? true;
    this.group.add(mesh);
    return mesh;
  }

  /** Instanced mesh from explicit matrices (wall dressing). */
  instancedM(geo: THREE.BufferGeometry, mat: THREE.Material | THREE.Material[], list: THREE.Matrix4[], cast = false): THREE.InstancedMesh | null {
    if (!list.length) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  private buildFoundation(cells: [number, number][]): void {
    const mesh = this.instanced(new THREE.BoxGeometry(CELL, 3, CELL), toon({ map: Pix.hull(), color: 0x1d2627 }), cells, -1.75);
    mesh.receiveShadow = false;
  }

  /** Magma pit: a short foundation sunk below the deck with a glowing, stepped-animated surface. */
  private buildPits(cells: [number, number][]): void {
    if (!cells.length) return;
    this.instanced(new THREE.BoxGeometry(CELL, 1.6, CELL), toon({ map: Pix.hull(), color: 0x6a5048 }), cells, -2.4).receiveShadow = false;
    const frames = [Pix.magma(0), Pix.magma(1)];
    const mat = glow(0xffffff, { map: frames[0] });
    mat.color.setScalar(1.15);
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
    const src = this.addLight(new THREE.Vector3(cx / cells.length, -0.6, cz / cells.length), 0xff6a20, 42, 22, { decay: 1.4, priority: 6 });
    this.updaters.push((t) => (src.intensity = Math.floor(stepped(t, 4) * 4) % 3 === 0 ? 34 : 44));
  }

  private buildBridgeSegment(c: number, r: number): void {
    const g = new THREE.Group();
    g.position.set(this.wx(c), 0, this.wz(r));
    const deck = new THREE.Mesh(new THREE.BoxGeometry(CELL, 0.24, CELL * 0.8), toon({ map: Pix.grate() }));
    deck.position.y = -0.12;
    deck.receiveShadow = true;
    g.add(deck);
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(CELL, 0.08, 0.08), toon({ color: 0x7d5530 }));
      rail.position.set(0, 0.7, side * CELL * 0.4);
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.7, 0.08), toon({ color: 0x283333 }));
      post.position.set(-CELL / 2 + 0.1, 0.35, side * CELL * 0.4);
      g.add(rail, post);
    }
    g.visible = false;
    this.group.add(g);
    this.bridgeSegments.push({ local: [c, r], mesh: g });
    this.bridgeSegments.sort((a, b) => a.local[0] - b.local[0]);
  }

  private buildFloors(floors: [number, number][], grates: [number, number][]): void {
    const geo = new THREE.BoxGeometry(CELL, 0.24, CELL);
    // Four plate variants scattered by cell hash and quarter-turned, so no pattern repeats visibly.
    for (let v = 0; v < 4; v++)
      this.instanced(
        geo,
        toon({ map: Pix.deck(v), color: this.tint.floor }),
        floors.filter(([c, r]) => (this.hash(c, r) >> 2) % 4 === v),
        -0.12,
        { jitter: 0.1, turn: true },
      );
    this.instanced(geo, toon({ map: Pix.grate(), emissive: 0x050302, color: this.tint.floor }), grates, -0.12, { jitter: 0.08 });
  }

  /** Full-height bulkheads the camera looks at: three panel variants, all see-through near the player. */
  private buildWalls(walls: [number, number][]): void {
    if (!walls.length) return;
    const top = occluding(toon({ map: Pix.wallTop() }));
    const variantOf = ([c, r]: [number, number]) => {
      const h = this.hash(c, r) % 6;
      return h === 4 ? 1 : h === 5 ? 2 : 0;
    };
    for (let v = 0; v < 3; v++) {
      const side = occluding(toon({ map: Pix.wall(v), color: this.tint.wall }));
      this.instanced(new THREE.BoxGeometry(CELL, WALL_HEIGHT, CELL), [side, side, top, top, side, side], walls.filter((w) => variantOf(w) === v), WALL_HEIGHT / 2, {
        jitter: 0.1,
        cast: true,
      });
    }
  }

  /** Walls between camera and room: cut down to a low, thick parapet showing the wainscot. */
  private buildFrontWalls(walls: [number, number][]): void {
    if (!walls.length) return;
    const H = FRONT_WALL_HEIGHT;
    const side = Pix.wall(0).clone();
    side.wrapT = THREE.RepeatWrapping;
    side.repeat.set(1, H / WALL_HEIGHT);
    side.needsUpdate = true;
    const sideMat = toon({ map: side, color: this.tint.wall });
    const topMat = toon({ map: Pix.wallTop() });
    this.instanced(new THREE.BoxGeometry(CELL, H, CELL), [sideMat, sideMat, topMat, topMat, sideMat, sideMat], walls, H / 2, { jitter: 0.1, cast: true });
  }

  /**
   * Windows in walls we look at open onto glass observation domes: the wall
   * becomes a frame (sill, lintel, mullions) and a half-dome bulges out into
   * the trench, full of bioluminescent coral and drifting fish.
   */
  private buildViewports(cells: [number, number][]): void {
    if (!cells.length) return;
    const sillTex = Pix.wall(0).clone();
    sillTex.wrapT = THREE.RepeatWrapping;
    sillTex.repeat.set(1, 0.5 / WALL_HEIGHT);
    sillTex.needsUpdate = true;
    const frame = occluding(toon({ map: sillTex }));
    const topMat = occluding(toon({ map: Pix.wallTop() }));
    const dark = occluding(toon({ map: Pix.plain(0x1d2627, 0.5) }));
    const sill: [number, number][] = [];
    const runs = new Map<string, { cells: [number, number][]; out: THREE.Vector3; tan: THREE.Vector3 }>();
    for (const [c, r] of cells) {
      sill.push([c, r]);
      const out = this.isRoom(c, r + 1) ? new THREE.Vector3(0, 0, -1) : this.isRoom(c - 1, r) ? new THREE.Vector3(1, 0, 0) : this.isRoom(c, r - 1) ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(-1, 0, 0);
      const tan = out.x !== 0 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
      // contiguous run key: same line, same outward side, no gap
      const line = out.x !== 0 ? `x${c}` : `z${r}`;
      const idx = out.x !== 0 ? r : c;
      let key = '';
      for (const [k, run] of runs) {
        const last = run.cells[run.cells.length - 1];
        if (k.startsWith(line + ':') && (out.x !== 0 ? last[1] : last[0]) === idx - 1) key = k;
      }
      if (!key) {
        key = `${line}:${idx}`;
        runs.set(key, { cells: [], out, tan });
      }
      runs.get(key)!.cells.push([c, r]);
    }
    const sillMesh = this.instanced(new THREE.BoxGeometry(CELL, 0.5, CELL), [frame, frame, topMat, topMat, frame, frame], sill, 0.25, { cast: true });
    sillMesh.receiveShadow = true;
    this.instanced(new THREE.BoxGeometry(CELL, 0.42, CELL), [dark, dark, topMat, topMat, dark, dark], sill, WALL_HEIGHT - 0.21, { cast: true });
    const posts: THREE.Matrix4[] = [];
    for (const run of runs.values()) {
      const first = run.cells[0];
      const last = run.cells[run.cells.length - 1];
      const n = run.cells.length;
      for (let i = 0; i <= n; i++) {
        const [c, r] = i < n ? run.cells[i] : last;
        const p = this.cellCenter(c, r).addScaledVector(run.tan, i < n ? -CELL / 2 : CELL / 2);
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), run.tan);
        posts.push(new THREE.Matrix4().compose(p.setY(WALL_HEIGHT / 2), q, new THREE.Vector3(1, 1, 1)));
      }
      const center = this.cellCenter(first[0], first[1]).add(this.cellCenter(last[0], last[1])).multiplyScalar(0.5);
      this.buildTrenchView(center.addScaledVector(run.out, CELL / 2), run.out, n * CELL);
    }
    this.instancedM(new THREE.BoxGeometry(0.26, WALL_HEIGHT, CELL * 0.9), dark, posts, true);
  }

  /**
   * What lies beyond observation glass: nothing friendly. A rock shelf breaks
   * off just past the sill, sheer trench walls fall away on either side into
   * Abyssal Pitch Black, and silt drifts through the water in 1–2 px motes.
   * Everything out here is unlit and kept within a few percent of the fog
   * colour, so shapes are felt rather than seen. Now and then something very
   * large passes far below.
   */
  private buildTrenchView(base: THREE.Vector3, out: THREE.Vector3, width: number): void {
    const rng = mulberry32(Math.floor(base.x * 31 + base.z * 7));
    const g = new THREE.Group();
    g.position.copy(base);
    g.rotation.y = Math.atan2(out.x, out.z);
    this.viewports.push({ center: base.clone(), out: out.clone(), width });
    const depth = 5.5;
    const bottom = -12;
    const half = width / 2;
    const PITCH = new THREE.Color(BRIEF.pitch);
    const SILT = new THREE.Color(BRIEF.silt);
    const FOG = new THREE.Color(BRIEF.midFog);

    // Flat glass in the frame: barely-there screen-door glints, desaturated.
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(width, WALL_HEIGHT - 0.92), viewportGlassMaterial());
    pane.position.set(0, 0.5 + (WALL_HEIGHT - 0.92) / 2, -CELL / 2);
    g.add(pane);

    // Faceted, unlit rock: per-face colour from a depth ramp (mid-fog at the lip →
    // exactly the background's pitch black a few metres down), so the walls dissolve
    // into the void instead of ending, wherever they're seen from.
    const rockShade = (y: number, k: number) => {
      const t = THREE.MathUtils.clamp((0.5 - y) / 6.5, 0, 1);
      const c = FOG.clone().lerp(SILT, Math.min(1, t * 2)).lerp(PITCH, Math.max(0, t * 2 - 1));
      // Kept well under the room tones: in the orthographic view these faces are seen
      // directly in the void around the station, so they must stay a felt shape.
      return c.lerp(PITCH, 0.55).multiplyScalar(1 + (k - 0.5) * 0.2 * (1 - t));
    };
    const faceted = (geo: THREE.BufferGeometry, shade: (y: number, k: number) => THREE.Color) => {
      const flat = geo.index ? geo.toNonIndexed() : geo;
      const pos = flat.attributes.position as THREE.BufferAttribute;
      const cols: number[] = [];
      for (let i = 0; i < pos.count; i += 3) {
        const y = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
        const c = shade(y, rng());
        for (let k = 0; k < 3; k++) cols.push(c.r, c.g, c.b);
      }
      flat.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
      return flat;
    };
    const rockMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });

    // Sheer trench walls either side, jagged outward so they never intrude on the view.
    for (const s of [-1, 1]) {
      const geo = new THREE.PlaneGeometry(depth, -bottom + 1.5, 7, 18);
      const p = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const u = p.getX(i) + depth / 2;
        const y = p.getY(i) + (bottom + 1.5) / 2;
        // Strata: stepped horizontal ledges plus noise, pushed away from the window.
        const ledge = Math.floor(y / 2.2) % 2 === 0 ? 0.35 : 0;
        const jag = 0.2 + rng() * 0.6 + ledge + Math.max(0, u - 4) * 0.25;
        p.setXYZ(i, s * (half + 0.2 + jag), y, u);
      }
      geo.computeVertexNormals();
      g.add(new THREE.Mesh(faceted(geo, rockShade), rockMat));
    }

    // Shelf just past the sill, broken off a couple of metres out.
    const shelfGeo = new THREE.BoxGeometry(width + 0.6, 0.9, 1.6, Math.max(2, Math.round(width)), 1, 2);
    const sp = shelfGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < sp.count; i++) if (sp.getZ(i) > 0.5) sp.setZ(i, sp.getZ(i) + (rng() - 0.5) * 0.7);
    const shelf = new THREE.Mesh(faceted(shelfGeo, (_y, k) => SILT.clone().multiplyScalar(0.9 + k * 0.25)), rockMat);
    shelf.position.set(0, -0.7, 0.8);
    g.add(shelf);
    for (let i = 0; i < Math.ceil(width / 1.5); i++) {
      const rock = new THREE.Mesh(faceted(new THREE.DodecahedronGeometry(0.3 + rng() * 0.35, 0), (_y, k) => FOG.clone().multiplyScalar(0.6 + k * 0.3)), rockMat);
      rock.position.set(-half + rng() * width, -0.25, 0.4 + rng() * 1.2);
      rock.scale.y = 0.55;
      g.add(rock);
    }

    // Silt: whole-pixel motes drifting down and sideways (stepped clock, like the rest of the game).
    const count = Math.round(30 * width);
    const pts = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pts[i * 3] = (rng() - 0.5) * (width + 1);
      pts[i * 3 + 1] = -12 + rng() * 14.5;
      pts[i * 3 + 2] = 0.4 + rng() * (depth - 0.6);
      seeds[i] = rng() * 100;
    }
    const siltGeo = new THREE.BufferGeometry();
    siltGeo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    siltGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    const siltMat = new THREE.ShaderMaterial({
      depthWrite: false,
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(BRIEF.steelHi) } },
      vertexShader: /* glsl */ `
        attribute float aSeed; uniform float uTime; varying float vFade;
        void main(){
          vec3 p = position;
          float t = floor(uTime * 10.0) / 10.0;
          p.x += sin(t * 0.13 + aSeed) * 0.6 + t * 0.04 * (fract(aSeed) - 0.5);
          p.y = -12.0 + mod(p.y + 12.0 - t * (0.05 + fract(aSeed * 3.1) * 0.06), 14.5);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = fract(aSeed * 7.13) > 0.78 ? 2.0 : 1.0;
          vFade = smoothstep(-12.0, -2.0, p.y) * (0.25 + 0.45 * fract(aSeed * 5.7));
        }`,
      fragmentShader: /* glsl */ `uniform vec3 uColor; varying float vFade; ${BAYER_GLSL}
        void main(){ if (vFade < bayer4(gl_FragCoord.xy)) discard; gl_FragColor = vec4(uColor * 0.55, 1.0); }`,
    });
    const silt = new THREE.Points(siltGeo, siltMat);
    silt.frustumCulled = false;
    g.add(silt);

    // Something large, far down: a long low-poly silhouette a few percent off the fog colour.
    const body = mergeGeometries([
      new THREE.CylinderGeometry(0.0, 1.1, 3.2, 6).rotateZ(Math.PI / 2).translate(-2.6, 0, 0),
      new THREE.CylinderGeometry(1.1, 0.7, 4.4, 6).rotateZ(Math.PI / 2).translate(1.2, 0, 0),
      new THREE.BoxGeometry(1.6, 0.12, 2.8).translate(0.4, -0.2, 0),
    ]);
    const shadeMat = new THREE.MeshBasicMaterial({ color: PITCH.clone().lerp(SILT, 0.55), fog: false });
    const shape = new THREE.Mesh(body, shadeMat);
    shape.scale.setScalar(1.4);
    shape.visible = false;
    g.add(shape);
    const period = 70 + rng() * 50;
    const offset = rng() * period;
    const span = width + 18;

    // Rock spires on the shelf, just catching the window light.
    const spireMat = new THREE.MeshBasicMaterial({ color: FOG.clone().lerp(new THREE.Color(BRIEF.bulkhead), 0.35) });
    for (let i = 0; i < Math.max(2, Math.round(width / 2)); i++) {
      const spire = new THREE.Mesh(new THREE.ConeGeometry(0.25 + rng() * 0.3, 0.9 + rng() * 1.6, 5), spireMat);
      spire.position.set(-half + 0.4 + rng() * (width - 0.8), -0.3, 1.0 + rng() * 1.4);
      spire.rotation.set((rng() - 0.5) * 0.3, rng() * 3, (rng() - 0.5) * 0.3);
      g.add(spire);
    }

    // A few small fish: dark silhouettes, slightly lighter than the water, gliding slow loops.
    const fishGeo = mergeGeometries([new THREE.BoxGeometry(0.34, 0.1, 0.1), new THREE.BoxGeometry(0.1, 0.16, 0.03).translate(-0.22, 0, 0)]);
    const fish = new THREE.InstancedMesh(fishGeo, new THREE.MeshBasicMaterial({ color: 0x2b4148 }), Math.max(3, Math.round(width * 0.8)));
    const paths = Array.from({ length: fish.count }, () => ({
      a: half * (0.4 + rng() * 0.5),
      b: 0.4 + rng() * 0.8,
      cz: 1.6 + rng() * (depth - 2.2),
      y: -0.4 - rng() * 2.6,
      speed: (0.18 + rng() * 0.25) * (rng() < 0.5 ? -1 : 1),
      phase: rng() * Math.PI * 2,
    }));
    g.add(fish);
    const fm = new THREE.Matrix4();
    const fq = new THREE.Quaternion();
    const fp = new THREE.Vector3();
    const one = new THREE.Vector3(1, 1, 1);
    const yAxis = new THREE.Vector3(0, 1, 0);

    // Bubble columns rising off the shelf.
    const bubbleCount = 24;
    const bubbleGeo = new THREE.BufferGeometry();
    const bpos = new Float32Array(bubbleCount * 3);
    const columns = [-half * 0.5 + rng() * half, half * 0.2 + rng() * half * 0.6];
    for (let i = 0; i < bubbleCount; i++) {
      bpos[i * 3] = columns[i % 2] + (rng() - 0.5) * 0.3;
      bpos[i * 3 + 1] = -1 + rng() * 4;
      bpos[i * 3 + 2] = 1.2 + rng() * 0.6;
    }
    bubbleGeo.setAttribute('position', new THREE.BufferAttribute(bpos, 3));
    const bubbleMat = new THREE.PointsMaterial({ color: 0x8fb0a8, size: 2, sizeAttenuation: false, transparent: true, opacity: 0.55, depthWrite: false });
    const bubbles = new THREE.Points(bubbleGeo, bubbleMat);
    bubbles.frustumCulled = false;
    g.add(bubbles);

    // Faint cold spill from the water through the glass onto the sill and deck.
    g.updateMatrixWorld(true);
    this.addLight(g.localToWorld(new THREE.Vector3(0, 1.6, -CELL - 0.8)), 0x4a7a80, 5, 6, { decay: 1.6 });

    this.updaters.push((t) => {
      siltMat.uniforms.uTime.value = t;
      const st = stepped(t, 10);
      paths.forEach((f, i) => {
        const ang = f.phase + st * f.speed;
        fp.set(Math.cos(ang) * f.a, f.y + Math.sin(ang * 2) * 0.1, f.cz + Math.sin(ang) * f.b);
        fq.setFromAxisAngle(yAxis, Math.atan2(-Math.cos(ang) * f.b * Math.sign(f.speed), -Math.sin(ang) * f.a * Math.sign(f.speed)));
        fish.setMatrixAt(i, fm.compose(fp, fq, one));
      });
      fish.instanceMatrix.needsUpdate = true;
      const arr = bubbleGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < bubbleCount; i++) {
        const y = -1 + ((((i * 0.37 + st * 0.6) % 4) + 4) % 4);
        arr.setY(i, y);
        arr.setX(i, columns[i % 2] + Math.sin(st * 2 + i) * 0.08);
      }
      arr.needsUpdate = true;
      // Crosses once per cycle, slowly, on a stepped clock; hidden the rest of the time.
      const k = ((stepped(t, 8) + offset) % period) / 28;
      shape.visible = k < 1;
      if (!shape.visible) return;
      shape.position.set(-span / 2 + k * span, -9.5 - Math.sin(k * Math.PI) * 1.5, depth * 0.62);
      shape.rotation.y = Math.sin(k * 6) * 0.06;
    });

    this.group.add(g);
  }

  /**
   * Everything bolted to the walls we look at: pipe runs with clamps, drop
   * pipes, caged amber lamps on a regular beat, fuse boxes and a grimy
   * baseboard. Fully instanced; lamps register as light sources.
   */
  private buildDressing(): void {
    const L = () => [] as THREE.Matrix4[];
    const base = L();
    const pipeA = L();
    const pipeB = L();
    const clamps = L();
    const drops = L();
    const elbows = L();
    const flanges = L();
    const plates = L();
    const caps = L();
    const barsV = L();
    const barsH = L();
    const bulbs = L();
    const bulbsFlicker = L();
    const boxes: [THREE.Matrix4[], THREE.Matrix4[]] = [L(), L()];
    const strips = L();
    const halos: number[] = [];
    const growth: { pos: THREE.Vector3; tan: THREE.Vector3; out: THREE.Vector3; seed: number }[] = [];
    // Sparse practical lighting: most of every wall stays in shadow. The prologue
    // places its own few lights (a dying beacon, one cage lamp, a CRT).
    const lampEvery = this.theme === 'bio' ? 5 : 4;
    const wallLamps = this.theme !== 'prologue';
    const tubes = L();
    const tubesFlicker = L();
    const housings = L();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    const flickerSeed = 3.7 + this.offC * 0.31;

    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const ch = this.cell(c, r);
        if (!WALLS.has(ch)) continue;
        if (this.isFront(c, r) || !this.touchesRoom(c, r)) continue;
        for (const [dc, dr] of [
          [0, 1],
          [-1, 0],
        ] as const) {
          if (!this.isRoom(c + dc, r + dr)) continue;
          const out = new THREE.Vector3(dc, 0, dr);
          const tan = new THREE.Vector3(dr !== 0 ? 1 : 0, 0, dc !== 0 ? 1 : 0);
          const q = new THREE.Quaternion().setFromAxisAngle(up, Math.atan2(dc, dr));
          const face = new THREE.Vector3(this.wx(c) + (dc * CELL) / 2, 0, this.wz(r) + (dr * CELL) / 2);
          const at = (x: number, y: number, z: number) => face.clone().addScaledVector(tan, x).addScaledVector(out, z).setY(y);
          const put = (list: THREE.Matrix4[], x: number, y: number, z: number) => list.push(new THREE.Matrix4().compose(at(x, y, z), q, one));
          const h = this.hash(c, r);
          put(base, 0, 0.08, 0.04);
          if (ch !== '#') continue;
          put(pipeA, 0, 1.96, 0.17);
          put(pipeB, 0, 2.2, 0.12);
          put(clamps, 0, 2.08, 0.06);

          const front = this.cellS(c + dc, r + dr);
          const along = dr !== 0 ? c + this.offC : r + this.offR;
          const nearDoor = DOOR_CHARS.has(this.cellS(c + tan.x, r + tan.z)) || DOOR_CHARS.has(this.cellS(c - tan.x, r - tan.z));
          if (wallLamps && ((along % lampEvery) + lampEvery) % lampEvery === 1 && PLAIN_FLOOR.has(front) && !nearDoor) {
            const flick = h % 4 === 0;
            // Alternate cold fluorescent tubes and tungsten cage lamps along a wall.
            const tube = Math.floor(along / lampEvery) % 2 === 0;
            let lamp: LightSource;
            if (tube) {
              put(housings, 0, 1.98, 0.1);
              put(flick ? tubesFlicker : tubes, 0, 1.9, 0.17);
              lamp = this.addLight(at(0, 1.8, 1.0), FLUORO_LAMP, 18, 10, { decay: 1.5, flicker: flick ? flickerSeed : 0 });
            } else {
              put(plates, 0, 1.38, 0.03);
              put(caps, 0, 1.6, 0.13);
              put(caps, 0, 1.16, 0.13);
              put(barsV, -0.11, 1.38, 0.23);
              put(barsV, 0.11, 1.38, 0.23);
              put(barsH, 0, 1.38, 0.24);
              put(flick ? bulbsFlicker : bulbs, 0, 1.38, 0.13);
              const hp = at(0, 1.38, 0.32);
              halos.push(hp.x, hp.y, hp.z);
              lamp = this.addLight(at(0, 1.5, 1.0), AMBER_LAMP, 16, 9, { decay: 1.5, flicker: flick ? flickerSeed : 0 });
            }
            if (this.theme === 'security') {
              this.darkLamps.push({ src: lamp, on: lamp.intensity });
              // Red emergency strip at ankle height under every dead lamp.
              this.emergency.push(this.addLight(at(0, 0.6, 0.9), 0x9e2a22, 7, 8, { decay: 1.5 }));
              put(strips, 0, 0.3, 0.06);
            }
          } else if (h % 5 === 2) {
            put(drops, 0.62, 1.05, 0.17);
            put(elbows, 0.62, 1.96, 0.17);
            put(flanges, 0.62, 0.05, 0.17);
          } else if (h % 7 === 4) put(boxes[h % 2], -0.42, 0.95, 0.08);
          if (this.theme === 'bio' && h % 3 !== 1) growth.push({ pos: face.clone(), tan: tan.clone(), out: out.clone(), seed: h });
        }
      }
    }

    const darkMetal = occluding(toon({ map: Pix.plain(0x1d2627, 0.5) }));
    const midMetal = occluding(toon({ map: Pix.plain(0x3a4443, 0.55) }));
    this.instancedM(new THREE.BoxGeometry(CELL, 0.16, 0.08), toon({ color: 0x0c1012 }), base);
    const pipeGeo = (r: number) => new THREE.CylinderGeometry(r, r, CELL, 6).rotateZ(Math.PI / 2);
    this.instancedM(pipeGeo(0.09), occluding(toon({ map: Pix.pipe('brass') })), pipeA, true);
    this.instancedM(pipeGeo(0.065), occluding(toon({ map: Pix.pipe('iron') })), pipeB, true);
    this.instancedM(new THREE.BoxGeometry(0.12, 0.42, 0.12), darkMetal, clamps);
    this.instancedM(new THREE.CylinderGeometry(0.075, 0.075, 1.82, 6), occluding(toon({ map: Pix.pipe('brass') })), drops, true);
    this.instancedM(new THREE.BoxGeometry(0.22, 0.22, 0.22), midMetal, elbows);
    this.instancedM(new THREE.BoxGeometry(0.26, 0.1, 0.26), darkMetal, flanges);
    this.instancedM(new THREE.BoxGeometry(0.34, 0.54, 0.06), darkMetal, plates);
    this.instancedM(new THREE.BoxGeometry(0.3, 0.06, 0.26), midMetal, caps);
    this.instancedM(new THREE.BoxGeometry(0.035, 0.4, 0.035), darkMetal, barsV);
    this.instancedM(new THREE.BoxGeometry(0.26, 0.035, 0.035), darkMetal, barsH);
    const bulbGeo = new THREE.BoxGeometry(0.17, 0.24, 0.15);
    const bulbMat = occluding(hdr(0xb87d3b, 2.2));
    const bulbFlickerMat = occluding(hdr(0xb87d3b, 2.2));
    this.instancedM(bulbGeo, bulbMat, bulbs);
    this.instancedM(bulbGeo, bulbFlickerMat, bulbsFlicker);
    const on = new THREE.Color(0xb87d3b).multiplyScalar(2.2);
    const off = new THREE.Color(0xb87d3b).multiplyScalar(0.4);
    // Fluorescent tubes: a long, thin cold bar under a dark housing.
    this.instancedM(new THREE.BoxGeometry(1.34, 0.1, 0.16), darkMetal, housings);
    const tubeGeo = new THREE.BoxGeometry(1.16, 0.06, 0.06);
    const tubeMat = occluding(hdr(0xb8d4ce, 1.6));
    const tubeFlickerMat = occluding(hdr(0xb8d4ce, 1.6));
    this.instancedM(tubeGeo, tubeMat, tubes);
    this.instancedM(tubeGeo, tubeFlickerMat, tubesFlicker);
    const tubeOn = new THREE.Color(0xb8d4ce).multiplyScalar(1.6);
    const tubeOff = new THREE.Color(0xb8d4ce).multiplyScalar(0.25);
    this.updaters.push((t) => {
      if (!this.powered) return;
      const dim = flickerDim(t, flickerSeed, this.stageIntensity);
      bulbFlickerMat.color.copy(dim ? off : on);
      tubeFlickerMat.color.copy(dim ? tubeOff : tubeOn);
    });
    this.lampMats.push({ mat: bulbMat, on: on.clone() }, { mat: bulbFlickerMat, on: on.clone() }, { mat: tubeMat, on: tubeOn.clone() }, { mat: tubeFlickerMat, on: tubeOn.clone() });
    if (strips.length) {
      const stripMat = occluding(hdr(0x9e2a22, 1.6));
      this.instancedM(new THREE.BoxGeometry(1.2, 0.06, 0.05), stripMat, strips);
      this.updaters.push((t) => stripMat.color.set(0x9e2a22).multiplyScalar(this.powered ? 0.25 : Math.floor(stepped(t, 2) * 2) % 2 ? 1.6 : 1.1));
    }
    buildWallGrowth(this, growth);
    for (const k of [0, 1] as const) {
      const side = occluding(toon({ map: Pix.plain(0x283333, 0.5) }));
      this.instancedM(new THREE.BoxGeometry(0.44, 0.54, 0.14), [side, side, side, side, occluding(toon({ map: Pix.wallBox(k) })), side], boxes[k]);
    }
    if (halos.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(halos, 3));
      const pts = new THREE.Points(
        geo,
        worldSizedPoints({ map: Pix.halo(PAL.amber2), size: 1.5, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
      );
      pts.frustumCulled = false;
      this.group.add(pts);
      if (this.theme === 'security') this.updaters.push(() => (pts.visible = this.powered));
    }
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
    const front = this.isFront(c, r);
    const isEast = ch === 'D';
    const door = new THREE.Group();
    door.position.copy(pos);
    door.rotation.y = Math.atan2(facing.x, facing.z);
    const lamp = info.lamp ?? (isEast ? PAL.red : ch === 'K' ? PAL.teal2 : PAL.amber2);
    let panel: THREE.Mesh;
    let H: number;

    if (front) {
      // Doors in a camera-side wall are cut down like the wall itself.
      H = FRONT_WALL_HEIGHT + 0.15;
      const frameMat = toon({ map: Pix.plain(0x1d2627, 0.5) });
      for (const side of [-1, 1]) {
        const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.3, H + 0.2, CELL), frameMat);
        jamb.position.set(side * (CELL / 2 - 0.15), (H + 0.2) / 2, 0);
        jamb.castShadow = jamb.receiveShadow = true;
        door.add(jamb);
      }
      // Dark top so a cut-down door does not read as a bright slab from above.
      const doorMat = toon({ map: Pix.door(lamp) });
      const doorTop = toon({ map: Pix.plain(0x1d2627, 0.5) });
      panel = new THREE.Mesh(new THREE.BoxGeometry(CELL * 0.8, H * 0.95, CELL * 0.9), [doorMat, doorMat, doorTop, doorTop, doorMat, doorMat]);
      panel.position.set(0, (H * 0.95) / 2, 0);
      const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.12, 0.26), hdr(lamp, 2.4));
      bulb.position.set(0, H + 0.3, 0);
      door.add(bulb);
      if (ch === 'Z' || ch === 'I') {
        // Hull floodlight on the trench side of each airlock.
        this.addLight(pos.clone().addScaledVector(facing, -CELL * 1.3).setY(2.2), 0x6e827e, 9, 10, { decay: 1.5, priority: 2 });
      }
    } else {
      // Heavy bulkhead: the whole wall cell becomes a frame around a chamfered opening.
      H = WALL_HEIGHT;
      const ow = 1.36;
      const oh = 2.0;
      const och = 0.34;
      const frameShape = new THREE.Shape();
      frameShape.moveTo(-CELL / 2, 0);
      frameShape.lineTo(CELL / 2, 0);
      frameShape.lineTo(CELL / 2, WALL_HEIGHT);
      frameShape.lineTo(-CELL / 2, WALL_HEIGHT);
      frameShape.lineTo(-CELL / 2, 0);
      const hole = new THREE.Path();
      openingPath(ow, oh, och, hole);
      frameShape.holes.push(hole);
      const frameGeo = new THREE.ExtrudeGeometry(frameShape, { depth: CELL, bevelEnabled: false });
      frameGeo.translate(0, 0, -CELL / 2);
      const wallTex = spanTexture(Pix.wall(0), CELL, WALL_HEIGHT);
      const frame = new THREE.Mesh(frameGeo, [occluding(toon({ map: wallTex })), occluding(toon({ map: Pix.plain(0x121a1c, 0.6) }))]);
      frame.castShadow = frame.receiveShadow = true;
      door.add(frame);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(CELL, 0.04, CELL), occluding(toon({ map: Pix.wallTop() })));
      cap.position.y = WALL_HEIGHT + 0.02;
      door.add(cap);

      // Raised rim around the opening, room side.
      const m = 0.2;
      const rimShape = new THREE.Shape();
      openingPath(ow + m * 2, oh + m, och + m * 0.6, rimShape);
      const rimHole = new THREE.Path();
      openingPath(ow, oh, och, rimHole);
      rimShape.holes.push(rimHole);
      const rimGeo = new THREE.ExtrudeGeometry(rimShape, { depth: 0.14, bevelEnabled: false });
      const rim = new THREE.Mesh(rimGeo, occluding(toon({ map: Pix.plain(0x48534f, 0.45) })));
      rim.position.z = CELL / 2;
      rim.castShadow = true;
      door.add(rim);
      for (const x of [-(ow / 2 + m / 2), ow / 2 + m / 2])
        for (const y of [0.4, 1.0, 1.5]) {
          const bolt = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.04), toon({ color: 0x566360 }));
          bolt.position.set(x, y, CELL / 2 + 0.16);
          door.add(bolt);
        }
      // Caged status lamp over the door.
      const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.12), occluding(hdr(lamp, 2.4)));
      bulb.position.set(0, oh + m + 0.12, CELL / 2 + 0.1);
      const hood = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.06, 0.22), toon({ color: 0x1d2627 }));
      hood.position.set(0, oh + m + 0.21, CELL / 2 + 0.1);
      door.add(bulb, hood);
      if (!isEast) {
        door.updateMatrixWorld(true);
        this.addLight(door.localToWorld(new THREE.Vector3(0, oh + 0.2, CELL / 2 + 0.8)), lamp === PAL.amber2 ? AMBER_LAMP : new THREE.Color(lamp), 6, 6, { decay: 1.6 });
      }

      const panelShape = new THREE.Shape();
      openingPath(ow - 0.02, oh - 0.01, och, panelShape);
      const panelGeo = new THREE.ExtrudeGeometry(panelShape, { depth: 0.26, bevelEnabled: false });
      panelGeo.translate(0, 0, -0.13);
      panel = new THREE.Mesh(panelGeo, [toon({ map: spanTexture(Pix.door(lamp), ow, oh) }), toon({ color: 0x1d2627 })]);
    }
    panel.castShadow = panel.receiveShadow = true;
    door.add(panel);

    const ref: DoorRef = { ch, info, pos, facing, local: [c, r], panel, panelBase: panel.position.clone(), open: 0, target: 0, powered: false };

    if (isEast) {
      // Rotating hazard beacon on top of the unpowered East bulkhead.
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.16, 6), toon({ color: 0x1d2627 }));
      base.position.set(0, H + 0.08, CELL * 0.25);
      door.add(base);
      const domeMat = hdr(PAL.red, 2);
      const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 0.22, 6), domeMat);
      dome.position.set(0, H + 0.26, CELL * 0.25);
      door.add(dome);
      const beam = new THREE.Mesh(new THREE.ConeGeometry(0.9, 3.2, 8, 1, true), ditherShaftMaterial(0x9e2a22, 0.55));
      beam.geometry.translate(0, -1.6, 0);
      beam.geometry.rotateZ(Math.PI / 2);
      const spinner = new THREE.Group();
      spinner.position.copy(dome.position);
      spinner.add(beam);
      door.add(spinner);
      door.updateMatrixWorld(true);
      const src = this.addLight(door.localToWorld(new THREE.Vector3(0, H + 0.3, CELL * 0.9)), 0xb0302a, 10, 12, { decay: 1.6, priority: 3 });
      const red = new THREE.Color(PAL.red).multiplyScalar(2);
      const red0 = new THREE.Color(PAL.red0).multiplyScalar(1.4);
      this.updaters.push((t) => {
        if (ref.powered) {
          // Powered: beacon stops, lamp goes steady green.
          spinner.visible = false;
          domeMat.color.set(PAL.green).multiplyScalar(2);
          src.color.set(0x4e9a62);
          src.intensity = 4;
          return;
        }
        const st = stepped(t, 12);
        spinner.rotation.y = st * 3.2;
        const lit = Math.floor(st * 4) % 2 === 0;
        src.intensity = lit ? 16 : 5;
        domeMat.color.copy(lit ? red : red0);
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
      d.open = d.open < d.target ? Math.min(d.target, d.open + 1 / 6) : Math.max(d.target, d.open - 1 / 6);
      d.panel.position.x = d.panelBase.x + d.open * CELL * 0.78;
    }
    for (const d of this.doors) if (d.open >= 1) d.panel.position.x = d.panelBase.x + CELL * 0.78;
  }

  /** Props and spawns standing on a floor cell (also used by the trench builder). */
  marker(c: number, r: number, ch: string): void {
    const p = this.cellCenter(c, r);
    if (CONSOLE_CHARS.has(ch)) return this.buildConsole(p, ch);
    switch (ch) {
      case 'P':
      case '1':
      case '2':
      case '3':
      case '4':
      case '5':
      case '6':
      case '7':
        this.spawns[ch] = p;
        break;
      case '8':
        this.droneSpawns.push({ pos: p, light: this.addLight(p.clone().setY(1.4), 0x9e2a22, 5, 7, { decay: 1.6, priority: 3 }) });
        break;
      case 't':
        buildSpecimenTank(this, p);
        break;
      case '*':
        this.pods.push(buildPod(this, p));
        break;
      case 'm':
        buildMedBed(this, c, r, p);
        break;
      case 'u':
        this.pickups.set('suit', buildSuitRack(this, c, r, p));
        break;
      case 'j':
        this.pickups.set('tether', buildTetherRig(this, c, r, p));
        break;
      case 'z':
        buildSonar(this, p);
        break;
      case 'L':
        this.buildLamp(p);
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
      // ---- prologue (Docking Bay 04) ----
      case '?':
        this.pickups.set('scanner', buildScannerLocker(this, c, r, p));
        break;
      case ';':
        buildDepthGauge(this, c, r, p);
        break;
      case '<':
        buildBreaker(this, c, r, p);
        break;
      case '(':
        buildGuardDesk(this, c, r, p);
        break;
      case 'l':
        this.spawns['l'] = p.clone();
        buildLadder(this, c, r, p);
        break;
    }
  }

  /** Overhead cage lamp: no fixture in a ceiling-less diorama, just a dim tungsten pool that browns out under stress. */
  private buildLamp(p: THREE.Vector3): void {
    this.addLight(new THREE.Vector3(p.x, 5.2, p.z), 0xc8914f, 46, 17, { decay: 1.5, flicker: 1 + ((p.x * 13.7 + p.z * 3.1) % 17) });
  }

  /**
   * Console bank: desk with a slanted button deck, a CRT monitor (live 64×32
   * readout), a gauge cluster and an aux scope. The screen spills light.
   */
  private buildConsole(p: THREE.Vector3, ch: string): void {
    const style = this.def.consoles?.[ch] ?? DEFAULT_STYLE[ch];
    const g = new THREE.Group();
    g.position.copy(p);
    const shellCol: Partial<Record<ConsoleStyle, number>> = { core: 0x4a2e1c, bio: 0x2a3a30, med: 0x4a5258, cctv: 0x232c30, sonar: 0x232c30, pump: 0x3a3428 };
    const shell = toon({ map: Pix.plain(shellCol[style] ?? 0x1d2627, 0.5) });
    const dark = toon({ map: Pix.plain(0x121a1c, 0.6) });
    const desk = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.8, 0.9), shell);
    desk.position.set(0, 0.4, 0.05);
    desk.castShadow = desk.receiveShadow = true;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.08, 0.74), [shell, shell, toon({ map: Pix.consolePanel(ch.charCodeAt(0)) }), shell, shell, shell]);
    deck.position.set(0, 0.86, 0.12);
    deck.rotation.x = 0.32;
    deck.receiveShadow = true;
    const monitor = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.84, 0.56), dark);
    monitor.position.set(0, 1.38, -0.26);
    monitor.castShadow = true;
    const hood = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.08, 0.2), shell);
    hood.position.set(0, 1.82, 0.0);
    const pc = new PixelCanvas(64, 32);
    const tex = pc.texture();
    const screenMat = glow(0xffffff, { map: tex });
    screenMat.color.setScalar(1.5);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.62), screenMat);
    screen.position.set(0, 1.4, 0.025);
    const gauges = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.62, 0.44), [shell, shell, shell, shell, toon({ map: Pix.gauges() }), shell]);
    gauges.position.set(0.8, 1.15, -0.22);
    gauges.castShadow = true;
    const scope = new PixelCanvas(24, 16);
    scope.fill(PAL.crt0).box(0, 0, 24, 16, PAL.metal1);
    for (let x = 1; x < 23; x++) scope.px(x, 8 + Math.round(Math.sin(x * 0.7) * 4), PAL.crt3);
    const aux = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.44), [shell, shell, shell, shell, glow(0xffffff, { map: scope.texture() }), shell]);
    aux.position.set(-0.8, 1.09, -0.22);
    g.add(desk, deck, monitor, hood, screen, gauges, aux);
    this.group.add(g);
    this.collision.addBox(p.x, p.z - 0.1, 2.1, 1.2);
    const light = this.addLight(new THREE.Vector3(p.x, 1.5, p.z + 1.7), 0x4e9a62, 4, 6, { decay: 1.5, priority: 1 });
    const ref: ConsoleRef = { ch, style, pos: p.clone(), mode: style === 'status' || style === 'bio' || style === 'med' || style === 'log' || style === 'sonar' ? 'idle' : 'alert', p: pc, tex, next: 0, light };
    this.consoles.set(ch, ref);
    this.updaters.push((t) => this.drawConsole(ref, t));
  }


  /** Direction from this cell toward the nearest adjacent wall (for wall-mounted props). */
  wallSide(c: number, r: number): THREE.Vector3 {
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
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.95, 0.8), toon({ color: 0x283333 }));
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
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.62, 0.3, 8), toon({ color: 0x566360 }));
    cap.position.y = 2.15;
    g.add(cap);
    const valve = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.12, 0.3), toon({ color: 0x9e2a22 }));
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
    const seat = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.18, 0.7), toon({ map: Pix.plain(0x4e2a1e, 0.55) }));
    seat.position.y = 0.5;
    seat.castShadow = seat.receiveShadow = true;
    g.add(seat);
    for (const x of [-0.8, 0.8]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.45, 0.55), toon({ color: 0x1d2627 }));
      leg.position.set(x, 0.22, 0);
      g.add(leg);
    }
    this.group.add(g);
    this.collision.addBox(g.position.x, g.position.z, side.x !== 0 ? 0.8 : 1.95, side.x !== 0 ? 1.95 : 0.8);
  }

  private buildPlanter(p: THREE.Vector3): void {
    const g = new THREE.Group();
    g.position.copy(p);
    const pot = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.6, 1.5), toon({ map: Pix.plain(0x3a4443, 0.45) }));
    pot.position.y = 0.3;
    pot.castShadow = pot.receiveShadow = true;
    g.add(pot);
    const soil = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.05, 1.3), toon({ color: 0x1e1712 }));
    soil.position.y = 0.6;
    g.add(soil);
    const stemMat = toon({ color: 0x2a4844 });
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
    const mat = toon({ map: Pix.plain(0x283333, 0.5) });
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
    const cable = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.8, 0.06), toon({ color: 0x0c1012 }));
    cable.position.set(p.x + 0.4, 2.6, p.z - 0.3);
    cable.rotation.z = 0.15;
    this.group.add(cable);
    this.sparkSources.push(new THREE.Vector3(p.x + 0.2, 1.25, p.z - 0.3));
    this.collision.addBox(p.x, p.z, 1.4, 1.2);
  }

  /** 64×32 screen redrawn at 8 FPS. Each console type has its own readout. */
  private drawConsole(s: ConsoleRef, t: number): void {
    if (t < s.next) return;
    s.next = t + 0.125;
    const p = s.p;
    // Unpowered wing: a dead screen with a single blinking cursor.
    if (!this.powered) {
      p.fill(PAL.crt0);
      if (Math.floor(t * 1.5) % 2 === 0) p.rect(3, 26, 3, 2, PAL.crt1);
      s.light.intensity = 0.4;
      s.tex.needsUpdate = true;
      return;
    }
    s.light.intensity = 4;
    const fg = s.mode === 'alert' ? PAL.red : s.mode === 'ok' ? PAL.green : PAL.crt3;
    const head = s.mode === 'alert' ? PAL.red0 : s.mode === 'ok' ? PAL.green0 : PAL.crt1;
    s.light.color.set(s.mode === 'alert' ? 0xb0302a : s.mode === 'ok' ? 0x4e9a62 : 0x4e9a62);
    const blinkOn = Math.floor(t * 2) % 2 === 0;
    const step = Math.floor(t * 8);
    p.fill(PAL.crt0).rect(0, 0, 64, 6, head).rect(2, 2, 26, 2, fg);
    switch (s.style) {
      case 'relay':
        for (let y = 0; y < 3; y++)
          for (let x = 0; x < 5; x++) {
            const lit = s.mode === 'ok' || (x + y + Math.floor(t * 4)) % 5 === 0;
            p.rect(4 + x * 12, 9 + y * 7, 8, 5, lit ? fg : PAL.crt1);
          }
        break;
      case 'core': {
        const level = s.mode === 'ok' ? 26 : 4 + (blinkOn ? 2 : 0);
        p.box(4, 9, 12, 20, PAL.steel2).rect(5, 28 - level * 0.7, 10, level * 0.7, fg);
        for (let i = 0; i < 4; i++) p.rect(22, 10 + i * 5, 36 - i * 6, 2, i === 0 && !blinkOn ? PAL.ink : fg);
        break;
      }
      case 'bio':
        // rotating double helix + specimen silhouette
        for (let y = 8; y < 30; y++) {
          const a = y * 0.5 + step * 0.4;
          p.px(14 + Math.round(Math.sin(a) * 7), y, fg).px(14 + Math.round(Math.sin(a + Math.PI) * 7), y, PAL.crt2);
          if (y % 3 === 0) p.rect(14 + Math.round(Math.min(Math.sin(a), Math.sin(a + Math.PI)) * 7), y, Math.abs(Math.round(Math.sin(a) * 14)), 1, PAL.crt1);
        }
        p.rect(34, 12, 22, 12, PAL.crt1).rect(38, 15, 12, 5, PAL.ink).rect(48, 14, 4, 2, blinkOn ? PAL.violet : PAL.ink);
        break;
      case 'med':
        for (let x = 0; x < 60; x++) {
          const k = (x + step * 2) % 30;
          const y = k === 10 ? 10 : k === 11 ? 26 : k === 12 ? 14 : 19;
          p.px(2 + x, y, fg);
        }
        p.rect(44, 8, 18, 6, PAL.crt1).rect(46, 10, blinkOn ? 12 : 9, 2, fg);
        break;
      case 'pump':
        for (let i = 0; i < 5; i++) {
          const h = this.flood >= 2 ? 2 : this.flood === 1 ? 8 + ((i * 3) % 4) : 16 + ((i * 5) % 5);
          p.box(4 + i * 12, 9, 9, 20, PAL.crt1).rect(5 + i * 12, 28 - h, 7, h, this.flood >= 2 ? PAL.green : fg);
        }
        break;
      case 'cctv':
        for (let i = 0; i < 4; i++) {
          const x = 2 + (i % 2) * 31;
          const y = 8 + Math.floor(i / 2) * 12;
          p.box(x, y, 29, 11, PAL.crt1);
          for (let k = 0; k < 6; k++) p.px(x + 2 + ((k * 7 + step * (i + 1)) % 25), y + 2 + ((k * 5 + step) % 7), PAL.crt2);
          if (i === (step >> 3) % 4) p.rect(x + 1, y + 1, 4, 2, PAL.red);
        }
        break;
      case 'sonar':
        for (let i = 0; i < 40; i++) p.px(32 + Math.cos(i * 0.157) * 12, 18 + Math.sin(i * 0.157) * 9, PAL.crt1);
        for (let k = 0; k < 12; k++) p.px(32 + Math.cos(step * 0.3) * k, 18 + Math.sin(step * 0.3) * k * 0.75, fg);
        break;
      default:
        [20, 26, 22, 18, 24].forEach((w, i) => {
          const blink = i === 1 && blinkOn && s.mode === 'alert';
          p.rect(2, 9 + i * 4, 8, 2, PAL.crt2).rect(12, 9 + i * 4, w - 10, 2, blink ? PAL.ink : i === 1 && s.mode !== 'ok' ? PAL.red : fg);
        });
        if (s.style === 'log') for (let i = 0; i < 5; i++) p.rect(40, 9 + i * 4, 6 + ((i * 7 + (step >> 2)) % 16), 2, PAL.crt2);
        else for (let x = 0; x < 22; x++) p.px(40 + x, 18 + Math.round(Math.sin(x * 0.6 + step) * 5), fg);
    }
    if (blinkOn) p.rect(2, 28, 3, 2, fg);
    s.tex.needsUpdate = true;
  }

  private buildHoloTable(p: THREE.Vector3): void {
    this.tablePos.copy(p);
    const g = new THREE.Group();
    g.position.copy(p);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.65, 0.85, 10), toon({ map: Pix.plain(0x283333, 0.5) }));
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
    this.group.add(g);
    const emblem = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), toon({ map: Pix.emblem(), transparent: true, alphaTest: 0.5, depthWrite: false }));
    emblem.receiveShadow = true;
    emblem.rotation.x = -Math.PI / 2;
    emblem.position.set(p.x, 0.012, p.z);
    this.group.add(emblem);
    this.collision.addCircle(p.x, p.z, 1.6);
    this.addLight(new THREE.Vector3(p.x, 1.8, p.z), 0x6e827e, 8, 8, { decay: 1.6, priority: 1 });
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
    const grill = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.78, 0.08, 8), toon({ color: 0x121a1c }));
    grill.position.set(p.x, 0.03, p.z);
    grill.receiveShadow = true;
    this.group.add(grill);
    const slotMat = glow(PAL.amber0);
    for (let i = -2; i <= 2; i++) {
      const slot = new THREE.Mesh(new THREE.BoxGeometry(1.0 - Math.abs(i) * 0.18, 0.02, 0.08), slotMat);
      slot.position.set(p.x, 0.08, p.z + i * 0.2);
      this.group.add(slot);
    }
    const seed = p.x;
    this.updaters.push((t) => slotMat.color.set(Math.floor(stepped(t, 4) * 3 + seed) % 3 === 0 ? PAL.amber1 : PAL.amber0));
  }

  // ---- Milestone 2 props ----------------------------------------------------

  private buildWelderRack(c: number, r: number, p: THREE.Vector3): void {
    const side = this.wallSide(c, r);
    const g = new THREE.Group();
    g.position.copy(p).addScaledVector(side, 0.5);
    g.rotation.y = Math.atan2(-side.x, -side.z);
    const board = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, 0.12), toon({ map: Pix.plain(0x283333, 0.5) }));
    board.position.y = 1.1;
    g.add(board);
    for (const x of [-0.5, 0.5]) {
      const hook = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.3), toon({ color: 0x566360 }));
      hook.position.set(x, 1.3, 0.15);
      g.add(hook);
    }
    // The welder itself: amber body, steel nozzle, teal power cell.
    const tool = new THREE.Group();
    tool.position.set(0, 1.15, 0.3);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.3, 0.26), toon({ color: 0x7d5530 }));
    const nozzle = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.1, 0.1), toon({ color: 0x8e9c98 }));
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
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 1.6, 8), toon({ color: 0x8e9c98 }));
    tank.position.y = 0.8;
    tank.castShadow = true;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.47, 0.47, 0.18, 8), glow(PAL.teal2));
    band.position.y = 1.1;
    const mask = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.24, 0.16), toon({ color: 0x0c1012 }));
    mask.position.set(0.45, 0.9, 0);
    g.add(tank, band, mask);
    this.group.add(g);
    this.collision.addCircle(p.x, p.z, 0.55);
    this.updaters.push((t) => band.material.color.set(Math.floor(stepped(t, 2) * 2) % 2 ? PAL.teal2 : PAL.teal3));
  }

  private buildPylon(p: THREE.Vector3): void {
    const g = new THREE.Group();
    g.position.copy(p);
    const tower = new THREE.Mesh(new THREE.BoxGeometry(0.5, 2.2, 0.5), toon({ map: Pix.plain(0x283333, 0.5) }));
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
    const base = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.3, 0.6, 10), toon({ map: Pix.plain(0x1d2627, 0.5) }));
    base.position.y = 0.3;
    base.castShadow = base.receiveShadow = true;
    const coreMat = glow(PAL.rust0);
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 3.2, 8), coreMat);
    column.position.y = 2.1;
    // Small cap so the glowing column stays visible from the high camera angle.
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 1.0, 0.35, 8), toon({ map: Pix.plain(0x283333, 0.5) }));
    cap.position.y = 3.85;
    cap.castShadow = true;
    g.add(base, column, cap);
    const rings: THREE.Mesh[] = [];
    const ringMat = toon({ color: 0x7f4a30 });
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 0.1, 8, 1, true), ringMat);
      ring.material.side = THREE.DoubleSide;
      ring.position.y = 1.2 + i * 0.9;
      g.add(ring);
      rings.push(ring);
    }
    const light = this.addLight(new THREE.Vector3(p.x, 2.2, p.z), 0xff8a30, 0, 20, { decay: 1.4, priority: 5 });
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
    const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.5, 8, 1, true), toon({ color: 0x283333 }));
    housing.material.side = THREE.DoubleSide;
    housing.position.y = 0.3;
    const hub = new THREE.Group();
    hub.position.y = 0.35;
    for (let i = 0; i < 4; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.05, 0.22), toon({ color: 0x566360 }));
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
    const rust = toon({ map: Pix.plain(0x6e3b26, 0.45) });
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
    const patch = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.08), toon({ map: Pix.plain(0x7f4a30, 0.5) }));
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
    const patch = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.34, 0.08), toon({ map: Pix.plain(0x7f4a30, 0.5) }));
    patch.position.set((cutA + cutB) / 2, 1.03, z + 0.04);
    patch.visible = false;
    this.group.add(patch);
    const points: THREE.Vector3[] = [];
    for (let x = x0; x <= x1; x += 1) points.push(new THREE.Vector3(x, 0, z));
    this.conduit = { group, material, sparkMaterial, patch, points, cutPos: new THREE.Vector3((cutA + cutB) / 2, 1.03, z), reveal: 0 };
  }
}
