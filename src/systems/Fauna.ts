import * as THREE from 'three';
import { hashString, mulberry32 } from '../core/rng';
import { THERMO_TUNE as H, THERMOPOD, VITREL, VITREL_TUNE as T } from '../data/fauna';
import { CELL, type ChunkId } from '../data/maps';
import { hdr, stepped, toon } from '../graphics/materials';
import { PAL } from '../graphics/PixelTextureGenerator';
import type { Level } from '../world/Level';
import { BurstParticles } from '../world/Particles';
import type { Station } from '../world/Station';
import { hears, type Listener, type NoiseKind, perceives, type Stimuli } from './Senses';

export interface Vitrel {
  /** Stable per run: `vitrel:<school>:<n>`; `fauna_dead:<id>` once killed. */
  id: string;
  pos: THREE.Vector3;
  heading: THREE.Vector3;
  alive: boolean;
  /** Hub stage it wakes at (pressure scaling); until then it doesn't exist (`alive` false, hidden). */
  wake: number;
  asleep: boolean;
  phase: number;
  mesh: THREE.Group;
  /** The three lobes and lens: spins as it swims (speed shows its mood). */
  rotor: THREE.Group;
  nipCd: number;
}

export type PodMode = 'idle' | 'seek' | 'flee' | 'flipped';

export interface Thermopod {
  /** Stable per run: `thermopod:<nest>:<n>`; `fauna_dead:<id>` once killed. */
  id: string;
  nest: Nest;
  pos: THREE.Vector3;
  heading: THREE.Vector3;
  alive: boolean;
  /** Hub stage it wakes at (pressure scaling); until then it doesn't exist (`alive` false, hidden). */
  wake: number;
  asleep: boolean;
  mode: PodMode;
  /** Seconds of steady beam so far (flips at flipTime). */
  lit: number;
  /** Seconds left on its back. */
  flipT: number;
  /** Seconds left investigating a vibration. */
  seekT: number;
  goal: THREE.Vector3 | null;
  biteCd: number;
  phase: number;
  mesh: THREE.Group;
  /** The plated body (rotated belly-up when flipped). */
  body: THREE.Group;
  legs: THREE.Mesh[];
  thermal: { pos: THREE.Vector3; temp: () => number };
}

/** A thermopod cluster on a warm vent. */
export interface Nest {
  id: string;
  level: Level;
  anchor: THREE.Vector3;
  pods: Thermopod[];
  ember: THREE.MeshBasicMaterial;
  /** Seconds left glowing bright after basking in a welder discharge. */
  bask: number;
  scanPos: THREE.Vector3;
}

export type SchoolMode = 'drift' | 'drawn' | 'lured' | 'scatter';

export interface School {
  id: string;
  level: Level;
  home: THREE.Vector3;
  center: THREE.Vector3;
  heading: THREE.Vector3;
  members: Vitrel[];
  mode: SchoolMode;
  /** Where it's heading when not chasing the diver (a sound, a pinger, away from a burst). */
  goal: THREE.Vector3 | null;
  /** Homing on the diver's lamp (true) or on a point (false). */
  chase: boolean;
  /** Seconds left before it loses interest and drifts home. */
  interest: number;
  gut: THREE.MeshBasicMaterial;
  /** Ground point the research scanner reads (follows the school). */
  scanPos: THREE.Vector3;
}

/**
 * Trench fauna (docs/M6-BASELINE-THREATS.md §3.2): vitrels (step 3) and
 * thermopods (step 4). Thermopods nest on warm vents, flee the beam, flip
 * under a held one, bask in the welder upright and bite only in the dark.
 *
 *
 * Vitrels school in the exterior trench and the dock's water. They see only
 * light (the lamp, in any direction) and hear footsteps, dashes and splashing
 * through the shared sense bus, so lamp off and standing still loses them,
 * and a pinger pulls them away. Close in, members dart at the diver and nip.
 * Weak to heat: a welder discharge kills every vitrel in its burst.
 *
 * Seeded per run (homes, school sizes); deaths are run flags, so a reload
 * rebuilds the station exactly. Glow is emissive only, never a light.
 */
export class Fauna implements Listener {
  readonly schools: School[] = [];
  readonly nests: Nest[] = [];
  readonly ash: BurstParticles;
  private seeded: number | null = null;
  /** Schools held circling a point (evidence tells, M6 step 10), by school id. */
  private orbits = new Map<string, THREE.Vector3>();
  /** The stage the last wake pass ran at; and whether some woke-due members are still waiting for you to leave their wing. */
  private wokeAt = 0;
  private pending = false;
  private debugAt: { kind: 'vitrel' | 'thermopod'; chunk: ChunkId; c: number; r: number }[] = [];
  // Vitrel (triskel): three hooked glass lobes round a hollow, toothed lens.
  private readonly lobeGeo = new THREE.BoxGeometry(0.34, 0.03, 0.13);
  private readonly lensGeo = new THREE.TorusGeometry(0.1, 0.028, 4, 10).rotateX(Math.PI / 2);
  private readonly toothGeo = new THREE.BoxGeometry(0.03, 0.03, 0.03);
  private readonly bodyMat = new THREE.MeshBasicMaterial({ color: 0xb8ece4, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
  private readonly toothMat = hdr(0xeef7f5, 1.6);
  // Thermopod (hex kiln): plated hex dome on stilts, ember pores, pale lattice belly.
  private readonly domeGeo = new THREE.CylinderGeometry(0.3, 0.36, 0.16, 6);
  private readonly plateGeo = new THREE.CylinderGeometry(0.17, 0.2, 0.07, 6);
  private readonly capGeo = new THREE.CylinderGeometry(0.07, 0.08, 0.03, 6);
  private readonly poreGeo = new THREE.BoxGeometry(0.06, 0.03, 0.06);
  private readonly legGeo = new THREE.BoxGeometry(0.22, 0.025, 0.025).translate(0.11, 0, 0);
  private readonly bellyGeo = new THREE.CylinderGeometry(0.33, 0.33, 0.02, 6);
  private readonly ribGeo = new THREE.BoxGeometry(0.6, 0.012, 0.02);
  private readonly shellMat = toon({ color: 0x2a211c });
  private readonly plateMat = toon({ color: 0x4a3a2f });
  private readonly legMat = toon({ color: 0x5a4438 });
  private readonly bellyMat = hdr(0xe9ddd0, 1.1);
  private readonly ribMat = hdr(0x9fd0ff, 1.4);
  private readonly softMat = hdr(0xc84a3a, 1.8);
  /** A member bit the diver. */
  onNip?: (from: THREE.Vector3) => void;
  /** A member died (set its flag). */
  onKill?: (v: Vitrel) => void;
  /** A school first noticed the diver's lamp. */
  onDrawn?: (s: School) => void;
  /** A thermopod bit the diver (only ever unlit). */
  onBite?: (from: THREE.Vector3) => void;
  /** A thermopod flipped onto its back under the beam. */
  onFlip?: (p: Thermopod) => void;
  /** A thermopod starts skittering out of the beam (distance to the diver, for volume). */
  onScatter?: (p: Thermopod, dist: number) => void;
  /** A thermopod died (set its flag). */
  onPodKill?: (p: Thermopod) => void;
  /** Upright thermopods soaked up a welder discharge. */
  onBask?: () => void;

  constructor(
    private scene: THREE.Scene,
    private station: Station,
    /** The run seed (read every frame: a loaded save can change it). */
    private seed: () => number,
    /** Whether a member is already dead this run. */
    private dead: (id: string) => boolean,
    /** The hub stage (`GameState.stage`): sets who is awake. */
    private stage: () => number,
  ) {
    this.ash = new BurstParticles(160, new THREE.Color(0xbfe8e0), 0.12, 0.9, 0.6);
    scene.add(this.ash.points);
  }

  // ---------------------------------------------------------------------------
  // Spawning
  // ---------------------------------------------------------------------------

  /** Can a vitrel swim at this world point? Trench: any open seabed. Dock: the water (only the moon pool once drained). */
  private swimmable(l: Level, x: number, z: number): boolean {
    const c = Math.round(x / CELL) - l.offC;
    const r = Math.round(z / CELL) - l.offR;
    const ch = l.cell(c, r);
    if (l.theme === 'dock') return ch === '%' || ((ch === ':' || ch === '&') && l.flood < 2);
    return ch !== ' ' && !l.isSolid(c, r);
  }

  private spawnAll(seed: number): void {
    for (const s of this.schools) for (const m of s.members) this.scene.remove(m.mesh);
    for (const n of this.nests) for (const p of n.pods) this.scene.remove(p.mesh);
    this.schools.length = 0;
    this.nests.length = 0;
    this.seeded = seed;
    const rng = mulberry32(hashString(`${seed}:fauna`));
    for (const [chunk, wakes] of Object.entries(VITREL.habitat) as [ChunkId, number[]][]) {
      const n = wakes.length;
      const l = this.station.level(chunk);
      const spots: THREE.Vector3[] = [];
      for (let r = 0; r < l.rows; r++)
        for (let c = 0; c < l.cols; c++) {
          const ch = l.cell(c, r);
          const ok = l.theme === 'dock' ? ch === ':' : ch === ',';
          if (!ok) continue;
          const p = l.cellCenter(c, r);
          if (l.o2Stations.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < T.clearOfO2)) continue;
          spots.push(p);
        }
      const homes: THREE.Vector3[] = [];
      for (let tries = 0; homes.length < n && tries < 200; tries++) {
        const p = spots[Math.floor(rng() * spots.length)];
        if (p && homes.every((h) => h.distanceTo(p) > 10)) homes.push(p);
      }
      homes.forEach((home, i) => {
        const count = VITREL.group[0] + Math.floor(rng() * (VITREL.group[1] - VITREL.group[0] + 1));
        this.addSchool(`${chunk}${i}`, l, home, count, wakes[i], rng);
      });
    }
    this.spawnNests(rng);
    for (const d of this.debugAt) this.place(d.kind, d.chunk, d.c, d.r);
    // A fresh seed (new run or a load): everything due is already there, wherever you stand.
    this.wakeDue(null, true);
  }

  private addSchool(id: string, l: Level, home: THREE.Vector3, count: number, wake: number, rng: () => number): void {
    const gut = hdr(PAL.teal3, 2.4);
    const s: School = {
      id,
      level: l,
      home: home.clone(),
      center: home.clone(),
      heading: new THREE.Vector3(1, 0, 0),
      members: [],
      mode: 'drift',
      goal: null,
      chase: false,
      interest: 0,
      gut,
      scanPos: home.clone().setY(0),
    };
    for (let n = 0; n < count; n++) {
      const g = new THREE.Group();
      const rotor = new THREE.Group();
      for (let k = 0; k < 3; k++) {
        // A lobe sweeps out from the lens and hooks back (the pinwheel).
        const arm = new THREE.Group();
        arm.rotation.y = (k * Math.PI * 2) / 3;
        const lobe = new THREE.Mesh(this.lobeGeo, this.bodyMat);
        lobe.position.set(0.25, 0, 0.04);
        lobe.rotation.y = -0.55;
        arm.add(lobe);
        rotor.add(arm);
      }
      const lens = new THREE.Mesh(this.lensGeo, gut);
      rotor.add(lens);
      for (let k = 0; k < 6; k++) {
        const tooth = new THREE.Mesh(this.toothGeo, this.toothMat);
        const a = (k * Math.PI) / 3;
        tooth.position.set(Math.cos(a) * 0.07, 0, Math.sin(a) * 0.07);
        rotor.add(tooth);
      }
      g.add(rotor);
      g.visible = false;
      this.scene.add(g);
      const a = rng() * Math.PI * 2;
      s.members.push({
        id: `vitrel:${id}:${n}`,
        pos: home.clone().add(new THREE.Vector3(Math.cos(a) * 0.6, 0.8, Math.sin(a) * 0.6)),
        heading: new THREE.Vector3(Math.cos(a), 0, Math.sin(a)),
        alive: false,
        wake: memberWake(wake, n, VITREL.group[0]),
        asleep: true,
        phase: rng() * Math.PI * 2,
        mesh: g,
        rotor,
        nipCd: 0,
      });
    }
    this.schools.push(s);
  }

  /** Debug: move the first school or nest in `chunk` (or any) to a cell. Applies once the run has spawned. */
  debugPlace(kind: 'vitrel' | 'thermopod', chunk: ChunkId, c: number, r: number): void {
    this.debugAt.push({ kind, chunk, c, r });
    if (this.seeded !== null) this.place(kind, chunk, c, r);
  }

  private place(kind: 'vitrel' | 'thermopod', chunk: ChunkId, c: number, r: number): void {
    if (kind === 'thermopod') {
      const n = this.nests.find((x) => x.level.id === chunk) ?? this.nests[0];
      if (!n) return;
      const l = this.station.level(chunk);
      n.level = l;
      n.anchor.copy(l.cellCenter(c, r));
      n.pods.forEach((p, i) => {
        const a = (i / n.pods.length) * Math.PI * 2;
        p.pos.set(n.anchor.x + Math.cos(a) * 0.8, 0, n.anchor.z + Math.sin(a) * 0.8);
      });
      return;
    }
    const s = this.schools.find((x) => x.level.id === chunk) ?? this.schools[0];
    if (!s) return;
    const l = this.station.level(chunk);
    const p = l.cellCenter(c, r);
    s.level = l;
    s.home.copy(p);
    s.center.copy(p);
    for (const m of s.members) m.pos.set(p.x + (Math.random() - 0.5), 0.8, p.z + (Math.random() - 0.5));
  }

  /**
   * Pressure scaling (M6 §3.8): wake every member whose stage has come. Never
   * in the wing you're standing in (`here`): those wait until you leave, so
   * nothing appears in front of you. `force` (a new run or a load) wakes the
   * due ones anywhere and puts back to sleep any whose stage hasn't come.
   */
  private wakeDue(here: ChunkId | null, force: boolean): void {
    const stage = this.stage();
    this.wokeAt = stage;
    const wake = (m: Vitrel | Thermopod, l: Level, near: THREE.Vector3, y: number): boolean => {
      if (m.wake > stage) {
        if (force && !m.asleep) {
          m.asleep = true;
          m.alive = false;
          m.mesh.visible = false;
        }
        return false;
      }
      if (!m.asleep) return false;
      if (!force && l.id === here) {
        this.pending = true;
        return false;
      }
      m.asleep = false;
      if (this.dead(m.id)) return false;
      m.alive = true;
      m.mesh.visible = true;
      if (!force) {
        const a = Math.random() * Math.PI * 2;
        m.pos.set(near.x + Math.cos(a) * 0.8, y, near.z + Math.sin(a) * 0.8);
      }
      return true;
    };
    this.pending = false;
    for (const s of this.schools) {
      const before = this.alive(s);
      for (const m of s.members) wake(m, s.level, before ? s.center : s.home, 0.8);
    }
    for (const n of this.nests) for (const p of n.pods) wake(p, n.level, n.anchor, 0);
  }

  /** Rebuild deaths from run flags (after a load). `restore` (a load) also resyncs who is awake to the saved stage. */
  applyDead(restore = false): void {
    if (restore && this.seeded !== null) this.wakeDue(null, true);
    for (const s of this.schools)
      for (const m of s.members)
        if (m.alive && this.dead(m.id)) {
          m.alive = false;
          m.mesh.visible = false;
        }
    for (const n of this.nests)
      for (const p of n.pods)
        if (p.alive && this.dead(p.id)) {
          p.alive = false;
          p.mesh.visible = false;
        }
  }

  /** Thermopod nests: seeded on warm vents (East Wing steam vents, trench smokers). */
  private spawnNests(rng: () => number): void {
    for (const [chunk, wakes] of Object.entries(THERMOPOD.habitat) as [ChunkId, number[]][]) {
      const n = wakes.length;
      const l = this.station.level(chunk);
      const warm = l.vents.filter((v) => (chunk === 'trench' ? v.kind === 'smoker' : v.kind !== 'smoker')).map((v) => v.pos);
      const picks: THREE.Vector3[] = [];
      for (let tries = 0; picks.length < n && tries < 100 && warm.length; tries++) {
        const p = warm[Math.floor(rng() * warm.length)];
        if (picks.every((q) => q.distanceTo(p) > 8)) picks.push(p);
      }
      picks.forEach((anchor, i) => {
        const count = THERMOPOD.group[0] + Math.floor(rng() * (THERMOPOD.group[1] - THERMOPOD.group[0] + 1));
        this.addNest(`${chunk}${i}`, l, anchor, count, wakes[i], rng);
      });
    }
  }

  private addNest(id: string, l: Level, anchor: THREE.Vector3, count: number, wake: number, rng: () => number): void {
    const nest: Nest = { id, level: l, anchor: anchor.clone().setY(0), pods: [], ember: hdr(0xff8a3d, 1.8), bask: 0, scanPos: anchor.clone().setY(0) };
    for (let n = 0; n < count; n++) {
      const g = new THREE.Group();
      const body = new THREE.Group();
      const dome = new THREE.Mesh(this.domeGeo, this.shellMat);
      dome.position.y = 0.16;
      dome.castShadow = true;
      const plate = new THREE.Mesh(this.plateGeo, this.plateMat);
      plate.position.y = 0.27;
      const cap = new THREE.Mesh(this.capGeo, nest.ember);
      cap.position.y = 0.31;
      body.add(dome, plate, cap);
      for (let k = 0; k < 6; k++) {
        const pore = new THREE.Mesh(this.poreGeo, nest.ember);
        const a = (k * Math.PI) / 3 + Math.PI / 6;
        pore.position.set(Math.cos(a) * 0.24, 0.245, Math.sin(a) * 0.24);
        body.add(pore);
      }
      // Pale lattice belly with one soft red core: only seen once it's flipped.
      const belly = new THREE.Mesh(this.bellyGeo, this.bellyMat);
      belly.position.y = 0.075;
      body.add(belly);
      for (let k = 0; k < 3; k++) {
        const rib = new THREE.Mesh(this.ribGeo, this.ribMat);
        rib.position.y = 0.062;
        rib.rotation.y = (k * Math.PI) / 3;
        body.add(rib);
      }
      const soft = new THREE.Mesh(this.capGeo, this.softMat);
      soft.position.y = 0.055;
      body.add(soft);
      const legs: THREE.Mesh[] = [];
      for (let k = 0; k < 12; k++) {
        const leg = new THREE.Mesh(this.legGeo, this.legMat);
        leg.position.y = 0.1;
        leg.rotation.set(0, (k * Math.PI) / 6, -0.45);
        legs.push(leg);
        body.add(leg);
      }
      g.add(body);
      g.visible = false;
      this.scene.add(g);
      const a = rng() * Math.PI * 2;
      const r = 0.6 + rng() * 0.8;
      const pos = new THREE.Vector3(anchor.x + Math.cos(a) * r, 0, anchor.z + Math.sin(a) * r);
      const pod: Thermopod = {
        id: `thermopod:${id}:${n}`,
        nest,
        pos,
        heading: new THREE.Vector3(Math.cos(a), 0, Math.sin(a)),
        alive: false,
        wake: memberWake(wake, n, THERMOPOD.group[0]),
        asleep: true,
        mode: 'idle',
        lit: 0,
        flipT: 0,
        seekT: 0,
        goal: null,
        biteCd: 0,
        phase: rng() * Math.PI * 2,
        mesh: g,
        body,
        legs,
        thermal: { pos, temp: () => (pod.alive ? H.temp + (nest.bask > 0 ? 30 : 0) : 9) },
      };
      nest.pods.push(pod);
    }
    this.nests.push(nest);
  }

  // ---------------------------------------------------------------------------
  // Things done to fauna
  // ---------------------------------------------------------------------------

  /** A sound: idle schools in earshot go to look; a school already homing on you keeps coming. */
  hear(pos: THREE.Vector3, radius: number, kind?: NoiseKind): void {
    // Thermopods are deaf to footsteps; they feel dashes and the welder through the deck.
    if (kind && kind !== 'step')
      for (const n of this.nests)
        for (const p of n.pods) {
          if (!p.alive || p.mode === 'flipped' || p.mode === 'flee') continue;
          if (!hears(THERMOPOD.senses, p.pos, pos, radius)) continue;
          p.mode = 'seek';
          p.goal = pos.clone().setY(0);
          p.seekT = H.investigate;
        }
    for (const s of this.schools) {
      if (!this.alive(s) || s.mode === 'lured' || s.mode === 'scatter') continue;
      if (!hears(VITREL.senses, s.center, pos, radius)) continue;
      if (s.mode === 'drawn' && s.chase) {
        s.interest = Math.max(s.interest, T.investigate);
        continue;
      }
      s.mode = 'drawn';
      s.chase = false;
      s.goal = pos.clone();
      s.interest = T.investigate;
    }
  }

  /** A pinger: schools in earshot swim to it and circle it. */
  lure(pos: THREE.Vector3, secs: number, radius: number): number {
    let n = 0;
    for (const nest of this.nests) {
      let any = false;
      for (const p of nest.pods) {
        if (!p.alive || p.mode === 'flipped' || !hears(THERMOPOD.senses, p.pos, pos, radius)) continue;
        p.mode = 'seek';
        p.goal = pos.clone().setY(0);
        p.seekT = secs;
        any = true;
      }
      if (any) n++;
    }
    for (const s of this.schools) {
      if (!this.alive(s) || !hears(VITREL.senses, s.center, pos, radius)) continue;
      s.mode = 'lured';
      s.chase = false;
      s.goal = pos.clone();
      s.interest = secs;
      n++;
    }
    return n;
  }

  /**
   * Welder discharge: every vitrel in the burst dies (the rest of its school
   * scatters); a flipped thermopod dies; upright thermopods bask in it.
   * Returns how many died.
   */
  burn(at: THREE.Vector3, radius: number): number {
    let n = 0;
    let basked = false;
    for (const nest of this.nests)
      for (const p of nest.pods) {
        if (!p.alive || Math.hypot(p.pos.x - at.x, p.pos.z - at.z) > radius) continue;
        if (p.mode === 'flipped') {
          this.killPod(p);
          n++;
        } else {
          nest.bask = 3;
          basked = true;
        }
      }
    if (basked) this.onBask?.();
    for (const s of this.schools) {
      let hit = false;
      for (const m of s.members) {
        if (!m.alive || Math.hypot(m.pos.x - at.x, m.pos.z - at.z) > radius) continue;
        this.killMember(m);
        hit = true;
        n++;
      }
      if (hit && this.alive(s)) {
        const away = s.center.clone().sub(at).setY(0);
        if (away.lengthSq() < 1e-4) away.set(1, 0, 0);
        s.mode = 'scatter';
        s.chase = false;
        s.goal = s.center.clone().addScaledVector(away.normalize(), 5);
        s.interest = T.scatter;
      }
    }
    return n;
  }

  /** Any live creature inside a burst (so the welder knows there's something to discharge into). */
  inBurst(at: THREE.Vector3, radius: number): boolean {
    const near = (p: THREE.Vector3) => Math.hypot(p.x - at.x, p.z - at.z) <= radius;
    return this.schools.some((s) => s.members.some((m) => m.alive && near(m.pos))) || this.nests.some((n) => n.pods.some((p) => p.alive && near(p.pos)));
  }

  /**
   * A harpoon bolt at `p`: kills a vitrel (its school scatters) or a flipped
   * thermopod; glances off an upright one. Null if nothing is there.
   */
  harpoonHit(p: THREE.Vector3): 'kill' | 'glance' | null {
    for (const s of this.schools)
      for (const m of s.members) {
        if (!m.alive || Math.hypot(m.pos.x - p.x, m.pos.z - p.z) > 0.45) continue;
        this.killMember(m);
        if (this.alive(s)) {
          const away = s.center.clone().sub(p).setY(0);
          if (away.lengthSq() < 1e-4) away.set(1, 0, 0);
          s.mode = 'scatter';
          s.chase = false;
          s.goal = s.center.clone().addScaledVector(away.normalize(), 5);
          s.interest = T.scatter;
        }
        return 'kill';
      }
    for (const n of this.nests)
      for (const pod of n.pods) {
        if (!pod.alive || Math.hypot(pod.pos.x - p.x, pod.pos.z - p.z) > 0.5) continue;
        if (pod.mode !== 'flipped') return 'glance';
        this.killPod(pod);
        return 'kill';
      }
    return null;
  }

  /** Kill a thermopod (a welder discharge or a harpoon bolt into a flipped one). */
  killPod(p: Thermopod): void {
    p.alive = false;
    p.mesh.visible = false;
    for (let i = 0; i < 14; i++) this.ash.emit(p.pos.x, 0.3, p.pos.z, (Math.random() - 0.5) * 2.4, Math.random() * 2, (Math.random() - 0.5) * 2.4, 0.6 + Math.random() * 0.6);
    this.onPodKill?.(p);
  }

  /** Living thermopods, for the THERMAL scan (they run hot). */
  thermal(): { pos: THREE.Vector3; temp: () => number }[] {
    const out: { pos: THREE.Vector3; temp: () => number }[] = [];
    for (const n of this.nests) for (const p of n.pods) if (p.alive) out.push(p.thermal);
    return out;
  }

  /** Live research targets: one per school or nest with anything alive in it. */
  scanTargets(): { id: string; entry: 'vitrel' | 'thermopod'; pos: THREE.Vector3 }[] {
    const out: { id: string; entry: 'vitrel' | 'thermopod'; pos: THREE.Vector3 }[] = [];
    for (const s of this.schools) if (this.alive(s)) out.push({ id: `vitrel:${s.id}`, entry: 'vitrel', pos: s.scanPos });
    for (const n of this.nests) if (n.pods.some((p) => p.alive)) out.push({ id: `thermopod:${n.id}`, entry: 'thermopod', pos: n.scanPos });
    return out;
  }

  private killMember(m: Vitrel): void {
    m.alive = false;
    m.mesh.visible = false;
    for (let i = 0; i < 10; i++) this.ash.emit(m.pos.x, m.pos.y, m.pos.z, (Math.random() - 0.5) * 2, Math.random() * 1.5, (Math.random() - 0.5) * 2, 0.6 + Math.random() * 0.5);
    this.onKill?.(m);
  }

  alive(s: School): number {
    return s.members.filter((m) => m.alive).length;
  }

  // ---------------------------------------------------------------------------
  // Per frame
  // ---------------------------------------------------------------------------

  update(dt: number, t: number, sense: Stimuli): void {
    const seed = this.seed();
    if (seed !== this.seeded) this.spawnAll(seed);
    else {
      const stage = this.stage();
      // A lower stage than before means a load rolled it back: resync outright.
      if (stage < this.wokeAt) this.wakeDue(null, true);
      else if (stage > this.wokeAt || this.pending) this.wakeDue(this.station.chunkAt(sense.player)?.id ?? null, false);
    }
    this.ash.update(dt);
    const pp = sense.player;
    const st = stepped(t, 10);
    for (const s of this.schools) {
      if (!this.alive(s)) continue;
      const l = s.level;
      const present = sense.chunk === l.id;
      // Light draws them: lamp on and a clear line, any direction.
      if (present && s.mode !== 'lured' && s.mode !== 'scatter' && sense.lampOn && perceives(VITREL.senses, s.center, s.heading, sense)) {
        if (s.mode !== 'drawn' || !s.chase) this.onDrawn?.(s);
        s.mode = 'drawn';
        s.chase = true;
        s.interest = T.interest;
      }
      if (s.mode !== 'drift') {
        s.interest -= dt;
        if (s.interest <= 0) {
          s.mode = 'drift';
          s.chase = false;
          s.goal = null;
        }
      }
      // Where the school as a whole is going.
      let goal: THREE.Vector3;
      let speed: number;
      const orbit = this.orbits.get(s.id);
      if (s.mode === 'drift' && orbit) {
        // A tight ring round the relay, then on round it (the tell).
        const a = t * 0.9 + s.members[0].phase;
        goal = orbit.clone().add(new THREE.Vector3(Math.cos(a) * 1.7, 0, Math.sin(a) * 1.7));
        speed = T.drift * 1.6;
      } else if (s.mode === 'drift') {
        goal = s.home.clone().add(new THREE.Vector3(Math.sin(t * 0.31 + s.members[0].phase) * T.wander, 0, Math.cos(t * 0.23 + s.members[0].phase) * T.wander));
        speed = T.drift;
      } else if (s.mode === 'drawn') {
        goal = s.chase && present ? pp : (s.goal ?? s.home);
        speed = T.drawn;
      } else {
        goal = s.goal ?? s.home;
        speed = s.mode === 'lured' ? T.lured : T.drawn;
      }
      this.swim(s, goal, speed, dt);

      // Members: orbit the centre, or dart in and bite once the school is on you.
      const strike = present && s.mode === 'drawn' && Math.hypot(pp.x - s.center.x, pp.z - s.center.z) < T.strike;
      const baseY = l.theme === 'dock' ? 0.4 : 0.9;
      s.members.forEach((m, i) => {
        if (!m.alive) return;
        m.nipCd = Math.max(0, m.nipCd - dt);
        const ang = m.phase + t * (1.3 + (i % 2) * 0.4) * (i % 2 ? -1 : 1);
        const rad = strike ? 0.5 : 0.6 + (i % 3) * 0.22;
        const at = strike ? pp : s.center;
        const target = new THREE.Vector3(at.x + Math.cos(ang) * rad, baseY + Math.sin(t * 2.1 + m.phase) * 0.18, at.z + Math.sin(ang) * rad);
        const d = target.clone().sub(m.pos);
        const len = d.length();
        if (len > 1e-3) {
          const step = Math.min(len, (strike ? 6.5 : 4.5) * dt);
          m.pos.addScaledVector(d, step / len);
          const flat = new THREE.Vector3(d.x, 0, d.z);
          if (flat.lengthSq() > 1e-4) m.heading.lerp(flat.normalize(), Math.min(1, dt * 8)).normalize();
        }
        m.mesh.position.copy(m.pos);
        m.mesh.rotation.y = Math.atan2(m.heading.x, m.heading.z);
        // Spin shows mood: lazy idle, fast when drawn, a drill when it bites.
        m.rotor.rotation.y += dt * (strike ? 16 : s.mode === 'drawn' ? 9 : s.mode === 'lured' ? 5 : 2.2) * (i % 2 ? -1 : 1);
        if (strike && m.nipCd <= 0 && Math.hypot(m.pos.x - pp.x, m.pos.z - pp.z) < T.nipReach) {
          m.nipCd = T.nipCooldown;
          this.onNip?.(m.pos.clone());
        }
      });
      s.gut.color.set(PAL.teal3).multiplyScalar(s.mode === 'drawn' ? 4 + (Math.floor(st * 6) % 2) * 0.8 : s.mode === 'lured' ? 3.2 : 2.4);
      s.scanPos.set(s.center.x, 0, s.center.z);
    }
    for (const n of this.nests) this.updateNest(n, dt, st, sense);
  }

  private updateNest(n: Nest, dt: number, st: number, sense: Stimuli): void {
    const pp = sense.player;
    const present = sense.chunk === n.level.id;
    n.bask = Math.max(0, n.bask - dt);
    let cx = 0;
    let cz = 0;
    let live = 0;
    for (const p of n.pods) {
      if (!p.alive) continue;
      live++;
      cx += p.pos.x;
      cz += p.pos.z;
      p.biteCd = Math.max(0, p.biteCd - dt);
      const dist = Math.hypot(pp.x - p.pos.x, pp.z - p.pos.z);
      const lit = present && sense.lampOn && dist <= H.lampReach && sense.inBeam(p.pos) && sense.los(pp, p.pos);
      let speed = 0;
      let goal: THREE.Vector3 | null = null;
      if (p.mode === 'flipped') {
        p.flipT -= dt;
        if (p.flipT <= 0) {
          p.mode = 'idle';
          p.lit = 0;
        }
      } else if (lit) {
        // Light-shy: skitter out of the beam; hold it on one and it curls over onto its back.
        p.lit += dt;
        if (p.lit >= H.flipTime) {
          p.mode = 'flipped';
          p.flipT = H.flipHold;
          this.onFlip?.(p);
        } else {
          if (p.mode !== 'flee') this.onScatter?.(p, p.pos.distanceTo(pp));
          p.mode = 'flee';
          const away = p.pos.clone().sub(pp).setY(0);
          if (away.lengthSq() < 1e-4) away.set(1, 0, 0);
          goal = p.pos.clone().addScaledVector(away.normalize(), 2);
          speed = H.flee;
        }
      } else {
        p.lit = Math.max(0, p.lit - dt * 2);
        if (p.mode === 'flee') p.mode = 'idle';
        if (present && perceives(THERMOPOD.senses, p.pos, p.heading, sense)) {
          // Your warmth, close in: it comes for you.
          p.mode = 'seek';
          p.goal = pp.clone().setY(0);
          p.seekT = 0.5;
        }
        if (p.mode === 'seek') {
          p.seekT -= dt;
          goal = p.goal;
          speed = H.seek;
          if (p.seekT <= 0) p.mode = 'idle';
        } else {
          goal = new THREE.Vector3(n.anchor.x + Math.sin(st * 0.4 + p.phase) * H.roam, 0, n.anchor.z + Math.cos(st * 0.33 + p.phase * 1.7) * H.roam);
          speed = H.idle;
        }
        // It only bites in the dark.
        if (present && dist < H.biteReach && p.biteCd <= 0) {
          p.biteCd = H.biteCooldown;
          this.onBite?.(p.pos.clone());
        }
      }
      if (goal && speed > 0) {
        const dx = goal.x - p.pos.x;
        const dz = goal.z - p.pos.z;
        const len = Math.hypot(dx, dz);
        if (len > 0.05) {
          p.heading.set(dx / len, 0, dz / len);
          const step = Math.min(len, speed * dt);
          p.pos.x += p.heading.x * step;
          p.pos.z += p.heading.z * step;
          this.station.collision.resolve(p.pos, 0.32);
          p.pos.y = 0;
        }
      }
      // Body: belly-up when flipped (legs paddling), skitter wobble when moving.
      const moving = speed > 0 && p.mode !== 'idle';
      p.mesh.position.copy(p.pos);
      p.mesh.rotation.y = Math.atan2(p.heading.x, p.heading.z);
      p.body.rotation.x = p.mode === 'flipped' ? Math.PI : 0;
      p.body.position.y = p.mode === 'flipped' ? 0.4 : moving ? (Math.floor(st * 12 + p.phase) % 2) * 0.03 : 0;
      p.legs.forEach((leg, k) => {
        const wave = Math.sin(st * (p.mode === 'flipped' ? 18 : moving ? 22 : 4) + k * 1.3 + p.phase);
        leg.rotation.z = -0.45 + wave * (p.mode === 'flipped' ? 0.5 : moving ? 0.25 : 0.05);
      });
    }
    if (live) n.scanPos.set(cx / live, 0, cz / live);
    const hot = n.bask > 0 ? 3.6 + (Math.floor(st * 8) % 2) * 0.6 : n.pods.some((p) => p.alive && p.mode === 'seek') ? 2.6 : 1.8;
    n.ember.color.set(0xff8a3d).multiplyScalar(hot);
  }

  /** Move the school centre toward a goal, staying in water it can swim in (sliding along the edge). */
  private swim(s: School, goal: THREE.Vector3, speed: number, dt: number): void {
    const dx = goal.x - s.center.x;
    const dz = goal.z - s.center.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) return;
    s.heading.set(dx / len, 0, dz / len);
    const step = Math.min(len, speed * dt);
    const nx = s.center.x + s.heading.x * step;
    const nz = s.center.z + s.heading.z * step;
    const l = s.level;
    // Stranded (the dock drained under it): swim home regardless.
    if (!this.swimmable(l, s.center.x, s.center.z)) {
      const h = s.home.clone().sub(s.center).setY(0);
      if (this.swimmable(l, s.home.x, s.home.z) && h.lengthSq() > 1e-3) s.center.addScaledVector(h.normalize(), Math.min(h.length(), speed * dt));
      else this.rehome(s);
      return;
    }
    if (this.swimmable(l, nx, nz)) s.center.set(nx, s.center.y, nz);
    else if (this.swimmable(l, nx, s.center.z)) s.center.x = nx;
    else if (this.swimmable(l, s.center.x, nz)) s.center.z = nz;
  }

  /** The habitat shrank (dock drained): move home to the nearest water left. */
  private rehome(s: School): void {
    const l = s.level;
    let best: THREE.Vector3 | null = null;
    for (let r = 0; r < l.rows; r++)
      for (let c = 0; c < l.cols; c++) {
        const p = l.cellCenter(c, r);
        if (!this.swimmable(l, p.x, p.z)) continue;
        if (!best || p.distanceTo(s.center) < best.distanceTo(s.center)) best = p;
      }
    if (best) s.home.copy(best);
  }

  /** Hold a school circling a point while drifting (null releases it). Light, sound and pingers still pull it away. */
  setOrbit(school: string, at: THREE.Vector3 | null): void {
    if (at) this.orbits.set(school, at);
    else this.orbits.delete(school);
  }

  /** Moving-thing feed for the motion tracker: one return per live school, one per live thermopod. */
  trackables(): { id: string; pos: THREE.Vector3; kind: 'fauna' }[] {
    const out: { id: string; pos: THREE.Vector3; kind: 'fauna' }[] = [];
    for (const s of this.schools) if (this.alive(s)) out.push({ id: `vitrel:${s.id}`, pos: s.center, kind: 'fauna' });
    for (const n of this.nests) for (const p of n.pods) if (p.alive) out.push({ id: p.id, pos: p.pos, kind: 'fauna' });
    return out;
  }

  /** One line for the debug tag. */
  debugReadout(): string {
    const live = this.schools.reduce((n, s) => n + this.alive(s), 0);
    const total = this.schools.reduce((n, s) => n + s.members.length, 0);
    const pods = this.nests.flatMap((n) => n.pods);
    const modes = this.nests.map((n) => `${n.id}:${n.pods.filter((p) => p.alive).map((p) => (p.mode === 'flipped' ? 'x' : p.mode[0])).join('') || (n.pods.every((p) => p.asleep) ? 'zz' : 'dead')}`).join(' ');
    return `stage ${this.stage()} · vitrels ${live}/${total} ${this.schools.map((s) => `${s.id}:${this.alive(s) ? s.mode : s.members.every((m) => m.asleep) ? 'zz' : 'dead'}`).join(' ')} · pods ${pods.filter((p) => p.alive).length}/${pods.length} ${modes}`;
  }

  resize(h: number): void {
    this.ash.resize(h);
  }
}

/** Stage a group member wakes at: the first `base` with the group, then one more per stage. */
function memberWake(groupWake: number, n: number, base: number): number {
  return groupWake + Math.max(0, n - base + 1);
}
