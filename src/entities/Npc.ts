import * as THREE from 'three';
import type { CollisionWorld } from '../core/Collision';
import { CREW, type CrewId } from '../data/crew';
import { CharacterModel } from './CharacterModel';

export interface Waypoint {
  x: number;
  z: number;
  wait: number;
  /** Optional facing (radians) while waiting there. */
  face?: number;
}

export type NpcBehaviour =
  | { kind: 'schedule'; points: Waypoint[]; /** After the last point, loop back to this index (default 0). */ loopFrom?: number }
  | { kind: 'follow'; target: () => THREE.Vector3; distance: number; idle: Waypoint[] }
  /** Station-wide: walk (pathfinding through open doors) between stops anywhere on the station. */
  | { kind: 'route'; stops: Waypoint[] };

export type PathFn = (from: THREE.Vector3, to: THREE.Vector3) => THREE.Vector3[] | null;

/**
 * Crew member with a simple waypoint schedule (Milestone 1). Milestone 3 swaps
 * this for station-wide schedules driven by the truth model.
 */
export class Npc {
  readonly model: CharacterModel;
  readonly position: THREE.Vector3;
  readonly radius = 0.42;
  readonly speed: number;
  talking = false;
  /** Powered down (Bram before his reboot): no schedule, slumped pose. */
  inert = false;
  /** Point to look at while talking. */
  lookAt: THREE.Vector3 | null = null;
  /** When set, the NPC pauses its schedule and turns toward this point (player walked up to them). */
  attendTo: THREE.Vector3 | null = null;
  private wpIndex = 0;
  private waitTimer = 0;
  private facing = 0;
  private moving = 0;
  private stuckTimer = 0;
  private lastPos = new THREE.Vector3();
  nervous: boolean;
  /** Set by the game: how this NPC plans routes between wings. */
  pathfinder: PathFn | null = null;
  private legs: THREE.Vector3[] = [];
  private planned = false;
  private replanAt = 0;
  private clock = 0;

  constructor(
    readonly id: CrewId,
    spawn: THREE.Vector3,
    private behaviour: NpcBehaviour,
    opts: { speed?: number; nervous?: boolean } = {},
  ) {
    const def = CREW[id];
    this.model = new CharacterModel({ suit: def.suit, accent: def.accent, skin: def.skin, hair: def.hair, kit: def.kit, height: def.height, bot: id === 'bram' });
    this.position = this.model.root.position;
    this.model.root.scale.setScalar(1.2);
    this.position.copy(spawn);
    this.speed = opts.speed ?? 2.2;
    this.nervous = opts.nervous ?? false;
    this.waitTimer = Math.random() * 2;
  }

  /** Swap schedule at runtime (e.g. Sato after she's freed). */
  setBehaviour(b: NpcBehaviour): void {
    this.behaviour = b;
    this.wpIndex = 0;
    this.waitTimer = 0;
    this.legs = [];
    this.planned = false;
  }

  /** Route behaviour: next leg target, planning a path to the current stop when needed. */
  private routeTarget(dt: number): { target: THREE.Vector3 | null; face?: number } {
    if (this.behaviour.kind !== 'route' || !this.behaviour.stops.length) return { target: null };
    const stops = this.behaviour.stops;
    const stop = stops[this.wpIndex % stops.length];
    if (!this.planned) {
      if (this.clock < this.replanAt) return { target: null };
      const path = this.pathfinder?.(this.position, new THREE.Vector3(stop.x, 0, stop.z)) ?? null;
      if (!path) {
        // Unreachable right now (a door is shut): try the next stop in a moment.
        this.wpIndex = (this.wpIndex + 1) % stops.length;
        this.replanAt = this.clock + 1.5;
        return { target: null };
      }
      this.legs = path;
      this.planned = true;
      this.waitTimer = stop.wait;
    }
    while (this.legs.length && Math.hypot(this.legs[0].x - this.position.x, this.legs[0].z - this.position.z) < 0.3) this.legs.shift();
    if (this.legs.length) return { target: this.legs[0] };
    this.waitTimer -= dt;
    if (this.waitTimer <= 0) {
      this.wpIndex = (this.wpIndex + 1) % stops.length;
      this.planned = false;
    }
    return { target: null, face: stop.face };
  }

  private advanceWaypoint(): void {
    if (this.behaviour.kind !== 'schedule') return;
    const n = this.behaviour.points.length;
    this.wpIndex = this.wpIndex + 1 >= n ? Math.min(this.behaviour.loopFrom ?? 0, n - 1) : this.wpIndex + 1;
  }

  get name(): string {
    return CREW[this.id].name;
  }

  update(dt: number, world: CollisionWorld): void {
    if (this.inert) {
      world.resolve(this.position, this.radius);
      this.model.body.rotation.x = 0.35;
      this.model.setFacing(this.facing);
      return;
    }
    let target: THREE.Vector3 | null = null;
    let faceWhenIdle: number | undefined;

    this.clock += dt;
    if (this.talking || this.attendTo) {
      target = null;
    } else if (this.behaviour.kind === 'route') {
      const r = this.routeTarget(dt);
      target = r.target;
      faceWhenIdle = r.face;
    } else if (this.behaviour.kind === 'schedule') {
      const wp = this.behaviour.points[this.wpIndex];
      const d = Math.hypot(wp.x - this.position.x, wp.z - this.position.z);
      if (d < 0.25) {
        faceWhenIdle = wp.face;
        this.waitTimer -= dt;
        if (this.waitTimer <= 0) {
          this.advanceWaypoint();
          this.waitTimer = this.behaviour.points[this.wpIndex].wait;
        }
      } else target = new THREE.Vector3(wp.x, 0, wp.z);
    } else {
      const leader = this.behaviour.target();
      const d = Math.hypot(leader.x - this.position.x, leader.z - this.position.z);
      if (d > this.behaviour.distance + 0.6) target = leader;
      else faceWhenIdle = Math.atan2(leader.x - this.position.x, leader.z - this.position.z);
    }

    let speed = 0;
    if (target) {
      const dx = target.x - this.position.x;
      const dz = target.z - this.position.z;
      const len = Math.hypot(dx, dz);
      const step = Math.min(len, this.speed * dt);
      this.position.x += (dx / len) * step;
      this.position.z += (dz / len) * step;
      speed = this.speed;
      faceWhenIdle = Math.atan2(dx, dz);
      // If wedged against geometry, give up on this waypoint.
      this.stuckTimer = this.position.distanceTo(this.lastPos) < this.speed * dt * 0.2 ? this.stuckTimer + dt : 0;
      if (this.stuckTimer > 1.2 && this.behaviour.kind === 'schedule') {
        this.advanceWaypoint();
        this.stuckTimer = 0;
      }
      if (this.stuckTimer > 1.5 && this.behaviour.kind === 'route') {
        // Wedged (another actor, a door that just shut): plan again from here.
        this.planned = false;
        this.stuckTimer = 0;
      }
    }
    this.lastPos.copy(this.position);
    world.resolve(this.position, this.radius);

    const look = this.talking ? this.lookAt : this.attendTo;
    if (look) faceWhenIdle = Math.atan2(look.x - this.position.x, look.z - this.position.z);
    if (faceWhenIdle !== undefined) {
      let d = faceWhenIdle - this.facing;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.facing += d * (1 - Math.exp(-8 * dt));
    }
    this.model.setFacing(this.facing);
    this.moving += (speed - this.moving) * (1 - Math.exp(-10 * dt));
    this.model.animate(dt, this.moving / 5, { talking: this.talking, nervous: this.nervous });
  }
}
