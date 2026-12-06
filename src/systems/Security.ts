import * as THREE from 'three';
import type { CollisionWorld } from '../core/Collision';
import type { Player } from '../entities/Player';
import { hdr, stepped, toon } from '../graphics/materials';
import { PAL } from '../graphics/PixelTextureGenerator';
import { CAMERA_HALF_ANGLE, CAMERA_RANGE, type CameraRef, type TripwireRef } from '../world/build/security';
import type { LightSource } from '../world/LightPool';
import { BurstParticles } from '../world/Particles';
import type { Level } from '../world/Level';

const ALARM_TIME = 10;
const DRONE_PATROL_SPEED = 2.2;
const DRONE_HUNT_SPEED = 4.4;
const DRONE_SIGHT = 5.5;
const STUN_TIME = 5.5;
const REVEAL_TIME = 6;

type DroneMode = 'patrol' | 'hunt' | 'stunned' | 'docked' | 'lured';

export interface Drone {
  pos: THREE.Vector3;
  heading: THREE.Vector3;
  mode: DroneMode;
  stun: number;
  path: THREE.Vector3[];
  leg: number;
  group: THREE.Group;
  eye: THREE.MeshBasicMaterial;
  light: LightSource;
  zapCooldown: number;
  /** Where a pinger is calling it, and for how long. */
  lure: THREE.Vector3 | null;
  lureT: number;
}

/**
 * North Wing security, running on Sparks's paranoia. Sweeping cameras build
 * up a detection meter while they can see you (faster with your lamp on);
 * laser tripwires are invisible until the scanner sweeps them; a patrol drone
 * hunts you during an alarm and can be knocked out with the Mag-Tether. An
 * alarm never kills you outright: it just turns the drone loose.
 */
export class Security {
  readonly cameras: CameraRef[] = [];
  readonly tripwires: TripwireRef[] = [];
  readonly drones: Drone[] = [];
  readonly sparks: BurstParticles;
  alarm = 0;
  /** Highest camera meter this frame (for the HUD "being watched" pip). */
  watched = 0;
  active = true;
  onAlarm?: (reason: 'camera' | 'tripwire' | 'drone') => void;
  onZap?: (from: THREE.Vector3) => void;
  onStun?: (d: Drone) => void;

  constructor(
    private level: Level,
    scene: THREE.Scene,
    private collision: CollisionWorld,
  ) {
    this.cameras.push(...level.cameras);
    this.tripwires.push(...level.tripwires);
    this.sparks = new BurstParticles(100, new THREE.Color(0xffd27a), 0.14, 0.6, -9);
    scene.add(this.sparks.points);
    for (const s of level.droneSpawns) this.drones.push(this.makeDrone(s.pos, s.light, scene));
  }

  private makeDrone(spawn: THREE.Vector3, light: LightSource, scene: THREE.Scene): Drone {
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
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.06, 0.72), hdr(PAL.amber1, 1.2));
    stripe.position.y = -0.1;
    body.castShadow = true;
    g.add(body, dome, lens, stripe);
    g.userData.rotors = rotors;
    scene.add(g);
    // Patrol the corridor the drone starts in: walk out each way until a wall.
    const path = this.patrolPath(spawn);
    return { pos: spawn.clone().setY(1.5), heading: new THREE.Vector3(1, 0, 0), mode: 'patrol', stun: 0, path, leg: 0, group: g, eye, light, zapCooldown: 0, lure: null, lureT: 0 };
  }

  private patrolPath(spawn: THREE.Vector3): THREE.Vector3[] {
    const l = this.level;
    const [c, r] = [Math.round(spawn.x / 2) - l.offC, Math.round(spawn.z / 2) - l.offR];
    let a = c;
    let b = c;
    while (!l.isSolid(a - 1, r) && a - c > -30) a--;
    while (!l.isSolid(b + 1, r) && b - c < 30) b++;
    return [l.cellCenter(a + 1, r, 1.5), l.cellCenter(b - 1, r, 1.5)];
  }

  /** Power restored: cameras go green, lasers drop, the drone docks. */
  disable(): void {
    this.active = false;
    this.alarm = 0;
    for (const c of this.cameras) {
      c.active = false;
      c.cone.visible = false;
      c.lens.color.set(PAL.green).multiplyScalar(1.6);
    }
    for (const t of this.tripwires) {
      t.active = false;
      t.beam.visible = false;
    }
    for (const d of this.drones) {
      d.mode = 'docked';
      d.eye.color.set(PAL.green).multiplyScalar(1.6);
      d.light.color.set(0x4e9a62);
      d.light.intensity = 2;
    }
  }

  /** Mag-Tether hit: the drone drops, sparking, for a few seconds. */
  stun(d: Drone): void {
    if (d.mode === 'docked') return;
    d.mode = 'stunned';
    d.stun = STUN_TIME;
    for (let i = 0; i < 24; i++) this.sparks.emit(d.pos.x, d.pos.y, d.pos.z, (Math.random() - 0.5) * 5, Math.random() * 4, (Math.random() - 0.5) * 5, 0.4 + Math.random() * 0.4);
    this.onStun?.(d);
  }

  /**
   * A noise (a thrown pinger): every active drone within earshot breaks off
   * its patrol or hunt and goes to look. It still sees you on the way.
   */
  lure(pos: THREE.Vector3, secs: number, radius = 16): number {
    let n = 0;
    for (const d of this.drones) {
      if (d.mode === 'docked' || d.mode === 'stunned') continue;
      if (Math.hypot(d.pos.x - pos.x, d.pos.z - pos.z) > radius) continue;
      d.mode = 'lured';
      d.lure = pos.clone().setY(1.5);
      d.lureT = secs;
      n++;
    }
    return n;
  }

  private raise(reason: 'camera' | 'tripwire' | 'drone'): void {
    if (!this.active) return;
    const fresh = this.alarm <= 0;
    this.alarm = ALARM_TIME;
    if (fresh) this.onAlarm?.(reason);
    for (const d of this.drones) if (d.mode === 'patrol') d.mode = 'hunt';
  }

  update(dt: number, t: number, player: Player, lampOn: boolean, scanHits: (p: THREE.Vector3) => boolean, los: (a: THREE.Vector3, b: THREE.Vector3) => boolean, present: boolean): void {
    this.sparks.update(dt);
    const st = stepped(t, 10);
    const pp = player.position;
    this.watched = 0;
    if (this.alarm > 0) {
      this.alarm -= dt;
      if (this.alarm <= 0) for (const d of this.drones) if (d.mode === 'hunt') d.mode = 'patrol';
    }

    // ---- cameras ----
    for (const cam of this.cameras) {
      if (!cam.active) continue;
      cam.yaw = cam.baseYaw + Math.sin(st * 0.55 + cam.phase) * cam.sweep;
      cam.head.rotation.y = cam.yaw;
      cam.cone.rotation.set(-Math.PI / 2, cam.yaw + Math.PI, 0, 'YXZ');
      if (!present) continue;
      const dx = pp.x - cam.pos.x;
      const dz = pp.z - cam.pos.z;
      const d = Math.hypot(dx, dz);
      let sees = false;
      if (d < CAMERA_RANGE && d > 0.3) {
        const fx = Math.sin(cam.yaw);
        const fz = Math.cos(cam.yaw);
        const cos = (dx * fx + dz * fz) / d;
        sees = cos > Math.cos(CAMERA_HALF_ANGLE) && los(cam.pos.clone().setY(0), pp);
      }
      cam.meter = sees ? Math.min(1, cam.meter + dt * (lampOn ? 1.7 : 0.8)) : Math.max(0, cam.meter - dt * 0.7);
      this.watched = Math.max(this.watched, cam.meter);
      if (cam.meter >= 1) {
        cam.meter = 0.6;
        this.raise('camera');
      }
      const hot = this.alarm > 0 ? Math.floor(st * 6) % 2 === 0 : cam.meter > 0.05;
      cam.coneMat.uniforms.uAlpha.value = hot ? 0.55 : 0.3;
      cam.lens.color.set(PAL.red).multiplyScalar(hot || Math.floor(st * 2) % 2 ? 2.6 : 1.2);
    }

    // ---- tripwires (hidden until the scanner sweeps them) ----
    for (const tw of this.tripwires) {
      if (!tw.active) continue;
      const mid = tw.a.clone().lerp(tw.b, 0.5);
      if ([tw.a, mid, tw.b].some((p) => scanHits(p))) tw.reveal = REVEAL_TIME;
      tw.reveal = Math.max(0, tw.reveal - dt);
      const glint = Math.floor(st * 10) % 23 === 0;
      tw.beamMat.opacity = tw.reveal > 0 ? (tw.reveal < 1.2 && Math.floor(st * 10) % 2 ? 0.4 : 1) : glint ? 0.35 : 0;
      if (!present) continue;
      const ax = tw.a.x;
      const az = tw.a.z;
      const bx = tw.b.x - ax;
      const bz = tw.b.z - az;
      const k = THREE.MathUtils.clamp(((pp.x - ax) * bx + (pp.z - az) * bz) / (bx * bx + bz * bz), 0, 1);
      if (Math.hypot(pp.x - (ax + bx * k), pp.z - (az + bz * k)) < player.radius * 0.8) {
        tw.reveal = REVEAL_TIME;
        if (this.alarm <= 0) this.raise('tripwire');
      }
    }

    // ---- drones ----
    for (const d of this.drones) {
      const rotors = d.group.userData.rotors as THREE.Mesh[];
      d.zapCooldown = Math.max(0, d.zapCooldown - dt);
      let speed = 0;
      let goal: THREE.Vector3 | null = null;
      if (d.mode === 'docked') {
        d.pos.y = 1.3;
      } else if (d.mode === 'stunned') {
        d.stun -= dt;
        d.pos.y = Math.max(0.3, d.pos.y - dt * 6);
        if (Math.random() < dt * 6) this.sparks.emit(d.pos.x, d.pos.y + 0.2, d.pos.z, (Math.random() - 0.5) * 2, 2, (Math.random() - 0.5) * 2, 0.3);
        if (d.stun <= 0) d.mode = this.alarm > 0 ? 'hunt' : 'patrol';
      } else {
        d.pos.y = 1.5 + (Math.floor(st * 3) % 2) * 0.06;
        if (d.mode === 'lured' && d.lure) {
          // Hover over the noise until it stops, then go back to whatever the alarm says.
          d.lureT -= dt;
          goal = d.lure;
          speed = DRONE_HUNT_SPEED * 0.8;
          if (d.lureT <= 0) {
            d.lure = null;
            d.mode = this.alarm > 0 ? 'hunt' : 'patrol';
          }
        } else if (d.mode === 'hunt' && present) {
          goal = pp;
          speed = DRONE_HUNT_SPEED;
        } else {
          goal = d.path[d.leg];
          speed = DRONE_PATROL_SPEED;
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
      // Patrol vision: a short cone in front, or anything right underneath.
      if (present && (d.mode === 'patrol' || d.mode === 'lured')) {
        const dx = pp.x - d.pos.x;
        const dz = pp.z - d.pos.z;
        const dist = Math.hypot(dx, dz);
        const ahead = dist > 0 ? (dx * d.heading.x + dz * d.heading.z) / dist : 1;
        if ((dist < DRONE_SIGHT && ahead > 0.5) || dist < 1.8) if (los(d.pos.clone().setY(0), pp)) {
          d.lure = null;
          d.mode = 'hunt';
          this.raise('drone');
        }
      }
      if (present && d.mode === 'hunt' && d.zapCooldown <= 0 && Math.hypot(pp.x - d.pos.x, pp.z - d.pos.z) < 0.95) {
        d.zapCooldown = 1.4;
        for (let i = 0; i < 18; i++) this.sparks.emit(pp.x, 1, pp.z, (Math.random() - 0.5) * 6, Math.random() * 4, (Math.random() - 0.5) * 6, 0.3 + Math.random() * 0.3);
        this.onZap?.(d.pos.clone());
      }
      d.group.position.copy(d.pos);
      d.group.rotation.y = Math.atan2(d.heading.x, d.heading.z);
      d.group.rotation.z = d.mode === 'stunned' ? 0.5 : 0;
      for (const r of rotors) r.rotation.y = d.mode === 'stunned' ? 0 : st * 20;
      d.light.pos.copy(d.pos).addScaledVector(d.heading, 0.6);
      if (d.mode !== 'docked') {
        const lit = d.mode === 'stunned' ? Math.floor(st * 10) % 3 === 0 : true;
        d.eye.color.set(d.mode === 'hunt' ? PAL.red : PAL.amber2).multiplyScalar(lit ? 2.6 : 0.3);
        d.light.color.set(d.mode === 'hunt' ? 0xb0302a : 0xb87d3b);
        d.light.intensity = lit ? 5 : 0;
      }
    }
  }

  /** Drones as tether targets. */
  droneAt(i: number): Drone {
    return this.drones[i];
  }

  resize(h: number): void {
    this.sparks.resize(h);
  }
}
