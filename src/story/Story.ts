import * as THREE from 'three';
import { TOOL_WELDER, type Game } from '../core/Game';
import { CREW, CREW_ORDER, type CrewId } from '../data/crew';
import { CELL } from '../data/maps';
import { conduitTrace, grateSealClue } from '../data/truth';
import { STAGES } from '../state/GameState';
import type { TermLine, TermMenu } from '../ui/Terminal';
import type { Level } from '../world/Level';
import { Endgame } from './Endgame';
import { NorthWing } from './NorthWing';
import { Prologue } from './Prologue';
import { SouthWing } from './SouthWing';
import { WestWing } from './WestWing';

/**
 * Wing-by-wing story logic: interactables, weld points, scannables, terminals
 * and scripted beats. World state is always *derived from story flags* (see
 * `applyWorld`) so loading a save rebuilds the station exactly.
 */
export class Story {
  private atrium: Level;
  private east: Level;
  private grateKey: string;
  readonly west: WestWing;
  readonly south: SouthWing;
  readonly north: NorthWing;
  readonly endgame: Endgame;
  readonly prologue: Prologue;

  constructor(private g: Game) {
    this.atrium = g.station.level('atrium');
    this.east = g.station.level('east');
    this.grateKey = [...this.east.grates.keys()][0];
    this.registerAtrium();
    this.registerEast();
    this.west = new WestWing(g);
    this.south = new SouthWing(g);
    this.north = new NorthWing(g);
    this.endgame = new Endgame(g);
    this.prologue = new Prologue(g);
    g.state.bus.on('flag', (f) => {
      if (f === 'code_beta') {
        g.audio.itemGet();
        g.state.toast('OVERRIDE CODE BETA acquired — 1 of 3.', 'success');
        g.save();
      }
      if (f === 'm2_reported') {
        g.save();
        g.after(2, () => g.state.toast('The West Wing intercom light is blinking. Someone in there is alive.', 'info'));
      }
      if (f === 'code_gamma') {
        g.audio.itemGet();
        g.state.toast('OVERRIDE CODE GAMMA acquired — 2 of 3.', 'success');
        g.save();
      }
    });
  }

  private get s() {
    return this.g.state;
  }

  // =========================================================================
  // Objectives — ordered from most to least advanced, so they never regress
  // =========================================================================

  refreshObjective(): void {
    const s = this.s;
    let o: string;
    const wing = this.prologue.objective() ?? this.endgame.objective() ?? this.north.objective() ?? this.south.objective() ?? this.west.objective();
    if (wing) o = wing;
    else if (s.has('core_online')) {
      if (!s.has('sato_freed')) o = 'Free whoever is trapped behind the grate in the Core chamber';
      else if (!s.has('code_beta') && !s.has('sato_withheld')) o = 'Ask Sato for Override Code Beta';
      else o = 'Return to the Atrium and report to Thorne';
    } else if (s.has('relay_solved')) o = 'Cross the bridge and restart the Geothermal Core';
    else if (s.has('east_entered')) o = 'Power the Turbine Hall bridge from the relay terminal';
    else if (s.has('conduit_welded')) o = 'Enter the East Wing';
    else if (s.has('has_welder'))
      o = s.has('saw_cut_conduit') ? 'Weld conduit E-2 — equip the welder [2] and hold LMB at the cut' : 'Find the cut in conduit E-2 along the East corridor (scan)';
    else if (s.has('closet_seen'))
      o = s.has('closet_code_known') ? 'Open maintenance closet M-1 (code is in your dossier)' : 'Get the code for closet M-1 — ask around, or scan the keypad';
    else if (s.has('saw_cut_conduit')) o = 'Find a welder — try maintenance closet M-1 off the Atrium';
    else if (s.has('knows_conduit_fault') || s.has('tried_east_door')) o = 'Trace conduit E-2 along the East corridor wall — hold LMB to scan';
    else if (s.has('console_checked')) o = 'Reach the East Wing bulkhead';
    else if (s.has('met_thorne')) o = 'Check the status console by the north wall';
    else o = 'Find the surviving crew in the Atrium';
    s.setObjective(o);
  }

  // =========================================================================
  // World state from flags (used on load; idempotent)
  // =========================================================================

  applyWorld(instant: boolean): void {
    const s = this.s;
    const g = this.g;
    if (s.has('console_checked')) this.atrium.consoles.get('C')!.mode = 'alert';
    if (s.has('has_welder')) {
      g.tools[TOOL_WELDER].owned = true;
      this.atrium.takeWelder();
    }
    if (s.has('closet_open')) this.atrium.openDoor('K', instant);
    if (s.has('keypad_scanned')) g.scannables.filter((x) => x.id === 'keypad').forEach((x) => (x.done = true));
    if (s.has('conduit_welded')) {
      this.atrium.repairConduit();
      this.atrium.openDoor('D', instant);
      this.markWeld('conduit');
    }
    if (s.has('leak_sealed')) {
      this.east.sealLeak(0);
      this.markWeld('leak');
    }
    if (s.has('arcs_disabled')) {
      g.hazards.disableArcs(this.east);
      this.east.junctions.forEach((j) => j.mat.color.set(0x4ade80));
      this.markWeld('junction');
    }
    if (s.has('relay_solved')) {
      this.east.extendBridge(instant);
      this.east.consoles.get('R')!.mode = 'ok';
    }
    if (s.has('sato_freed')) {
      this.east.cutGrate(this.grateKey);
      this.markWeld('grate');
      this.satoToWork(instant);
    }
    if (s.has('core_online')) {
      this.east.setCoreOnline();
      this.east.consoles.get('Q')!.mode = 'ok';
      this.atrium.consoles.get('C')!.mode = 'ok';
    }
    this.west.applyWorld(instant);
    this.south.applyWorld(instant);
    this.north.applyWorld(instant);
    this.endgame.applyWorld(instant);
    this.prologue.applyWorld(instant);
  }

  /** Whether a crew member can be spoken to face-to-face right now (others answer intercoms). */
  canTalk(id: CrewId): boolean {
    return this.west.canTalk(id) && this.south.canTalk(id) && this.north.canTalk(id);
  }

  private markWeld(id: string): void {
    const p = this.g.welder.find(id);
    if (p) {
      p.done = true;
      p.progress = 1;
    }
  }

  // =========================================================================
  // Per-frame bits & ambient lines
  // =========================================================================

  update(dt: number): void {
    this.west.update(dt);
    this.south.update(dt);
    this.north.update(dt);
    this.endgame.update(dt);
    this.prologue.update(dt);
    const g = this.g;
    const sato = g.npc('sato');
    if (!this.s.has('sato_freed') && !this.s.has('sato_called') && sato.position.distanceTo(g.player.position) < 12) {
      this.s.setFlag('sato_called');
      g.bark('sato', 'Hey! HEY! Is someone out there?! Over here — behind the grate!', 4.5);
    }
  }

  /** Context-specific idle bark override (null = use the NPC's default lines). */
  barkFor(id: CrewId): string | null {
    const s = this.s;
    if (id === 'sato' && !s.has('sato_freed')) return 'The grate! You need a welder for the grate!';
    if (id === 'toby' && s.has('toby_coerced')) return '...';
    if (id === 'mercer' && s.has('dive_via_bypass')) return 'You broke my lock. You broke my LOCK.';
    if (id === 'sparks' && !s.has('n3_released')) return 'Hello? Is someone out there?';
    if (id === 'bram' && !s.has('bram_online')) return '';
    return null;
  }

  enterChunk(level: Level): void {
    if (level.id === 'east' && this.s.setFlag('east_entered')) {
      this.g.hud.area('EAST WING · GEOTHERMAL CORE');
      this.g.audio.impact(0.3);
      this.s.chronicle.record('explore', 'Entered the East Wing', { curiosity: 1 });
    }
    this.west.enterChunk(level);
    this.south.enterChunk(level);
    this.north.enterChunk(level);
    this.prologue.enterChunk(level);
  }

  // =========================================================================
  // ATRIUM
  // =========================================================================

  private registerAtrium(): void {
    const g = this.g;
    const a = this.atrium;
    const consolePos = a.consoles.get('C')!.pos;
    g.interactions.add({
      id: 'console',
      position: consolePos.clone().add(new THREE.Vector3(0, 0, 0.8)),
      range: 2.3,
      promptHeight: 2.2,
      label: () => 'Use status console',
      onInteract: () => this.openStatusConsole(),
    });

    for (const door of a.doors) {
      const pos = door.pos.clone().addScaledVector(door.facing, CELL * 0.9);
      // N, S and Y belong to their wings' story modules.
      if (door.ch === 'N' || door.ch === 'S' || door.ch === 'Y') continue;
      if (door.ch === 'K') {
        g.interactions.add({
          id: 'keypad',
          position: pos,
          range: 2.2,
          promptHeight: 2.2,
          label: () => 'Use keypad · closet M-1',
          enabled: () => !this.s.has('closet_open'),
          onInteract: () => this.openKeypad(),
        });
        g.addScannable({
          id: 'keypad',
          points: [door.pos.clone().addScaledVector(door.facing, CELL * 0.55)],
          need: 0.9,
          enabled: () => !this.s.has('closet_open'),
          onReveal: () => {
            this.s.setFlag('keypad_scanned');
            this.s.setFlag('closet_seen');
            this.s.chronicle.record('scan', 'Scanned the closet keypad for residue', { curiosity: 2 });
            this.s.addNote('keypad_residue', 'Keypad residue', 'The scanner picked up skin-oil residue on four keys of the M-1 keypad. Residue fades over time — the faintest key was pressed first.');
            this.s.toast('Scanner: residue on four keys. The keypad will show how worn each one is.', 'success');
          },
        });
        continue;
      }
      g.interactions.add({
        id: `door-${door.ch}`,
        position: pos,
        range: 2.2,
        promptHeight: 2.4,
        label: () => (door.ch === 'D' ? 'Inspect East bulkhead' : `Inspect ${door.info.label} bulkhead`),
        enabled: () => !door.powered,
        onInteract: () => this.inspectDoor(door.ch),
      });
    }

    const rack = a.welderRack!;
    g.interactions.add({
      id: 'welder',
      position: rack.pos,
      range: 2.4,
      promptHeight: 2.2,
      label: () => 'Take the Arc Welder',
      enabled: () => !this.s.has('has_welder'),
      onInteract: () => this.takeWelder(),
    });

    const c = a.conduit!;
    g.welder.add({
      id: 'conduit',
      pos: c.cutPos.clone(),
      label: 'CONDUIT E-2',
      work: 1.8,
      enabled: () => this.s.has('saw_cut_conduit'),
      onComplete: () => this.conduitWelded(),
    });
  }

  discoverConduit(): void {
    const s = this.s;
    const trace = conduitTrace(s);
    s.setFlag('saw_cut_conduit');
    s.chronicle.record('discovery', 'Traced and found the cut conduit E-2', { curiosity: 2, diligence: 1 });
    s.addNote(
      'conduit_cut',
      'Conduit E-2 severed',
      `The power conduit feeding the East bulkhead is cut about 6 m short of the door. Clean edges — a cutting tool, not blast damage. Residue on the cut: ${trace.trace}. That's something you'd pick up around ${trace.place}.`,
    );
    this.g.rig.shake(0.2);
  }

  private inspectDoor(ch: string): void {
    const door = this.atrium.doors.find((d) => d.ch === ch)!;
    const s = this.s;
    const g = this.g;
    s.chronicle.record('inspect', `Inspected ${door.info.label} bulkhead`, { curiosity: 1 }, { once: `door_${ch}` });
    g.audio.deny();
    if (ch !== 'D') {
      s.toast(`${door.info.label} · ${door.info.sub}: ${door.info.sealed}`, 'warn');
      return;
    }
    g.rig.shake(0.15);
    if (!s.has('saw_cut_conduit')) {
      s.toast("The East bulkhead's servo is dead — no power reaching it. The fault is somewhere upstream along conduit E-2.", 'warn');
      s.setFlag('tried_east_door');
    } else if (!s.has('has_welder')) {
      s.toast('Conduit E-2 is cut. You need a welder — maintenance closet M-1 is just off the Atrium.', 'warn');
    } else {
      s.toast('Weld the cut in conduit E-2 back there to power this door. Equip the welder with [2].', 'warn');
    }
  }

  private openKeypad(): void {
    const g = this.g;
    const s = this.s;
    s.setFlag('closet_seen');
    const code = s.secrets.closetCode;
    const wear = s.has('keypad_scanned') ? Object.fromEntries(code.split('').map((d, i) => [d, 0.25 + i * 0.25])) : null;
    g.openModal('keypad');
    g.keypad.open({
      title: 'CLOSET M-1 · MAINTENANCE',
      wear,
      check: (entry) => entry === code,
      onClose: (opened) => {
        g.closeModal();
        if (!opened) return;
        const method = s.has('closet_by_toby') ? 'toby' : s.has('keypad_scanned') ? 'residue' : 'guess';
        s.setFlag('closet_open');
        s.setFlag(`closet_via_${method}`);
        s.chronicle.record(
          'closet',
          `Opened closet M-1 (${method})`,
          method === 'residue' ? { curiosity: 2 } : method === 'guess' ? { recklessness: 1, curiosity: 1 } : {},
        );
        this.atrium.openDoor('K');
        g.audio.doorOpen();
      },
    });
  }

  private takeWelder(): void {
    const g = this.g;
    const s = this.s;
    s.setFlag('has_welder');
    this.atrium.takeWelder();
    g.tools[TOOL_WELDER].owned = true;
    g.equip(TOOL_WELDER);
    g.audio.itemGet();
    g.hud.itemGet('welder', 'ARC WELDER', 'Repairs conduits, seals hull leaks, cuts rusted grates. Hold LMB — keep the heat in the green.');
    g.forceHint('<kbd>2</kbd> welder · <kbd>1</kbd> scanner · <kbd>Hold LMB</kbd> on ✕ weld points', 9);
    s.chronicle.record('item', 'Recovered the Arc Welder', { diligence: 1 });
    g.save();
  }

  private conduitWelded(): void {
    const g = this.g;
    const s = this.s;
    s.setFlag('conduit_welded');
    this.atrium.repairConduit();
    g.after(0.6, () => {
      this.atrium.openDoor('D');
      g.audio.doorOpen();
      g.rig.shake(0.25);
      s.toast('Conduit E-2 bridged — the East bulkhead is powered.', 'success');
    });
    g.save();
  }

  private openStatusConsole(): void {
    const g = this.g;
    const s = this.s;
    g.openModal('terminal');
    const firstCheck = !s.has('console_checked');
    const row = (a: string, b: string, c: string, d: string) => `${a.padEnd(21)}${b.padEnd(11)}${c.padEnd(12)}${d}`;
    const coreOn = s.has('core_online');
    const menu: TermMenu = {
      title: 'EREBUS-9 STATION OS v4.1 — ATRIUM NODE',
      items: [
        {
          label: 'STATION STATUS',
          run: (): TermLine[] => {
            s.setFlag('console_checked');
            s.chronicle.record('read', 'Read station status', { curiosity: 1, diligence: 1 }, { once: 'term_status' });
            const codes = ['code_alpha', 'code_beta', 'code_gamma'].filter((f) => s.has(f)).length;
            return [
              { text: row('WING', 'POWER', 'PRESSURE', 'ACCESS') },
              { text: '─'.repeat(64), cls: 'dimln' },
              { text: row('HUB / ATRIUM', coreOn ? 'MAIN' : 'AUX 31%', 'NOMINAL', 'OPEN') },
              coreOn
                ? { text: row('EAST · GEOTHERMAL', 'ONLINE', 'NOMINAL', 'OPEN') }
                : { text: row('EAST · GEOTHERMAL', 'OFFLINE', 'UNKNOWN', s.has('conduit_welded') ? 'OPEN' : 'BULKHEAD UNPOWERED'), cls: 'bad' },
              s.has('rostova_released')
                ? { text: row('WEST · BIO-LAB', 'LOCAL', 'NOMINAL', 'DECON CYCLE') }
                : { text: row('WEST · BIO-LAB', 'LOCAL', 'NOMINAL', 'QUARANTINE LOCK'), cls: 'warn' },
              s.has('north_power')
                ? { text: row('NORTH · COMMS', 'MAIN', 'NOMINAL', 'OPEN') }
                : s.has('north_equalised')
                  ? { text: row('NORTH · COMMS', 'DARK', 'NOMINAL', 'OPEN'), cls: 'warn' }
                  : { text: row('NORTH · COMMS', 'LOCAL', 'Δ −0.4 ATM', 'SEALED'), cls: 'warn' },
              s.has('dock_drained')
                ? { text: row('SOUTH · SUB DOCK', 'MAIN', 'NOMINAL', 'OPEN') }
                : { text: row('SOUTH · SUB DOCK', 'OFFLINE', 'FLOODED', 'SEALED'), cls: 'bad' },
              { text: '' },
              { text: `ESCAPE SUBMERSIBLE  : DOCKED · OVERRIDE CODES ${codes}/3 · BALLAST EMPTY`, cls: 'warn' },
              { text: `HUB STRUCTURAL LOAD : ${STAGES[s.stage]}`, cls: s.stage >= 1 ? 'bad' : undefined },
              { text: '' },
              coreOn ? { text: '> GEOTHERMAL CORE ONLINE — LOWER DECKS ON MAIN POWER' } : { text: '! GEOTHERMAL CORE OFFLINE — ALL LOWER-DECK SYSTEMS ON BATTERY', cls: 'bad' },
            ];
          },
        },
        {
          label: 'CREW MANIFEST / BIOMONITOR',
          run: (): TermLine[] => {
            CREW_ORDER.forEach((id) => s.learnOf(id));
            s.chronicle.record('read', 'Read crew manifest', { curiosity: 1 }, { once: 'term_manifest' });
            const status = (id: CrewId) => (id === 'sato' && s.has('sato_freed') ? 'EAST WING — CORE CONTROL' : CREW[id].manifestStatus);
            return [
              { text: `${'CREW'.padEnd(26)}BIOMONITOR` },
              { text: '─'.repeat(64), cls: 'dimln' },
              ...CREW_ORDER.map((id) => ({
                text: `${CREW[id].name.padEnd(26)}${status(id)}`,
                cls: (status(id).includes('LOST') || status(id).includes('UNKNOWN') ? 'bad' : undefined) as TermLine['cls'],
              })),
              { text: `${'VANCE (CONTRACTOR)'.padEnd(26)}UNREGISTERED VISITOR`, cls: 'dimln' },
            ];
          },
        },
        {
          label: 'INCIDENT LOG',
          run: (): TermLine[] => {
            s.chronicle.record('read', 'Read incident log', { curiosity: 2 }, { once: 'term_log' });
            s.addNote(
              'incident_log',
              'Incident log anomalies',
              'The "quake" origin was triangulated to the Lower Vault (B-4), not the trench wall. The bridge lockdown used a manual Clearance-5 override, card ID corrupted. A second charge cut my tether 18 seconds after I docked.',
            );
            const lines: TermLine[] = [
              { text: '03:11:52  BIO-LAB DOOR B-2 CYCLED — KEYCARD ID [CORRUPTED]' },
              { text: '03:12:07  SEISMIC EVENT — ORIGIN TRIANGULATED: LOWER VAULT (B-4)', cls: 'warn' },
              { text: '03:12:09  COMMAND BRIDGE LOCKDOWN — MANUAL OVERRIDE, CLEARANCE 5', cls: 'warn' },
              { text: '03:12:40  RELAY E-2 CONTINUITY FAULT', cls: 'bad' },
              { text: '03:14:00  AUTOMATED DISTRESS BEACON ENGAGED' },
              { text: '03:51:18  BRIDGE LOCKDOWN RELEASED' },
              { text: '04:06:33  EXTERNAL DOCKING — TETHER-SKIFF "MARLIN"' },
              { text: '04:06:51  SECONDARY CHARGE — UPPER AIRLOCK UMBILICAL', cls: 'bad' },
            ];
            if (s.has('core_online')) lines.push({ text: '--:--:--  GEOTHERMAL CORE RESTART — OPERATOR: CONTRACTOR' }, { text: '--:--:--  BULKHEAD N-3 SEALED — MANUAL, CLEARANCE [CORRUPTED]', cls: 'bad' });
            return [...lines, { text: '' }, { text: '> NOTE: SEISMIC ORIGIN INCONSISTENT WITH TRENCH FAULT MODEL', cls: 'dimln' }];
          },
        },
        {
          label: 'BULKHEAD CONTROL',
          run: (): TermLine[] => {
            s.setFlag('knows_conduit_fault');
            const eOpen = s.has('conduit_welded');
            return [
              { text: `${'BULKHEAD'.padEnd(12)}${'STATE'.padEnd(10)}SERVO` },
              { text: '─'.repeat(64), cls: 'dimln' },
              s.has('north_equalised')
                ? { text: `${'N-1'.padEnd(12)}${'OPEN'.padEnd(10)}PRESSURE BALANCED` }
                : { text: `${'N-1'.padEnd(12)}${'SEALED'.padEnd(10)}PRESSURE INTERLOCK`, cls: 'warn' },
              s.has('rostova_released')
                ? { text: `${'W-1'.padEnd(12)}${'OPEN'.padEnd(10)}DECON CYCLE (MEDICAL)` }
                : { text: `${'W-1'.padEnd(12)}${'LOCKED'.padEnd(10)}QUARANTINE PROTOCOL 7 · INTERCOM`, cls: 'warn' },
              s.has('dock_drained')
                ? { text: `${'S-1'.padEnd(12)}${'OPEN'.padEnd(10)}DOCK DRY` }
                : { text: `${'S-1'.padEnd(12)}${'SEALED'.padEnd(10)}DOCK FLOODED`, cls: 'bad' },
              eOpen ? { text: `${'E-1'.padEnd(12)}${'OPEN'.padEnd(10)}POWERED` } : { text: `${'E-1'.padEnd(12)}${'CLOSED'.padEnd(10)}NO POWER`, cls: 'bad' },
              { text: `${'M-1'.padEnd(12)}${(s.has('closet_open') ? 'OPEN' : 'LOCKED').padEnd(10)}KEYPAD (MAINTENANCE)` },
              { text: '' },
              ...(eOpen
                ? []
                : [
                    { text: '! E-1 FEED: CONDUIT E-2 — CONTINUITY FAULT 6.2 m FROM ATRIUM JUNCTION', cls: 'bad' as const },
                    { text: '> RECOMMEND: TRACE CONDUIT E-2 WITH A DIAGNOSTIC SCANNER', cls: 'dimln' as const },
                    { text: '> MAINTENANCE WELDER ON FILE: CLOSET M-1 (ATRIUM, EAST WALL)', cls: 'dimln' as const },
                  ]),
            ];
          },
        },
      ],
    };
    g.terminal.open(menu, () => {
      g.closeModal();
      // First status check triggers an aftershock: an event-driven escalation, not a timer.
      if (firstCheck && s.has('console_checked') && s.stage === 0) {
        g.after(0.9, () => s.advanceStage('AFTERSHOCK'));
        this.atrium.consoles.get('C')!.mode = 'alert';
      }
    });
  }

  // =========================================================================
  // EAST WING
  // =========================================================================

  private registerEast(): void {
    const g = this.g;
    const e = this.east;
    const relayPos = e.consoles.get('R')!.pos;
    g.interactions.add({
      id: 'relay',
      position: relayPos.clone().add(new THREE.Vector3(0, 0, 0.8)),
      range: 2.3,
      promptHeight: 2.2,
      label: () => (this.s.has('relay_solved') ? 'Relay terminal (bridge powered)' : 'Use relay terminal'),
      onInteract: () => this.openRelay(),
    });
    const corePos = e.consoles.get('Q')!.pos;
    g.interactions.add({
      id: 'core',
      position: corePos.clone().add(new THREE.Vector3(0, 0, 0.8)),
      range: 2.3,
      promptHeight: 2.2,
      label: () => (this.s.has('core_online') ? 'Core control (online)' : 'Core control console'),
      onInteract: () => this.openCoreConsole(),
    });

    const leak = e.leaks[0];
    g.welder.add({
      id: 'leak',
      pos: leak.pos.clone(),
      label: 'HULL BREACH',
      work: 1.4,
      onComplete: () => {
        this.s.setFlag('leak_sealed');
        e.sealLeak(0);
        this.s.toast('Hull breach sealed. The spray dies to a drip.', 'success');
        g.save();
      },
    });
    const j = e.junctions[0];
    g.welder.add({
      id: 'junction',
      pos: j.pos.clone().setY(1.0),
      label: 'ARC JUNCTION',
      work: 1.2,
      onComplete: () => {
        this.s.setFlag('arcs_disabled');
        g.hazards.disableArcs(e);
        j.mat.color.set(0x4ade80);
        g.audio.zap(0.8);
        this.s.toast('Junction fused shut — the arc gate is dead.', 'success');
      },
    });
    const grate = e.grates.get(this.grateKey)!;
    g.welder.add({
      id: 'grate',
      pos: grate.pos.clone().setY(1.0).add(new THREE.Vector3(0, 0, -0.9)),
      label: 'RUSTED GRATE',
      work: 2.2,
      onComplete: () => this.freeSato(),
    });
  }

  private openRelay(): void {
    const g = this.g;
    if (this.s.has('relay_solved')) {
      this.s.toast('Bridge relay already routed. Power is flowing.', 'info');
      return;
    }
    g.openModal('relay');
    g.relay.open((solved) => {
      g.closeModal();
      if (solved) this.relaySolved();
    });
  }

  private relaySolved(): void {
    const g = this.g;
    const s = this.s;
    s.setFlag('relay_solved');
    s.chronicle.record('puzzle', 'Routed power to the turbine bridge', { diligence: 1, curiosity: 1 });
    this.east.consoles.get('R')!.mode = 'ok';
    this.east.extendBridge();
    g.audio.doorOpen();
    g.rig.shake(0.3);
    s.toast('Bridge relay powered — the turbine bridge is extending.', 'success');
    g.save();
  }

  private freeSato(): void {
    const g = this.g;
    const s = this.s;
    s.setFlag('sato_freed');
    this.east.cutGrate(this.grateKey);
    g.audio.impact(0.4);
    g.rig.shake(0.3);
    s.addNote('grate_seal', 'Sato’s grate', grateSealClue(s));
    s.chronicle.record('rescue', 'Cut Sato free', { empathy: 1, diligence: 1 }, { npc: 'sato', trust: 6 });
    g.bark('sato', s.isSaboteur('sato') ? 'Finally. Thought I’d cook in there.' : 'Oh thank god. Thank you!', 3);
    this.satoToWork(false);
    g.save();
  }

  /** Sato leaves her cell and works between the core console and the core. */
  private satoToWork(instant: boolean): void {
    const e = this.east;
    const sato = this.g.npc('sato');
    const grate = e.grates.get(this.grateKey)!.pos;
    const q = e.consoles.get('Q')!.pos;
    const core = e.corePos!;
    const work = [
      { x: q.x + 0.6, z: q.z + 1.6, wait: 7, face: Math.PI },
      { x: core.x - 3.2, z: core.z + 1.5, wait: 5, face: Math.PI / 2 },
    ];
    if (instant) {
      sato.position.set(work[0].x, 0, work[0].z);
      sato.setBehaviour({ kind: 'schedule', points: work });
    } else {
      sato.setBehaviour({
        kind: 'schedule',
        points: [{ x: grate.x, z: grate.z + 1.2, wait: 0 }, { x: grate.x, z: grate.z - 1.4, wait: 0.5 }, ...work],
        loopFrom: 2,
      });
    }
  }

  private openCoreConsole(): void {
    const g = this.g;
    const s = this.s;
    const online = s.has('core_online');
    let restart = false;
    g.openModal('terminal');
    const menu: TermMenu = {
      title: 'GEOTHERMAL CORE CONTROL — E-WING',
      items: [
        {
          label: 'CORE STATUS',
          run: () =>
            online
              ? [{ text: 'CORE STATE ......... ONLINE' }, { text: 'OUTPUT ............. 212 MW' }, { text: 'TURBINES ........... 4/4 SPINNING' }, { text: 'CORE TEMP .......... NOMINAL' }]
              : [
                  { text: 'CORE STATE ......... COLD SHUTDOWN', cls: 'bad' },
                  { text: 'OUTPUT ............. 0 MW', cls: 'bad' },
                  { text: `BRIDGE RELAY ....... ${s.has('relay_solved') ? 'POWERED' : 'UNROUTED'}`, cls: s.has('relay_solved') ? undefined : 'warn' },
                  { text: 'SHUTDOWN CAUSE ..... MANUAL SCRAM — OPERATOR ID [CORRUPTED]', cls: 'warn' },
                ],
        },
        ...(online
          ? []
          : [
              {
                label: 'INITIATE RESTART SEQUENCE',
                run: (): TermLine[] => {
                  restart = true;
                  return [
                    { text: '> PURGING COOLANT LINES ........ OK' },
                    { text: '> UNLOCKING TURBINE BRAKES ..... OK' },
                    { text: '> CORE IGNITION ARMED' },
                    { text: '' },
                    { text: '! LOG OFF TO IGNITE — STAND CLEAR OF THE CORE', cls: 'warn' },
                  ];
                },
              },
            ]),
      ],
    };
    g.terminal.open(menu, () => {
      g.closeModal();
      if (restart && !s.has('core_online')) this.coreRestart();
    });
  }

  /** The milestone's climax: event-driven escalation plus the first sabotage foreshadow. */
  private coreRestart(): void {
    const g = this.g;
    const s = this.s;
    s.setFlag('core_online');
    s.chronicle.record('core', 'Restarted the geothermal core', { diligence: 2 });
    g.audio.coreStart();
    g.rig.shake(0.4);
    g.after(2.6, () => {
      this.east.setCoreOnline();
      this.east.consoles.get('Q')!.mode = 'ok';
      this.atrium.consoles.get('C')!.mode = 'ok';
      g.rig.shake(0.9);
      s.toast('GEOTHERMAL CORE ONLINE — main power restored to the lower decks.', 'success');
      if (s.has('sato_freed')) g.bark('sato', 'Listen to her sing!', 3);
      else g.bark('sato', 'Was that the core?! Get me OUT of here!', 3.5);
    });
    g.after(5, () => s.advanceStage('CORE SURGE'));
    g.after(8, () => {
      g.audio.impact(0.6);
      g.rig.shake(0.5);
      s.toast('Somewhere above, a bulkhead slams shut. Nobody on comms admits to it.', 'alert');
      s.setFlag('sabotage_foreshadow');
      s.addNote('surge_bulkhead', 'Bulkhead sealed during the surge', 'Seconds after the core came back, bulkhead N-3 sealed itself manually. Someone used the power surge as cover.');
      g.save();
    });
  }
}
