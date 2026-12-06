import * as THREE from 'three';
import { TOOL_SCANNER, type Game } from '../core/Game';
import { CELL } from '../data/maps';
import { PixelTextureGenerator as Pix } from '../graphics/PixelTextureGenerator';
import type { TermLine, TermMenu } from '../ui/Terminal';
import { prologueRefs, type PrologueRefs } from '../world/build/prologue';
import type { Level } from '../world/Level';

/** Station time when the checkpoint log is read: four minutes after the blast. */
const LOG_TIME = '04:10:51';

/**
 * Opening sequence: "Docking Bay 04". A linear, NPC-free route on the upper
 * docking ring, minutes after the blast that cut Vance's umbilical.
 *
 *  1. Wrecked airlock: move, aim the lamp, take the Diagnostic Scanner.
 *  2. Flooded observation catwalk: D4-2 is dead. Equip the scanner, trace its
 *     feed behind the wall panels to a blown junction box, reset the breaker.
 *  3. Security checkpoint: the terminal log shows the blast was a manual
 *     override from inside (USER: UNKNOWN_ADMIN), and the Atrium survivors are
 *     arguing over the escape sub's codes.
 *  4. Release the interlock, cycle the pressure wheel, climb down into the
 *     Central Atrium.
 *
 * As everywhere else, world state is derived from flags (`applyWorld`).
 */
export class Prologue {
  private level: Level;
  private refs: PrologueRefs;
  private groanTimer = 4;
  private corridorHintShown = false;

  constructor(private g: Game) {
    this.level = g.station.level('prologue');
    this.refs = prologueRefs(this.level);
    this.register();
  }

  private get s() {
    return this.g.state;
  }

  /** True until the player has climbed down into the Atrium. */
  get active(): boolean {
    return !this.s.has('prologue_done');
  }

  /** Spawn point inside the wrecked airlock. */
  get spawn(): THREE.Vector3 {
    return this.level.spawns['P'];
  }

  objective(): string | null {
    const s = this.s;
    if (!this.active) return null;
    if (!s.has('pro_scanner')) return 'Search the wrecked airlock — an emergency locker is hanging open';
    if (!s.has('pro_breaker')) {
      if (!s.has('pro_corridor')) return 'Take the MAINT-04 service route';
      if (!s.has('pro_traced')) return 'D4-2 is dead. Equip the scanner [1 / RMB] and trace its power feed (hold LMB)';
      return 'Reset the breaker at the blown junction box';
    }
    if (!s.has('pro_log')) return 'Check the security checkpoint terminal';
    if (!s.has('pro_interlock')) return 'Release the Atrium pressure interlock from the terminal';
    return 'Cycle the pressure wheel — climb down to the Central Atrium';
  }

  /** One contextual tip at a time while the prologue runs (null = none). */
  hint(moved: boolean): string | null {
    const s = this.s;
    if (!moved) return '<kbd>WASD</kbd> move · <kbd>Mouse</kbd> aim your lamp';
    if (s.has('pro_scanner') && s.has('pro_corridor') && !s.has('pro_traced')) {
      if (this.g.toolIndex !== TOOL_SCANNER) return '<kbd>1</kbd> or <kbd>RMB</kbd> equip the scanner';
      return '<kbd>Hold LMB</kbd> sweep the walls — find D4-2\'s feed';
    }
    return null;
  }

  applyWorld(instant: boolean): void {
    const s = this.s;
    const L = this.level;
    if (s.has('pro_scanner')) {
      this.g.tools[TOOL_SCANNER].owned = true;
      L.pickups.get('scanner')!.object.visible = false;
      L.openDoor('q', instant);
    }
    if (s.has('pro_breaker')) {
      this.resetBreakerVisuals();
      L.openDoor('9', instant);
    }
  }

  enterChunk(level: Level): void {
    if (level.id !== 'prologue') return;
    if (this.s.setFlag('pro_entered')) this.g.hud.area('DOCKING BAY 04 · UPPER RING');
  }

  update(dt: number): void {
    if (!this.active) return;
    const g = this.g;
    const s = this.s;
    const L = this.level;
    if (g.station.chunkAt(g.player.position) !== L) return;
    const [c] = g.station.localCell(L, g.player.position);
    const inCorridor = c >= 8 && c <= 21;

    // Entering the catwalk: the trench below, the hull groaning around you.
    if (inCorridor && s.setFlag('pro_corridor')) {
      g.audio.creak();
      g.rig.shake(0.12);
      g.after(1.4, () => s.toast('The catwalk glass weeps along a hairline fracture. Somewhere below, metal groans under 612 atmospheres.', 'info'));
    }
    if (inCorridor) {
      this.groanTimer -= dt;
      if (this.groanTimer <= 0) {
        this.groanTimer = 9 + Math.random() * 9;
        g.audio.creak();
        if (Math.random() < 0.4) g.rig.shake(0.08);
      }
    }
    if (inCorridor && s.has('pro_scanner') && !s.has('pro_traced') && !this.corridorHintShown && c >= 17) {
      this.corridorHintShown = true;
      s.toast('Bulkhead D4-2 ahead is dark. If its feed is cut, the scanner will show where.', 'info');
    }

    // Scanner sweep reveals D4-2's feed behind the panels.
    const cd = this.refs.conduit;
    if (cd) {
      const traced = s.has('pro_traced');
      const hit = g.isScanning('SIGNAL_LOGIC') && cd.points.some((p) => g.flashlight.inScanCone(p, g.player.position, 9));
      if (hit) cd.reveal = Math.min(1, cd.reveal + dt * 1.2);
      else cd.reveal = Math.max(traced && !s.has('pro_breaker') ? 0.35 : 0, cd.reveal - dt * 0.45);
      cd.group.visible = cd.reveal > 0.01;
      cd.material.opacity = cd.reveal * 0.9;
      if (!traced && cd.reveal >= 1) this.traced();
    }
  }

  /** World-anchored labels (called from the game's label pass). */
  labels(add: (id: string, pos: THREE.Vector3, html: string, cls: string) => void): void {
    const cd = this.refs.conduit;
    if (cd && cd.reveal > 0.5 && !this.s.has('pro_breaker')) add('pro-feed', cd.label, '⚠ FEED D4-2 · <span class="hi">BREAKER TRIPPED</span>', 'scan');
  }

  // ---------------------------------------------------------------------------

  private register(): void {
    const g = this.g;
    const s = this.s;
    const L = this.level;
    const door = (ch: string) => L.doors.find((d) => d.ch === ch)!;
    const before = (d: ReturnType<typeof door>, k = 0.9) => d.pos.clone().addScaledVector(d.facing, CELL * k);

    // ---- Room 1: wrecked airlock ----
    const locker = L.pickups.get('scanner')!;
    g.interactions.add({
      id: 'pro-locker',
      position: locker.pos,
      range: 2.3,
      promptHeight: 2.2,
      label: () => 'Take the Diagnostic Scanner',
      enabled: () => !s.has('pro_scanner'),
      onInteract: () => this.takeScanner(),
    });
    const skiff = door('!');
    g.interactions.add({
      id: 'pro-skiff',
      position: before(skiff),
      range: 2.4,
      promptHeight: 2.6,
      label: () => 'Inspect the skiff lock',
      onInteract: () => {
        g.audio.deny();
        const first = s.setFlag('pro_scorch');
        s.toast(
          first
            ? 'Your umbilical hatch. The inner frame is peeled outward and the soot fans INTO the airlock. The charge was set on the station side.'
            : 'Nothing beyond the seal but black water. The Marlin is gone.',
          'warn',
        );
        if (first) {
          s.chronicle.record('inspect', 'Read the blast pattern on the skiff lock', { curiosity: 2 });
          s.addNote('bay04_scorch', 'Bay 04 blast pattern', 'The skiff lock\'s inner frame is peeled outward and the soot fans into the airlock. Whatever cut my umbilical was planted on the station side of the hatch — not a quake, not a hull failure.');
        }
      },
    });
    if (this.refs.gauge) {
      g.interactions.add({
        id: 'pro-gauge',
        position: this.refs.gauge,
        range: 2.0,
        promptHeight: 2.3,
        label: () => 'Read the depth gauge',
        onInteract: () => {
          g.audio.beep(520, 0.06, 0.05, 'triangle');
          s.chronicle.record('inspect', 'Read the Bay 04 depth gauge', { curiosity: 1 }, { once: 'pro_gauge' });
          s.toast('DEPTH 6,120 m. The face cracked in the blast; the needle hasn\'t moved since.', 'info');
        },
      });
    }

    // ---- Doors: the one maintenance route, and everything that stays sealed ----
    const maint = door('q');
    g.interactions.add({
      id: 'pro-maint',
      position: before(maint),
      range: 2.2,
      promptHeight: 2.4,
      label: () => 'Inspect MAINT-04',
      enabled: () => !maint.powered,
      onInteract: () => {
        g.audio.deny();
        s.toast(maint.info.sealed, 'warn');
      },
    });
    for (const d of L.doors.filter((x) => x.ch === '$')) {
      g.interactions.add({
        id: `pro-sealed-${d.local.join(',')}`,
        position: before(d),
        range: 2.2,
        promptHeight: 2.4,
        label: () => 'Inspect emergency bulkhead',
        onInteract: () => {
          g.audio.deny();
          s.chronicle.record('inspect', 'Tried a sealed emergency bulkhead', { curiosity: 1 }, { once: 'pro_sealed' });
          s.toast(d.info.sealed, 'warn');
        },
      });
    }

    // ---- Room 2: flooded catwalk ----
    const d42 = door('9');
    g.interactions.add({
      id: 'pro-d42',
      position: before(d42),
      range: 2.3,
      promptHeight: 2.4,
      label: () => 'Inspect bulkhead D4-2',
      enabled: () => !d42.powered,
      onInteract: () => {
        g.audio.deny();
        g.rig.shake(0.1);
        s.setFlag('pro_tried_d42');
        if (!s.has('pro_traced')) {
          s.toast('D4-2 is dead — not even a servo click. Its feed is cut somewhere upstream. Equip the scanner [1 / RMB] and sweep the wall (hold LMB).', 'warn');
          g.forceHint(g.toolIndex === TOOL_SCANNER ? '<kbd>Hold LMB</kbd> sweep the walls' : '<kbd>1</kbd> or <kbd>RMB</kbd> equip the scanner', 6);
        } else s.toast('The feed you traced dies at the blown junction box. Reset that breaker.', 'warn');
      },
    });
    const breaker = this.refs.breaker;
    if (breaker) {
      g.interactions.add({
        id: 'pro-breaker',
        position: breaker.pos,
        range: 2.2,
        promptHeight: 2.2,
        label: () => (s.has('pro_traced') ? 'Reset the breaker' : 'Inspect the junction box'),
        enabled: () => !s.has('pro_breaker'),
        onInteract: () => {
          if (!s.has('pro_traced')) {
            g.audio.deny();
            s.toast('A blown junction box, main breaker thrown. A dozen lines run through this wall — trace which one feeds D4-2 before you touch anything.', 'warn');
            return;
          }
          this.resetBreaker();
        },
      });
    }

    // ---- Room 3: security checkpoint ----
    const term = L.consoles.get('C')!;
    g.interactions.add({
      id: 'pro-terminal',
      position: term.pos.clone().add(new THREE.Vector3(0, 0, 0.8)),
      range: 2.3,
      promptHeight: 2.2,
      label: () => 'Use the checkpoint terminal',
      onInteract: () => this.openTerminal(),
    });
    if (this.refs.desk) {
      g.interactions.add({
        id: 'pro-desk',
        position: this.refs.desk,
        range: 2.2,
        promptHeight: 2.0,
        label: () => 'Inspect the guard desk',
        onInteract: () => {
          s.chronicle.record('inspect', 'Checked the abandoned guard desk', { curiosity: 1 }, { once: 'pro_desk' });
          s.toast('The coffee is still warm. The guard\'s round was never logged — whoever sat here left less than ten minutes ago.', 'info');
        },
      });
    }
    const hatch = door('0');
    g.interactions.add({
      id: 'pro-hatch',
      position: before(hatch),
      range: 2.3,
      promptHeight: 2.6,
      label: () => 'Cycle the pressure wheel',
      enabled: () => this.active,
      onInteract: () => {
        if (!s.has('pro_interlock')) {
          g.audio.deny();
          s.toast('The wheel won\'t budge — PRESSURE INTERLOCK ENGAGED. Release it from the checkpoint terminal.', 'warn');
          return;
        }
        this.descend();
      },
    });
  }

  private takeScanner(): void {
    const g = this.g;
    const s = this.s;
    s.setFlag('pro_scanner');
    this.level.pickups.get('scanner')!.object.visible = false;
    g.tools[TOOL_SCANNER].owned = true;
    g.hud.setTools(g.tools, g.toolIndex, true);
    g.audio.itemGet();
    g.hud.itemGet('scanner', 'DIAGNOSTIC SCANNER', 'Traces live wiring, residue and biometrics. [1] or [RMB] to equip, hold LMB to sweep.');
    s.chronicle.record('item', 'Recovered a Diagnostic Scanner', { diligence: 1 });
    g.after(1.2, () => {
      this.level.openDoor('q');
      g.audio.doorOpen();
      s.toast('MAINT-04: "DIAGNOSTIC HANDSHAKE ACCEPTED." The service route cycles open.', 'success');
    });
    g.save();
  }

  private traced(): void {
    const g = this.g;
    const s = this.s;
    s.setFlag('pro_traced');
    g.audio.scanTick();
    g.rig.shake(0.15);
    s.chronicle.record('discovery', 'Traced bulkhead D4-2\'s feed to a blown junction box', { curiosity: 1, diligence: 1 });
    s.toast('Scanner: D4-2\'s feed runs under the glass and dies at a blown junction box. The breaker is thrown.', 'success');
  }

  private resetBreakerVisuals(): void {
    const b = this.refs.breaker;
    if (!b || b.reset) return;
    b.reset = true;
    b.face.material = (b.face.material as THREE.MeshToonMaterial).clone();
    (b.face.material as THREE.MeshToonMaterial).map = Pix.breaker(false);
    b.lamp.color.set(0x4e9a62);
    // Stop the sparks (the source is parked far below the deck).
    b.spark.y = -999;
    const cd = this.refs.conduit;
    if (cd) {
      cd.reveal = 0;
      cd.group.visible = false;
    }
  }

  private resetBreaker(): void {
    const g = this.g;
    const s = this.s;
    s.setFlag('pro_breaker');
    g.audio.zap(0.9);
    g.rig.shake(0.2);
    this.resetBreakerVisuals();
    s.chronicle.record('repair', 'Reset the D4 breaker', { diligence: 1 });
    g.after(0.7, () => {
      this.level.openDoor('9');
      g.audio.doorOpen();
      g.rig.shake(0.25);
      s.toast('Breaker reset — D4-2 has power. The bulkhead grinds open.', 'success');
    });
    g.save();
  }

  private openTerminal(): void {
    const g = this.g;
    const s = this.s;
    g.openModal('terminal');
    const menu: TermMenu = {
      title: 'EREBUS-9 SECURITY — CHECKPOINT D4 (UPPER RING)',
      items: [
        {
          label: 'SECURITY LOG — DOCKING BAY 04',
          run: (): TermLine[] => {
            s.setFlag('pro_log');
            s.chronicle.record('read', 'Read the Bay 04 security log', { curiosity: 2 }, { once: 'pro_log' });
            s.addNote(
              'bay04_override',
              'Bay 04: manual override',
              'The charge that cut my umbilical was fired by a manual override from inside the station — USER: UNKNOWN_ADMIN, at 04:06:47. The same account disabled the bay\'s safety interlocks first. No crew credential on file matches it. Four minutes later I was reading the log.',
            );
            return [
              { text: `STATION TIME ${LOG_TIME} · DECK U · CHECKPOINT D4`, cls: 'dimln' },
              { text: '─'.repeat(64), cls: 'dimln' },
              { text: '04:02:10  CHECKPOINT D4 — GUARD POST VACATED (ROUND NOT LOGGED)', cls: 'warn' },
              { text: '04:06:33  EXTERNAL DOCKING — TETHER-SKIFF "MARLIN" — BAY 04' },
              { text: '04:06:47  MANUAL OVERRIDE ACCEPTED — USER: UNKNOWN_ADMIN', cls: 'bad' },
              { text: '04:06:49  BAY 04 SAFETY INTERLOCKS DISABLED — USER: UNKNOWN_ADMIN', cls: 'bad' },
              { text: '04:06:51  BAY 04 — CHARGE DETONATED — UMBILICAL SEVERED', cls: 'bad' },
              { text: '04:06:52  UPPER RING — EMERGENCY BULKHEADS SEALED (14)' },
              { text: '04:06:58  FEED D4-2 — BREAKER TRIPPED', cls: 'warn' },
              { text: '' },
              { text: '> OVERRIDE ORIGIN: INTERNAL TERMINAL — 4 MIN AGO', cls: 'dimln' },
              { text: '> UNKNOWN_ADMIN: NO MATCHING CREW CREDENTIAL ON FILE', cls: 'dimln' },
            ];
          },
        },
        {
          label: 'COMMS INTERCEPT — CENTRAL ATRIUM',
          run: (): TermLine[] => {
            s.setFlag('pro_comms');
            for (const id of ['thorne', 'toby', 'sparks'] as const) s.learnOf(id);
            s.chronicle.record('read', 'Overheard the Atrium barricade on comms', { curiosity: 1 }, { once: 'pro_comms' });
            s.addNote(
              'atrium_barricade',
              'The Atrium barricade',
              'Thorne and Toby are barricaded in the Central Atrium. Over comms, Thorne and Sparks (sealed in the North Wing) were arguing about the escape sub\'s override codes: Thorne holds Alpha, Sato holds Beta, Mercer holds Gamma. Nobody will board until they know who did this.',
            );
            return [
              { text: 'CH-2 · ATRIUM ↔ N-WING · BARRICADE PROTOCOL ACTIVE', cls: 'dimln' },
              { text: 'BIOSIGNS, CENTRAL ATRIUM: 2 — THORNE A. · LIN T.', cls: 'warn' },
              { text: '─'.repeat(64), cls: 'dimln' },
              { text: 'THORNE: The codes stay split. Nobody boards that sub until I know who did this.' },
              { text: 'REYES (N-WING): You\'ve got Alpha in your pocket, Director. Convenient.' },
              { text: 'LIN: Can we— can we just open the doors? Please?' },
              { text: 'THORNE: Beta is with Sato. Gamma is with Mercer. Alpha stays with me.' },
              { text: 'REYES: Then who fired the override that blew Bay 04? Not me. I\'m sealed in.' },
              { text: 'THORNE: Cut the channel, Reyes.' },
              { text: '' },
              { text: '-- CHANNEL CLOSED 04:09:12 --', cls: 'dimln' },
            ];
          },
        },
        {
          label: 'RELEASE ATRIUM PRESSURE INTERLOCK',
          run: (): TermLine[] => {
            s.setFlag('pro_interlock');
            return [
              { text: '> EQUALISING UPPER RING → CENTRAL ATRIUM ...... OK' },
              { text: '> DESCENT HATCH INTERLOCK ....................... RELEASED' },
              { text: '' },
              { text: '! HATCH SERVO UNPOWERED — CYCLE THE MANUAL WHEEL', cls: 'warn' },
            ];
          },
        },
      ],
    };
    g.terminal.open(menu, () => g.closeModal());
  }

  /** Cycle the wheel, climb down the access ladder, arrive in the Atrium. */
  private descend(): void {
    const g = this.g;
    const s = this.s;
    const wheel = this.refs.wheel;
    if (wheel) wheel.spin = 1.8;
    g.audio.creak();
    g.audio.impact(0.35);
    g.rig.shake(0.25);
    s.chronicle.record('explore', 'Climbed down from Docking Bay 04', { diligence: 1 });
    g.transition('CYCLING THE PRESSURE WHEEL — DESCENDING TO THE CENTRAL ATRIUM', 1.5, 2.4, () => {
      const atrium = g.station.level('atrium');
      const arrive = atrium.spawns['l'].clone().add(new THREE.Vector3(0, 0, CELL * 0.6));
      g.player.position.copy(arrive);
      g.player.velocity.set(0, 0, 0);
      g.player.heading.set(0, 0, 1);
      g.player.aimDir.set(0, 0, 1);
      g.checkpoint.copy(arrive);
      s.setFlag('prologue_done');
      if (g.toolIndex < 0) g.equip(TOOL_SCANNER);
      g.save();
    }, () => {
      g.hud.area('CENTRAL ATRIUM');
      g.audio.impact(0.5);
      g.after(1.2, () => s.toast('The Central Atrium. Emergency lights, a cold galley, a holo-table talking to nobody. No one is here.', 'info'));
      g.after(5.5, () => {
        g.audio.beep(520, 0.12, 0.06, 'triangle');
        g.audio.beep(390, 0.12, 0.06, 'triangle');
        s.toast('INTERCOM: "—Bridge to the Atrium. Whoever just came down that ladder: the panel by the status console. Pick it up."', 'alert');
      });
    });
  }
}
