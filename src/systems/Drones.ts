import * as THREE from 'three';
import type { CollisionWorld } from '../core/Collision';
import type { ChunkId } from '../data/maps';
import { hdr, stepped, toon } from '../graphics/materials';
import { PAL } from '../graphics/PixelTextureGenerator';
import type { LightSource } from '../world/LightPool';
import type { Level } from '../world/Level';
import { BurstParticles } from '../world/Particles';

const PATROL_SPEED = 2.2;
const HUNT_SPEED = 4.4;
/** Sight range with the diver's lamp off / on (world units). */
const SIGHT_DARK = 3.5;
const SIGHT_LIT = 7;
/** Cosine of the sight cone's half-angle (about 53°). */
const SIGHT_COS = 0.6;
/** Heat: anything this close is sensed, lamp or not. */
const HEAT_RANGE = 1.8;
const STUN_TIME = 5.5;
/** How long a lone drone keeps hunting after losing you. */
const HUNT_MEMORY = 6;
/** How long a drone investigates a noise. */
const INVESTIGATE = 2.5;

export type DroneMode = 'patrol' | 'hunt' | 'stunned' | 'docked' | 'lured' | 'dead';

export interface Drone {
  id: string;
  level: Level;
  /** Who it answers to: the North security grid (alarm-driven) or a lone lockdown unit. */
  owner: 'security' | 'lockdown';
  pos: THREE.Vector3;
  heading: THREE.Vector3;
  mode: DroneMode;
  stun: number;
  /** Seconds of hunting left once it loses sight of you (lockdown drones). */
  alert: number;
  path: THREE.Vector3[];
  leg: number;
  group: THREE.Group;
  eye: THREE.MeshBasicMaterial;
  light: LightSource;
  /** Ground cone showing exactly where it can see right now. */
  cone: THREE.Mesh;
  coneMat: THREE.MeshBasicMaterial;
  zapCooldown: number;
  /** Where a noise is calling it, and for how long. */
  lure: THREE.Vector3 | null;
  lureT: number;
  lastSeen: THREE.Vector3 | null;
}

export interface DroneSenses {
  player: THREE.Vector3;
  /** Lamp or scanner beam on: drones see twice as far. */
  lampOn: boolean;
  /** Which wing the diver is in, if they are in control (drones only sense their own wing). */
  chunk: ChunkId | null;
  los: (a: THREE.Vector3, b: THREE.Vector3) => boolean;
}

/**
 * Hazard-lockdown drones (DESIGN.md §6, M5 step 9b): the station's
 * maintenance and security units, patrolling dark wings since hull pressure
 * dropped. One shared sense model:
 * - **sight**: a cone in front, short in the dark, twice as long if your lamp
 *   (or scanner beam) is on — drawn on the floor so you can read it;
 * - **hearing**: footsteps nearby, dashes, welding and pingers make it go and look;
 * - **heat**: right underneath it, you're found regardless.
 * North security drones hunt while the grid's alarm is up; lone lockdown
 * drones hunt on their own and give up a few seconds after losing you.
 * Never lethal: a hunting drone zaps (knockback and suit damage).
 */
export class Drones {
  readonly list: Drone[] = [];
  readonly sparks: BurstParticles;
  onSpot?: (d: Drone) => void;
  onZap?: (d: Drone, from: THREE.Vector3) => void;
  onStun?: (d: Drone) => void;

  constructor(
    private scene: THREE.Scene,
    private collision: CollisionWorld,
    /** The light pool's source list (drones spawned later light themselves). */
    private lightSink: LightSource[],
  ) {
    this.sparks = new BurstParticles(140, new THREE.Color(0xffd27a), 0.14, 0.6, -9);
    scene.add(this.sparks.points);
  }

  byId(id: string): Drone | undefined {
    return this.list.find((d) => d.id === id);
  }

  /** Add a drone (idempotent by id). Its patrol runs along the longer open line through its spawn cell. */
  spawn(id: string, pos: THREE.Vector3, level: Level, owner: Drone['owner'], light?: LightSource): Drone {
    const have = this.byId(id);
    if (have) return have;
    if (!light) {
      light = { pos: pos.clone().setY(1.4), color: new THREE.Color(0x9e2a22), intensity: 5, distance: 7, decay: 1.6, priority: 3 };
      this.lightSink.push(light);
    }
    const g = new THREE.Group();
    const shell = toon({ color: 0x283333 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.36, 0.7), shell);
    const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.32, 0.18, 6), toon({ color: 0x8e9c98 }));
    dome.position.y = 0.26;
    const eye = hdr(PAL.red, 2.6);
    const lens = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.08), eye);
    lens.position.set(0, 0, 0.37);
    const rotors: THREE.Mesh[] = [];
    for (const [x, z] of [
      [-0.45, -0.45],
      [0.45, -0.45],
      [-0.45, 0.45],
      [0.45, 0.45],
    ]) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.03, 0.06), toon({ color: 0x566360 }));
      r.position.set(x, 0.2, z);
      rotors.push(r);
      g.add(r);
    }
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.06, 0.72), hdr(owner === 'lockdown' ? PAL.red : PAL.amber1, 1.2));
    stripe.position.y = -0.1;
    body.castShadow = true;
    g.add(body, dome, lens, stripe);
    g.userData.rotors = rotors;
    this.scene.add(g);
    // Sight cone on the floor: a sector pointing along +Z, scaled to the current sight range.
    const geo = new THREE.CircleGeometry(1, 18, Math.PI / 2 - Math.acos(SIGHT_COS), Math.acos(SIGHT_COS) * 2);
    geo.rotateX(Math.PI / 2);
    const coneMat = new THREE.MeshBasicMaterial({ color: 0xb87d3b, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const cone = new THREE.Mesh(geo, coneMat);
    cone.renderOrder = 2;
    this.scene.add(cone);
    const d: Drone = {
      id,
      level,
      owner,
      pos: pos.clone().setY(1.5),
      heading: new THREE.Vector3(1, 0, 0),
      mode: 'patrol',
      stun: 0,
      alert: 0,
      path: this.patrolPath(level, pos),
      leg: 0,
      group: g,
      eye,
      light,
      cone,
      coneMat,
      zapCooldown: 0,
      lure: null,
      lureT: 0,
      lastSeen: null,
    };
    this.list.push(d);
    return d;
  }

  /** Patrol out each way from the spawn cell until a wall, along whichever axis runs longer. */
  private patrolPath(l: Level, spawn: THREE.Vector3): THREE.Vector3[] {
    const c = Math.round(spawn.x / 2) - l.offC;
    const r = Math.round(spawn.z / 2) - l.offR;
    const run = (dc: number, dr: number): number => {
      let n = 0;
      while (!l.isSolid(c + dc * (n + 1), r + dr * (n + 1)) && n < 30) n++;
      return n;
    };
    const [w, e, n, s] = [run(-1, 0), run(1, 0), run(0, -1), run(0, 1)];
    if (w + e >= n + s) return [l.cellCenter(c - Math.max(0, w - 1), r, 1.5), l.cellCenter(c + Math.max(0, e - 1), r, 1.5)];
    return [l.cellCenter(c, r - Math.max(0, n - 1), 1.5), l.cellCenter(c, r + Math.max(0, s - 1), 1.5)];
  }

  // ---------------------------------------------------------------------------
  // Things done to drones
  // ---------------------------------------------------------------------------

  /** Tether hit or welder discharge: the drone drops, sparking, for a few seconds. */
  stun(d: Drone): void {
    if (d.mode === 'docked' || d.mode === 'dead') return;
    d.mode = 'stunned';
    d.stun = STUN_TIME;
    for (let i = 0; i < 24; i++) this.sparks.emit(d.pos.x, d.pos.y, d.pos.z, (Math.random() - 0.5) * 5, Math.random() * 4, (Math.random() - 0.5) * 5, 0.4 + Math.random() * 0.4);
    this.onStun?.(d);
  }

  /** Battery ripped out: down for good. */
  kill(d: Drone, instant = false): void {
    d.mode = 'dead';
    d.lure = null;
    if (!instant) for (let i = 0; i < 36; i++) this.sparks.emit(d.pos.x, d.pos.y, d.pos.z, (Math.random() - 0.5) * 6, Math.random() * 5, (Math.random() - 0.5) * 6, 0.5 + Math.random() * 0.5);
    d.pos.y = 0.3;
    d.eye.color.set(0x1a0f08);
    d.light.intensity = 0;
    d.cone.visible = false;
    d.group.position.copy(d.pos);
    d.group.rotation.z = 0.6;
  }

  /** Grid power restored: these drones go home and stand down. */
  dock(d: Drone): void {
    if (d.mode === 'dead') return;
    d.mode = 'docked';
    d.eye.color.set(PAL.green).multiplyScalar(1.6);
    d.light.color.set(0x4e9a62);
    d.light.intensity = 2;
    d.cone.visible = false;
  }

  /** Start hunting (alarm raised, or it saw you). */
  hunt(d: Drone, secs = HUNT_MEMORY): void {
    if (d.mode === 'docked' || d.mode === 'dead' || d.mode === 'stunned') return;
    d.mode = 'hunt';
    d.lure = null;
    d.alert = Math.max(d.alert, secs);
  }

  /**
   * A pinger: every drone within earshot breaks off its patrol or hunt and
   * goes to look. It still sees you on the way.
   */
  lure(pos: THREE.Vector3, secs: number, radius = 16): number {
    let n = 0;
    for (const d of this.list) {
      if (d.mode === 'docked' || d.mode === 'stunned' || d.mode === 'dead') continue;
      if (Math.hypot(d.pos.x - pos.x, d.pos.z - pos.z) > radius) continue;
      d.mode = 'lured';
      d.lure = pos.clone().setY(1.5);
      d.lureT = secs;
      n++;
    }
    return n;
  }

  /** A sound (footstep, dash, welder): patrolling drones in earshot turn and investigate. Hunters ignore it. */
  noise(pos: THREE.Vector3, radius: number): void {
    for (const d of this.list) {
      if (d.mode !== 'patrol' && !(d.mode === 'lured' && d.lureT < INVESTIGATE)) continue;
      if (Math.hypot(d.pos.x - pos.x, d.pos.z - pos.z) > radius) continue;
      d.mode = 'lured';
      d.lure = pos.clone().setY(1.5);
      d.lureT = INVESTIGATE;
    }
  }

  /** The nearest live drone in front of a point, within reach (welder discharge). */
  inFront(pos: THREE.Vector3, dir: THREE.Vector3, reach: number): Drone | null {
    let best: Drone | null = null;
    let bestD = reach;
    for (const d of this.list) {
      if (d.mode === 'dead' || d.mode === 'docked') continue;
      const dx = d.pos.x - pos.x;
      const dz = d.pos.z - pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > bestD) continue;
      if (dist > 0.4 && (dx * dir.x + dz * dir.z) / dist < 0.3) continue;
      best = d;
      bestD = dist;
    }
    return best;
  }

  // ---------------------------------------------------------------------------
  // Per frame
  // ---------------------------------------------------------------------------

  update(dt: number, t: number, sense: DroneSenses): void {
    this.sparks.update(dt);
    const st = stepped(t, 10);
    const pp = sense.player;
    const sight = sense.lampOn ? SIGHT_LIT : SIGHT_DARK;
    for (const d of this.list) {
      const rotors = d.group.userData.rotors as THREE.Mesh[];
      if (d.mode === 'dead') continue;
      const present = sense.chunk === d.level.id;
      d.zapCooldown = Math.max(0, d.zapCooldown - dt);
      let speed = 0;
      let goal: THREE.Vector3 | null = null;
      if (d.mode === 'docked') {
        d.pos.y = 1.3;
      } else if (d.mode === 'stunned') {
        d.stun -= dt;
        d.pos.y = Math.max(0.3, d.pos.y - dt * 6);
        if (Math.random() < dt * 6) this.sparks.emit(d.pos.x, d.pos.y + 0.2, d.pos.z, (Math.random() - 0.5) * 2, 2, (Math.random() - 0.5) * 2, 0.3);
        if (d.stun <= 0) d.mode = d.alert > 0 ? 'hunt' : 'patrol';
      } else {
        d.pos.y = 1.5 + (Math.floor(st * 3) % 2) * 0.06;
        if (d.mode === 'lured' && d.lure) {
          d.lureT -= dt;
          goal = d.lure;
          speed = HUNT_SPEED * 0.8;
          if (d.lureT <= 0) {
            d.lure = null;
            d.mode = d.alert > 0 ? 'hunt' : 'patrol';
          }
        } else if (d.mode === 'hunt') {
          goal = present ? pp : d.lastSeen;
          speed = HUNT_SPEED;
          if (d.owner === 'lockdown') {
            d.alert -= dt;
            if (d.alert <= 0) d.mode = 'patrol';
          }
        } else {
          goal = d.path[d.leg];
          speed = PATROL_SPEED;
          if (Math.hypot(goal.x - d.pos.x, goal.z - d.pos.z) < 0.3) d.leg = (d.leg + 1) % d.path.length;
        }
      }
      if (goal && speed > 0) {
        const dx = goal.x - d.pos.x;
        const dz = goal.z - d.pos.z;
        const len = Math.hypot(dx, dz);
        if (len > 0.05) {
          d.heading.set(dx / len, 0, dz / len);
          const step = Math.min(len, speed * dt);
          d.pos.x += d.heading.x * step;
          d.pos.z += d.heading.z * step;
          const y = d.pos.y;
          this.collision.resolve(d.pos, 0.4);
          d.pos.y = y;
        }
      }
      // Senses: sight cone (range set by your lamp), heat underneath.
      const awake = d.mode === 'patrol' || d.mode === 'lured' || d.mode === 'hunt';
      if (present && awake) {
        const dx = pp.x - d.pos.x;
        const dz = pp.z - d.pos.z;
        const dist = Math.hypot(dx, dz);
        const ahead = dist > 0 ? (dx * d.heading.x + dz * d.heading.z) / dist : 1;
        const sees = ((dist < sight && ahead > SIGHT_COS) || dist < HEAT_RANGE) && sense.los(d.pos.clone().setY(0), pp);
        if (sees) {
          d.lastSeen = pp.clone();
          if (d.mode !== 'hunt') {
            d.lure = null;
            this.hunt(d);
            this.onSpot?.(d);
          } else if (d.owner === 'lockdown') d.alert = HUNT_MEMORY;
        }
        if (d.mode === 'hunt' && d.zapCooldown <= 0 && dist < 0.95) {
          d.zapCooldown = 1.4;
          for (let i = 0; i < 18; i++) this.sparks.emit(pp.x, 1, pp.z, (Math.random() - 0.5) * 6, Math.random() * 4, (Math.random() - 0.5) * 6, 0.3 + Math.random() * 0.3);
          this.onZap?.(d, d.pos.clone());
        }
      }
      // Body, light and the floor cone that telegraphs what it can see.
      d.group.position.copy(d.pos);
      d.group.rotation.y = Math.atan2(d.heading.x, d.heading.z);
      d.group.rotation.z = d.mode === 'stunned' ? 0.5 : 0;
      for (const r of rotors) r.rotation.y = d.mode === 'stunned' ? 0 : st * 20;
      d.light.pos.copy(d.pos).addScaledVector(d.heading, 0.6);
      d.cone.visible = awake;
      if (awake) {
        d.cone.position.set(d.pos.x, 0.06, d.pos.z);
        d.cone.rotation.y = d.group.rotation.y;
        d.cone.scale.set(sight, 1, sight);
        d.coneMat.color.set(d.mode === 'hunt' ? 0xb0302a : 0xb87d3b);
        d.coneMat.opacity = d.mode === 'hunt' ? 0.24 : 0.14;
      }
      if (d.mode !== 'docked') {
        const lit = d.mode === 'stunned' ? Math.floor(st * 10) % 3 === 0 : true;
        d.eye.color.set(d.mode === 'hunt' ? PAL.red : PAL.amber2).multiplyScalar(lit ? 2.6 : 0.3);
        d.light.color.set(d.mode === 'hunt' ? 0xb0302a : 0xb87d3b);
        d.light.intensity = lit ? 5 : 0;
      }
    }
  }

  resize(h: number): void {
    this.sparks.resize(h);
  }
}
