import * as THREE from 'three';
import { hashString, mulberry32 } from '../core/rng';
import { VITREL, VITREL_TUNE as T } from '../data/fauna';
import { CELL, type ChunkId } from '../data/maps';
import { hdr, stepped } from '../graphics/materials';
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
  phase: number;
  mesh: THREE.Group;
  tail: THREE.Mesh;
  nipCd: number;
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
 * Trench fauna (docs/M6-BASELINE-THREATS.md §3.2). Step 3: vitrels.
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
  readonly ash: BurstParticles;
  private seeded: number | null = null;
  private debugAt: { chunk: ChunkId; c: number; r: number } | null = null;
  private readonly bodyGeo = new THREE.BoxGeometry(0.1, 0.08, 0.5);
  private readonly tailGeo = new THREE.BoxGeometry(0.03, 0.14, 0.2);
  private readonly gutGeo = new THREE.BoxGeometry(0.14, 0.12, 0.2);
  private readonly bodyMat = new THREE.MeshBasicMaterial({ color: 0xb8ece4, transparent: true, opacity: 0.62, depthWrite: false });
  /** A member bit the diver. */
  onNip?: (from: THREE.Vector3) => void;
  /** A member died (set its flag). */
  onKill?: (v: Vitrel) => void;
  /** A school first noticed the diver's lamp. */
  onDrawn?: (s: School) => void;

  constructor(
    private scene: THREE.Scene,
    private station: Station,
    /** The run seed (read every frame: a loaded save can change it). */
    private seed: () => number,
    /** Whether a member is already dead this run. */
    private dead: (id: string) => boolean,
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
    this.schools.length = 0;
    this.seeded = seed;
    const rng = mulberry32(hashString(`${seed}:fauna`));
    for (const [chunk, n] of Object.entries(VITREL.habitat) as [ChunkId, number][]) {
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
        this.addSchool(`${chunk}${i}`, l, home, count, rng);
      });
    }
    if (this.debugAt) this.place(this.debugAt.chunk, this.debugAt.c, this.debugAt.r);
    this.applyDead();
  }

  private addSchool(id: string, l: Level, home: THREE.Vector3, count: number, rng: () => number): void {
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
      const body = new THREE.Mesh(this.bodyGeo, this.bodyMat);
      const belly = new THREE.Mesh(this.gutGeo, gut);
      belly.position.z = 0.05;
      const tail = new THREE.Mesh(this.tailGeo, this.bodyMat);
      tail.position.z = -0.32;
      g.add(body, belly, tail);
      this.scene.add(g);
      const a = rng() * Math.PI * 2;
      s.members.push({
        id: `vitrel:${id}:${n}`,
        pos: home.clone().add(new THREE.Vector3(Math.cos(a) * 0.6, 0.8, Math.sin(a) * 0.6)),
        heading: new THREE.Vector3(Math.cos(a), 0, Math.sin(a)),
        alive: true,
        phase: rng() * Math.PI * 2,
        mesh: g,
        tail,
        nipCd: 0,
      });
    }
    this.schools.push(s);
  }

  /** Debug: move the first school in `chunk` (or any) to a cell. Applies once the run has spawned. */
  debugPlace(chunk: ChunkId, c: number, r: number): void {
    this.debugAt = { chunk, c, r };
    if (this.seeded !== null) this.place(chunk, c, r);
  }

  private place(chunk: ChunkId, c: number, r: number): void {
    const s = this.schools.find((x) => x.level.id === chunk) ?? this.schools[0];
    if (!s) return;
    const l = this.station.level(chunk);
    const p = l.cellCenter(c, r);
    s.level = l;
    s.home.copy(p);
    s.center.copy(p);
    for (const m of s.members) m.pos.set(p.x + (Math.random() - 0.5), 0.8, p.z + (Math.random() - 0.5));
  }

  /** Rebuild deaths from run flags (after a load). */
  applyDead(): void {
    for (const s of this.schools)
      for (const m of s.members)
        if (m.alive && this.dead(m.id)) {
          m.alive = false;
          m.mesh.visible = false;
        }
  }

  // ---------------------------------------------------------------------------
  // Things done to fauna
  // ---------------------------------------------------------------------------

  /** A sound: idle schools in earshot go to look; a school already homing on you keeps coming. */
  hear(pos: THREE.Vector3, radius: number, _kind?: NoiseKind): void {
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

  /** Welder discharge: every vitrel in the burst dies; the rest of its school scatters. Returns how many died. */
  burn(at: THREE.Vector3, radius: number): number {
    let n = 0;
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

  /** Any live vitrel inside a burst (so the welder knows there's something to discharge into). */
  inBurst(at: THREE.Vector3, radius: number): boolean {
    return this.schools.some((s) => s.members.some((m) => m.alive && Math.hypot(m.pos.x - at.x, m.pos.z - at.z) <= radius));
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
      if (s.mode === 'drift') {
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
        m.tail.rotation.y = Math.sin(st * 14 + m.phase) * 0.6;
        if (strike && m.nipCd <= 0 && Math.hypot(m.pos.x - pp.x, m.pos.z - pp.z) < T.nipReach) {
          m.nipCd = T.nipCooldown;
          this.onNip?.(m.pos.clone());
        }
      });
      s.gut.color.set(PAL.teal3).multiplyScalar(s.mode === 'drawn' ? 4 + (Math.floor(st * 6) % 2) * 0.8 : s.mode === 'lured' ? 3.2 : 2.4);
      s.scanPos.set(s.center.x, 0, s.center.z);
    }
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

  /** One line for the debug tag. */
  debugReadout(): string {
    const live = this.schools.reduce((n, s) => n + this.alive(s), 0);
    const total = this.schools.reduce((n, s) => n + s.members.length, 0);
    return `vitrels ${live}/${total} ${this.schools.map((s) => `${s.id}:${this.alive(s) ? s.mode : 'dead'}`).join(' ')}`;
  }

  resize(h: number): void {
    this.ash.resize(h);
  }
}
