import * as THREE from 'three';
import type { Game } from '../core/Game';
import { CREW, type CrewId } from '../data/crew';
import { conduitTrace } from '../data/truth';
import { nightOf } from '../data/interview';
import { hdr, toon } from '../graphics/materials';
import { PAL, PixelTextureGenerator as Pix } from '../graphics/PixelTextureGenerator';
import type { TermLine } from '../ui/Terminal';
import type { Level } from '../world/Level';

/** The two live sabotage events. Each is staged by the saboteur walking to the site, so it can be witnessed. */
export type EventId = 'ev1' | 'ev2';

const EVENT: Record<EventId, { name: string; where: string }> = {
  ev1: { name: 'the CO₂ scrubber', where: 'the Atrium scrubber' },
  ev2: { name: 'the cradle clamps', where: 'dock control' },
};

/** Something only the saboteur would drop at the clamp controls (the second event's physical trace). */
const DROPPED: Record<CrewId, string> = {
  thorne: 'a brass keycard clip, its card removed',
  sato: 'a heat-scarred nozzle cap from a welding pack',
  mercer: 'a sealed sample vial with a violet residue inside',
  sparks: 'a headset ear-pad, the foam still warm',
  rostova: '',
  toby: '',
  bram: '',
};

const CLEARANCE: Record<CrewId, string> = { thorne: '5 (DIRECTOR)', mercer: '4 (SCIENCE)', sato: '3 (ENGINEERING)', sparks: '3 (SECURITY)', rostova: '4', toby: '1', bram: '—' };

/**
 * Milestone 4: getting the escape sub ready, the saboteur's last two moves,
 * and the call to board. Readiness is event-driven like everything else:
 * charging the battery provokes the scrubber sabotage; having everything
 * ready provokes the cradle lockdown, which pushes the hub to collapse.
 */
export class Endgame {
  private south: Level;
  private atrium: Level;
  private pending: { ev: EventId; site: THREE.Vector3; deadline: number } | null = null;
  private valvePos: THREE.Vector3;
  private clampPlates: THREE.Vector3[];
  private scrubberPos: THREE.Vector3;
  private valveWheel: THREE.Object3D;

  constructor(private g: Game) {
    this.south = g.station.level('south');
    this.atrium = g.station.level('atrium');
    const sub = this.south.sub!.pos;
    this.clampPlates = [new THREE.Vector3(sub.x - 3, 0.9, sub.z - 4.6), new THREE.Vector3(sub.x + 3, 0.9, sub.z - 4.6)];
    // The atrium's pressure tank by the north wall doubles as the CO₂ scrubber.
    this.scrubberPos = this.atrium.cellCenter(23, 1, 0);
    this.valvePos = new THREE.Vector3(-1.15, 1.4, this.south.wz(16));
    this.valveWheel = this.buildValve();
    this.buildClampPlates();
    this.register();
    g.state.bus.on('flag', (f) => this.onFlag(f));
  }

  private get s() {
    return this.g.state;
  }

  // ---------------------------------------------------------------------------
  // Objectives & world state
  // ---------------------------------------------------------------------------

  objective(): string | null {
    const s = this.s;
    if (!s.has('m3a_done')) return null;
    if (s.has('clamps_released')) return 'Board the escape sub — decide who goes (6 seats)';
    if (s.has('ev2_fired')) return `HUB COLLAPSING — release the cradle clamps: tether both clamp plates (${this.clampsDone()}/2)`;
    if (s.has('ev1_fired') && !s.has('ev1_fixed')) return 'SABOTAGE — weld the CO₂ scrubber line in the Atrium (and look for what was left behind)';
    if (!s.has('sub_charging')) {
      const asked = ['thorne', 'sato', 'mercer', 'sparks'].filter((id) => s.has(`heard_alibi_${id}`)).length;
      return asked < 4 ? `Investigate (alibis ${asked}/4 · Tab), then start the sub's battery charge at dock control` : "Start the escape sub's battery charge at dock control";
    }
    const missing: string[] = [];
    if (!s.has('ballast_filled')) missing.push('ballast (intake valve on the dock\'s outer hull — from the trench)');
    for (const [f, who, code] of [
      ['code_alpha', 'Thorne', 'Alpha'],
      ['code_beta', 'Sato', 'Beta'],
      ['code_gamma', 'Mercer', 'Gamma'],
    ] as const)
      if (!s.has(f)) missing.push(`Code ${code} (${who})`);
    return missing.length ? `Ready the sub — still needed: ${missing.join(' · ')}` : 'The sub is ready. Something is wrong at dock control...';
  }

  applyWorld(_instant: boolean): void {
    const s = this.s;
    if (s.has('ballast_filled')) this.valveWheel.rotation.z = Math.PI / 2;
    if (s.has('ev1_fired') && !s.has('ev1_fixed')) this.atrium.consoles.get('C')!.mode = 'alert';
    if (s.has('ev1_fixed')) this.markWeld('scrubber');
    if (s.has('ev2_fired')) this.south.consoles.get('C')!.mode = 'alert';
    if (s.has('clamps_released')) this.south.consoles.get('C')!.mode = 'ok';
  }

  update(_dt: number): void {
    const g = this.g;
    // A staged sabotage fires when the saboteur reaches the site (or gives up walking).
    if (this.pending) {
      const sab = g.npc(this.s.run.saboteur);
      if (sab.position.distanceTo(this.pending.site) < 2.4 || g.t > this.pending.deadline) {
        const ev = this.pending.ev;
        this.pending = null;
        this.fire(ev);
      }
    }
  }

  /** Extra O₂ drain while the Atrium scrubber is down (only inside the Atrium). */
  drain(level: Level | null): number {
    return level?.id === 'atrium' && this.s.has('ev1_fired') && !this.s.has('ev1_fixed') ? 1.4 : 0;
  }

  /** Whether the crew should gather at the dock (Schedules reads this). */
  get boardingCall(): boolean {
    return this.s.has('ev2_fired');
  }

  // ---------------------------------------------------------------------------

  private register(): void {
    const g = this.g;
    const s = this.s;
    g.tether.add({
      id: 'ballast-valve',
      pos: () => this.valvePos,
      label: 'BALLAST INTAKE',
      enabled: () => s.has('sub_charging') && !s.has('ballast_filled'),
      onLatch: () => g.after(0.2, () => this.ballast()),
    });
    this.clampPlates.forEach((p, i) =>
      g.tether.add({
        id: `clamp-${i}`,
        pos: () => p,
        label: 'CLAMP RELEASE',
        enabled: () => s.has('ev2_fired') && !s.has(`clamp_${i}`),
        onLatch: () => g.after(0.2, () => this.clamp(i)),
      }),
    );
    // Scrubber: weld the cut line; scan the panel for what the saboteur left.
    g.welder.add({
      id: 'scrubber',
      pos: this.scrubberPos.clone().setY(1.0).add(new THREE.Vector3(0, 0, 0.9)),
      label: 'CO₂ SCRUBBER LINE',
      work: 1.6,
      enabled: () => s.has('ev1_fired') && !s.has('ev1_fixed'),
      onComplete: () => this.scrubberFixed(),
    });
    g.addScannable({
      id: 'scrubber-panel',
      points: [this.scrubberPos.clone().add(new THREE.Vector3(0, 0, 1))],
      need: 0.9,
      enabled: () => s.has('ev1_fired'),
      onReveal: () => this.forensics('ev1'),
    });
    const ctrl = this.south.consoles.get('C')!;
    g.addScannable({
      id: 'clamp-panel',
      points: [ctrl.pos.clone().add(new THREE.Vector3(0, 0, 1))],
      need: 0.9,
      enabled: () => s.has('ev2_fired'),
      onReveal: () => this.forensics('ev2'),
    });
  }

  private markWeld(id: string): void {
    const p = this.g.welder.find(id);
    if (p) {
      p.done = true;
      p.progress = 1;
    }
  }

  private clampsDone(): number {
    return [0, 1].filter((i) => this.s.has(`clamp_${i}`)).length;
  }

  private onFlag(f: string): void {
    const s = this.s;
    const g = this.g;
    if (f === 'code_alpha') {
      g.audio.itemGet();
      s.toast('OVERRIDE CODE ALPHA acquired.', 'success');
      g.save();
    }
    if (f === 'sub_charging') g.after(2.5, () => this.stage('ev1'));
    if (['sub_charged', 'ballast_filled', 'code_alpha', 'code_beta', 'code_gamma'].includes(f) && this.ready() && !s.has('ev2_staged')) {
      s.setFlag('ev2_staged');
      g.after(3, () => this.stage('ev2'));
    }
  }

  private ready(): boolean {
    const s = this.s;
    return ['sub_charged', 'ballast_filled', 'code_alpha', 'code_beta', 'code_gamma'].every((f) => s.has(f));
  }

  /** Dock control menu items added in M4 (called from the dock control terminal). */
  dockItems(): { label: string; run: () => TermLine[] }[] {
    const s = this.s;
    if (!s.has('dock_drained')) return [];
    return [
      {
        label: 'CHARGE SUB BATTERY',
        run: (): TermLine[] => {
          if (s.has('sub_charged')) return [{ text: 'BATTERY ......... 100%' }];
          if (s.has('ev1_fired') && !s.has('ev1_fixed')) return [{ text: '! CHARGE INTERRUPTED — HUB LIFE SUPPORT FAULT', cls: 'bad' }, { text: '> Atrium CO₂ scrubber offline. Charging is locked out until it is repaired.', cls: 'dimln' }];
          if (s.has('sub_charging')) return [{ text: 'BATTERY ......... CHARGING' }];
          s.setFlag('sub_charging');
          s.chronicle.record('endgame', 'Started charging the escape sub', { diligence: 1 });
          return [{ text: '> CORE POWER ROUTED TO PERSEPHONE' }, { text: '> BATTERY ......... CHARGING' }, { text: '' }, { text: '! The whole station just felt you do that.', cls: 'warn' }];
        },
      },
      {
        label: 'FILL BALLAST',
        run: (): TermLine[] => {
          if (s.has('ballast_filled')) return [{ text: 'BALLAST ......... TRIMMED' }];
          return [
            { text: '! EXTERNAL INTAKE VALVE JAMMED', cls: 'bad' },
            { text: '> The intake is on the dock\'s outer hull, trench side, just north of airlock S-X.', cls: 'dimln' },
            { text: '> Silt has locked the wheel. Something with a good grip could break it free.', cls: 'dimln' },
          ];
        },
      },
    ];
  }

  // ---------------------------------------------------------------------------
  // Sabotage
  // ---------------------------------------------------------------------------

  /** Walk the saboteur to the site first, so other crew (or you) might see them. */
  private stage(ev: EventId): void {
    const g = this.g;
    const sab = this.s.run.saboteur;
    const site = ev === 'ev1' ? this.scrubberPos.clone().add(new THREE.Vector3(0, 0, 1.6)) : this.south.consoles.get('C')!.pos.clone().add(new THREE.Vector3(0, 0, 1.6));
    const npc = g.npc(sab);
    const path = sab === 'mercer' ? null : g.schedules.path(npc.position, site);
    if (!path) {
      // Mercer never leaves his office: he works through the lab's service ducts.
      this.fire(ev);
      return;
    }
    g.schedules.hold(sab);
    npc.setBehaviour({ kind: 'route', stops: [{ x: site.x, z: site.z, wait: 8 }] });
    this.pending = { ev, site, deadline: g.t + 70 };
  }

  private fire(ev: EventId): void {
    const g = this.g;
    const s = this.s;
    const sabId = s.run.saboteur;
    const sab = g.npc(sabId);
    s.setFlag(`${ev}_fired`);
    // Who saw it: anyone with a line of sight to the saboteur when it happened.
    const near = (p: THREE.Vector3, r: number) => sab.position.distanceTo(p) < r && g.station.lineOfSight(p, sab.position);
    if (sabId !== 'mercer') {
      for (const n of g.npcs) if (n.id !== sabId && !n.inert && near(n.position, 16)) s.setFlag(`${ev}_wit_${n.id}`);
      if (near(g.player.position, 14)) {
        s.setFlag(`${ev}_player_saw`);
        s.addNote(`${ev}_saw`, `You saw it: ${EVENT[ev].name}`, `${CREW[sabId].short} was at ${EVENT[ev].where} seconds before it failed. You watched them walk away.`);
        s.chronicle.record('witness', `Saw ${CREW[sabId].short} sabotage ${EVENT[ev].name}`, { suspicion: 2 });
      }
    }
    g.schedules.release(sabId);
    g.audio.alarm();
    g.rig.shake(0.5);
    if (ev === 'ev1') {
      this.atrium.consoles.get('C')!.mode = 'alert';
      s.toast('LIFE SUPPORT ALERT — the Atrium CO₂ scrubber has failed. The sub\'s charge cut out with it. This was no accident.', 'alert');
      s.addNote('ev1', 'Sabotage: CO₂ scrubber', 'The Atrium scrubber failed the moment the sub started charging — and the charge was routed through it. Someone wants the sub dead in its cradle. Scan the scrubber panel; ask who was nearby.');
    } else {
      this.south.consoles.get('C')!.mode = 'alert';
      s.advanceStage('CRADLE LOCKDOWN');
      s.toast('CRADLE CLAMPS LOCKED from dock control. The hub is buckling — get the clamps released and get everyone aboard.', 'alert');
      s.addNote('ev2', 'Sabotage: cradle clamps', 'The moment the sub was ready, someone locked the cradle clamps from dock control. The manual releases are on the gantry plates either side of the sub.');
    }
    g.save();
  }

  /** Scanning the sabotaged panel: the physical trace and the keycard swipe. */
  private forensics(ev: EventId): void {
    const s = this.s;
    const sab = s.run.saboteur;
    this.g.audio.discovery();
    s.chronicle.record('forensics', `Scanned the sabotage site: ${EVENT[ev].name}`, { curiosity: 1, diligence: 1 });
    if (ev === 'ev1') {
      const t = conduitTrace(s);
      s.addNote(
        'ev1_forensics',
        'Scrubber forensics',
        `Panel swiped with a corrupted keycard, clearance field ${CLEARANCE[sab]} — the same cloned-card pattern as door B-2. Residue on the cut line: ${t.trace}. The same residue was on conduit E-2.`,
      );
      s.toast('Scanner: keycard swipe and residue logged to your dossier.', 'success');
    } else {
      s.addNote('ev2_forensics', 'Clamp-control forensics', `Wedged behind the clamp-control panel: ${DROPPED[sab]}.`);
      s.toast('Scanner: something was dropped behind the panel. Logged to your dossier.', 'success');
    }
  }

  private scrubberFixed(): void {
    const g = this.g;
    const s = this.s;
    s.setFlag('ev1_fixed');
    s.chronicle.record('repair', 'Repaired the sabotaged scrubber', { diligence: 1 });
    this.atrium.consoles.get('C')!.mode = 'ok';
    g.after(1.2, () => {
      s.setFlag('sub_charged');
      s.toast('Scrubber running. The sub\'s battery climbs to 100% — Persephone has power.', 'success');
      g.save();
    });
  }

  private ballast(): void {
    const g = this.g;
    const s = this.s;
    s.setFlag('ballast_filled');
    s.chronicle.record('puzzle', 'Broke the ballast intake free from outside', { diligence: 1, recklessness: 1 });
    for (let i = 1; i <= 4; i++) this.south.later(i * 0.08, () => (this.valveWheel.rotation.z = (i / 4) * (Math.PI / 2)));
    g.audio.impact(0.4);
    g.audio.steam(0.6);
    s.toast('The intake wheel cracks free. Ballast tanks flooding — Persephone settles in her cradle.', 'success');
    g.save();
  }

  private clamp(i: number): void {
    const g = this.g;
    const s = this.s;
    s.setFlag(`clamp_${i}`);
    g.audio.impact(0.5);
    g.rig.shake(0.3);
    if (this.clampsDone() < 2) {
      s.toast('One clamp released. One to go.', 'info');
      return;
    }
    s.setFlag('clamps_released');
    s.chronicle.record('endgame', 'Released the cradle clamps', { diligence: 1 });
    this.south.consoles.get('C')!.mode = 'ok';
    s.toast('Both clamps free. The crew are gathering at the dock. Decide who goes.', 'success');
    g.save();
  }

  // ---------------------------------------------------------------------------

  private buildValve(): THREE.Object3D {
    const g = new THREE.Group();
    g.position.copy(this.valvePos);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.2, 1.2), toon({ map: Pix.hazardPaint() }));
    const wheel = new THREE.Group();
    wheel.position.x = -0.12;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.07, 4, 10).rotateY(Math.PI / 2), toon({ color: 0x8f7f6a }));
    for (let k = 0; k < 2; k++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.84, 0.06), toon({ color: 0x8f7f6a }));
      spoke.rotation.x = k * (Math.PI / 2);
      wheel.add(spoke);
    }
    wheel.add(rim);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.2), hdr(PAL.amber2, 2));
    lamp.position.set(-0.1, 0.8, 0);
    g.add(plate, wheel, lamp);
    this.south.group.add(g);
    this.south.addLight(this.valvePos.clone().add(new THREE.Vector3(-1.2, 0.6, 0)), 0xffb45a, 5, 6, { decay: 1.6, priority: 1 });
    return wheel;
  }

  private buildClampPlates(): void {
    for (const p of this.clampPlates) {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.12, 6).rotateX(Math.PI / 2), toon({ map: Pix.hazardPaint() }));
      m.position.copy(p).add(new THREE.Vector3(0, 0, -0.1));
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.1), hdr(PAL.red, 2));
      lamp.position.copy(p).add(new THREE.Vector3(0, 0.36, -0.1));
      this.south.group.add(m, lamp);
    }
  }

  /** Witness statement about a sabotage event (for the interview hub). */
  static witnessLine(s: import('../state/GameState').GameState, id: CrewId, ev: EventId): string {
    const sab = s.run.saboteur;
    const n = nightOf(s);
    if (id === sab) return `I was nowhere near it. If you want a name — I saw ${CREW[n.framed].short} hanging around ${EVENT[ev].where} not long before.`;
    if (id === 'bram')
      return s.has(`${ev}_wit_bram`) ? `EVENT LOG: SUBJECT ${CREW[sab].short.toUpperCase()} AT ${EVENT[ev].where.toUpperCase()} · 00:00:08 BEFORE FAULT.` : 'NO VISUAL. UNIT-04 WAS ELSEWHERE.';
    if (s.has(`${ev}_wit_${id}`)) return `I saw ${CREW[sab].short} at ${EVENT[ev].where} right before it went. They didn't look like they were fixing anything.`;
    return `I didn't see anyone near ${EVENT[ev].where}. I was nowhere close.`;
  }
}
