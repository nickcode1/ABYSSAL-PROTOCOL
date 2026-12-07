import * as THREE from 'three';
import type { Game } from '../core/Game';
import { hashString } from '../core/rng';
import { mimicVoice } from '../crisis/outcome';
import { spikeWorks } from '../crisis/spike';
import type { CrisisDef } from '../crisis/types';
import { CRISES } from '../crisis/warden';
import { CREW, type CrewId } from '../data/crew';
import { HUMANS } from '../data/endings';
import { CELL, type ChunkId } from '../data/maps';
import type { TermLine, TermMenu } from '../ui/Terminal';
import type { DoorRef, Level } from '../world/Level';
import { hdr, toon } from '../graphics/materials';
import { PAL } from '../graphics/PixelTextureGenerator';

/** Hub bulkheads WARDEN cycles in a Lockdown peak. */
const CYCLE_DOORS = ['N', 'S', 'Y', 'D'];
const CYCLE_PERIOD = 3.6;

/** A hijacked fabrication arm on the bridge deck: a boom sweeping round its pivot. */
interface Arm {
  pivot: THREE.Vector3;
  boom: THREE.Group;
  tip: THREE.MeshBasicMaterial;
  ring: THREE.Mesh;
  angle: number;
  speed: number;
  reach: number;
  cooldown: number;
}

/**
 * The Command Bridge finale (docs/M5-WARDEN-09.md §3.5 beat 4, §3.7; step 10).
 *
 * - **Variant peak** (`warden_peak`): the moment the spike is assembled,
 *   WARDEN shows its hand. Scuttle: the dock re-floods and hub load jumps.
 *   Lockdown: hub bulkheads cycle shut and the Atrium bleeds O₂ until the
 *   pressure interlocks are overridden at the status console
 *   (`interlock_override`). Mimic: a crew member "confesses" over comms in a
 *   voice that isn't theirs, until the forgery is exposed by scanning the
 *   Comms terminal (`mimic_exposed`). The spike won't take until the peak's
 *   own requirement is met.
 * - **The bridge** (`bridge_open`): Thorne opens it if he trusts you
 *   (`bridge_open_thorne`, from his dialogue), or you cut the seal with the
 *   welder. Either way WARDEN turns the North Wing's drones on you.
 * - **Running the spike** at the bridge console: the right cipher ends it
 *   (`warden_down`). A wrong one triggers WARDEN's counter-move: hub load +1,
 *   you're thrown off the bridge and it seals, and one crew member is sealed
 *   in (`warden_took:<id>`). One retry (re-burn at the bench); a second
 *   failure burns the spike out (`warden_flee`): only escape is left.
 */
export class Finale {
  private atrium: Level;
  private north: Level;
  private bridgeDoor: DoorRef | null;
  private cycleT = 0;
  private cycleShut = false;
  private outcome: 'win' | 'fail' | null = null;
  private arms: Arm[] = [];

  constructor(private g: Game) {
    this.atrium = g.station.level('atrium');
    this.north = g.station.level('north');
    this.bridgeDoor = this.north.doors.find((d) => d.ch === 'F') ?? null;
    this.register();
    this.buildArms();
    g.state.bus.on('flag', (f) => {
      if (f === 'spike_assembled') g.after(4, () => this.peak());
      if (f === 'bridge_open_thorne') this.openBridge('thorne');
      if (f === 'interlock_override') this.endCycling();
    });
  }

  private get s() {
    return this.g.state;
  }

  private get variant(): string {
    return this.s.crisis.variant;
  }

  private get peaked(): boolean {
    return this.s.has('warden_peak');
  }

  private get resolved(): boolean {
    return this.s.has('warden_down') || this.s.has('warden_flee');
  }

  private variantName(id: string): string {
    return (CRISES[this.s.crisis.crisis] as CrisisDef).variants.find((v) => v.id === id)?.name ?? id;
  }

  /** What still stands between the spike and the core (null: nothing). */
  private blocker(): string | null {
    if (!this.peaked || this.resolved) return null;
    if (this.variant === 'lockdown' && !this.s.has('interlock_override')) return 'WARDEN STILL HOLDS THE PRESSURE INTERLOCKS. OVERRIDE THEM MANUALLY (ATRIUM STATUS CONSOLE).';
    if (this.variant === 'mimic' && !this.s.has('mimic_exposed')) return 'THE CREW ARE ACTING ON A FORGED CONFESSION. EXPOSE IT ON COMMS FIRST, OR THE SPIKE WILL NOT HOLD.';
    return null;
  }

  objective(): string | null {
    const s = this.s;
    if (this.resolved || !s.has('spike_known')) return null;
    if (s.has('spike_failed_1') && !s.has('spike_assembled')) return 'The spike failed. Re-lock your diagnosis and re-burn the cipher at the M-1 bench (one try left)';
    if (!s.has('spike_assembled')) return null;
    if (this.peaked && this.variant === 'lockdown' && !s.has('interlock_override')) return 'WARDEN is cycling the bulkheads and bleeding the air — override the pressure interlocks at the Atrium status console';
    if (this.peaked && this.variant === 'mimic' && !s.has('mimic_exposed')) return 'Expose the forged confession — scan the Comms terminal (North Wing) in SIGNAL mode';
    if (!s.has('bridge_open')) return 'Get onto the Command Bridge (North Wing): ask Thorne for his clearance, or cut the door seal with the welder';
    return "Run the spike at the bridge console — WARDEN-09's core";
  }

  // ---------------------------------------------------------------------------
  // Beat 4: the variant peak
  // ---------------------------------------------------------------------------

  private peak(): void {
    const g = this.g;
    const s = this.s;
    if (this.resolved || !s.setFlag('warden_peak')) return;
    s.chronicle.record('warden', `WARDEN-09 peaked (${this.variant})`, {});
    g.rig.shake(0.6);
    g.audio.sting('peak');
    g.audio.impact(0.8);
    const w = g.story.warden;
    if (this.variant === 'scuttle') {
      w.say(w.lines.peak.scuttle);
      s.advanceStage('BALLAST VENTS OPEN');
      g.after(3, () => s.toast('Far below, ballast vents bang open. The dock is flooding again.', 'alert'));
    } else if (this.variant === 'lockdown') {
      w.say(w.lines.peak.lockdown);
      s.advanceStage('BULKHEADS CYCLING');
      g.after(3, () => s.toast('The hub bulkheads start slamming on a cycle. The Atrium air tastes thin.', 'alert'));
    } else {
      const who = this.mimicVoice();
      w.say(w.lines.peak.mimic);
      g.after(4, () => {
        g.audio.wardenVoice(12);
        s.toast(`COMMS, ${CREW[who].name}'s voice: "It was me. I set the charge in Bay 04. I'm sorry. Don't trust the contractor."`, 'alert');
      });
      g.after(10, () => s.toast("Over the intercoms, the crew start shouting at each other. That wasn't how they talk.", 'warn'));
    }
    this.applyPeak();
    g.story.refreshObjective();
    g.save();
  }

  /** The crew member whose voice WARDEN borrows: a truthful one, never the actor (seeded). */
  private mimicVoice(): CrewId {
    return mimicVoice(this.s.run.seed, this.s.crisis, HUMANS);
  }

  /** The lasting effects of a peak (also rebuilt after a load). */
  private applyPeak(): void {
    if (!this.peaked || this.resolved) return;
    if (this.variant === 'scuttle') this.g.station.level('south').setFlood(1);
    if (this.variant === 'lockdown' && !this.s.has('interlock_override')) {
      const b = this.atrium.bounds();
      this.g.interference.add({
        id: 'lockdown_air',
        pos: new THREE.Vector3((b.min.x + b.max.x) / 2, 0, (b.min.y + b.max.y) / 2),
        radius: 30,
        strength: 0.35,
        drain: 2.2,
        enabled: () => !this.s.has('interlock_override') && !this.s.has('warden_down'),
      });
    }
  }

  private endCycling(): void {
    for (const ch of CYCLE_DOORS) if (this.wasOpen(ch)) this.atrium.openDoor(ch);
    this.cycleShut = false;
    this.g.audio.doorOpen();
    this.s.toast('Pressure interlocks overridden. The bulkheads lock open; the air vents stop hissing.', 'success');
    this.g.story.refreshObjective();
    this.g.save();
  }

  /** Was this hub bulkhead open before WARDEN started cycling it (from story flags)? */
  private wasOpen(ch: string): boolean {
    const s = this.s;
    if (ch === 'N') return s.has('north_equalised') && (!s.has('warden_beat2') || s.has('north_power'));
    if (this.g.story?.standoff?.welds(ch)) return false;
    if (ch === 'S') return s.has('dock_drained');
    if (ch === 'Y') return s.has('rostova_released');
    if (ch === 'D') return s.has('conduit_welded');
    return false;
  }

  // ---------------------------------------------------------------------------
  // The bridge
  // ---------------------------------------------------------------------------

  private register(): void {
    const g = this.g;
    const s = this.s;
    const door = this.bridgeDoor;
    if (door) {
      g.welder.add({
        id: 'bridge_seal',
        pos: this.north.cellCenter(18, 9.6, 1.2),
        label: 'BRIDGE DOOR SEAL',
        work: 3.2,
        enabled: () => s.has('spike_assembled') && !s.has('bridge_open') && !this.resolved,
        onComplete: () => this.openBridge('forced'),
      });
    }
    const core = this.north.consoles.get('e');
    if (core)
      g.interactions.add({
        id: 'warden-core',
        position: core.pos.clone().add(new THREE.Vector3(0, 0, 0.8)),
        range: 2.3,
        promptHeight: 2.2,
        label: () => (s.has('warden_down') ? 'Bridge console (WARDEN-09 offline)' : 'WARDEN-09 core · manual override'),
        enabled: () => s.has('bridge_open'),
        onInteract: () => this.openCore(),
      });
    // Mimic: the "confession" came through the comms switch; its voiceprint gives it away under SIGNAL.
    const comms = this.north.consoles.get('C');
    if (comms)
      g.addScannable({
        id: 'mimic-forgery',
        points: [comms.pos.clone().setY(1)],
        need: 2.0,
        mode: 'SIGNAL_LOGIC',
        enabled: () => this.peaked && this.variant === 'mimic' && !s.has('mimic_exposed') && !this.resolved,
        onReveal: () => {
          s.setFlag('mimic_exposed');
          s.chronicle.record('evidence', 'Exposed the forged confession', { diligence: 2 });
          s.addNote('mimic_exposed', 'The confession was forged', 'The "confession" on comms has no keyed microphone anywhere on the station. Its carrier comes straight out of the WARDEN core, and the voiceprint is stitched from old intercom logs.');
          g.audio.uiConfirm();
          s.toast('Forgery exposed: the confession came out of the WARDEN core. You patch the proof onto every intercom. The shouting stops.', 'success');
          g.story.refreshObjective();
          g.save();
        },
      });
  }

  /** Atrium status console item (Lockdown peak only). */
  statusItems(): TermMenu['items'] {
    if (!this.peaked || this.variant !== 'lockdown' || this.s.has('interlock_override') || this.resolved) return [];
    return [
      {
        label: 'MANUAL PRESSURE-INTERLOCK OVERRIDE',
        run: (): TermLine[] => {
          if (this.s.has('interlock_override')) return [{ text: 'INTERLOCKS ALREADY OVERRIDDEN.', cls: 'dimln' }];
          this.s.setFlag('interlock_override');
          this.s.chronicle.record('warden', 'Overrode the pressure interlocks by hand', { diligence: 1 });
          return [{ text: '> SEVERING WARDEN-09 FROM BULKHEAD CONTROLLER ... OK' }, { text: '> HUB BULKHEADS LOCKED OPEN · ATMOSPHERE VENTING HALTED' }];
        },
      },
    ];
  }

  private openBridge(via: 'thorne' | 'forced'): void {
    const g = this.g;
    const s = this.s;
    if (!s.setFlag('bridge_open')) return;
    s.setFlag(`bridge_via_${via}`);
    this.north.openDoor('F');
    g.audio.doorOpen();
    g.rig.shake(0.3);
    if (via === 'forced') {
      s.chronicle.record('warden', 'Cut the bridge door seal', { recklessness: 1, pressure: 1 }, { npc: 'thorne', trust: -6 });
      s.toast('The bridge door seal parts with a bang. The door grinds open.', 'success');
    } else {
      s.chronicle.record('warden', 'Thorne opened the bridge', {}, { npc: 'thorne', trust: 2 });
      s.toast('Somewhere above, a clearance-five chime. The bridge door slides open.', 'success');
    }
    g.story.warden.say(g.story.warden.lines.bridgeOpened, 1.5);
    g.story.warden.say(g.story.warden.lines.armsWake, 7);
    g.audio.sting('warden');
    g.after(2.5, () => g.story.lockdown.rouse('north', false));
    g.story.refreshObjective();
    g.save();
  }

  // ---------------------------------------------------------------------------
  // Running the spike
  // ---------------------------------------------------------------------------

  private openCore(): void {
    const g = this.g;
    const s = this.s;
    this.outcome = null;
    const cipher = g.story.spike.cipher;
    const menu: TermMenu = {
      title: 'WARDEN-09 · CONTAINMENT CORE — MANUAL OVERRIDE',
      theme: s.has('warden_down') ? undefined : 'warden',
      items: [
        {
          label: 'CORE STATUS',
          run: (): TermLine[] =>
            s.has('warden_down')
              ? [{ text: 'PROTOCOL ......... NONE' }, { text: 'CORE ............. COLD' }, { text: '> It is just a machine again.', cls: 'dimln' }]
              : [
                  { text: 'PROTOCOL ......... ACTIVE · [WITHHELD FROM OPERATOR]', cls: 'bad' },
                  { text: 'AUTHORITY ........ BULKHEADS · BALLAST · COMMS · DRONES', cls: 'warn' },
                  { text: `SPIKE PORT ....... ${cipher ? `SPIKE SEATED · CIPHER ${this.variantName(cipher).toUpperCase()}` : 'EMPTY'}`, cls: cipher ? undefined : 'dimln' },
                  { text: `RETRIES .......... ${s.has('spike_failed_1') ? '0' : '1'}`, cls: 'dimln' },
                ],
        },
        {
          label: 'RUN DECRYPTION SPIKE',
          run: (): TermLine[] => {
            if (s.has('warden_down')) return [{ text: 'NOTHING LEFT TO KILL.', cls: 'dimln' }];
            if (s.has('warden_flee')) return [{ text: 'THE SPIKE IS SLAG. THERE IS NOTHING TO RUN.', cls: 'bad' }];
            if (!cipher) return [{ text: 'NO SPIKE SEATED. ASSEMBLE IT AT THE M-1 BENCH.', cls: 'warn' }];
            if (this.outcome) return [{ text: 'ALREADY RUN.', cls: 'dimln' }];
            const block = this.blocker();
            if (block) return [{ text: block, cls: 'warn' }];
            const ok = spikeWorks(s.crisis, cipher);
            this.outcome = ok ? 'win' : 'fail';
            g.rig.shake(0.5);
            g.audio.coreStart();
            return [
              { text: '> SEATING SPIKE IN CORE PORT ........ OK' },
              { text: '> HANDSHAKE ......................... OK' },
              { text: `> INJECTING CIPHER: ${this.variantName(cipher).toUpperCase()}` },
              { text: '' },
              ok ? { text: '! PROTOCOL DECRYPTED. TERMINATING ...', cls: 'warn' } : { text: '! CIPHER REJECTED. PROTOCOL MISMATCH.', cls: 'bad' },
              { text: '' },
              { text: '[LOG OFF]', cls: 'dimln' },
            ];
          },
        },
      ],
    };
    g.openModal('terminal');
    g.terminal.open(menu, () => {
      g.closeModal();
      if (this.outcome === 'win') this.win();
      else if (this.outcome === 'fail') this.fail();
    });
  }

  private win(): void {
    const g = this.g;
    const s = this.s;
    s.setFlag('warden_down');
    g.audio.sting('win');
    s.chronicle.record('warden', `Killed WARDEN-09's protocol (${this.variant})`, { diligence: 2 });
    g.audio.coreStart();
    g.rig.shake(0.8);
    g.story.warden.say(g.story.warden.lines.win, 0.6);
    g.after(6, () => {
      this.standDown();
      s.toast('WARDEN-09 is down. Lights stutter back across the station. Doors unlock. Somewhere, someone laughs out loud.', 'success');
      g.story.refreshObjective();
      g.save();
    });
    g.save();
  }

  /** Everything WARDEN was doing stops (also used on load). */
  private standDown(): void {
    const g = this.g;
    const s = this.s;
    for (const f of s.flags) if (f.startsWith('warden_beat3:')) g.station.level(f.slice('warden_beat3:'.length) as ChunkId).setBlackout(false);
    if (s.has('dock_drained')) g.station.level('south').setFlood(2);
    for (const ch of CYCLE_DOORS) if (this.wasOpen(ch)) this.atrium.openDoor(ch, true);
    this.cycleShut = false;
    for (const f of s.flags)
      if (f.startsWith('warden_took:')) {
        const id = f.slice('warden_took:'.length) as CrewId;
        g.schedules.release(id);
      }
  }

  private fail(): void {
    const g = this.g;
    const s = this.s;
    const second = s.has('spike_failed_1');
    s.setFlag(second ? 'spike_failed_2' : 'spike_failed_1');
    s.chronicle.record('warden', `The spike failed (${second ? 'second' : 'first'} attempt)`, { recklessness: 1 });
    // The cipher is burned off; the parts survive the first failure.
    for (const f of [...s.flags]) if (f.startsWith('spike_cipher:')) s.clearFlag(f);
    s.clearFlag('spike_assembled');
    if (second) s.setFlag('warden_flee');
    g.audio.alarm();
    g.rig.shake(0.9);
    s.advanceStage('WARDEN COUNTER-MOVE');
    g.audio.sting('fail');
    g.story.warden.say(second ? g.story.warden.lines.fail2 : g.story.warden.lines.fail1, 0.4);
    // Halon on the bridge: Vance staggers out and the door seals behind them.
    g.after(1.2, () => {
      g.player.position.copy(this.north.cellCenter(18, 10.6));
      g.player.velocity.set(0, 0, 0);
      g.rig.snapTo(g.player.position);
      this.sealBridge();
      g.audio.impact(0.6);
    });
    g.after(3.5, () => this.takeSomeone());
    g.after(5, () => {
      s.toast(second ? 'The spike is slag. WARDEN-09 cannot be stopped from here. Get to the sub.' : 'The spike burned out its cipher. The parts survived: re-lock your diagnosis and re-burn it at the M-1 bench. One more try.', 'alert');
      g.story.refreshObjective();
      g.save();
    });
  }

  private sealBridge(): void {
    const s = this.s;
    s.clearFlag('bridge_open');
    s.clearFlag('bridge_open_thorne');
    s.clearFlag('bridge_via_thorne');
    s.clearFlag('bridge_via_forced');
    this.north.closeDoor('F');
    const seal = this.g.welder.find('bridge_seal');
    if (seal) {
      seal.done = false;
      seal.progress = 0;
    }
  }

  /** WARDEN seals one crew member in where they stand (seeded; released if WARDEN goes down). */
  private takeSomeone(): void {
    const s = this.s;
    const free = HUMANS.filter((id) => !s.has(`warden_took:${id}`));
    if (!free.length) return;
    const met = free.filter((id) => s.metCrew.has(id));
    const pool = met.length ? met : free;
    const id = pool[hashString(`${s.run.seed}:took:${s.has('spike_failed_2') ? 2 : 1}`) % pool.length];
    s.setFlag(`warden_took:${id}`);
    this.holdInPlace(id);
    s.toast(`PA: "${CREW[id].name} has been placed in protective containment." Somewhere, a door seals with ${CREW[id].short} behind it.`, 'alert');
  }

  private holdInPlace(id: CrewId): void {
    const npc = this.g.npc(id);
    this.g.schedules.hold(id);
    npc.setBehaviour({ kind: 'schedule', points: [{ x: npc.position.x, z: npc.position.z, wait: 99 }] });
  }

  /** Sealed in by WARDEN and not yet released. */
  isTaken(id: CrewId): boolean {
    return this.s.has(`warden_took:${id}`) && !this.s.has('warden_down');
  }

  // ---------------------------------------------------------------------------
  // Hijacked fabrication arms on the bridge deck
  // ---------------------------------------------------------------------------

  /** Two arms between the bridge door and the core console: idle until the bridge opens, sweeping while WARDEN holds it. */
  private buildArms(): void {
    const n = this.north;
    const spec: [number, number, number, number][] = [
      [18, 6, 1.1, 2.6],
      [16, 3, -1.45, 2.3],
    ];
    for (const [c, r, speed, reach] of spec) {
      const pivot = n.cellCenter(c, r);
      const base = new THREE.Group();
      base.position.copy(pivot);
      const dark = toon({ color: 0x283333 });
      const steel = toon({ color: 0x8e9c98 });
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.42, 0.4, 8), dark);
      foot.position.y = 0.2;
      const mast = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.9, 0.2), steel);
      mast.position.y = 0.85;
      const boom = new THREE.Group();
      boom.position.y = 1.25;
      const beam = new THREE.Mesh(new THREE.BoxGeometry(reach, 0.16, 0.2), toon({ color: 0x7d5530 }));
      beam.position.x = reach / 2;
      const claw = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.3, 0.34), dark);
      claw.position.set(reach, -0.08, 0);
      const tip = hdr(PAL.amber2, 2.2);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.1), tip);
      lamp.position.set(reach, 0.12, 0);
      for (const m of [foot, mast, beam, claw]) m.castShadow = true;
      boom.add(beam, claw, lamp);
      base.add(foot, mast, boom);
      // Its reach, painted faintly on the deck while it is live.
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(reach - 0.08, reach + 0.08, 40).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0xb87d3b, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      ring.position.set(pivot.x, 0.05, pivot.z);
      ring.visible = false;
      n.group.add(base, ring);
      this.arms.push({ pivot, boom, tip, ring, angle: c * 0.7, speed, reach, cooldown: 0 });
    }
  }

  private updateArms(dt: number): void {
    const g = this.g;
    const s = this.s;
    const live = s.has('bridge_open') && !s.has('warden_down') && !s.has('warden_flee');
    const here = g.currentChunk?.id === 'north';
    const p = g.player.position;
    for (const a of this.arms) {
      a.ring.visible = live;
      a.cooldown = Math.max(0, a.cooldown - dt);
      if (!live) {
        // Idle: folded in; after WARDEN dies, slumped.
        a.boom.rotation.z = s.has('warden_down') ? -0.45 : 0;
        a.tip.color.set(s.has('warden_down') ? 0x1a0f08 : PAL.amber2).multiplyScalar(s.has('warden_down') ? 1 : 0.6);
        continue;
      }
      a.angle += a.speed * dt;
      a.boom.rotation.set(0, a.angle, 0);
      const dir = new THREE.Vector3(Math.cos(a.angle), 0, -Math.sin(a.angle));
      const d = Math.hypot(p.x - a.pivot.x, p.z - a.pivot.z);
      const near = d < a.reach + 1.5;
      a.tip.color.set(PAL.amber2).multiplyScalar(Math.floor(g.t * (near ? 8 : 3)) % 2 ? 2.6 : 0.5);
      if (!here || a.cooldown > 0) continue;
      // Distance from the diver to the boom (a segment from the pivot to the tip).
      const k = THREE.MathUtils.clamp((p.x - a.pivot.x) * dir.x + (p.z - a.pivot.z) * dir.z, 0, a.reach);
      const cx = a.pivot.x + dir.x * k;
      const cz = a.pivot.z + dir.z * k;
      if (k > 0.4 && Math.hypot(p.x - cx, p.z - cz) < 0.55) {
        a.cooldown = 1.1;
        // Swept aside: pushed along the swing, away from the boom.
        const from = new THREE.Vector3(cx, 0, cz).addScaledVector(new THREE.Vector3(-dir.z, 0, dir.x), -Math.sign(a.speed) * 0.6);
        g.player.knockback(from, 9, 12);
        g.audio.impact(0.45);
        g.audio.zap(0.4);
        g.rig.shake(0.3);
        s.chronicle.record('hazard', 'Swatted by a fabrication arm', { recklessness: 1 }, { once: 'arm_hit' });
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Per frame and on load
  // ---------------------------------------------------------------------------

  update(dt: number): void {
    this.updateArms(dt);
    const s = this.s;
    if (!(this.peaked && this.variant === 'lockdown') || s.has('interlock_override') || this.resolved) return;
    this.cycleT -= dt;
    if (this.cycleT > 0) return;
    this.cycleT = CYCLE_PERIOD;
    this.cycleShut = !this.cycleShut;
    const p = this.g.player.position;
    let moved = false;
    for (const ch of CYCLE_DOORS) {
      if (!this.wasOpen(ch)) continue;
      const d = this.atrium.doors.find((x) => x.ch === ch);
      if (!d) continue;
      if (this.cycleShut) {
        // Never slam a door on the diver: a bulkhead you're standing in stays open this cycle.
        if (d.pos.distanceTo(p) < CELL * 1.4) continue;
        this.atrium.closeDoor(ch);
      } else this.atrium.openDoor(ch);
      moved = true;
    }
    if (moved && this.g.currentChunk?.id === 'atrium') this.g.audio.impact(0.25);
  }

  applyWorld(): void {
    const s = this.s;
    if (s.has('bridge_open')) {
      this.north.openDoor('F', true);
      if (!s.has('warden_down')) this.g.story.lockdown.rouse('north', true);
    }
    if (s.has('warden_down')) this.standDown();
    else {
      this.applyPeak();
      for (const id of HUMANS) if (s.has(`warden_took:${id}`)) this.holdInPlace(id);
    }
  }

  /** Debug (?spikerun=N): run the seated spike as the core console would, blockers included. */
  debugRun(): void {
    const cipher = this.g.story.spike.cipher;
    const block = this.blocker();
    if (!cipher || block || this.resolved) {
      this.s.toast(`debug spike: ${!cipher ? 'no cipher seated' : block ?? 'already resolved'}`, 'warn');
      return;
    }
    if (spikeWorks(this.s.crisis, cipher)) this.win();
    else this.fail();
  }

  debugReadout(): string {
    const s = this.s;
    return `peak=${this.peaked ? this.variant : 'no'} bridge=${s.has('bridge_open') ? 'open' : 'shut'} fails=${s.has('spike_failed_2') ? 2 : s.has('spike_failed_1') ? 1 : 0}${s.has('warden_down') ? ' DOWN' : s.has('warden_flee') ? ' FLEE' : ''}`;
  }
}
