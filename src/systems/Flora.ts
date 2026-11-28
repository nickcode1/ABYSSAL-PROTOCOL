import * as THREE from 'three';
import { CELL } from '../data/maps';
import { stepped } from '../graphics/materials';
import type { Player } from '../entities/Player';
import type { PodRef, VineRef } from '../world/build/bio';
import type { Level } from '../world/Level';
import { BurstParticles } from '../world/Particles';
import type { Station } from '../world/Station';

const POD_CYCLE = 7.5;
const POD_LIT_TRIGGER = 0.35;
const POD_COOLDOWN = 5.5;
const CLOUD_LIFE = 2.8;
const CLOUD_RADIUS = 2.3;
const SPORE_DRAIN = 32;
const VINE_HOLD = 1.3;
const LAMP_REACH = 10;

interface Cloud {
  pos: THREE.Vector3;
  life: number;
  hit: boolean;
}

/** Anything that can tell whether a point is inside the suit lamp's beam right now. */
export interface Beam {
  lit(p: THREE.Vector3, from: THREE.Vector3, range: number): boolean;
}

/**
 * The Bio-Lab's overgrowth, which has one rule the player learns by watching it:
 * light hurts it. Vines recoil from the lamp (and grow back once it leaves), so
 * you light your way through; spore pods burst when lit, so you keep the beam
 * off them, or set them off on purpose from a safe distance.
 */
export class Flora {
  readonly spores: BurstParticles;
  private vines: { level: Level; v: VineRef }[] = [];
  private pods: PodRef[] = [];
  private clouds: Cloud[] = [];
  /** Oxygen drain this frame from spore clouds (read by Hazards). */
  drain = 0;
  onRecoil?: (p: THREE.Vector3) => void;
  onBurst?: (p: THREE.Vector3, lit: boolean) => void;
  onSpored?: () => void;

  constructor(
    private station: Station,
    scene: THREE.Scene,
  ) {
    for (const l of station.levels) {
      for (const v of l.vines) this.vines.push({ level: l, v });
      this.pods.push(...l.pods);
    }
    this.spores = new BurstParticles(500, new THREE.Color(0xb46ae0), 0.42, 1.4, 0.15, false);
    scene.add(this.spores.points);
  }

  update(dt: number, t: number, player: Player, beam: Beam): void {
    const pp = player.position;
    this.drain = 0;

    for (const { level, v } of this.vines) {
      if (v.pos.distanceTo(pp) > 16) continue;
      const lit = beam.lit(v.pos, pp, LAMP_REACH) && this.station.lineOfSight(pp, v.pos);
      if (lit) {
        if (v.hold <= 0 && v.open < 0.1) this.onRecoil?.(v.pos);
        v.hold = VINE_HOLD;
      } else v.hold -= dt;
      const inside = Math.hypot(pp.x - v.pos.x, pp.z - v.pos.z) < CELL * 0.5 + player.radius + 0.1;
      const want = v.hold > 0 || (inside && v.open > 0.5) ? 1 : 0;
      v.open = want ? Math.min(1, v.open + dt * 3.2) : Math.max(0, v.open - dt * 1.1);
      level.setCellOpen(v.local[0], v.local[1], v.open > 0.55);
    }

    for (const pod of this.pods) {
      if (pod.pos.distanceTo(pp) > 22) continue;
      const st = stepped(t, 8);
      if (pod.cooldown > 0) {
        pod.cooldown -= dt;
        // Petals hang open just after a burst, then fold shut while it recharges.
        const opened = pod.cooldown > POD_COOLDOWN - 1.4;
        pod.bulb.scale.setScalar(opened ? 0.6 : 0.8);
        pod.spots.color.set(0x5a2a7a);
        for (const p of pod.petals) p.rotation.x = opened ? 0.4 : -0.9;
        continue;
      }
      pod.phase += dt;
      const lit = beam.lit(pod.pos, pp, LAMP_REACH) && this.station.lineOfSight(pp, pod.pos);
      pod.lit = lit ? pod.lit + dt : Math.max(0, pod.lit - dt * 2);
      const swell = pod.phase / POD_CYCLE;
      // Swells in a few chunky steps; quivers once it's lit.
      const shake = pod.lit > 0 ? (Math.floor(st * 10) % 2 ? 0.06 : -0.06) : 0;
      pod.bulb.scale.setScalar(0.85 + Math.floor(swell * 4) * 0.1 + Math.abs(shake));
      pod.bulb.rotation.z = shake;
      const glow = 0.8 + swell * 1.4 + (pod.lit > 0 ? 0.8 : 0);
      pod.spots.color.set(0xd08cff).multiplyScalar(glow);
      if (pod.lit >= POD_LIT_TRIGGER || pod.phase >= POD_CYCLE) {
        this.burst(pod, pod.lit >= POD_LIT_TRIGGER);
      }
    }

    // Spore clouds: a lingering violet fog that chokes your air supply.
    const emit = Math.floor(t * 30) !== Math.floor((t - dt) * 30);
    for (const c of this.clouds) {
      c.life -= dt;
      if (emit && c.life > 0.4)
        for (let i = 0; i < 4; i++) {
          const a = Math.random() * Math.PI * 2;
          const r = Math.random() * CLOUD_RADIUS;
          this.spores.emit(c.pos.x + Math.cos(a) * r, 0.3 + Math.random() * 1.6, c.pos.z + Math.sin(a) * r, (Math.random() - 0.5) * 0.6, 0.2 + Math.random() * 0.4, (Math.random() - 0.5) * 0.6, 1 + Math.random());
        }
      const d = Math.hypot(pp.x - c.pos.x, pp.z - c.pos.z);
      if (d < CLOUD_RADIUS && c.life > 0.3) {
        this.drain = Math.max(this.drain, SPORE_DRAIN);
        if (!c.hit) {
          c.hit = true;
          this.onSpored?.();
        }
      }
    }
    this.clouds = this.clouds.filter((c) => c.life > 0);
    this.spores.update(dt);
  }

  private burst(pod: PodRef, lit: boolean): void {
    pod.cooldown = POD_COOLDOWN;
    pod.phase = 0;
    pod.lit = 0;
    for (const p of pod.petals) p.rotation.x = 0.4;
    this.clouds.push({ pos: pod.pos.clone(), life: CLOUD_LIFE, hit: false });
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1 + Math.random() * 2.5;
      this.spores.emit(pod.pos.x, 0.9, pod.pos.z, Math.cos(a) * sp, 0.6 + Math.random() * 1.5, Math.sin(a) * sp, 1.2 + Math.random() * 0.8);
    }
    this.onBurst?.(pod.pos, lit);
  }

  resize(h: number): void {
    this.spores.resize(h);
  }
}
