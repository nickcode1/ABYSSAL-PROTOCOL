import * as THREE from 'three';
import type { Player } from '../entities/Player';
import { stepped } from '../graphics/materials';
import { PAL } from '../graphics/PixelTextureGenerator';
import { CAMERA_HALF_ANGLE, CAMERA_RANGE, type CameraRef, type TripwireRef } from '../world/build/security';
import type { Level } from '../world/Level';
import type { Drone, Drones } from './Drones';

const ALARM_TIME = 10;
const REVEAL_TIME = 6;

/**
 * North Wing security grid, running on Sparks's paranoia. Sweeping cameras
 * build up a detection meter while they can see you (faster with your lamp
 * on); laser tripwires are invisible until the scanner sweeps them. An alarm
 * turns the grid's drones loose (they live in `systems/Drones.ts` with every
 * other lockdown drone); a drone that spots you raises the alarm itself. An
 * alarm never kills you outright.
 */
export class Security {
  readonly cameras: CameraRef[] = [];
  readonly tripwires: TripwireRef[] = [];
  /** This grid's drones (also in the shared drone list). */
  readonly drones: Drone[] = [];
  alarm = 0;
  /** Highest camera meter this frame (for the HUD "being watched" pip). */
  watched = 0;
  active = true;
  onAlarm?: (reason: 'camera' | 'tripwire' | 'drone') => void;

  constructor(
    level: Level,
    private droneSys: Drones,
  ) {
    this.cameras.push(...level.cameras);
    this.tripwires.push(...level.tripwires);
    level.droneSpawns.forEach((s, i) => this.drones.push(droneSys.spawn(`${level.id}_${i}`, s.pos, level, 'security', s.light)));
  }

  /** Power restored: cameras go green, lasers drop, the drones dock. */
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
    for (const d of this.drones) this.droneSys.dock(d);
  }

  /** One of this grid's drones saw you. */
  owns(d: Drone): boolean {
    return this.drones.includes(d);
  }

  raise(reason: 'camera' | 'tripwire' | 'drone'): void {
    if (!this.active) return;
    const fresh = this.alarm <= 0;
    this.alarm = ALARM_TIME;
    if (fresh) this.onAlarm?.(reason);
    for (const d of this.drones) this.droneSys.hunt(d, ALARM_TIME);
  }

  update(dt: number, t: number, player: Player, lampOn: boolean, scanHits: (p: THREE.Vector3) => boolean, los: (a: THREE.Vector3, b: THREE.Vector3) => boolean, present: boolean): void {
    const st = stepped(t, 10);
    const pp = player.position;
    this.watched = 0;
    if (this.alarm > 0) {
      this.alarm -= dt;
      if (this.alarm <= 0)
        for (const d of this.drones) {
          d.alert = 0;
          if (d.mode === 'hunt') d.mode = 'patrol';
        }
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
  }
}
