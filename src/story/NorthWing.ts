import * as THREE from 'three';
import { TOOL_TETHER, type Game } from '../core/Game';
import { CREW, SUSPECT_POOL, type CrewId } from '../data/crew';
import { heardAlibi, nightOf } from '../data/interview';
import { GLIMPSE } from '../data/night';
import { CELL } from '../data/maps';
import type { TermLine } from '../ui/Terminal';
import { WARDEN_SAYS } from '../data/wardenLines';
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
    if (s.has('m3a_done')) {
      const asked = SUSPECT_POOL.filter((id) => s.has(heardAlibi(id))).length;
      if (asked < SUSPECT_POOL.length) return `Find out who did this — ask the crew where they were (${asked}/${SUSPECT_POOL.length} suspects · Tab: statements)`;
      if (!s.has('cctv_reviewed')) return 'Review the CCTV archive in Comms & Security';
      if (s.has('bram_online') && !s.has('bram_uplinked')) return "Recover Bram's full corridor log at the Comms access terminal";
      return 'Milestone 3b complete — live sabotage, the accusation and the endings arrive in Milestone 4';
    }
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
      enabled: () => !s.has('bridge_open'),
      onInteract: () => {
        g.audio.deny();
        s.chronicle.record('inspect', 'Tried the Command Bridge', { curiosity: 1 }, { once: 'door_F' });
        s.toast(`BRIDGE: ${bridge.info.sealed} Thorne would have the clearance${s.has('spike_assembled') ? ' — or cut the seal with the welder [2].' : '.'}`, 'warn');
      },
    });

    const release = n.consoles.get('Q')!;
    g.interactions.add({
      id: 'n3-release',
      position: release.pos.clone().add(new THREE.Vector3(0, 0, 0.8)),
      range: 2.3,
      promptHeight: 2.2,
      label: () => (!s.has('n3_released') ? 'N-3 manual release' : s.has('north_power') && !s.has('has_tracker') ? 'Pull the sonar tracker module' : 'Sonar console'),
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

    // Access-log terminal: with power back and Bram online, his full corridor log can be pulled through the array's local loop.
    const access = n.consoles.get('d')!;
    g.interactions.add({
      id: 'bram-uplink',
      position: access.pos.clone().add(new THREE.Vector3(0, 0, 0.8)),
      range: 2.3,
      promptHeight: 2.2,
      label: () => 'Access-log terminal',
      onInteract: () => this.bramUplink(),
    });

    // Drone tether/welder handling, zaps and battery rips live in story/Lockdown.ts (all drones).
    g.security.onAlarm = (reason) => {
      s.setFlag('north_alarm');
      s.chronicle.record('stealth', `Tripped the North Wing security (${reason})`, { recklessness: 1 });
      g.audio.alarm();
      g.rig.shake(0.2);
      s.toast(reason === 'tripwire' ? 'LASER TRIPWIRE — SECURITY ALERT. The drone is coming.' : 'SPOTTED — SECURITY ALERT. The drone is coming.', 'alert');
      if (s.setFlag('hint_security'))
        g.after(2.5, () => s.toast(`Kill your lamp [F] to shrink its sight, throw a pinger [G], or knock it down with the Mag-Tether [${TOOL_TETHER + 1}].`, 'warn'));
    };
  }

  private release(): void {
    const g = this.g;
    const s = this.s;
    if (s.has('n3_released') && s.has('north_power') && !s.has('has_tracker')) {
      // M6 step 7: with power back, the sonar's short-range motion module pulls out and clips to the suit.
      s.setFlag('has_tracker');
      g.audio.itemGet();
      g.hud.itemGet('tracker', 'MOTION TRACKER', 'Moving things within about 26 m blip red on your minimap. Anything holding still is invisible to it, and interference makes it lie.');
      s.chronicle.record('explore', 'Pulled the sonar motion tracker', { curiosity: 1 }, { once: 'tracker' });
      g.save();
      return;
    }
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
          ...g.story.spike.sourceItem('cipher', 'EXTRACT CIPHER SEED', ['> COPYING KEY MATERIAL FROM RECORDER BUFFER ... OK', '> CIPHER SEED STORED IN SUIT BUFFER'], () => g.story.warden.say(WARDEN_SAYS.cipherCopied, 1.2)),
          {
            label: 'FRAGMENT 03:10 (BRIDGE)',
            run: (): TermLine[] => {
              s.chronicle.record('read', 'Listened to the black-box fragments', { curiosity: 2 }, { once: 'blackbox' });
              const sab = s.run.saboteur;
              const [note, lines]: [string, TermLine[]] =
                sab === 'thorne'
                  ? [
                      'Bridge audio, 03:10: Thorne, alone, reading a sequence of numbers aloud — slowly, like confirming them. Then: "...and that\'s the end of it." No intercom traffic at all.',
                      [{ text: '[THORNE] ...four. Seven. Two. Confirmed.' }, { text: "[THORNE] ...and that's the end of it." }, { text: '[STATIC]', cls: 'dimln' }],
                    ]
                  : sab === 'mercer'
                    ? [
                        'Bridge audio, 03:10: Thorne paging the Bio-Lab again and again. Nobody in the lab answers.',
                        [{ text: '[THORNE] Bio-Lab, bridge. Julian, pick up.' }, { text: '[THORNE] ...Julian. Pick up the damn— ' }, { text: '[NO ANSWER]', cls: 'warn' }],
                      ]
                    : [
                        'Bridge audio, 03:10: Thorne and Mercer arguing over the intercom about classifying Bathys. Both voices are clear — they were each where they say they were.',
                        [{ text: '[THORNE] —it stays classified until the board—' }, { text: "[MERCER, INTERCOM] —you don't get to bury it, Aris—" }, { text: '[STATIC]', cls: 'dimln' }],
                      ];
              s.addNote('blackbox_0310', 'Black box: 03:10', note);
              return lines;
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
        title: 'CCTV ARCHIVE — 03:00–03:15',
        items: [
          {
            label: 'REVIEW ALL CAMERAS',
            run: (): TermLine[] => {
              const n = nightOf(s);
              const sab = n.saboteur;
              const who = (id: CrewId) => CREW[id].short.toUpperCase();
              const lines: TermLine[] = [
                { text: `A-1 ATRIUM ..... 03:06 FIGURE CROSSING TO W-1, CARRYING A CASE · FACE TURNED AWAY`, cls: 'warn' },
                { text: `                 (${GLIMPSE[sab].vague.toUpperCase()})`, cls: 'dimln' },
                { text: `A-1 ATRIUM ..... 03:05 ${who('toby')} AT THE GALLEY${n.actual.sparks['03:05'] === 'galley' ? ` · ${who('sparks')} GETTING COFFEE` : ''}` },
                { text: 'B-2 BIO-LAB .... LOOPED 03:08–03:14', cls: 'bad' },
                { text: 'S-1 DOCK ....... LOOPED 03:05–03:13', cls: 'bad' },
                sab === 'sparks'
                  ? { text: 'C-1 COMMS ...... LOOPED 03:03–03:16', cls: 'bad' }
                  : { text: `C-1 COMMS ...... ${who('sparks')} AT DESK${n.actual.sparks['03:05'] === 'galley' ? ' (AWAY 03:04–03:08)' : ''}${n.tobyWith === 'sparks' ? ` · ${who('toby')} PRESENT` : ''}` },
                sab === 'sato'
                  ? { text: 'E-1 CORE ....... LOOPED 03:03–03:16', cls: 'bad' }
                  : { text: `E-1 CORE ....... ${who('sato')} AT CONSOLE${n.tobyWith === 'sato' ? ` · ${who('toby')} PRESENT` : ''}` },
                { text: `M-1 MEDBAY ..... ${who('rostova')} RESTOCKING${n.tobyWith === 'rostova' ? ` · ${who('toby')} PRESENT` : ''}` },
                { text: 'BRIDGE ......... NO CAMERA (DIRECTOR\'S ORDER)', cls: 'dimln' },
              ];
              s.chronicle.record('read', 'Reviewed the CCTV archive', { diligence: 2, curiosity: 1 }, { once: 'cctv_review' });
              s.setFlag('cctv_reviewed');
              s.addNote(
                'cctv_review',
                'CCTV review',
                `03:06: someone crossed the Atrium toward W-1 carrying a case — ${GLIMPSE[sab].vague}. Toby appears on camera with ${CREW[n.tobyWith].short}. Looped cameras: Bio-Lab door, dock${sab === 'sparks' ? ', and Comms itself' : sab === 'sato' ? ', and the Core' : ''}. The bridge has no camera.`,
              );
              return lines;
            },
          },
        ],
      },
      () => g.closeModal(),
    );
    s.addNote('cctv_gaps', 'CCTV gaps', 'Cameras on the Bio-Lab door and the dock both have gaps around the blast (03:05–03:14). Somebody looped them.');
  }

  /** Bram's corridor buffer, recovered in full: the run's strongest single clue, and the most work to reach. */
  private bramUplink(): void {
    const g = this.g;
    const s = this.s;
    if (!s.has('north_power')) {
      g.audio.deny();
      s.toast('The screen is dark. No power.', 'warn');
      return;
    }
    const ready = s.has('bram_online');
    g.openModal('terminal');
    g.terminal.open(
      {
        title: 'ACCESS LOG ARCHIVE — COMMS LOCAL LOOP',
        items: [
          {
            label: 'DOOR ACCESS 03:00–03:15',
            run: (): TermLine[] => [
              { text: '03:05:02  S-1 DOCK ......... ID [CORRUPTED]', cls: 'warn' },
              { text: '03:11:52  B-2 BIO-LAB ...... ID [CORRUPTED]', cls: 'warn' },
              { text: '03:12:09  BRIDGE LOCKDOWN .. MANUAL · CLEARANCE 5', cls: 'warn' },
              { text: '> Every ID in the window is corrupted the same way. One card, cloned or wiped.', cls: 'dimln' },
            ],
          },
          {
            label: 'UPLINK: UNIT-04 BUFFER',
            run: (): TermLine[] => {
              if (!ready)
                return [
                  { text: '! NO UNIT-04 HANDSHAKE', cls: 'bad' },
                  { text: '> Bram is offline. He would have to be running to sync.', cls: 'dimln' },
                ];
              const sab = s.run.saboteur;
              const desc = GLIMPSE[sab].exact;
              s.chronicle.record('read', "Recovered Bram's full corridor log", { diligence: 2, curiosity: 1 }, { once: 'bram_uplink', npc: 'bram', trust: 2 });
              s.setFlag('bram_uplinked');
              s.addNote(
                'bram_full',
                "Bram's full corridor log",
                `Recovered through the comms loop. 03:09:44 at the dock and 03:12:40 at conduit E-2, Bram logged the same person: ${desc}. Carrying a 4.1 kg cylinder, then a cutting torch.`,
              );
              return [
                { text: 'UNIT-04 BUFFER RECOVERY ........ 94%' },
                { text: `03:09:44  DOCK ........ SUBJECT: ${desc}`, cls: 'warn' },
                { text: '                       CARRYING: CYLINDRICAL OBJECT, 4.1 KG', cls: 'warn' },
                { text: `03:10:30  ATRIUM ...... SUBJECT: SAME · HEADING W (W-1)` },
                { text: `03:12:40  CONDUIT E-2 . SUBJECT: SAME · CUTTING TORCH`, cls: 'bad' },
              ];
            },
          },
        ],
      },
      () => g.closeModal(),
    );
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
    g.after(6, () => s.toast('All four wings are open. The crew are moving again. Now find out who did this.', 'info'));
  }
}
