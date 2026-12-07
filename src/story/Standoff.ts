import * as THREE from 'three';
import type { Game } from '../core/Game';
import { hashString, mulberry32, pick } from '../core/rng';
import { CRISES } from '../crisis/warden';
import type { CrisisDef, CrewState } from '../crisis/types';
import { CREW, type CrewId } from '../data/crew';
import { CELL, DOORS } from '../data/maps';
import type { DialogueTree } from '../data/dialogue';
import { STANDOFF_SITES, type StandoffSite } from '../data/standoffSites';
import { hdr, toon } from '../graphics/materials';
import type { DoorRef, Level } from '../world/Level';

/** Trust it takes to talk a frightened crew member down. */
export const STANDOFF_TRUST = 6;
/** Med-packs Vance can carry. */
export const MEDPACK_MAX = 2;

export type StandoffEnd = 'talk' | 'evidence' | 'around' | 'stun' | 'yield';

const SITES = STANDOFF_SITES;

/** Who can be at the hub when the beat lands (Mercer never leaves his glass; Bram is a machine). */
const CANDIDATES: CrewId[] = ['thorne', 'sato', 'sparks', 'rostova', 'toby'];
const PREFERRED: CrewState[] = ['frightened', 'compromised'];

/**
 * Crew under strain (docs/M6-BASELINE-THREATS.md §3.3, step 8). One crew member
 * per run, seeded from those the human layer marks frightened or compromised,
 * welds an Atrium bulkhead shut at an escalation beat and stands guard.
 *
 * Resolutions, never combat:
 * - **talk** (trust ≥ STANDOFF_TRUST): they cut their own weld and step aside;
 * - **evidence**: a confirmed journal entry that is really true answers their fear;
 * - **around**: take the long way round and cut the weld from the far side;
 * - **stun**: a welder discharge drops them (trust falls hard); then you cut the weld.
 *   A stunned crew member is injured until you use a med-pack on them.
 * Everything is a run flag (`standoff:<crew>:<site>`, `standoff_end:<how>`,
 * `standoff_open`, `standoff_down`, `standoff_healed`) so saves restore it.
 *
 * Med-packs (`medpack_a`, `medpack_b`, made at the M-1 bench once Rostova is
 * free) heal the injured crew member, or Vance with [H].
 */
export class Standoff {
  private atrium: Level;
  private props: THREE.Group;
  private seam: THREE.MeshBasicMaterial;
  private barked = false;

  constructor(private g: Game) {
    this.atrium = g.station.level('atrium');
    this.props = new THREE.Group();
    this.props.visible = false;
    this.atrium.group.add(this.props);
    this.seam = hdr(0xff8a3a, 2.2);
    this.registerWelds();
    g.state.bus.on('flag', (f) => this.onFlag(f));
  }

  private get s() {
    return this.g.state;
  }

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------

  /** The seeded standoff, once it has started. */
  get who(): { crew: CrewId; site: StandoffSite } | null {
    for (const f of this.s.flags) {
      const m = f.match(/^standoff:(\w+):([ys])$/);
      if (m) return { crew: m[1] as CrewId, site: m[2] as StandoffSite };
    }
    return null;
  }

  get ended(): StandoffEnd | null {
    for (const f of this.s.flags) if (f.startsWith('standoff_end:')) return f.slice('standoff_end:'.length) as StandoffEnd;
    return null;
  }

  /** Someone is guarding a welded door right now. */
  get active(): boolean {
    return !!this.who && !this.ended;
  }

  /** The crew member lies stunned and hurt (a med-pack restores them). */
  get injured(): CrewId | null {
    const w = this.who;
    return w && this.s.has('standoff_down') && !this.s.has('standoff_healed') ? w.crew : null;
  }

  /** Whether the standoff keeps this Atrium bulkhead welded shut. */
  welds(ch: string): boolean {
    const w = this.who;
    return !!w && SITES[w.site].door === ch && !this.s.has('standoff_open');
  }

  get medpacks(): number {
    return (this.s.has('medpack_a') ? 1 : 0) + (this.s.has('medpack_b') ? 1 : 0);
  }

  private door(site: StandoffSite): DoorRef {
    return this.atrium.doors.find((d) => d.ch === SITES[site].door)!;
  }

  private doorName(site: StandoffSite): string {
    return DOORS[SITES[site].door].label;
  }

  private short(id: CrewId): string {
    return CREW[id].short;
  }

  private stateOf(id: CrewId): CrewState {
    return this.s.crisis.human.states[id] ?? 'truthful';
  }

  /** A confirmed journal mark that really is part of this run's variant (not the planted one). */
  private trueConfirmed(): boolean {
    const def = CRISES[this.s.crisis.crisis] as CrisisDef;
    const v = def.variants.find((x) => x.id === this.s.crisis.variant);
    return !!v && v.evidence.some((e) => this.s.has(`mark:${e}:confirmed`));
  }

  private anyConfirmed(): boolean {
    for (const f of this.s.flags) if (/^mark:E\d:confirmed$/.test(f)) return true;
    return false;
  }

  // ---------------------------------------------------------------------------
  // The beat
  // ---------------------------------------------------------------------------

  /** The loop that makes both sites shortcuts: W-1 open, specimen and dock airlocks open, dock drained. */
  private loopClosed(): boolean {
    const s = this.s;
    return s.has('rostova_released') && s.has('z_open') && s.has('i_open') && s.has('dock_drained');
  }

  private tooLate(): boolean {
    const s = this.s;
    return s.has('warden_peak') || s.has('ev2_staged') || s.has('ev2_fired') || s.has('launched');
  }

  /** Who could be at the hub right now, frightened or compromised first. */
  private pickCrew(): CrewId | null {
    const g = this.g;
    const s = this.s;
    const mobile = (id: CrewId): boolean => {
      if (s.crisis.human.actor === id || g.story.finale.isTaken(id)) return false;
      if (id === 'rostova') return s.has('decon_done');
      if (id === 'sato') return s.has('sato_freed') && s.has('core_online');
      if (id === 'sparks') return s.has('north_power');
      if (id === 'thorne') return !g.story.thorneOnBridge();
      if (id === 'toby') return g.story.tobyOut();
      return false;
    };
    const pool = CANDIDATES.filter(mobile);
    if (!pool.length) return null;
    const rng = mulberry32(s.run.seed ^ hashString('standoff'));
    const preferred = pool.filter((id) => PREFERRED.includes(this.stateOf(id)));
    const strained = pool.filter((id) => this.stateOf(id) === 'mistaken');
    return pick(rng, preferred.length ? preferred : strained.length ? strained : pool);
  }

  /** Fires at the first escalation beat (stage 2+) once the loop exists, while Vance is out of the Atrium. */
  private tryStart(): void {
    const g = this.g;
    const s = this.s;
    if (this.who || s.stage < 2 || !this.loopClosed() || this.tooLate() || g.mode !== 'play') return;
    if (g.currentChunk?.id === 'atrium') return;
    const rng = mulberry32(s.run.seed ^ hashString('standoff-site'));
    const site: StandoffSite = pick(rng, ['y', 's'] as const);
    if (this.door(site).pos.distanceTo(g.player.position) < CELL * 1.6) return;
    const crew = this.pickCrew();
    if (!crew) return;
    s.setFlag(`standoff:${crew}:${site}`);
  }

  private begin(instant: boolean): void {
    const w = this.who;
    if (!w) return;
    const g = this.g;
    const def = SITES[w.site];
    const npc = g.npc(w.crew);
    g.schedules.hold(w.crew);
    const spot = this.atrium.cellCenter(def.stand[0], def.stand[1]);
    if (instant || this.injured) npc.position.copy(spot);
    npc.setBehaviour({ kind: 'route', stops: [{ x: spot.x, z: spot.z, wait: 999, face: def.face }] });
    npc.inert = !!this.injured;
    this.buildProps(w.site);
    if (this.welds(def.door)) this.atrium.closeDoor(def.door, true);
  }

  /** A shoved-over crate stack either side of the door and a glowing weld seam on it. */
  private buildProps(site: StandoffSite): void {
    this.props.clear();
    const def = SITES[site];
    const crate = toon({ color: 0x6b5a3e });
    def.crates.forEach(([c, r], i) => {
      const base = this.atrium.cellCenter(c, r);
      for (let k = 0; k < 2; k++) {
        const box = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 0.9), crate);
        box.position.set(base.x + (k ? 0.25 : -0.1), 0.35 + k * 0.7, base.z + (k ? -0.2 : 0.1));
        box.rotation.y = (i * 0.7 + k * 0.5) % 1.2;
        if (k) box.rotation.z = 0.25;
        box.castShadow = true;
        this.props.add(box);
      }
    });
    const d = this.door(site);
    const seam = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.0, 0.08), this.seam);
    seam.name = 'seam';
    seam.position.copy(d.pos).addScaledVector(d.facing, 0.35).setY(1.05);
    this.props.add(seam);
    this.props.visible = true;
  }

  private setSeam(on: boolean): void {
    const seam = this.props.getObjectByName('seam');
    if (seam) seam.visible = on;
  }

  // ---------------------------------------------------------------------------
  // Resolutions
  // ---------------------------------------------------------------------------

  private onFlag(f: string): void {
    const g = this.g;
    const s = this.s;
    const w = this.who;
    if (f.startsWith('standoff:') && w) {
      this.begin(false);
      g.audio.weldSeal();
      s.toast(`The ${this.doorName(w.site)} bulkhead just sealed. Someone welded it shut from the Atrium side.`, 'warn');
      s.chronicle.record('standoff', `${CREW[w.crew].name} welded the ${this.doorName(w.site)} bulkhead shut`, {}, { npc: w.crew });
      g.save();
      return;
    }
    if (!w) return;
    const name = CREW[w.crew].name;
    const door = this.doorName(w.site);
    switch (f) {
      case 'standoff_end:talk':
        s.chronicle.record('standoff', `Talked ${name} down at the ${door} bulkhead`, { empathy: 2 }, { npc: w.crew, trust: 3 });
        this.reopen(true);
        break;
      case 'standoff_end:evidence':
        s.chronicle.record('standoff', `Showed ${name} the evidence journal at the ${door} bulkhead`, { curiosity: 1, diligence: 1 }, { npc: w.crew, trust: 2 });
        this.reopen(true);
        break;
      case 'standoff_wrong':
        s.clearFlag('standoff_wrong');
        s.chronicle.adjustTrust(w.crew, -2);
        break;
      case 'standoff_stun':
        s.clearFlag('standoff_stun');
        this.stun();
        break;
      case 'standoff_healed':
        this.heal();
        break;
    }
  }

  /** Their weld comes off (they cut it themselves, or you cut it); they go back to their routine. */
  private reopen(theyCut: boolean): void {
    const g = this.g;
    const w = this.who!;
    this.s.setFlag('standoff_open');
    this.atrium.openDoor(SITES[w.site].door);
    this.setSeam(false);
    g.audio.doorOpen();
    if (theyCut) g.bark(w.crew, 'Fine. FINE. Go. I\'ll cut it.', 3);
    if (!this.injured) g.schedules.release(w.crew);
    g.save();
  }

  /** A welder discharge (from the dialogue, or aimed at them in the world): they drop. */
  private stun(): void {
    const g = this.g;
    const s = this.s;
    const w = this.who;
    if (!w || this.ended) return;
    const npc = g.npc(w.crew);
    g.welder.discharge(npc.position.clone().setY(1.1));
    g.audio.zap(0.9);
    g.rig.shake(0.25);
    s.setFlag('standoff_down');
    s.setFlag('standoff_end:stun');
    npc.inert = true;
    s.chronicle.record('standoff', `Stunned ${CREW[w.crew].name} with the welder at the ${this.doorName(w.site)} bulkhead`, { pressure: 3, recklessness: 1 }, { npc: w.crew, trust: -20 });
    s.toast(`${this.short(w.crew)} drops. The weld is still on the door — cut it yourself.`, 'warn');
    g.save();
  }

  private heal(): void {
    const g = this.g;
    const s = this.s;
    const w = this.who;
    if (!w) return;
    s.clearFlag(s.has('medpack_b') ? 'medpack_b' : 'medpack_a');
    g.npc(w.crew).inert = false;
    g.audio.medpack();
    s.chronicle.record('medpack', `Used a med-pack on ${CREW[w.crew].name}`, { empathy: 2 }, { npc: w.crew, trust: 6 });
    g.bark(w.crew, 'Ngh… you came back for me. After that.', 3.5);
    if (s.has('standoff_open')) g.schedules.release(w.crew);
    g.save();
  }

  /**
   * Called by the welder discharge: if the guard is in front, stun them.
   * Returns true when it hit (the caller skips its own burst).
   */
  tryStun(from: THREE.Vector3, dir: THREE.Vector3): boolean {
    const w = this.who;
    if (!w || !this.active) return false;
    const npc = this.g.npc(w.crew);
    const to = npc.position.clone().sub(from).setY(0);
    const d = to.length();
    if (d > 2.4 || to.normalize().dot(dir) < 0.6) return false;
    this.stun();
    return true;
  }

  /** Weld points: the far side (the long way round) while they guard it; the near side once they're down. */
  private registerWelds(): void {
    const g = this.g;
    for (const site of ['y', 's'] as StandoffSite[]) {
      const d = this.door(site);
      const side = (sign: 1 | -1) => () => {
        if (this.who?.site !== site || !this.welds(SITES[site].door)) return false;
        const rel = g.player.position.clone().sub(d.pos).dot(d.facing);
        return sign > 0 ? rel > 0 && this.s.has('standoff_down') : rel < 0;
      };
      g.welder.add({
        id: `standoff_far_${site}`,
        pos: d.pos.clone().addScaledVector(d.facing, -0.6).setY(1.0),
        label: 'CUT THE WELD',
        work: 2.2,
        enabled: side(-1),
        onComplete: () => this.cutFrom('far'),
      });
      g.welder.add({
        id: `standoff_near_${site}`,
        pos: d.pos.clone().addScaledVector(d.facing, 0.6).setY(1.0),
        label: 'CUT THE WELD',
        work: 2.2,
        enabled: side(1),
        onComplete: () => this.cutFrom('near'),
      });
    }
  }

  private cutFrom(side: 'far' | 'near'): void {
    const s = this.s;
    const w = this.who;
    if (!w || s.has('standoff_open')) return;
    if (side === 'far') {
      s.setFlag('standoff_end:around');
      s.chronicle.record('standoff', `Went the long way round and cut ${CREW[w.crew].name}'s weld from the far side`, { diligence: 1 }, { npc: w.crew });
      this.g.bark(w.crew, 'How did you— no. No, okay. You came round the long way. Okay.', 3.5);
    } else s.chronicle.record('standoff', `Cut the weld ${CREW[w.crew].name} put on the ${this.doorName(w.site)} bulkhead`, { diligence: 1 });
    this.reopen(false);
    for (const id of [`standoff_far_${w.site}`, `standoff_near_${w.site}`]) {
      const p = this.g.welder.find(id);
      if (p) p.done = true;
    }
  }

  // ---------------------------------------------------------------------------
  // Dialogue (Game.talkTo uses this tree instead of the crew member's own)
  // ---------------------------------------------------------------------------

  /** The interaction prompt for this crew member while the standoff concerns them. */
  label(id: CrewId): string | null {
    if (this.injured === id) return `Check on ${this.short(id)}`;
    if (this.active && this.who?.crew === id) return `Face ${this.short(id)}`;
    return null;
  }

  tree(id: CrewId): DialogueTree | null {
    const w = this.who;
    if (!w || w.crew !== id || !(this.active || this.injured === id)) return null;
    const door = this.doorName(w.site);
    const scared = this.stateOf(id) !== 'compromised';
    const away = w.site === 'y' ? 'the West Wing' : 'the dock';
    return {
      npc: id,
      start: () => (this.injured === id ? 'down' : 'guard'),
      nodes: {
        guard: {
          speaker: id,
          mood: scared ? 'nervous' : 'guarded',
          text: scared
            ? `Stay back, Vance. I welded the ${door} bulkhead. Whatever is loose in ${away} stays in ${away}. I've got a baton and I will use it.`
            : `The ${door} bulkhead stays shut. I was told to keep it shut, and I'm keeping it shut. Don't ask me who told me.`,
          choices: [
            {
              text: "It's me. You know me. Let me through.",
              tone: 'empathetic',
              next: 'yield_talk',
              when: (s) => s.chronicle.trustOf(id) >= STANDOFF_TRUST,
              effects: [{ type: 'flag', flag: 'standoff_end:talk' }],
            },
            {
              text: "It's me. You know me. Let me through.",
              tone: 'empathetic',
              next: 'refuse',
              when: (s) => s.chronicle.trustOf(id) < STANDOFF_TRUST,
            },
            {
              text: '[Evidence journal] Look. This is what is actually happening down here.',
              tone: 'pragmatic',
              next: 'yield_evidence',
              when: () => this.anyConfirmed() && this.trueConfirmed(),
              effects: [{ type: 'flag', flag: 'standoff_end:evidence' }],
            },
            {
              text: '[Evidence journal] Look. This is what is actually happening down here.',
              tone: 'pragmatic',
              next: 'evidence_wrong',
              when: () => this.anyConfirmed() && !this.trueConfirmed(),
              effects: [{ type: 'flag', flag: 'standoff_wrong' }],
            },
            {
              text: '[Welder] Raise the welder.',
              tone: 'blunt',
              next: 'threat',
              when: (s) => s.has('has_welder'),
            },
            { text: "I'll find another way round.", tone: 'pragmatic', next: null },
          ],
        },
        refuse: {
          speaker: id,
          mood: 'guarded',
          text: `I don't know you well enough for this. Show me you know what's going on, or go round. ${away === 'the dock' ? 'The trench gets you to the dock.' : 'The trench gets you to the specimen airlock.'}`,
          next: null,
        },
        yield_talk: {
          speaker: id,
          mood: 'tired',
          text: "...Yeah. Yeah, it's you. Okay. I'll cut it. Just — don't leave it open behind you.",
          next: null,
        },
        yield_evidence: {
          speaker: id,
          mood: 'tired',
          text: "That's... that matches. That's what I heard. So it's not coming through the door. Okay. Okay, I'll cut it.",
          next: null,
        },
        evidence_wrong: {
          speaker: id,
          mood: 'angry',
          text: "That's not what I saw. You're guessing, and you want me to bet my life on it. No.",
          next: null,
        },
        threat: {
          speaker: id,
          mood: 'angry',
          text: "Don't. Vance, don't you point that at me. I mean it.",
          choices: [
            { text: '[Discharge the welder]', tone: 'blunt', next: null, effects: [{ type: 'flag', flag: 'standoff_stun' }] },
            { text: 'Lower the welder.', tone: 'empathetic', next: null },
          ],
        },
        down: {
          speaker: id,
          mood: 'tired',
          text: (s) => `${this.short(id)} is out cold on the deck, breathing shallow. A scorch mark runs across the suit. ${s.has('medpack_a') || s.has('medpack_b') ? '' : 'You have no med-pack. The bench in closet M-1 can make one.'}`,
          choices: [
            {
              text: '[Med-pack] Patch them up.',
              tone: 'empathetic',
              next: null,
              when: (s) => s.has('medpack_a') || s.has('medpack_b'),
              effects: [{ type: 'flag', flag: 'standoff_healed' }],
            },
            { text: 'Leave them.', next: null },
          ],
        },
      },
    };
  }

  // ---------------------------------------------------------------------------
  // World and per frame
  // ---------------------------------------------------------------------------

  applyWorld(): void {
    const w = this.who;
    this.props.visible = false;
    if (!w) return;
    if (this.active || this.injured) this.begin(true);
    else {
      this.props.visible = false;
      this.g.npc(w.crew).inert = false;
    }
    if (this.props.visible) this.setSeam(this.welds(SITES[w.site].door));
    if (this.s.has('standoff_open')) for (const id of [`standoff_far_${w.site}`, `standoff_near_${w.site}`]) {
      const p = this.g.welder.find(id);
      if (p) p.done = true;
    }
  }

  update(): void {
    const g = this.g;
    const s = this.s;
    this.tryStart();
    const w = this.who;
    // The station is coming apart: whoever is guarding the door gives up and runs.
    if (w && !s.has('standoff_open') && this.tooLate()) {
      const guarding = this.active;
      if (guarding) s.setFlag('standoff_end:yield');
      this.reopen(guarding);
    }
    if (w && this.active && !this.barked) {
      const npc = g.npc(w.crew);
      if (npc.position.distanceTo(g.player.position) < 9) {
        this.barked = true;
        g.bark(w.crew, this.stateOf(w.crew) === 'compromised' ? 'That\'s close enough!' : 'Stay back! Nothing comes through this door!', 3.5);
      }
    }
    // Med-pack on yourself.
    g.hud.setMedpacks(this.medpacks, s.has('medpack_known'));
    if (g.mode === 'play' && g.input.wasPressed('KeyH')) this.useOnSelf();
  }

  private useOnSelf(): void {
    const g = this.g;
    const s = this.s;
    if (!this.medpacks) {
      if (s.has('medpack_known')) {
        g.audio.deny();
        s.toast('No med-packs. Make one at the M-1 bench.', 'warn');
      }
      return;
    }
    if (g.player.integrity >= 95) {
      g.audio.deny();
      s.toast('Suit integrity is fine. Save the med-pack.', 'info');
      return;
    }
    s.clearFlag(s.has('medpack_b') ? 'medpack_b' : 'medpack_a');
    g.player.integrity = 100;
    g.audio.medpack();
    s.chronicle.record('medpack', 'Used a med-pack on the suit', {}, { once: 'medpack_self' });
    s.toast('Med-pack: suit integrity restored.', 'success');
  }

  /** Developer panel: start the standoff now, wherever Vance is (still only once the loop exists). */
  devForce(): string {
    const w = this.who;
    if (w) return `already running: ${CREW[w.crew].short} at ${this.doorName(w.site)} (${this.ended ?? 'active'})`;
    if (!this.loopClosed()) return 'needs the dock loop first (jump to M4: dock drained)';
    const crew = this.pickCrew();
    if (!crew) return 'nobody is free to stand guard yet';
    const site: StandoffSite = pick(mulberry32(this.s.run.seed ^ hashString('standoff-site')), ['y', 's'] as const);
    this.s.setFlag(`standoff:${crew}:${site}`);
    return `${CREW[crew].short} welds ${this.doorName(site)}`;
  }

  /** Debug: act out a resolution (`?standoffdo=`). */
  debugDo(what: string): void {
    const s = this.s;
    if (what === 'talk') s.setFlag('standoff_end:talk');
    else if (what === 'evidence') s.setFlag('standoff_end:evidence');
    else if (what === 'stun') s.setFlag('standoff_stun');
    else if (what === 'far' || what === 'near') this.cutFrom(what);
    else if (what === 'heal') s.setFlag('standoff_healed');
    else if (what === 'self') this.useOnSelf();
  }

  /** Debug readout. */
  debug(): string {
    const w = this.who;
    if (!w) return 'standoff: none';
    return `standoff ${w.crew}@${this.doorName(w.site)} ${this.ended ?? 'active'}${this.injured ? ' DOWN' : ''}${this.s.has('standoff_open') ? ' open' : ' welded'} · trust ${this.s.chronicle.trustOf(w.crew)} · med ${this.medpacks}`;
  }
}
