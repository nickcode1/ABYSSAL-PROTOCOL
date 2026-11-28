import * as THREE from 'three';
import { TOOL_TETHER, type Game } from '../core/Game';
import type { CrewId } from '../data/crew';
import { CELL } from '../data/maps';
import type { TermLine } from '../ui/Terminal';
import type { Level } from '../world/Level';

/**
 * North Wing — Sonar & Comms. Dark since Sparks pulled the breakers; cameras,
 * tripwires and a patrol drone still run on battery. Reach the N-3 manual
 * release in the Sonar room, free Sparks, and get the lights back on.
 * Getting through unseen is remembered (Sparks notices, and so does the Chronicle).
 */
export class NorthWing {
  private north: Level;
  private atrium: Level;

  constructor(private g: Game) {
    this.north = g.station.level('north');
    this.atrium = g.station.level('atrium');
    this.register();
    g.state.bus.on('flag', (f) => {
      if (f === 'north_power') this.powerUp(false);
    });
  }

  private get s() {
    return this.g.state;
  }

  objective(): string | null {
    const s = this.s;
    if (!s.has('north_equalised')) return null;
    if (s.has('m3a_done')) return 'Milestone 3a complete — crew schedules and the truth model arrive in 3b';
    if (s.has('n3_released')) return 'Talk to Sparks in Comms & Security';
    if (s.has('north_entered'))
      return s.has('sparks_intercom') ? 'Reach the N-3 manual release in the Sonar room (west) — stay out of the cameras' : 'Find Sparks — try the N-3 intercom at the north-east end';
    return 'Enter the North Wing — N-1 is open';
  }

  applyWorld(instant: boolean): void {
    if (this.s.has('n3_released')) this.north.openDoor('n', instant);
    if (this.s.has('north_power')) this.powerUp(true);
  }

  enterChunk(level: Level): void {
    const s = this.s;
    if (level.id !== 'north' || !s.setFlag('north_entered')) return;
    this.g.hud.area('NORTH WING · SONAR & COMMS');
    s.chronicle.record('explore', 'Entered the dark North Wing', { curiosity: 1 });
    this.g.after(1.2, () => {
      this.g.audio.beep(330, 0.25, 0.06, 'square');
      s.toast('PA: "Whoever just came through N-1 — stop where you are. Cameras are live. I can see you." (N-3 intercom, north-east)', 'alert');
    });
    this.g.save();
  }

  update(_dt: number): void {}

  canTalk(id: CrewId): boolean {
    if (id === 'sparks') return this.s.has('n3_released');
    return true;
  }

  // ---------------------------------------------------------------------------

  private register(): void {
    const g = this.g;
    const s = this.s;
    const n = this.north;

    const nDoor = this.atrium.doors.find((d) => d.ch === 'N')!;
    g.interactions.add({
      id: 'door-N',
      position: nDoor.pos.clone().addScaledVector(nDoor.facing, CELL * 0.9),
      range: 2.2,
      promptHeight: 2.4,
      label: () => 'Inspect N-WING bulkhead',
      enabled: () => !nDoor.powered,
      onInteract: () => {
        g.audio.deny();
        s.chronicle.record('inspect', 'Inspected N-WING bulkhead', { curiosity: 1 }, { once: 'door_N' });
        s.toast(`N-WING · SONAR & COMMS: ${nDoor.info.sealed}${s.has('dock_entered') ? ' The dock has pressure-balance controls.' : ''}`, 'warn');
      },
    });

    const n3 = n.doors.find((d) => d.ch === 'n')!;
    g.interactions.add({
      id: 'n3-intercom',
      position: n3.pos.clone().addScaledVector(n3.facing, CELL * 0.9),
      range: 2.4,
      promptHeight: 2.4,
      label: () => 'Use N-3 intercom',
      enabled: () => !s.has('n3_released'),
      onInteract: () => {
        g.audio.beep(520, 0.1, 0.06, 'triangle');
        g.talkRemote('sparks');
      },
    });
    const bridge = n.doors.find((d) => d.ch === 'F')!;
    g.interactions.add({
      id: 'door-F',
      position: bridge.pos.clone().addScaledVector(bridge.facing, CELL * 0.9),
      range: 2.3,
      promptHeight: 2.4,
      label: () => 'Inspect Command Bridge door',
      onInteract: () => {
        g.audio.deny();
        s.chronicle.record('inspect', 'Tried the Command Bridge', { curiosity: 1 }, { once: 'door_F' });
        s.toast(`BRIDGE: ${bridge.info.sealed} Thorne would have the clearance.`, 'warn');
      },
    });

    const release = n.consoles.get('Q')!;
    g.interactions.add({
      id: 'n3-release',
      position: release.pos.clone().add(new THREE.Vector3(0, 0, 0.8)),
      range: 2.3,
      promptHeight: 2.2,
      label: () => (s.has('n3_released') ? 'Sonar console (N-3 released)' : 'N-3 manual release'),
      onInteract: () => this.release(),
    });
    const box = n.consoles.get('R')!;
    g.interactions.add({
      id: 'black-box',
      position: box.pos.clone().add(new THREE.Vector3(0, 0, 0.8)),
      range: 2.3,
      promptHeight: 2.2,
      label: () => 'Play black-box recorder',
      onInteract: () => this.blackBox(),
    });
    const cctv = n.consoles.get('C')!;
    g.interactions.add({
      id: 'cctv',
      position: cctv.pos.clone().add(new THREE.Vector3(0, 0, 0.8)),
      range: 2.3,
      promptHeight: 2.2,
      label: () => 'CCTV archive',
      onInteract: () => this.cctv(),
    });

    // Drones: the tether knocks them out of the air.
    g.security.drones.forEach((d) =>
      g.tether.add({
        id: 'drone',
        pos: () => d.pos,
        label: 'DRONE',
        enabled: () => d.mode === 'patrol' || d.mode === 'hunt',
        onLatch: () => {
          g.security.stun(d);
          s.chronicle.record('stealth', 'Knocked a security drone out of the air', { pressure: 1 }, { once: 'drone_stun' });
        },
      }),
    );
    g.security.onAlarm = (reason) => {
      s.setFlag('north_alarm');
      s.chronicle.record('stealth', `Tripped the North Wing security (${reason})`, { recklessness: 1 });
      g.audio.alarm();
      g.rig.shake(0.2);
      s.toast(reason === 'tripwire' ? 'LASER TRIPWIRE — SECURITY ALERT. The drone is coming.' : 'SPOTTED — SECURITY ALERT. The drone is coming.', 'alert');
      if (s.setFlag('hint_security')) g.after(2.5, () => s.toast(`Knock the drone down with the Mag-Tether [${TOOL_TETHER + 1}], or break line of sight until the alarm ends.`, 'warn'));
    };
    g.security.onZap = (from) => {
      g.player.knockback(from, 10, 16);
      g.audio.zap(1);
      g.audio.hurt();
      g.rig.shake(0.4);
      s.chronicle.record('hazard', 'Zapped by the security drone', { recklessness: 1 });
    };
    g.security.onStun = () => {
      g.audio.zap(0.9);
      g.audio.impact(0.25);
    };
  }

  private release(): void {
    const g = this.g;
    const s = this.s;
    if (s.has('n3_released')) {
      s.toast('Sonar sweep: nothing out there but the trench. And something big, very far down, that the sonar keeps losing.', 'info');
      return;
    }
    let pulled = false;
    g.openModal('terminal');
    g.terminal.open(
      {
        title: 'SONAR — BULKHEAD N-3 MANUAL RELEASE',
        items: [
          {
            label: 'RELEASE N-3',
            run: (): TermLine[] => {
              pulled = true;
              return [{ text: '> MANUAL CLAMP ............ RETRACTING' }, { text: '> N-3 ...................... UNSEALED' }, { text: '' }, { text: `! LAST MANUAL SEAL: 04:51:03 · CLEARANCE [CORRUPTED]`, cls: 'warn' }];
            },
          },
        ],
      },
      () => {
        g.closeModal();
        if (!pulled) return;
        s.setFlag('n3_released');
        s.chronicle.record('puzzle', 'Released bulkhead N-3', { diligence: 1 });
        s.chronicle.record('stealth', s.has('north_alarm') ? 'Reached the Sonar room after being spotted' : 'Reached the Sonar room unseen', s.has('north_alarm') ? {} : { diligence: 2 });
        g.after(0.6, () => {
          this.north.openDoor('n');
          g.audio.doorOpen();
          s.toast('Far down the hall, N-3 grinds open.', 'success');
        });
        g.save();
      },
    );
  }

  private blackBox(): void {
    const g = this.g;
    const s = this.s;
    g.openModal('terminal');
    g.terminal.open(
      {
        title: 'EREBUS-9 FLIGHT RECORDER — AUDIO FRAGMENTS',
        items: [
          {
            label: 'FRAGMENT 03:10 (BRIDGE)',
            run: (): TermLine[] => {
              s.chronicle.record('read', 'Listened to the black-box fragments', { curiosity: 2 }, { once: 'blackbox' });
              s.addNote(
                'blackbox_0310',
                'Black box: 03:10',
                s.isSaboteur('thorne')
                  ? 'Bridge audio, 03:10: Thorne, alone, reading a sequence of numbers aloud — slowly, like confirming them. Then: "...and that\'s the end of it."'
                  : 'Bridge audio, 03:10: Thorne arguing with someone on the intercom about "the vault" and "classification". The other voice is too distorted to identify.',
              );
              return s.isSaboteur('thorne')
                ? [{ text: '[THORNE] ...four. Seven. Two. Confirmed.' }, { text: '[THORNE] ...and that\'s the end of it.' }, { text: '[STATIC]', cls: 'dimln' }]
                : [{ text: '[THORNE] —it stays classified until the board—' }, { text: '[UNKNOWN, DISTORTED] —you don\'t get to bury it, Aris—' }, { text: '[STATIC]', cls: 'dimln' }];
            },
          },
          {
            label: 'FRAGMENT 03:12 (HULL MICS)',
            run: (): TermLine[] => [
              { text: '[HULL MIC B-4] a sharp double crack, then a long groan', cls: 'warn' },
              { text: '> Two detonations, 0.8 s apart. Not a quake.', cls: 'dimln' },
            ],
          },
        ],
      },
      () => g.closeModal(),
    );
  }

  private cctv(): void {
    const g = this.g;
    const s = this.s;
    if (!s.has('north_power')) {
      g.audio.deny();
      s.toast('The screen is dark. No power.', 'warn');
      return;
    }
    g.openModal('terminal');
    g.terminal.open(
      {
        title: 'CCTV ARCHIVE — 11 h 06 m UNREVIEWED',
        items: [
          {
            label: 'INDEX',
            run: (): TermLine[] => [
              { text: 'CAM A-1 (ATRIUM) ........ 11 h' },
              { text: 'CAM B-2 (BIO-LAB DOOR) .. GAP 03:08–03:14', cls: 'warn' },
              { text: 'CAM S-1 (DOCK) .......... GAP 03:05–03:13', cls: 'warn' },
              { text: '' },
              { text: '> Someone looped two cameras around the blast. Sparks wants to go through the rest with you.', cls: 'dimln' },
            ],
          },
        ],
      },
      () => g.closeModal(),
    );
    s.addNote('cctv_gaps', 'CCTV gaps', 'Cameras on the Bio-Lab door and the dock both have gaps around the blast (03:05–03:14). Somebody looped them.');
  }

  private powerUp(instant: boolean): void {
    const g = this.g;
    const s = this.s;
    this.north.setPowered(true);
    g.security.disable();
    if (instant) return;
    g.audio.coreStart();
    g.rig.shake(0.3);
    g.after(2.4, () => {
      s.toast('North Wing power restored. Cameras to standby. The lights come up on a wing nobody has seen properly in hours.', 'success');
      s.setFlag('m3a_done');
      g.save();
    });
    g.after(6, () => s.toast('[Prototype] End of Milestone 3a content — all four wings are open. Thanks for diving.', 'success'));
  }
}
