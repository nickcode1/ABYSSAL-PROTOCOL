import * as THREE from 'three';
import { TOOL_TETHER, type Game } from '../core/Game';
import type { CrewId } from '../data/crew';
import { CELL } from '../data/maps';
import type { TermLine, TermMenu } from '../ui/Terminal';
import { pullLever } from '../world/build/dock';
import type { Level } from '../world/Level';

/**
 * The trench crossing and the Submersible Dock. Outside, your air drains and
 * black smokers belch on a rhythm. In the flooded dock you find the
 * Mag-Tether, yank the drain lever out on the sub's cradle, wade to the pump
 * room, revive Bram, drain the dock (opening the shortcut back to the Atrium)
 * and balance the North Wing's pressure so N-1 will finally open.
 */
export class SouthWing {
  private south: Level;
  private trench: Level;
  private atrium: Level;

  constructor(private g: Game) {
    this.south = g.station.level('south');
    this.trench = g.station.level('trench');
    this.atrium = g.station.level('atrium');
    this.register();
  }

  private get s() {
    return this.g.state;
  }

  objective(): string | null {
    const s = this.s;
    if (!s.has('has_suit') || s.has('north_equalised')) return null;
    if (s.has('dock_drained')) return 'Use dock control to balance the North Wing\'s pressure';
    if (s.has('dock_lever')) return s.has('bram_online') || s.has('bram_seen') ? 'Run the drain from dock control in the pump room' : 'Wade to the pump room and run the drain from dock control';
    if (s.has('has_tether')) return 'Pull the drain lever on the sub\'s cradle — equip the Mag-Tether [3] and click it';
    if (s.has('dock_entered')) return 'Find a way to drain the dock — search the equipment bay';
    if (s.has('trench_entered')) return 'Follow the trench to the Submersible Dock airlock — watch your air';
    return 'Leave through the specimen airlock (W-X) and cross the trench to the dock';
  }

  applyWorld(instant: boolean): void {
    const s = this.s;
    const g = this.g;
    if (s.has('i_open')) this.south.openDoor('I', instant);
    if (s.has('has_tether')) {
      g.tools[TOOL_TETHER].owned = true;
      this.south.pickups.get('tether')!.object.visible = false;
    }
    if (s.has('dock_lever')) {
      this.south.levers.forEach((l) => {
        l.pulled = true;
        l.arm.rotation.x = 0.7;
      });
      this.south.setFlood(1);
    }
    if (s.has('dock_drained')) {
      this.south.setFlood(2);
      this.atrium.openDoor('S', instant);
      this.south.consoles.get('C')!.mode = 'ok';
    }
    if (s.has('north_equalised')) this.atrium.openDoor('N', instant);
    if (s.has('bram_online')) {
      this.markWeld('bram');
      this.wakeBram(true);
    }
  }

  enterChunk(level: Level): void {
    const s = this.s;
    if (level.id === 'trench' && s.setFlag('trench_entered')) {
      this.g.hud.area('CALYPSO TRENCH · 6,000 m');
      s.chronicle.record('explore', 'Crossed into the open trench', { curiosity: 2 });
      s.toast('Outside the hull. Your air is draining — O₂ buoys along the walkway will top you up.', 'warn');
    }
    if (level.id === 'south' && s.setFlag('dock_entered')) {
      this.g.hud.area('SOUTH WING · SUBMERSIBLE DOCK');
      s.chronicle.record('explore', 'Entered the Submersible Dock', { curiosity: 1 });
      this.g.save();
    }
  }

  update(_dt: number): void {
    const g = this.g;
    const bram = g.npc('bram');
    if (!this.s.has('bram_seen') && this.s.has('dock_lever') && bram.position.distanceTo(g.player.position) < 6) {
      this.s.setFlag('bram_seen');
      this.s.toast('UNIT-04 "Bram" — powered down, chassis fault. A weld might wake it.', 'info');
    }
  }

  canTalk(id: CrewId): boolean {
    if (id === 'bram') return this.s.has('bram_online');
    return true;
  }

  // ---------------------------------------------------------------------------

  private register(): void {
    const g = this.g;
    const s = this.s;
    const dock = this.south;

    // Exterior airlock into the dock.
    const iDoor = dock.doors.find((d) => d.ch === 'I')!;
    g.interactions.add({
      id: 'door-I',
      position: iDoor.pos.clone().addScaledVector(iDoor.facing, -CELL * 0.9),
      range: 2.5,
      promptHeight: 2.2,
      label: () => 'Cycle dock airlock S-X',
      enabled: () => !iDoor.powered,
      onInteract: () => {
        s.setFlag('i_open');
        dock.openDoor('I');
        g.audio.doorOpen();
        g.audio.steam(0.5);
        s.toast('S-X cycles. The dock beyond is flooded knee-deep and dark.', 'success');
        g.save();
      },
    });

    // An optional sample for Mercer, from the first coral past the airlock.
    const corals: THREE.Vector3[] = [];
    for (let r = 0; r < this.trench.rows; r++) for (let c = 0; c < this.trench.cols; c++) if (this.trench.cell(c, r) === 'y') corals.push(this.trench.cellCenter(c, r));
    const zDoor = g.station.level('west').doors.find((d) => d.ch === 'Z')!;
    const sampleAt = corals.sort((a, b) => a.distanceTo(zDoor.pos) - b.distanceTo(zDoor.pos))[0];
    if (sampleAt)
      g.interactions.add({
        id: 'bathys-sample',
        position: sampleAt,
        range: 2.6,
        promptHeight: 2.2,
        label: () => "Take a coral sample for Mercer",
        enabled: () => s.has('promised_bathys') && !s.has('bathys_sample'),
        onInteract: () => {
          s.setFlag('bathys_sample');
          g.audio.discovery();
          s.chronicle.record('promise', 'Took the coral sample Mercer asked for', { diligence: 1, empathy: 1 }, { npc: 'mercer', trust: 2 });
          s.toast('Sample sealed in the canister. It pulses faintly against the glass.', 'success');
        },
      });

    const rig = dock.pickups.get('tether')!;
    g.interactions.add({
      id: 'tether-rig',
      position: rig.pos,
      range: 2.4,
      promptHeight: 2.2,
      label: () => 'Take the Mag-Tether',
      enabled: () => !s.has('has_tether'),
      onInteract: () => this.takeTether(),
    });

    // Drain lever: only the tether can reach it.
    const lever = dock.levers[0];
    g.tether.add({
      id: 'drain-lever',
      pos: () => lever.plate,
      label: 'DRAIN LEVER',
      enabled: () => !s.has('dock_lever'),
      onLatch: () => g.after(0.2, () => this.leverPulled()),
    });
    g.interactions.add({
      id: 'lever-reach',
      position: lever.pos.clone().add(new THREE.Vector3(0, 0, -CELL * 1.6)),
      range: 3.2,
      promptHeight: 1.6,
      label: () => (s.has('has_tether') ? 'Drain lever — tether it [3]' : 'Drain lever (out of reach)'),
      enabled: () => !s.has('dock_lever'),
      onInteract: () => {
        g.audio.deny();
        s.toast(
          s.has('has_tether')
            ? 'Equip the Mag-Tether [3] and click while aiming at the lever plate.'
            : "The drain lever's on the cradle gantry, four metres out over black water. You can't reach it from here.",
          'warn',
        );
      },
    });

    // Bram: a weld wakes him.
    g.welder.add({
      id: 'bram',
      pos: dock.spawns['7'].clone().setY(0.8),
      label: 'UNIT-04 · CHASSIS FAULT',
      work: 1.6,
      enabled: () => s.has('dock_lever') && !s.has('bram_online'),
      onComplete: () => {
        s.setFlag('bram_online');
        s.chronicle.record('repair', 'Rebooted UNIT-04 "Bram"', { diligence: 1, empathy: 1 }, { npc: 'bram', trust: 5 });
        this.wakeBram(false);
        g.save();
      },
    });

    const ctrl = dock.consoles.get('C')!;
    g.interactions.add({
      id: 'dock-control',
      position: ctrl.pos.clone().add(new THREE.Vector3(0, 0, 0.8)),
      range: 2.3,
      promptHeight: 2.2,
      label: () => 'Use dock control',
      onInteract: () => this.dockControl(),
    });

    const sub = dock.sub!;
    g.interactions.add({
      id: 'sub',
      position: sub.pos.clone().add(new THREE.Vector3(0, 0, -CELL * 3.5)),
      range: 3.4,
      promptHeight: 2.0,
      label: () => (s.has('clamps_released') ? 'Board the escape sub' : 'Inspect the escape submersible'),
      onInteract: () => (s.has('clamps_released') ? g.openBoarding() : this.subStatus()),
    });

    const sDoor = this.atrium.doors.find((d) => d.ch === 'S')!;
    g.interactions.add({
      id: 'door-S',
      position: sDoor.pos.clone().addScaledVector(sDoor.facing, CELL * 0.9),
      range: 2.2,
      promptHeight: 2.4,
      label: () => 'Inspect S-WING bulkhead',
      enabled: () => !sDoor.powered,
      onInteract: () => {
        g.audio.deny();
        s.chronicle.record('inspect', 'Inspected S-WING bulkhead', { curiosity: 1 }, { once: 'door_S' });
        s.toast(s.has('dock_entered') ? 'S-1 · Still sealed from this side. Drain the dock from its control room and it will open.' : `S-WING · SUBMERSIBLE DOCK: ${sDoor.info.sealed}`, 'warn');
      },
    });
  }

  private markWeld(id: string): void {
    const p = this.g.welder.find(id);
    if (p) {
      p.done = true;
      p.progress = 1;
    }
  }

  private takeTether(): void {
    const g = this.g;
    const s = this.s;
    s.setFlag('has_tether');
    g.tools[TOOL_TETHER].owned = true;
    this.south.pickups.get('tether')!.object.visible = false;
    g.equip(TOOL_TETHER);
    g.audio.itemGet();
    g.hud.itemGet('tether', 'MAG-TETHER', 'Fires a magnetic grapple at plates, levers and loose machinery. Click to fire — it snaps to whatever you aim near.');
    g.forceHint('<kbd>3</kbd> tether · <kbd>Click</kbd> to fire at a ◎ plate', 9);
    s.chronicle.record('item', 'Recovered the Mag-Tether', { diligence: 1 });
    g.save();
  }

  private leverPulled(): void {
    const g = this.g;
    const s = this.s;
    const lever = this.south.levers[0];
    pullLever(this.south, lever);
    s.setFlag('dock_lever');
    s.chronicle.record('puzzle', 'Tethered the drain lever', { diligence: 1, curiosity: 1 });
    g.audio.impact(0.5);
    g.rig.shake(0.5);
    g.after(0.6, () => {
      this.south.setFlood(1);
      g.audio.coreStart();
      s.toast('Primary pump engaged — the water is dropping. The pump-room sump is wadeable now.', 'success');
      g.save();
    });
  }

  private wakeBram(instant: boolean): void {
    const g = this.g;
    const bram = g.npc('bram');
    bram.inert = false;
    if (bram.model.botEye) bram.model.botEye.color.set(0xf2994a).multiplyScalar(2.2);
    const home = this.south.spawns['7'];
    const pts = [
      { x: home.x, z: home.z, wait: 4 },
      { x: this.south.wx(29), z: this.south.wz(9), wait: 1 },
      { x: this.south.wx(20), z: this.south.wz(7), wait: 5, face: 0 },
      { x: this.south.wx(11), z: this.south.wz(7), wait: 3 },
      { x: this.south.wx(20), z: this.south.wz(7), wait: 2 },
      { x: this.south.wx(29), z: this.south.wz(9), wait: 1 },
    ];
    bram.setBehaviour({ kind: 'schedule', points: pts });
    if (!instant) {
      g.audio.uiConfirm();
      g.bark('bram', 'REBOOT COMPLETE. HELLO.', 3);
    }
  }

  private dockControl(): void {
    const g = this.g;
    const s = this.s;
    const ctrl = this.south.consoles.get('C')!;
    let drain = false;
    let balance = false;
    g.openModal('terminal');
    const menu: TermMenu = {
      title: 'SUBMERSIBLE DOCK — CONTROL',
      items: [
        ...(s.has('bram_online') ? g.story.spike.sourceItem('coupler', 'RELEASE SIGNAL COUPLER (UNIT-04 AUTH)', ['> UNIT-04: AUTHORISED. COUPLER HOUSING UNLOCKED.', '> SIGNAL COUPLER RELEASED. PLEASE RETURN IT.']) : []),
        {
          label: 'DOCK STATUS',
          run: (): TermLine[] => [
            { text: `FLOOD LEVEL ........ ${s.has('dock_drained') ? 'DRY' : s.has('dock_lever') ? '0.3 m (PUMPING)' : '1.9 m'}`, cls: s.has('dock_drained') ? undefined : 'warn' },
            { text: `PRIMARY PUMP ....... ${s.has('dock_lever') ? 'ENGAGED' : 'INTAKE LEVER OPEN (CRADLE GANTRY)'}`, cls: s.has('dock_lever') ? undefined : 'bad' },
            { text: `S-1 TO ATRIUM ...... ${s.has('dock_drained') ? 'OPEN' : 'SEALED (FLOODED)'}` },
            { text: `N-WING PRESSURE .... ${s.has('north_equalised') ? 'BALANCED' : 'Δ −0.4 ATM · INTERLOCKED'}`, cls: s.has('north_equalised') ? undefined : 'warn' },
          ],
        },
        {
          label: 'DRAIN DOCK',
          run: (): TermLine[] => {
            if (s.has('dock_drained')) return [{ text: 'DOCK ALREADY DRY.' }];
            if (!s.has('dock_lever'))
              return [
                { text: '! PRIMARY PUMP INTAKE IS OPEN', cls: 'bad' },
                { text: '> Close the intake lever on the cradle gantry first.', cls: 'dimln' },
              ];
            drain = true;
            return [{ text: '> SECONDARY PUMPS ........ ENGAGED' }, { text: '> S-1 SEAL ............... WILL RELEASE AT DRY' }, { text: '' }, { text: '! BALLAST TRANSFER WILL LOAD THE HUB', cls: 'warn' }];
          },
        },
        {
          label: 'PRESSURE BALANCE · N-WING',
          run: (): TermLine[] => {
            if (s.has('north_equalised')) return [{ text: 'N-WING BALANCED. INTERLOCK RELEASED.' }];
            if (!s.has('dock_drained')) return [{ text: '! BALANCE LINES RUN THROUGH THE FLOODED SUMP', cls: 'bad' }, { text: '> Drain the dock first.', cls: 'dimln' }];
            balance = true;
            return [{ text: '> VENTING DOCK RESERVE INTO N-WING ...' }, { text: '> Δ 0.0 ATM — N-1 INTERLOCK RELEASED' }];
          },
        },
        ...(s.has('ev2_fired') && !s.has('clamps_released')
          ? [{ label: 'CRADLE CLAMPS', run: (): TermLine[] => [{ text: '! CLAMP CONTROL LOCKED OUT — CLEARANCE [CORRUPTED]', cls: 'bad' as const }, { text: '> Manual releases: the two clamp plates on the gantry, either side of the sub.', cls: 'dimln' as const }] }]
          : []),
        ...this.g.story.endgame.dockItems(),
      ],
    };
    g.terminal.open(menu, () => {
      g.closeModal();
      if (drain) this.drainDock(ctrl);
      if (balance) this.balanceNorth();
    });
  }

  private drainDock(ctrl: { mode: 'idle' | 'alert' | 'ok' }): void {
    const g = this.g;
    const s = this.s;
    s.setFlag('dock_drained');
    s.chronicle.record('puzzle', 'Drained the Submersible Dock', { diligence: 2 });
    ctrl.mode = 'ok';
    this.south.setFlood(2);
    g.audio.coreStart();
    g.rig.shake(0.4);
    g.after(3, () => {
      this.atrium.openDoor('S');
      g.audio.doorOpen();
      s.toast('The dock is dry. S-1 has released — a straight run back to the Atrium.', 'success');
    });
    g.after(6, () => s.advanceStage('BALLAST SHIFT'));
    g.after(7, () => g.save());
  }

  private balanceNorth(): void {
    const g = this.g;
    const s = this.s;
    s.setFlag('north_equalised');
    s.chronicle.record('puzzle', 'Balanced the North Wing pressure', { diligence: 1 });
    g.audio.steam(0.6);
    g.after(1.5, () => {
      this.atrium.openDoor('N');
      g.audio.doorOpen();
      s.toast('Somewhere above, N-1 hisses open. The North Wing is reachable from the Atrium.', 'success');
      g.save();
    });
  }

  private subStatus(): void {
    const g = this.g;
    const s = this.s;
    const codes = ['code_alpha', 'code_beta', 'code_gamma'].filter((f) => s.has(f)).length;
    g.openModal('terminal');
    g.terminal.open(
      {
        title: 'ESCAPE SUBMERSIBLE "PERSEPHONE"',
        items: [
          {
            label: 'LAUNCH READINESS',
            run: (): TermLine[] => [
              { text: `OVERRIDE CODES ..... ${codes}/3`, cls: codes < 3 ? 'warn' : undefined },
              { text: `CRADLE ............. ${s.has('dock_drained') ? 'DRY · CLAMPED' : 'FLOODED'}` },
              s.has('ballast_filled') ? { text: 'BALLAST ............ TRIMMED' } : { text: 'BALLAST ............ EMPTY', cls: 'bad' },
              s.has('sub_charged') ? { text: 'BATTERY ............ 100%' } : { text: `BATTERY ............ ${s.has('sub_charging') ? 'CHARGING' : '12%'}`, cls: 'bad' },
              { text: 'SEATS .............. 6', cls: 'warn' },
              { text: '' },
              { text: '> Launch requires all three override codes and a charged battery.', cls: 'dimln' },
            ],
          },
        ],
      },
      () => g.closeModal(),
    );
    s.addNote('sub_status', 'The escape sub', `The submersible Persephone is docked and intact. Launch needs all three override codes (${codes}/3 so far), ballast and a charged battery.`);
  }
}
