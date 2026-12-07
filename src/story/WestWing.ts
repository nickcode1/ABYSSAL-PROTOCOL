import * as THREE from 'three';
import { TOOL_HARPOON, TOOL_SUIT, type Game } from '../core/Game';
import { hdr, toon } from '../graphics/materials';
import { CREW, CREW_ORDER, SUSPECT_POOL, type CrewId } from '../data/crew';
import { CELL } from '../data/maps';
import type { TermLine, TermMenu } from '../ui/Terminal';
import type { Level } from '../world/Level';

/** Whatever each crew member was treated for since the blast. The saboteur's injury is the tell. */
const INJURIES: Record<CrewId, { innocent: string; guilty: string }> = {
  thorne: { innocent: 'Mild hypoxia. Bruised sternum (bridge lockdown).', guilty: 'Chemical burn (alkaline), R forearm. Declined to state cause.' },
  sato: { innocent: 'Contact burn, L palm (relay housing). Dressed.', guilty: 'Chemical burn (alkaline), both wrists. Says: "battery acid".' },
  mercer: { innocent: 'Insomnia. Elevated cortisol. Refused examination.', guilty: 'Chemical burn (alkaline), fingertips. Refused examination.' },
  sparks: { innocent: 'Dehydration. Minor abrasion, scalp.', guilty: 'Chemical burn (alkaline), L hand. Says: "solder flux".' },
  rostova: { innocent: 'Self-reported: none.', guilty: 'Self-reported: none.' },
  toby: { innocent: 'Panic attack (03:40). Mild sedative given.', guilty: 'Panic attack (03:40). Mild sedative given.' },
  bram: { innocent: 'N/A — automaton.', guilty: 'N/A — automaton.' },
};

/**
 * West Wing — Hydroponics & Bio-Lab. Rostova lets you in over the intercom,
 * the overgrowth teaches you to use (and withhold) your lamp, and Mercer
 * guards the dive locker with the hardsuit you need for the trench. There are
 * three ways into that locker: earn Mercer's trust, borrow Rostova's medical
 * override, or bypass the lock with the welder.
 */
export class WestWing {
  private west: Level;
  /** The harpoon on the dive-locker wall (hidden once taken). */
  private harpoonGun: THREE.Group | null = null;
  private atrium: Level;
  private deconStarted = false;

  constructor(private g: Game) {
    this.west = g.station.level('west');
    this.atrium = g.station.level('atrium');
    this.register();
    g.state.bus.on('flag', (f) => {
      if (f === 'rostova_released') g.after(1.2, () => this.releaseOuterDoor());
      if (f === 'dive_open') g.after(0.8, () => this.openLocker());
    });
  }

  private get s() {
    return this.g.state;
  }

  objective(): string | null {
    const s = this.s;
    if (s.has('has_suit')) return null;
    if (s.has('dive_open')) return 'Take the specimen hardsuit from dive locker W-3';
    if (s.has('met_mercer'))
      return s.has('mercer_refused') ? 'Get into dive locker W-3 — win Mercer over, ask Rostova, or bypass the lock' : 'Talk Mercer into opening dive locker W-3';
    if (s.has('biolab_entered')) return 'Find Dr. Mercer in the Bio-Lab';
    if (s.has('met_rostova')) return 'Light a path through the overgrowth to the Bio-Lab (north)';
    if (s.has('west_entered')) return 'Check in with Dr. Rostova in the MedBay';
    if (s.has('rostova_released')) return 'Step into the W-1 decontamination chamber';
    if (s.has('m2_reported')) return 'Get into the West Wing — try the W-1 intercom by the west bulkhead';
    return null;
  }

  applyWorld(instant: boolean): void {
    const s = this.s;
    if (s.has('rostova_released')) this.atrium.openDoor('Y', instant);
    if (s.has('decon_done')) {
      this.west.openDoor('E', instant);
      this.deconStarted = true;
    }
    if (s.has('dive_open')) this.west.openDoor('M', instant);
    if (s.has('dive_via_bypass')) this.markWeld('divelock');
    if (s.has('lock_scanned')) this.g.scannables.filter((x) => x.id === 'divelock').forEach((x) => (x.done = true));
    if (s.has('has_suit')) {
      this.g.tools[TOOL_SUIT].owned = true;
      this.west.pickups.get('suit')!.object.visible = false;
    }
    if (s.has('has_harpoon')) {
      this.g.tools[TOOL_HARPOON].owned = true;
      if (this.harpoonGun) this.harpoonGun.visible = false;
    }
    if (s.has('z_open')) this.west.openDoor('Z', instant);
  }

  enterChunk(level: Level): void {
    if (level.id !== 'west') return;
    if (this.s.setFlag('west_entered')) {
      this.g.hud.area('WEST WING · HYDROPONICS & BIO-LAB');
      this.s.chronicle.record('explore', 'Entered the West Wing', { curiosity: 1 });
      this.g.save();
    }
  }

  update(_dt: number): void {
    const g = this.g;
    const s = this.s;
    const p = g.player.position;
    const [c, r] = g.station.localCell(this.west, p);
    // Decon cycle: step into the chamber and the inner door opens after the mist.
    if (s.has('rostova_released') && !this.deconStarted && c >= 29 && c <= 31 && r >= 10 && r <= 12) {
      this.deconStarted = true;
      this.decon();
    }
    if (!s.has('biolab_entered') && r <= 6 && r >= 1 && c >= 1 && c <= 16) {
      s.setFlag('biolab_entered');
      s.chronicle.record('explore', 'Reached the Bio-Lab', { diligence: 1 });
      g.bark('mercer', 'Who — who is that? Stay away from the tanks!', 4);
    }
  }

  canTalk(id: CrewId): boolean {
    if (id === 'rostova') return this.s.has('decon_done');
    return true;
  }

  // ---------------------------------------------------------------------------

  private register(): void {
    const g = this.g;
    const w = this.west;
    const yDoor = this.atrium.doors.find((d) => d.ch === 'Y')!;
    g.interactions.add({
      id: 'w1-intercom',
      position: yDoor.pos.clone().addScaledVector(yDoor.facing, CELL * 0.9),
      range: 2.4,
      promptHeight: 2.4,
      label: () => 'Use W-1 intercom',
      enabled: () => !this.s.has('rostova_released'),
      onInteract: () => {
        if (!this.s.has('core_online')) {
          g.audio.deny();
          this.s.toast('W-1 · QUARANTINE LOCK. The intercom is dead — the decon cycle needs main power.', 'warn');
          return;
        }
        g.audio.beep(520, 0.1, 0.06, 'triangle');
        g.talkRemote('rostova');
      },
    });

    for (const d of w.doors) {
      if (d.ch === 'E' || d.ch === 'M' || d.ch === 'Z') {
        g.interactions.add({
          id: `door-${d.ch}`,
          position: d.pos.clone().addScaledVector(d.facing, CELL * 0.9),
          range: 2.3,
          promptHeight: 2.2,
          label: () => (d.ch === 'Z' ? 'Cycle specimen airlock W-X' : `Inspect ${d.info.label} · ${d.info.sub.toLowerCase()}`),
          enabled: () => !d.powered,
          onInteract: () => this.door(d.ch),
        });
      }
    }

    // Dive-locker lock panel: scan to find the wiring, weld to bypass it.
    const m = w.doors.find((d) => d.ch === 'M')!;
    const panel = m.pos.clone().addScaledVector(m.facing, CELL * 0.55).setY(1.1).add(new THREE.Vector3(0, 0, -0.7));
    g.addScannable({
      id: 'divelock',
      points: [panel],
      need: 0.9,
      enabled: () => this.s.has('met_mercer') && !this.s.has('dive_open'),
      onReveal: () => {
        this.s.setFlag('lock_scanned');
        this.s.chronicle.record('scan', 'Scanned the dive-locker lock wiring', { curiosity: 1 });
        this.s.toast('Scanner: the containment lock draws power through an exposed junction. Welding it shut would fail the lock open.', 'success');
      },
    });
    g.welder.add({
      id: 'divelock',
      pos: panel,
      label: 'LOCK JUNCTION W-3',
      work: 1.4,
      enabled: () => this.s.has('lock_scanned') && !this.s.has('dive_open'),
      onComplete: () => {
        const s = this.s;
        s.setFlag('dive_via_bypass');
        s.chronicle.record('bypass', "Welded Mercer's containment lock open", { invasive: 2, pressure: 1 }, { npc: 'mercer', trust: -8 });
        g.bark('mercer', 'What are you — NO! That lock was keeping things IN!', 4);
        s.setFlag('dive_open');
      },
    });

    const suit = w.pickups.get('suit')!;
    // The harpoon hangs on the dive-locker wall beside the suit (M6 step 4b).
    const rackPos = suit.pos.clone().add(new THREE.Vector3(0, 0, CELL));
    this.harpoonGun = this.buildHarpoonRack(rackPos);
    g.interactions.add({
      id: 'harpoon',
      position: rackPos,
      range: 2.2,
      promptHeight: 1.8,
      label: () => 'Take the harpoon',
      enabled: () => !this.s.has('has_harpoon'),
      onInteract: () => this.takeHarpoon(),
    });
    g.interactions.add({
      id: 'suit',
      position: suit.pos,
      range: 2.4,
      promptHeight: 2.4,
      label: () => 'Take the specimen hardsuit',
      enabled: () => !this.s.has('has_suit'),
      onInteract: () => this.takeSuit(),
    });

    // Bathys research terminal (Bio-Lab) and the MedBay vitals monitor.
    const bio = w.consoles.get('C')!;
    g.interactions.add({
      id: 'bathys-term',
      position: bio.pos.clone().add(new THREE.Vector3(0, 0, 0.8)),
      range: 2.3,
      promptHeight: 2.2,
      label: () => 'Use research terminal',
      onInteract: () => this.bathysTerminal(),
    });
    const med = w.consoles.get('R')!;
    g.interactions.add({
      id: 'vitals-term',
      position: med.pos.clone().add(new THREE.Vector3(0, 0, 0.8)),
      range: 2.3,
      promptHeight: 2.2,
      label: () => 'Use vitals monitor',
      onInteract: () => this.vitalsTerminal(),
    });
  }

  private markWeld(id: string): void {
    const p = this.g.welder.find(id);
    if (p) {
      p.done = true;
      p.progress = 1;
    }
  }

  private releaseOuterDoor(): void {
    this.atrium.openDoor('Y');
    this.g.audio.doorOpen();
    this.s.toast('W-1 cycles open. Violet light spills out of the decon chamber.', 'success');
    this.g.save();
  }

  private decon(): void {
    const g = this.g;
    const w = this.west;
    const centre = w.cellCenter(30, 11, 0);
    g.audio.steam(0.8);
    this.s.toast('DECONTAMINATION CYCLE — hold still.', 'info');
    for (let k = 0; k < 6; k++)
      g.after(k * 0.35, () => {
        for (let i = 0; i < 26; i++) {
          const a = Math.random() * Math.PI * 2;
          g.flora.spores.emit(centre.x + Math.cos(a) * 2.4, 2.2, centre.z + Math.sin(a) * 2.4, -Math.cos(a) * 1.6, -0.6, -Math.sin(a) * 1.6, 1.2);
        }
      });
    g.after(2.6, () => {
      this.s.setFlag('decon_done');
      w.openDoor('E');
      g.audio.doorOpen();
      g.save();
    });
  }

  private door(ch: string): void {
    const g = this.g;
    const s = this.s;
    const d = this.west.doors.find((x) => x.ch === ch)!;
    if (ch === 'Z' && s.has('has_suit')) {
      s.setFlag('z_open');
      this.west.openDoor('Z');
      g.audio.doorOpen();
      g.audio.steam(0.6);
      g.rig.shake(0.3);
      s.toast('Airlock W-X floods and opens onto the trench. Your hardsuit groans and holds.', 'success');
      s.chronicle.record('explore', 'Stepped out into the trench', { curiosity: 1, recklessness: 1 }, { once: 'z_open' });
      g.save();
      return;
    }
    g.audio.deny();
    s.toast(`${d.info.label} · ${d.info.sub}: ${d.info.sealed}`, 'warn');
  }

  private openLocker(): void {
    this.west.openDoor('M');
    this.g.audio.doorOpen();
    this.g.save();
  }

  /** A wall bracket with a gas harpoon on it; returns the gun (hidden once taken). */
  private buildHarpoonRack(at: THREE.Vector3): THREE.Group {
    const g = new THREE.Group();
    g.position.set(at.x - 0.78, 0, at.z);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.1, 1.4), toon({ color: 0x1d2627 }));
    plate.position.y = 1.25;
    g.add(plate);
    const gun = new THREE.Group();
    gun.position.set(0.16, 1.3, 0);
    const steel = toon({ color: 0x6e7a78 });
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.5), steel);
    stock.position.z = -0.2;
    const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.36, 8).rotateX(Math.PI / 2), toon({ color: 0xb8782a }));
    bottle.position.set(0, -0.12, -0.25);
    const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.6), steel);
    barrel.position.z = 0.32;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.14, 4).rotateX(Math.PI / 2), hdr(0xd8e4e0, 1.6));
    tip.position.z = 0.68;
    gun.add(stock, bottle, barrel, tip);
    g.add(gun);
    this.west.group.add(g);
    this.west.addLight(new THREE.Vector3(at.x - 0.3, 1.8, at.z), 0xb8782a, 1.6, 3, { decay: 1.8 });
    return gun;
  }

  private takeHarpoon(): void {
    const g = this.g;
    const s = this.s;
    s.setFlag('has_harpoon');
    g.tools[TOOL_HARPOON].owned = true;
    if (this.harpoonGun) this.harpoonGun.visible = false;
    g.audio.itemGet();
    g.hud.itemGet('harpoon', 'HARPOON', 'LMB fires a bolt on a line. It kills small creatures; fired into a wall, it hauls you across. Loud, and slow to reload.');
    g.equip(TOOL_HARPOON);
    g.hud.setTools(g.tools, g.toolIndex);
    s.chronicle.record('item', 'Took the dive-locker harpoon', { diligence: 1 });
    g.save();
  }

  private takeSuit(): void {
    const g = this.g;
    const s = this.s;
    s.setFlag('has_suit');
    g.tools[TOOL_SUIT].owned = true;
    this.west.pickups.get('suit')!.object.visible = false;
    g.audio.itemGet();
    g.hud.itemGet('suit', 'HYDRO-PRESSURE SUIT', 'Rated for the trench outside. Your air drains while you are out there — refill at O₂ buoys.');
    g.hud.setTools(g.tools, g.toolIndex);
    s.chronicle.record('item', 'Recovered the specimen hardsuit', { diligence: 1 });
    g.save();
  }

  private bathysTerminal(): void {
    const g = this.g;
    const s = this.s;
    g.openModal('terminal');
    const sab = (id: CrewId) => s.isSaboteur(id);
    const menu: TermMenu = {
      title: 'BIO-LAB B-2 — PROJECT BATHYS (RESTRICTED)',
      items: [
        {
          label: 'SPECIMEN LOG',
          run: (): TermLine[] => {
            s.chronicle.record('read', 'Read the Bathys specimen log', { curiosity: 2 }, { once: 'bathys_log' });
            s.addNote(
              'bathys_log',
              'Project Bathys specimen log',
              'Specimen B-1 was recovered alive from the trench floor at 6,210 m. It is bioluminescent, it reacts to light, and the station director classified the project above Mercer\'s head the week before the blast.',
            );
            return [
              { text: 'SPECIMEN B-1 · RECOVERED 6,210 m · STATUS: ALIVE' },
              { text: 'MORPHOLOGY ........ UNCLASSIFIED' },
              { text: 'PHOTOTAXIS ........ NEGATIVE (RECOILS FROM LIGHT)', cls: 'warn' },
              { text: 'SPORULATION ....... TRIGGERED BY LIGHT', cls: 'warn' },
              { text: '' },
              { text: '> NOTE (MERCER): the hydroponic stock has been cross-colonised.' },
              { text: '>   It learns. I am not exaggerating. It LEARNS.' },
              { text: '> NOTE (THORNE): Classification raised to DIRECTOR ONLY.', cls: 'dimln' },
            ];
          },
        },
        {
          label: 'SAMPLE STORAGE',
          run: (): TermLine[] => [
            { text: 'VAULT B-4 (LOWER) ...... PRIMARY SAMPLE CASE', cls: 'warn' },
            { text: 'LAB B-2 (TANKS 1–4) .... SECONDARY CULTURES' },
            { text: '' },
            { text: '! VAULT B-4 OFFLINE SINCE 03:12:07', cls: 'bad' },
            { text: '> 03:12:07 is the logged seismic origin.', cls: 'dimln' },
          ],
        },
        {
          label: 'DOOR B-2 ACCESS LOG',
          run: (): TermLine[] => {
            s.chronicle.record('read', 'Read the Bio-Lab door log', { curiosity: 1, diligence: 1 }, { once: 'b2_log' });
            s.addNote(
              'b2_log',
              'Bio-Lab door B-2',
              `Door B-2 cycled at 03:11:52 — fifteen seconds before the blast — on a corrupted keycard. The card's clearance field survived: ${sab('thorne') ? 'CLEARANCE 5' : sab('sato') ? 'CLEARANCE 3 (ENGINEERING)' : sab('mercer') ? 'CLEARANCE 4 (SCIENCE)' : 'CLEARANCE 3 (SECURITY)'}.`,
            );
            return [
              { text: '02:40:10  B-2 CYCLED — MERCER, J.' },
              { text: '02:58:31  B-2 CYCLED — ROSTOVA, E.' },
              { text: `03:11:52  B-2 CYCLED — ID [CORRUPTED] · CLEARANCE ${sab('thorne') ? '5' : sab('mercer') ? '4' : '3'}`, cls: 'warn' },
              { text: '03:12:07  POWER LOSS' },
            ];
          },
        },
      ],
    };
    g.terminal.open(menu, () => g.closeModal());
  }

  private vitalsTerminal(): void {
    const g = this.g;
    const s = this.s;
    g.openModal('terminal');
    const menu: TermMenu = {
      title: 'MEDBAY — CREW VITALS (ROSTOVA, E.)',
      items: [
        {
          label: 'LIVE BIOMONITOR',
          run: (): TermLine[] =>
            CREW_ORDER.filter((id) => id !== 'bram').map((id) => ({
              text: `${CREW[id].name.padEnd(26)}HR ${String(g.heartRate(id)).padStart(3)}  ${s.metCrew.has(id) ? 'TRACKED' : 'TELEMETRY ONLY'}`,
            })),
        },
        {
          label: 'INJURY LOG (CONFIDENTIAL)',
          run: (): TermLine[] => {
            const asked = s.has('met_rostova') && s.chronicle.trustOf('rostova') >= 4;
            s.chronicle.record('read', 'Read the confidential injury log', asked ? { curiosity: 1 } : { invasive: 2, curiosity: 1 }, { once: 'injury_log' });
            // One innocent suspect also has an alkaline burn, with a mundane cause: a seeded red herring.
            const innocents = SUSPECT_POOL.filter((id) => !s.isSaboteur(id));
            const herring = innocents[s.run.seed % innocents.length];
            const injury = (id: CrewId) =>
              s.isSaboteur(id) ? INJURIES[id].guilty : id === herring ? 'Chemical burn (alkaline), hands. CO₂ scrubber service — lye. Witnessed.' : INJURIES[id].innocent;
            const lines = CREW_ORDER.filter((id) => id !== 'bram' && id !== 'rostova').map((id) => {
              const inj = injury(id);
              return { text: `${CREW[id].short.toUpperCase().padEnd(9)}${inj}`, cls: (inj.includes('alkaline') ? 'warn' : undefined) as TermLine['cls'] };
            });
            const burned = SUSPECT_POOL.filter((id) => injury(id).includes('alkaline')).map((id) => CREW[id].short);
            s.addNote('injury_log', 'MedBay injury log', `Two alkaline chemical burns since the blast: ${burned.join(' and ')}. One came with a witnessed explanation; one didn't. Everyone else: routine injuries.`);
            return [...lines, { text: '' }, { text: asked ? '> Rostova told you the password. She watches you read it.' : '> You read it without asking.', cls: 'dimln' }];
          },
        },
      ],
    };
    g.terminal.open(menu, () => g.closeModal());
  }
}
