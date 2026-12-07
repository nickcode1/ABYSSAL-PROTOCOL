import * as THREE from 'three';
import { AudioEngine } from '../audio/AudioEngine';
import { CREW, type CrewId } from '../data/crew';
import { DIALOGUES, resolveText, type Effect } from '../data/dialogue';
import { Npc } from '../entities/Npc';
import { Player } from '../entities/Player';
import { CameraRig } from '../render/CameraRig';
import { Renderer } from '../render/Renderer';
import { GameState, STAGES } from '../state/GameState';
import { clearSave, hasLegacySave, readSave, writeSave } from '../state/Save';
import { loadSettings, RESOLUTIONS, saveSettings } from '../state/Settings';
import { Schedules } from '../story/Schedules';
import { Story } from '../story/Story';
import { Flashlight } from '../systems/Flashlight';
import { Interference } from '../systems/Interference';
import { Flora } from '../systems/Flora';
import { Drones } from '../systems/Drones';
import { Senses } from '../systems/Senses';
import { HAUL_MAX, HAUL_SPEED, HAUL_STOP, Harpoon } from '../systems/Harpoon';
import { Fauna } from '../systems/Fauna';
import { THERMO_TUNE, VITREL_TUNE } from '../data/fauna';
import { Security } from '../systems/Security';
import { Tether } from '../systems/Tether';
import { Hazards } from '../systems/Hazards';
import { InteractionSystem } from '../systems/Interaction';
import { SWEET_MAX, SWEET_MIN, Welder } from '../systems/Welder';
import { DialogueUI } from '../ui/DialogueUI';
import { Dossier, type DossierPage } from '../ui/Dossier';
import { Hud, type ToolSlot } from '../ui/Hud';
import { Databank } from '../state/Databank';
import { Research } from '../systems/Research';
import type { ScanMode } from '../crisis/types';
import { Keypad } from '../ui/Keypad';
import { Menus } from '../ui/Menus';
import { RelayPuzzle } from '../ui/RelayPuzzle';
import { Terminal } from '../ui/Terminal';
import { Minimap } from '../ui/Minimap';
import { Visor } from '../ui/Visor';
import { TRACKER_RANGE, type Trackable, Tracker } from '../systems/Tracker';
import { BoardingUI, composeEnding, EndingUI } from '../ui/Boarding';
import { $, esc } from '../ui/dom';
import { Exterior } from '../world/Exterior';
import type { Level } from '../world/Level';
import type { ChunkId } from '../data/maps';
import { BurstParticles, MarineSnow } from '../world/Particles';
import { Station } from '../world/Station';
import { LightPool } from '../world/LightPool';
import { OCCLUSION } from '../graphics/materials';
import { separateActors } from './Collision';
import { Input } from './Input';
import { DevPanel, TELEPORT_FALLBACK, type DevHost } from '../ui/DevPanel';

export type Mode = 'title' | 'intro' | 'play' | 'dialogue' | 'terminal' | 'dossier' | 'paused' | 'keypad' | 'relay' | 'respawn' | 'boarding' | 'ending' | 'dev';

export const TOOL_SCANNER = 0;
export const TOOL_WELDER = 1;
export const TOOL_TETHER = 2;
export const TOOL_HARPOON = 3;
/** Passive: shown in the slot row, never equipped. */
export const TOOL_SUIT = 4;

/** O₂ per second while you're out in the open trench. */
const EXTERIOR_DRAIN = 2.6;
/** A knock doing at least this much suit damage cracks the visor (thermopod bite, vents, arcs, drone zaps; not vitrel nips). */
const VISOR_CRACK_AT = 5;

/**
 * Ambient sky/ground per wing theme (hemisphere colours and intensity). Kept high
 * enough that unlit floors and walls read as dark olive-slate mid-tones (as in
 * the concept art); lamps, CRTs and the suit lamp add the warm/cold contrast.
 * Three.js divides ambient by pi, so these numbers look higher than they are.
 */
const AMBIENT: Record<string, { sky: number; ground: number; i: number }> = {
  station: { sky: 0x8e9c98, ground: 0x566360, i: 7.5 },
  bio: { sky: 0x8e9c98, ground: 0x566360, i: 7.5 },
  dock: { sky: 0x8e9c98, ground: 0x566360, i: 7 },
  security: { sky: 0x6e827e, ground: 0x3a4443, i: 4 },
  securityLit: { sky: 0x8e9c98, ground: 0x566360, i: 7.5 },
  exterior: { sky: 0x8e9c98, ground: 0x3a4443, i: 7 },
  prologue: { sky: 0x8e9c98, ground: 0x4a5654, i: 5 },
};

const IDLE_BARKS: Partial<Record<CrewId, string[]>> = {
  thorne: ['Hold together. Just… hold together.', 'Six thousand metres. Six thousand.', 'The bridge logs can wait. They can wait.', 'Where are you, Mira…'],
  rostova: ['Pulse steady. Mine, at least.', 'Lavender and fungus. Lovely.', 'Julian, eat something. Please.'],
  mercer: ['Don\'t touch the tanks. Don\'t touch the tanks.', 'It\'s learning. I swear it\'s learning.', 'Light. Always the light with them.'],
  sparks: ['Camera four is lying to me. I can feel it.', 'Where did I put the twenty-amp fuses…', 'Nobody touches my array. Nobody.'],
  bram: ['SWEEPING.', 'MOISTURE DETECTED. MOISTURE DETECTED.', 'CORRIDOR LOG: PARTIAL.'],
  toby: ['Is it getting colder? It feels colder.', 'I counted the rivets. Twice.', "Did you hear that? The hull's talking again.", 'Director, should I— no. Okay.'],
  sato: ['Temps holding. Barely.', 'Come on, old girl…', "Whoever did this knew exactly which relay to hit."],
};

const SCAN_REACT: Partial<Record<CrewId, string>> = {
  thorne: 'Point that scanner somewhere else, contractor.',
  toby: 'H-hey! Is that thing pointed at me?!',
  sato: 'Scanning me? Seriously? I just spent an hour in a cage.',
  rostova: 'Seventy-two, steady. You could have just asked, you know.',
  mercer: 'Get that thing OFF me. I am not a specimen!',
  sparks: 'Scan me again and I scan you back. With a baton.',
  bram: 'SCAN DETECTED. RECIPROCATING. ...YOU ARE ALSO NERVOUS.',
};

export interface Scannable {
  id: string;
  points: THREE.Vector3[];
  need: number;
  progress: number;
  /** Scanner mode that reads it (default SIGNAL_LOGIC: wiring, residue, tamper traces). */
  mode?: ScanMode;
  enabled?: () => boolean;
  onReveal: () => void;
  done: boolean;
}

/** Scanner modes in Q-cycle order, with the HUD tag and beam tint for each. */
export const SCAN_MODES: { id: ScanMode; tag: string; name: string; tint: number }[] = [
  { id: 'BIO_VITALS', tag: 'BIO', name: 'BIO / VITALS', tint: 0x8fc49c },
  { id: 'SIGNAL_LOGIC', tag: 'SIG', name: 'SIGNAL / LOGIC', tint: 0xb8d4ce },
  { id: 'THERMAL_ENV', tag: 'THM', name: 'THERMAL / ENV', tint: 0xd07a45 },
];

/** Something with a temperature the THERMAL_ENV mode can read. */
export interface ThermalSource {
  pos: THREE.Vector3;
  /** °C right now. */
  temp: () => number;
}

/** Owns the scene, the main loop, modes and modals, and wires every system together. */
export class Game {
  readonly settings = loadSettings();
  readonly state = new GameState();
  readonly audio = new AudioEngine();
  readonly input: Input;
  readonly scene = new THREE.Scene();
  readonly rig = new CameraRig();
  readonly renderer: Renderer;
  readonly station: Station;
  readonly exterior: Exterior;
  readonly snow: MarineSnow;
  readonly dust: BurstParticles;
  readonly sparks: BurstParticles;
  readonly player: Player;
  readonly npcs: Npc[] = [];
  readonly flashlight: Flashlight;
  readonly hazards: Hazards;
  readonly welder: Welder;
  readonly flora: Flora;
  readonly tether: Tether;
  /** Every hazard-lockdown drone in the station (North security's and WARDEN's). */
  readonly drones: Drones;
  /** Trench fauna (M6): vitrels in the trench and the dock's water. */
  readonly fauna: Fauna;
  /** The harpoon (M6 step 4b): kills small creatures, hauls the diver to walls. */
  readonly harpoon: Harpoon;
  /** Shared hearing bus: footsteps, dashes, welding and pingers reach every listener (drones, fauna). */
  readonly senses = new Senses();
  readonly security: Security;
  private hemi = new THREE.HemisphereLight(0x8e9c98, 0x283333, 6);
  readonly interactions = new InteractionSystem();
  readonly scannables: Scannable[] = [];
  readonly keyLight: THREE.DirectionalLight;
  readonly lights: LightPool;
  /** Faint cold fill (lamp spill) that follows the diver so they always read against dark decks. */
  private suitGlow = new THREE.PointLight(0x8fa09a, 3.4, 5.5, 2);
  /** The scanner is found in Docking Bay 04 (the prologue), not carried in. */
  readonly tools: ToolSlot[] = [
    { name: 'SCANNER', icon: 'scanner', owned: false },
    { name: 'ARC WELDER', icon: 'welder', owned: false },
    { name: 'MAG-TETHER', icon: 'tether', owned: false },
    { name: 'HARPOON', icon: 'harpoon', owned: false },
    { name: 'HYDRO-SUIT', icon: 'suit', owned: false, passive: true },
  ];

  readonly hud = new Hud();
  /** Cracked-visor overlay (M6 step 6). */
  private readonly visor = new Visor($('hurt'));
  /** Seconds since the last crack (one blow cracks one stage); seconds spent patching at an O₂ station. */
  private crackCd = 0;
  /** Minimap motion tracker (M6 step 7), earned at the sonar console. */
  private readonly tracker = new Tracker();
  private patchT = 0;
  /** Persistent research Databank (survives NEW DIVE). */
  readonly databank = new Databank();
  readonly research: Research;
  readonly minimap: Minimap;
  readonly dialogue: DialogueUI;
  readonly terminal: Terminal;
  readonly keypad: Keypad;
  readonly relay: RelayPuzzle;
  readonly dossier: Dossier;
  readonly menus: Menus;
  readonly boarding: BoardingUI;
  readonly ending: EndingUI;
  readonly story: Story;
  readonly schedules: Schedules;

  mode: Mode = 'title';
  t = 0;
  /** Equipped multi-tool module (-1: none yet — lamp only). */
  toolIndex = -1;
  /** Whether the scanner sweep is active this frame (story modules read it). */
  scanningNow = false;
  /** Active scanner mode (Q cycles while the scanner is equipped). */
  scanMode: ScanMode = 'SIGNAL_LOGIC';
  /** Everything THERMAL_ENV can read: crew, consoles, vents, the core (crisis sources add more). */
  readonly thermal: ThermalSource[] = [];
  /** WARDEN interference zones; strength at the diver drives lamp, minimap and scanner noise. */
  readonly interference = new Interference();
  /** Debug only (`?debug&scanhold`): keep the scanner sweeping without a mouse, for screenshots. */
  private debugScanHold = false;
  checkpoint = new THREE.Vector3();
  private lastFrame = 0;
  private aimPoint = new THREE.Vector3();
  /** Debug only (`?aimat`): a fixed aim point in place of the mouse. */
  private debugAim: THREE.Vector3 | null = null;
  private hasAim = false;
  private raycaster = new THREE.Raycaster();
  private ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private scanTime = new Map<CrewId, number>();
  private scanTagUntil = new Map<CrewId, number>();
  private barks = new Map<CrewId, { text: string; until: number }>();
  private nextBark = new Map<CrewId, number>();
  private wasScanning = false;
  private wasWelding = false;
  private weldNoise = 0;
  private fpsAccum = { frames: 0, time: 0, value: 60 };
  private lastDenyToast = -10;
  private sparkTimers: number[];
  private timers: { at: number; fn: () => void }[] = [];
  /** Developer panel (`?dev` or `?debug`), opened with [`]. */
  private dev: DevPanel | null = null;
  /** A `?devjump=` waiting for the run to reach play mode. */
  private devJump: string | null = null;
  private lastSkitter = -1;
  private lastTrackerPing = -1;
  /** The wing the diver is in right now. */
  currentChunk: Level | null = null;
  private o2AlarmTimer = 0;
  private forcedHint: { html: string; until: number } | null = null;
  private hintState = { moved: false, scanned: false, dashed: false, playTime: 0 };

  constructor(container: HTMLElement) {
    this.input = new Input(container);
    this.station = new Station();
    const center = this.station.center();
    const atrium = this.station.level('atrium');
    // New runs wake in Docking Bay 04 (the prologue); ?skipprologue starts in the Atrium.
    this.checkpoint.copy(this.station.level('prologue').spawns['P']);

    // --- atmosphere & lighting ---
    // Very low ambient: the station is lit by its own lamps, screens and your suit light.
    // Unlit water and fog are Abyssal Pitch Black (#070B0E).
    const water = new THREE.Color(0x070b0e);
    this.scene.background = water;
    this.scene.fog = new THREE.FogExp2(water, 0.02);
    this.scene.add(this.hemi);
    // Cold, dim "moonlight" key so silhouettes and wall shadows still read between lamps.
    this.keyLight = new THREE.DirectionalLight(0x6e827e, 0.22);
    const sc = this.keyLight.shadow.camera;
    sc.left = -34;
    sc.right = 34;
    sc.top = 26;
    sc.bottom = -26;
    sc.near = 1;
    sc.far = 90;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.bias = -0.0008;
    this.keyLight.shadow.normalBias = 0.04;
    this.scene.add(this.keyLight, this.keyLight.target);

    // --- world ---
    this.scene.add(this.station.group);
    this.lights = new LightPool(this.scene, this.station.lightSources, 12);
    this.exterior = new Exterior(center, this.station.bounds(), this.state.rng);
    // The trench outside is pitch black (only the observation domes look out into it).
    this.exterior.group.visible = false;
    this.scene.add(this.exterior.group);
    this.snow = new MarineSnow(center, new THREE.Vector3(260, 14, 150), 2800);
    this.scene.add(this.snow.points);
    this.dust = new BurstParticles(120, new THREE.Color(0x566360), 0.3, 4, 0.2, false);
    this.sparks = new BurstParticles(160, new THREE.Color(0xd2a66a), 0.16, 0.8, -9);
    this.scene.add(this.dust.points, this.sparks.points);
    this.sparkTimers = this.station.levels.flatMap((l) => l.sparkSources).map(() => 1 + Math.random() * 3);

    // --- actors ---
    this.player = new Player(this.checkpoint);
    this.scene.add(this.suitGlow);
    this.player.viewRight.copy(this.rig.right);
    this.player.viewDown.copy(this.rig.down);
    this.scene.add(this.player.model.root);
    this.player.onFootstep = () => {
      if (this.player.speedScale < 1) this.audio.splash();
      else this.audio.footstep();
      // Footsteps carry a couple of metres: anything right next to you turns to look.
      this.senses.noise(this.player.position, 'step');
    };
    this.player.onDash = (p, dir) => {
      this.audio.dash();
      this.senses.noise(p, 'dash');
      for (let i = 0; i < 12; i++)
        this.dust.emit(p.x + (Math.random() - 0.5) * 0.5, 0.15, p.z + (Math.random() - 0.5) * 0.5, -dir.x * 2 + (Math.random() - 0.5) * 2, 0.6 + Math.random(), -dir.z * 2 + (Math.random() - 0.5) * 2, 0.6);
    };

    // Scattered on arrival (DESIGN.md §3): Thorne has sealed himself on the Command Bridge,
    // Toby is hiding in maintenance closet M-1. Schedules moves them once they rejoin.
    const bridgeLvl = this.station.level('north');
    const thorne = new Npc(
      'thorne',
      bridgeLvl.cellCenter(16, 5),
      {
        kind: 'schedule',
        points: [
          { x: bridgeLvl.wx(16), z: bridgeLvl.wz(5), wait: 6, face: Math.PI },
          { x: bridgeLvl.wx(20), z: bridgeLvl.wz(3), wait: 5, face: 0 },
        ],
      },
      { speed: 1.8 },
    );
    const tobySpot = atrium.cellCenter(26, 1);
    const toby = new Npc('toby', tobySpot, { kind: 'schedule', points: [{ x: tobySpot.x, z: tobySpot.z, wait: 8, face: -Math.PI / 2 }] }, { speed: 2.6, nervous: true });
    const east = this.station.level('east');
    const satoSpawn = east.spawns['3'];
    const sato = new Npc(
      'sato',
      satoSpawn,
      {
        kind: 'schedule',
        points: [
          { x: satoSpawn.x - 3, z: satoSpawn.z, wait: 3 },
          { x: satoSpawn.x + 3, z: satoSpawn.z - 1, wait: 4, face: Math.PI },
        ],
      },
      { speed: 2.0 },
    );
    const west = this.station.level('west');
    const r4 = west.spawns['4'];
    const rostova = new Npc(
      'rostova',
      r4,
      {
        kind: 'schedule',
        points: [
          { x: r4.x, z: r4.z, wait: 6, face: 0 },
          { x: west.wx(21), z: west.wz(1), wait: 4, face: -Math.PI / 2 },
          { x: west.wx(27), z: west.wz(2), wait: 5, face: Math.PI },
          { x: west.wx(21), z: west.wz(5), wait: 4, face: -Math.PI / 2 },
        ],
      },
      { speed: 1.7 },
    );
    const m5 = west.spawns['5'];
    const mercer = new Npc(
      'mercer',
      m5,
      {
        kind: 'schedule',
        // Pacing just behind the glass, with trips back to his terminal.
        points: [
          { x: west.wx(13), z: west.wz(3), wait: 5, face: 0 },
          { x: west.wx(14), z: west.wz(2), wait: 4, face: Math.PI },
          { x: west.wx(15), z: west.wz(3), wait: 4, face: 0 },
        ],
      },
      { speed: 1.6, nervous: true },
    );
    const north = this.station.level('north');
    const s6 = north.spawns['6'];
    const sparks = new Npc(
      'sparks',
      s6,
      {
        kind: 'schedule',
        points: [
          { x: s6.x, z: s6.z, wait: 5, face: 0 },
          { x: north.wx(30), z: north.wz(2), wait: 7, face: Math.PI },
          { x: north.wx(34), z: north.wz(2), wait: 4, face: Math.PI },
        ],
      },
      { speed: 2.2, nervous: true },
    );
    const b7 = this.station.level('south').spawns['7'];
    const bram = new Npc('bram', b7, { kind: 'schedule', points: [{ x: b7.x, z: b7.z, wait: 99 }] }, { speed: 1.9 });
    bram.inert = true;
    if (bram.model.botEye) bram.model.botEye.color.set(0x1a0f08);
    this.npcs.push(thorne, toby, sato, rostova, mercer, sparks, bram);
    for (const n of this.npcs) {
      this.scene.add(n.model.root);
      this.nextBark.set(n.id, 6 + Math.random() * 8);
    }

    // --- systems ---
    this.flashlight = new Flashlight(this.scene);
    this.hazards = new Hazards(this.station, this.scene);
    this.welder = new Welder(this.scene);
    this.flora = new Flora(this.station, this.scene);
    this.tether = new Tether(this.scene);
    this.harpoon = new Harpoon(this.scene);
    this.drones = new Drones(this.scene, this.station.collision, this.lights.sources);
    this.senses.register(this.drones);
    this.fauna = new Fauna(this.scene, this.station, () => this.state.run.seed, (id) => this.state.has(`fauna_dead:${id}`), () => this.state.stage);
    this.senses.register(this.fauna);
    this.security = new Security(this.station.level('north'), this.drones);
    this.wireHazards();

    this.renderer = new Renderer(container, this.scene, this.rig, this.settings);
    this.renderer.onResize = (iw, ih, scale) => {
      for (const ps of [this.snow, this.dust, this.sparks, this.welder.particles]) ps.resize(ih);
      this.hazards.resize(ih);
      this.flora.resize(ih);
      this.tether.resize(ih);
      this.harpoon.resize(ih);
      this.drones.resize(ih);
      this.fauna.resize(ih);
      this.hud.setViewport(iw * scale, ih * scale);
    };

    // --- UI ---
    this.dialogue = new DialogueUI(this.state, this.audio, (fx, npc) => this.applyEffects(fx, npc));
    this.terminal = new Terminal(this.audio);
    this.keypad = new Keypad(this.audio);
    this.relay = new RelayPuzzle(this.audio, this.state.rng);
    this.boarding = new BoardingUI(this.state, this.audio);
    this.ending = new EndingUI(this.audio);
    this.dossier = new Dossier(this.state, (id) => {
      const l = this.station.chunkAt(this.npc(id).position);
      return l ? l.name.split(' — ')[0] : null;
    });
    this.menus = new Menus(
      this.settings,
      {
        onDive: () => this.dive(),
        onContinue: () => this.continueRun(),
        onResume: () => this.setPaused(false),
        onResolution: () => {
          const order = RESOLUTIONS;
          this.settings.resolution = order[(order.indexOf(this.settings.resolution) + 1) % order.length];
          this.applySettings();
        },
        onToggle: (key) => {
          this.settings[key] = !this.settings[key];
          this.applySettings();
        },
        onVolume: (v) => {
          this.settings.volume = v;
          this.audio.setVolume(v);
          saveSettings(this.settings);
        },
      },
      this.state.run.seed,
    );
    this.applySettings();
    this.menus.setContinue(!!readSave());
    this.menus.setLegacyNotice(hasLegacySave());

    this.minimap = new Minimap(this.station);
    this.story = new Story(this);
    this.schedules = new Schedules(this);
    this.research = new Research(this);
    this.dossier.debugExtra = () => `${this.story.evidence.debugReadout()}\nwarden: ${this.story.warden.debugReadout()}`;
    this.dossier.onMark = (e, mark) => {
      this.audio.beep(mark === 'none' ? 420 : mark === 'confirmed' ? 880 : mark === 'ruled_out' ? 520 : 660, 0.05, 0.05, 'square');
      if (mark !== 'none') this.state.chronicle.record('journal', `Marked ${e} ${mark}`, { diligence: 1 }, { once: `mark_${e}` });
      this.save();
    };
    this.terminal.watermark = () => (this.state.has('warden_beat1') && !this.state.has('warden_down') ? 'WARDEN-09 // SESSION MONITORED' : null);
    this.dossier.onLock = (variant) => {
      this.audio.beep(variant ? 330 : 420, 0.18, 0.06, 'square');
      if (variant) this.state.chronicle.record('journal', `Locked diagnosis: ${variant}`, { diligence: 1 });
      this.save();
    };
    this.dossier.setDatabank({ has: (id) => this.databank.has(id), fresh: (id) => this.databank.fresh.has(id), fragments: (e) => this.research.fragments(e) });
    this.schedules.refresh();
    this.wireState();
    this.registerThermal();
    this.interference.registerWarden(this.station, () => !this.state.has('warden_down'));
    this.registerNpcInteractions();
    // Testing shortcut: start in the Atrium with the scanner, as before the prologue existed.
    if (new URLSearchParams(location.search).has('skipprologue')) this.skipPrologue(atrium.spawns['P']);
    this.hud.setStage(0, false);
    this.hud.setTools(this.tools, this.toolIndex);
    this.story.refreshObjective();

    this.rig.attract = true;
    this.rig.snapTo(atrium.tablePos);
    // Browsers unlock audio only on a gesture; covers ?autostart and suspended contexts.
    window.addEventListener('pointerdown', () => {
      if (this.mode === 'title') return;
      this.audio.start();
      this.audio.setVolume(this.settings.volume);
    });
    if (this.state.debug || new URLSearchParams(location.search).has('dev')) {
      const dev = (this.dev = new DevPanel(this.devHost()));
      const dp = new URLSearchParams(location.search);
      // ?dev&devjump=m4 starts at a story milestone (once the run is under way); ?devpanel=tools|check opens the panel.
      const jump = dp.get('devjump');
      this.devJump = jump;
      const panel = dp.get('devpanel');
      if (panel === 'tools' || panel === 'check') this.after(0.1, () => {
        this.openModal('dev');
        dev.show(true, panel);
      });
    }
    if (this.state.debug) {
      console.info('[ABYSSAL] seed', this.state.run.seed, 'saboteur', this.state.run.saboteur, 'closet', this.state.secrets.closetCode);
      (window as unknown as { __game: Game }).__game = this;
      // Debug-only: ?flags=a,b sets story flags; ?at=chunk:c,r puts the diver on that local cell.
      const params = new URLSearchParams(location.search);
      // ?rejoin=thorne,toby (or ?rejoin= for neither) overrides the seeded rejoin roll.
      const rj = params.get('rejoin');
      if (rj !== null) this.state.crisis.human.rejoin = { thorne: rj.includes('thorne'), toby: rj.includes('toby') };
      // ?stage=N starts at hub stage N, silently (fauna pressure tests); ?stageup=T advances it once after T seconds, with its event.
      const st0 = Number(params.get('stage') ?? 0);
      if (st0 > 0) {
        this.state.stage = Math.min(st0, STAGES.length - 1);
        this.hud.setStage(this.state.stage, false);
        this.station.stageIntensity = 1 + this.state.stage * 0.6;
        this.audio.stage = this.state.stage;
      }
      const stUp = Number(params.get('stageup') ?? 0);
      if (stUp > 0) this.after(stUp, () => this.state.advanceStage('DEBUG'));
      const flags = params.get('flags');
      if (flags) {
        for (const f of flags.split(',')) this.state.flags.add(f.trim());
        this.story.applyWorld(true);
        if (this.toolIndex < 0 && this.tools[TOOL_SCANNER].owned) this.toolIndex = TOOL_SCANNER;
        this.hud.setTools(this.tools, this.toolIndex);
        this.story.refreshObjective();
      }
      if (flags || rj !== null) this.schedules.refresh();
      // ?face opens the standoff dialogue; ?standoffdo=talk|evidence|stun|far|near|heal|self acts it out (step 8 tests).
      if (params.has('face')) this.after(0.6, () => {
        const w = this.story.standoff.who;
        if (w) this.talkTo(this.npc(w.crew));
      });
      const sdo = params.get('standoffdo');
      if (sdo) this.after(Number(params.get('standoffat') ?? 1.5), () => this.story.standoff.debugDo(sdo));
      // ?talk=<crew id> opens that crew member's dialogue remotely (intercom-style) right after start.
      const talk = params.get('talk') as CrewId | null;
      if (talk && CREW[talk]) this.after(0.2, () => this.talkRemote(talk));
      // ?dbadd=vitrel,thermopod catalogues Databank entries (art checks; persists like a real scan).
      for (const id of (params.get('dbadd') ?? '').split(',').filter(Boolean)) this.databank.add(id);
      const page = params.get('dossier') as DossierPage | null;
      if (page && ['field', 'evidence', 'databank'].includes(page)) this.after(0.1, () => { this.openModal('dossier'); this.dossier.show(page); });
      const sm = SCAN_MODES.find((m) => m.tag === params.get('scanmode')?.toUpperCase());
      if (sm) this.scanMode = sm.id;
      this.debugScanHold = params.has('scanhold');
      const at = params.get('at')?.match(/^(\w+):(-?\d+),(-?\d+)$/);
      if (at) {
        const l = this.station.levels.find((x) => x.id === at[1]);
        if (l) {
          this.checkpoint.copy(l.cellCenter(Number(at[2]), Number(at[3])));
          this.player.position.copy(this.checkpoint);
        }
      }
      // ?ending launches the sub at once (everyone who can boards; ?ending=stay keeps Vance behind) and reveals every beat.
      const endParam = params.get('ending');
      // ?term=core|status opens WARDEN's core console or the Atrium status console (terminal styling checks).
      const term = params.get('term');
      if (term === 'core') this.after(0.4, () => this.story.finale['openCore']());
      if (term === 'status') this.after(0.4, () => this.story['openStatusConsole']());
      if (endParam !== null)
        this.after(Number(params.get('endat') ?? 0.5), () => {
          const humans: CrewId[] = ['thorne', 'sato', 'mercer', 'sparks', 'rostova', 'toby'];
          const taken = (id: CrewId) => this.state.has(`warden_took:${id}`) && !this.state.has('warden_down');
          const crew = Object.fromEntries(humans.map((id) => [id, taken(id) ? 'stay' : 'board'])) as Record<CrewId, 'board' | 'stay' | 'restrain'>;
          this.launch({ crew, vance: endParam === 'stay' ? 'stay' : 'board', bram: this.state.has('bram_online'), specimen: false, accused: null });
          this.after(3, () => {
            for (let i = 0; i < 40; i++) this.ending.advance();
          });
        });
      // ?spikerun=6 runs the seated spike after N seconds, as the bridge console would (finale tests).
      const sr = Number(params.get('spikerun') ?? 0);
      if (sr > 0) this.after(sr, () => this.story.finale.debugRun());
      // ?lampoff starts with the suit lamp off (drone sight cones shrink).
      if (params.has('lampoff')) this.flashlight.on = false;
      // ?pingat=chunk:c,r drops a live pinger on that cell (G-throw stand-in for headless tests).
      const pa = params.get('pingat')?.match(/^(\w+):(-?\d+),(-?\d+)$/);
      const pl = pa && this.station.levels.find((x) => x.id === pa[1]);
      if (pa && pl) this.after(0.3, () => this.story.spike.dropPinger(pl.cellCenter(Number(pa[2]), Number(pa[3]))));
      // ?vitrelat=chunk:c,r moves a vitrel school onto that cell (fauna screenshots).
      const va = params.get('vitrelat')?.match(/^(\w+):(-?\d+),(-?\d+)$/);
      if (va && this.station.levels.some((x) => x.id === va[1])) this.fauna.debugPlace('vitrel', va[1] as ChunkId, Number(va[2]), Number(va[3]));
      // ?thermoat=chunk:c,r moves a thermopod nest onto that cell.
      const ta = params.get('thermoat')?.match(/^(\w+):(-?\d+),(-?\d+)$/);
      if (ta && this.station.levels.some((x) => x.id === ta[1])) this.fauna.debugPlace('thermopod', ta[1] as ChunkId, Number(ta[2]), Number(ta[3]));
      // ?aimat=chunk:c,r pins the lamp's aim on a cell (headless beam tests: flipping thermopods).
      const am = params.get('aimat')?.match(/^(\w+):(-?\d+),(-?\d+)$/);
      const al = am && this.station.levels.find((x) => x.id === am[1]);
      if (am && al) this.debugAim = al.cellCenter(Number(am[2]), Number(am[3]));
      // ?discharge=N steps up to the nearest creature and fires a welder discharge after N seconds (weakness tests).
      const dis = Number(params.get('discharge') ?? 0);
      if (dis > 0)
        this.after(dis, () => {
          // Steps the diver up beside the nearest live creature (flipped thermopods first), aims and fires.
          const p = this.player.position;
          const pods = this.fauna.nests.flatMap((n) => n.pods).filter((x) => x.alive);
          const flipped = pods.filter((x) => x.mode === 'flipped').map((x) => x.pos);
          const all = [...flipped, ...this.fauna.schools.filter((x) => this.fauna.alive(x)).map((x) => x.center), ...pods.map((x) => x.pos)];
          const near = (flipped.length ? flipped : all).sort((a, b) => a.distanceTo(p) - b.distanceTo(p))[0];
          if (near) {
            const dir = near.clone().sub(p).setY(0).normalize();
            p.set(near.x - dir.x * 1.1, p.y, near.z - dir.z * 1.1);
            this.player.aimDir.copy(dir);
          }
          this.welderStun();
        });
      // ?fireharpoon=N equips the harpoon and fires it along the current aim after N seconds (pair with &aimat).
      // &harpoonpod aims it at the nearest thermopod instead (flipped ones first).
      const fh = Number(params.get('fireharpoon') ?? 0);
      if (fh > 0)
        this.after(fh, () => {
          this.tools[TOOL_HARPOON].owned = true;
          this.equip(TOOL_HARPOON);
          if (params.has('harpoonpod')) {
            const p = this.player.position;
            const pods = this.fauna.nests.flatMap((n) => n.pods).filter((x) => x.alive);
            const pick = [...pods].sort((a, b) => Number(b.mode === 'flipped') - Number(a.mode === 'flipped') || a.pos.distanceTo(p) - b.pos.distanceTo(p))[0];
            if (pick) {
              this.debugAim = null;
              this.player.aimDir.copy(pick.pos.clone().sub(p).setY(0).normalize());
            }
          }
          this.harpoon.fire(this.player.position.clone().addScaledVector(this.player.aimDir, 0.5).setY(1.1), this.player.aimDir);
        });
      // ?fire=a,b sets flags *with* their flag events (unlike ?flags), so story reactions run: e.g. fire=spike_parts_2.
      const fire = params.get('fire');
      if (fire) this.after(0.3, () => fire.split(',').forEach((f) => this.state.setFlag(f.trim())));
      // ?interfere=0.8 drops an interference zone of that strength (radius 14) where the diver starts.
      const inf = Number(params.get('interfere') ?? 0);
      if (inf > 0) this.interference.add({ id: 'debug', pos: this.player.position.clone(), radius: 14, strength: Math.min(1, inf) });
    }
    const mode = SCAN_MODES.find((m) => m.id === this.scanMode)!;
    this.hud.setScanMode(mode.tag, mode.name);
    if (new URLSearchParams(location.search).has('autostart')) {
      this.menus.hideTitle();
      this.beginPlay(false);
    }
  }

  start(): void {
    // Debug-only: ?warp=N simulates N seconds before the first frame (settled lights for screenshots).
    const warp = this.state.debug ? Number(new URLSearchParams(location.search).get('warp') ?? 0) : 0;
    for (let i = 0; i < Math.min(600, Math.round(warp / 0.05)); i++) {
      this.update(0.05);
      this.input.endFrame();
    }
    const frame = (now: number) => {
      requestAnimationFrame(frame);
      const dt = this.lastFrame ? Math.min(0.05, (now - this.lastFrame) / 1000) : 0.016;
      this.lastFrame = now;
      this.update(dt);
      this.renderer.render();
      this.input.endFrame();
    };
    requestAnimationFrame(frame);
  }

  // =========================================================================
  // Flow
  // =========================================================================

  private dive(): void {
    clearSave();
    this.audio.start();
    this.audio.setVolume(this.settings.volume);
    this.audio.uiConfirm();
    this.menus.hideTitle();
    this.mode = 'intro';
    this.menus.playIntro(() => this.beginPlay(true));
  }

  /** Resume from the checkpoint save: restore state, rebuild the world from flags, skip the intro. */
  private continueRun(): void {
    const save = readSave();
    if (!save) return this.dive();
    this.audio.start();
    this.audio.setVolume(this.settings.volume);
    this.audio.uiConfirm();
    this.state.restore(save);
    this.checkpoint.set(save.checkpoint[0], 0, save.checkpoint[1]);
    this.player.position.copy(this.checkpoint);
    // Saves from before the prologue existed: treat Docking Bay 04 as already behind you.
    if (!this.state.has('prologue_done') && this.station.chunkAt(this.checkpoint)?.id !== 'prologue') {
      this.state.flags.add('prologue_done');
      this.state.flags.add('pro_scanner');
    }
    this.story.applyWorld(true);
    if (this.toolIndex < 0 && this.tools[TOOL_SCANNER].owned) this.toolIndex = TOOL_SCANNER;
    this.schedules.refresh();
    const seen: [string, Parameters<Minimap['reveal']>[0]][] = [
      ['pro_entered', 'prologue'],
      ['prologue_done', 'atrium'],
      ['east_entered', 'east'],
      ['west_entered', 'west'],
      ['trench_entered', 'trench'],
      ['dock_entered', 'south'],
      ['north_entered', 'north'],
    ];
    for (const [flag, id] of seen) if (this.state.has(flag)) this.minimap.reveal(id);
    this.hud.setStage(this.state.stage, false);
    this.station.stageIntensity = 1 + this.state.stage * 0.6;
    this.audio.stage = this.state.stage;
    this.hud.setTools(this.tools, this.toolIndex);
    this.story.refreshObjective();
    this.hud.setObjective(this.state.objective);
    this.hintState = { moved: true, scanned: true, dashed: true, playTime: 99 };
    this.menus.hideTitle();
    this.beginPlay(false, true);
  }

  private beginPlay(dramatic: boolean, resumed = false): void {
    this.mode = 'play';
    this.rig.attract = false;
    this.rig.snapTo(this.player.position);
    this.hud.show(true);
    this.menus.setMenuCursor(false);
    if (dramatic) {
      this.audio.impact(1);
      this.audio.alarm();
      this.rig.shake(0.9);
    }
    if (resumed) this.state.toast('Suit systems restored from last checkpoint.', 'info');
    else if (this.story.prologue.active)
      setTimeout(() => this.state.toast('UMBILICAL SEVERED — the Marlin is adrift. You come to on the grated deck of Airlock 04.', 'alert'), dramatic ? 600 : 0);
    else setTimeout(() => this.state.toast('TETHER SEVERED — your skiff is adrift. You are sealed inside Erebus-9.', 'alert'), dramatic ? 600 : 0);
  }

  /** Start past the prologue (testing): scanner in hand, standing at `at` in the Atrium. */
  private skipPrologue(at: THREE.Vector3): void {
    this.state.flags.add('prologue_done');
    this.state.flags.add('pro_scanner');
    this.story.applyWorld(true);
    this.toolIndex = TOOL_SCANNER;
    this.checkpoint.copy(at);
    this.player.position.copy(at);
  }

  /**
   * Scripted cut: freeze control, wait `delay` (an animation plays), fade to
   * black with a caption, run `atBlack` (move the player, set flags), then fade
   * back in and run `after`.
   */
  transition(text: string, delay: number, hold: number, atBlack: () => void, after?: () => void): void {
    this.mode = 'respawn';
    this.silenceTools();
    this.after(delay, () => {
      this.hud.fade(true, text);
      this.after(hold, () => {
        atBlack();
        this.rig.snapTo(this.player.position);
        this.hud.fade(false);
        this.mode = 'play';
        after?.();
      });
    });
  }

  private setPaused(p: boolean): void {
    this.mode = p ? 'paused' : 'play';
    this.menus.showPause(p);
    this.menus.setMenuCursor(p);
    if (p) this.silenceTools();
  }

  private applySettings(): void {
    saveSettings(this.settings);
    this.renderer.apply(this.settings);
    this.flashlight.setShadows(this.settings.shadows);
    this.keyLight.castShadow = this.settings.shadows;
    this.menus?.refresh();
  }

  /** Open a modal UI mode (dialogue, terminal, keypad, relay). */
  openModal(mode: Mode): void {
    this.mode = mode;
    this.menus.setMenuCursor(true);
    this.silenceTools();
  }

  closeModal(): void {
    this.mode = 'play';
    this.menus.setMenuCursor(false);
  }

  private silenceTools(): void {
    this.audio.setScanning(false);
    this.audio.setWelding(false);
    this.wasScanning = false;
    this.wasWelding = false;
  }

  /** Game-time scheduler (pauses with the game, unlike setTimeout). */
  after(seconds: number, fn: () => void): void {
    this.timers.push({ at: this.t + seconds, fn });
  }

  save(): void {
    if (writeSave(this.state.snapshot([this.checkpoint.x, this.checkpoint.z]))) this.hud.saved();
  }

  equip(i: number): void {
    this.toolIndex = i;
    this.hud.setTools(this.tools, i, true);
  }

  forceHint(html: string, seconds: number): void {
    this.forcedHint = { html, until: this.t + seconds };
  }

  npc(id: CrewId): Npc {
    return this.npcs.find((n) => n.id === id)!;
  }

  addScannable(s: Omit<Scannable, 'progress' | 'done'>): void {
    this.scannables.push({ ...s, progress: 0, done: false });
  }

  // =========================================================================
  // State wiring
  // =========================================================================

  private wireState(): void {
    const bus = this.state.bus;
    bus.on('toast', ({ text, kind }) => {
      this.hud.toast(text, kind);
      if (kind === 'alert') this.audio.beep(330, 0.2, 0.1, 'sawtooth');
      else this.audio.beep(kind === 'warn' ? 520 : 990, 0.06, 0.05, 'square');
    });
    bus.on('objective', (text) => {
      this.hud.setObjective(text);
      this.audio.beep(740, 0.08, 0.06, 'triangle');
    });
    bus.on('note', (n) => {
      this.hud.dossierPing(n.title);
      this.audio.discovery();
    });
    bus.on('flag', () => this.story.refreshObjective());
    bus.on('stage', ({ stage, reason }) => {
      this.hud.setStage(stage);
      this.station.stageIntensity = 1 + stage * 0.6;
      this.audio.stage = stage;
      this.audio.impact(0.8 + stage * 0.1);
      this.audio.creak();
      this.rig.shake(0.7);
      this.hud.toast(`${reason} — hub load now ${STAGES[stage]}`, 'alert', 4200);
    });
  }

  private wireHazards(): void {
    const near = (p: THREE.Vector3, r = 14) => Math.max(0, 1 - p.distanceTo(this.player.position) / r);
    this.hazards.onBurst = (p) => this.audio.steam(near(p));
    this.hazards.onArc = (p) => this.audio.arc(near(p, 16));
    this.hazards.onHit = (kind) => {
      this.audio.hurt();
      this.rig.shake(kind === 'suffocation' ? 0.15 : 0.35);
      const s = this.state;
      s.chronicle.record('hazard', `Hurt by ${kind}`, { recklessness: 1 });
      if (kind === 'steam' && s.setFlag('hint_steam')) s.toast('Scalding steam! Watch for the hiss and time your crossing — or dash through (Space).', 'warn');
      if (kind === 'arc' && s.setFlag('hint_arc')) s.toast('Live arc! Time it, dash through — or kill the power at the junction box.', 'warn');
      if (kind === 'suffocation' && s.setFlag('hint_o2')) s.toast('O₂ depleted! Get clear of the breach — refill at an O₂ station.', 'alert');
    };
    this.hazards.onHit = ((orig) => (kind) => {
      orig?.(kind);
      if (kind === 'smoker' && this.state.setFlag('hint_smoker')) this.state.toast('Black smoker! Scalding water — time your run between plumes.', 'warn');
    })(this.hazards.onHit);
    this.flora.onRecoil = (p) => this.audio.rustle(near(p, 12));
    this.flora.onBurst = (p, lit) => {
      this.audio.puff(near(p, 14));
      if (lit && p.distanceTo(this.player.position) < 9) this.state.chronicle.record('hazard', 'Lit a spore pod', { recklessness: 1 }, { once: 'pod_lit' });
    };
    this.flora.onSpored = () => {
      this.audio.hurt();
      this.rig.shake(0.15);
      if (this.state.setFlag('hint_spores')) this.state.toast('Spores! They choke your air. The pods burst when your lamp touches them — set them off from a distance, or keep the beam away.', 'warn');
    };
    this.player.onHit = (d) => this.crackVisor(d);
    this.fauna.onNip = (from) => {
      this.player.knockback(from, 2.5, VITREL_TUNE.nipDamage);
      this.audio.nip();
      this.rig.shake(0.08);
      this.state.chronicle.record('hazard', 'Bitten by vitrels', { recklessness: 1 }, { once: 'vitrel_nip' });
    };
    this.fauna.onKill = (v) => this.state.setFlag(`fauna_dead:${v.id}`);
    this.harpoon.onFire = () => {
      this.audio.harpoonFire();
      this.rig.shake(0.12);
      this.senses.noise(this.player.position, 'harpoon');
    };
    this.harpoon.onBite = (at) => {
      this.audio.tetherLatch();
      this.senses.noise(at, 'harpoon');
      if (this.state.setFlag('hint_harpoon_haul')) this.state.toast('The bolt bit — the line hauls you across. Anything solid in the way stops you short.', 'info');
    };
    this.harpoon.onKill = () => {
      this.audio.harpoonHit();
      this.state.chronicle.record('hazard', 'Harpooned a trench creature', { recklessness: 1 }, { once: 'harpoon_kill' });
    };
    this.harpoon.onGlance = () => this.audio.beep(320, 0.06, 0.06, 'square');
    this.harpoon.onMiss = () => this.audio.beep(220, 0.08, 0.05, 'square');
    this.harpoon.onReady = () => {
      if (this.toolIndex === TOOL_HARPOON) this.audio.beep(900, 0.03, 0.04, 'square');
    };
    this.fauna.onPodKill = (p) => {
      this.state.setFlag(`fauna_dead:${p.id}`);
      this.state.chronicle.record('hazard', 'Killed a flipped thermopod', { recklessness: 1 }, { once: 'thermopod_kill' });
    };
    this.fauna.onBite = (from) => {
      this.player.knockback(from, 6, THERMO_TUNE.biteDamage);
      this.audio.podBite();
      this.audio.impact(0.25);
      this.rig.shake(0.25);
      this.state.chronicle.record('hazard', 'Bitten by a thermopod in the dark', { recklessness: 1 }, { once: 'thermopod_bite' });
      if (this.state.setFlag('hint_thermopod'))
        this.state.toast('THERMOPOD — it bit you in the dark. They hate the lamp: light them and they scatter. Hold the beam on one and it flips over.', 'warn');
    };
    this.fauna.onScatter = (_p, d) => {
      if (this.t - this.lastSkitter > 0.25) {
        this.lastSkitter = this.t;
        this.audio.skitter(Math.max(0, 1 - d / 14));
      }
    };
    this.fauna.onFlip = (p) => {
      this.audio.podFlip();
      if (p.nest.level.id === this.currentChunk?.id && this.state.setFlag('hint_thermopod_flip'))
        this.state.toast('It flipped! The belly is soft — a welder discharge kills it before it rights itself.', 'info');
    };
    this.fauna.onBask = () => {
      if (this.state.setFlag('hint_thermopod_bask')) this.state.toast('The thermopods soaked the heat right up. Fire does nothing to them upright — light first.', 'warn');
    };
    this.fauna.onDrawn = (sc) => {
      if (sc.level.id !== this.currentChunk?.id) return;
      this.audio.rustle(0.25);
      if (this.state.setFlag('hint_vitrel'))
        this.state.toast('VITRELS — the school is coming for your lamp. Kill the light and keep still, throw a pinger, or burn them with a welder discharge.', 'warn');
    };
    this.tether.onFire = () => this.audio.tetherFire();
    this.tether.onLatch = () => this.audio.tetherLatch();
    this.tether.onMiss = () => this.audio.beep(220, 0.08, 0.05, 'square');
    this.welder.onOverheat = () => {
      this.audio.overheat();
      this.player.integrity = Math.max(0, this.player.integrity - 6);
      this.player.hurtFlash = 0.6;
      this.rig.shake(0.2);
      this.state.chronicle.record('weld', 'Overheated the welder', { recklessness: 1 });
      if (this.state.setFlag('hint_overheat')) this.state.toast('Overheated! Feather the trigger — keep the needle in the green.', 'warn');
    };
    this.welder.onComplete = (p) => {
      this.audio.uiConfirm();
      this.state.chronicle.record('weld', `Welded: ${p.label}`, { diligence: 1 });
    };
  }

  applyEffects(effects: Effect[], npc: CrewId): void {
    const s = this.state;
    for (const fx of effects) {
      switch (fx.type) {
        case 'flag':
          s.setFlag(fx.flag);
          break;
        case 'note':
          s.addNote(fx.id, fx.title, resolveText(fx.text, s));
          break;
        case 'objective':
          s.setObjective(fx.text);
          break;
        case 'trust':
          s.chronicle.adjustTrust(fx.npc, fx.amount);
          break;
        case 'trait':
          s.chronicle.record('dialogue_trait', `${npc}: ${fx.trait}`, { [fx.trait]: fx.amount }, { npc });
          break;
        case 'stage':
          s.advanceStage(fx.reason);
          break;
      }
    }
  }

  // =========================================================================
  // NPCs
  // =========================================================================

  private registerNpcInteractions(): void {
    for (const npc of this.npcs) {
      this.interactions.add({
        id: `npc-${npc.id}`,
        position: npc.position,
        // Sato (behind her grate) and Mercer (behind the glass) can be talked to from further away.
        range: npc.id === 'sato' ? 4.6 : npc.id === 'mercer' ? 5.6 : 2.8,
        promptHeight: 2.6,
        label: () => this.story.standoff.label(npc.id) ?? `Talk to ${this.state.metCrew.has(npc.id) ? CREW[npc.id].short : npc.id === 'sato' && !this.state.has('sato_freed') ? 'the voice' : CREW[npc.id].name}`,
        enabled: () => !!this.story.standoff.tree(npc.id) || (!!DIALOGUES[npc.id] && this.story.canTalk(npc.id)),
        onInteract: () => this.talkTo(npc),
      });
    }
  }

  talkTo(npc: Npc): void {
    const tree = this.story.standoff.tree(npc.id) ?? DIALOGUES[npc.id];
    if (!tree) return;
    this.openModal('dialogue');
    npc.talking = true;
    npc.lookAt = this.player.position;
    this.barks.delete(npc.id);
    if (npc.id !== 'sato' || this.state.has('sato_freed')) this.state.meet(npc.id);
    this.state.chronicle.record('talk', `Spoke with ${npc.name}`, {}, { npc: npc.id, once: `talk_${npc.id}` });
    this.player.heading.copy(npc.position).sub(this.player.position).setY(0).normalize();
    this.player.aimDir.copy(this.player.heading);
    this.dialogue.open(tree, () => {
      npc.talking = false;
      this.closeModal();
    });
  }

  /** What the developer panel can do (see ui/DevPanel.ts). */
  private devHost(): DevHost {
    const s = this.state;
    const g = this;
    const place = (chunk: ChunkId, c?: number, r?: number) => {
      const l = g.station.level(chunk);
      const [fc, fr] = TELEPORT_FALLBACK[chunk];
      const pos = c !== undefined && r !== undefined ? l.cellCenter(c, r) : (l.checkpoints[0]?.clone().setY(0) ?? l.cellCenter(fc, fr));
      g.player.position.copy(pos);
      g.player.velocity.set(0, 0, 0);
      g.checkpoint.copy(pos);
      g.rig.snapTo(pos);
    };
    const quietStage = (n: number) => {
      s.stage = Math.max(0, Math.min(n, STAGES.length - 1));
      g.hud.setStage(s.stage, false);
      g.station.stageIntensity = 1 + s.stage * 0.6;
      g.audio.stage = s.stage;
    };
    const addFlags = (flags: string[]) => {
      for (const f of flags) s.flags.add(f);
      g.story.applyWorld(true);
      if (g.toolIndex < 0 && g.tools[TOOL_SCANNER].owned) g.toolIndex = TOOL_SCANNER;
      g.hud.setTools(g.tools, g.toolIndex);
      g.story.refreshObjective();
      g.schedules.refresh();
    };
    const GIVE: Record<string, string[]> = {
      welder: ['has_welder'],
      suit: ['has_suit', 'dive_open'],
      tether: ['has_tether'],
      harpoon: ['has_harpoon'],
      tracker: ['has_tracker'],
      pingers: ['pinger_a', 'pinger_b', 'pinger_known'],
      medpacks: ['medpack_a', 'medpack_b', 'medpack_known'],
    };
    return {
      get variant() {
        return s.crisis.variant;
      },
      get stage() {
        return s.stage;
      },
      get here() {
        return g.currentChunk?.id ?? null;
      },
      jump: (flags, stage, at) => {
        addFlags(flags);
        if (stage > s.stage) quietStage(stage);
        if (at) place(at.chunk, at.c, at.r);
        g.save();
      },
      teleport: (chunk) => place(chunk),
      give: (what) => {
        if (what === 'heal') {
          g.player.integrity = 100;
          g.player.oxygen = 100;
          s.clearFlag('visor_crack_1');
          s.clearFlag('visor_crack_2');
          return;
        }
        addFlags(GIVE[what]);
      },
      setStage: (n, withEvent) => {
        if (withEvent) s.advanceStage('DEV');
        else quietStage(n);
      },
      forceStandoff: () => g.story.standoff.devForce(),
      spawn: (kind) => {
        const here = g.currentChunk;
        if (!here) return;
        if (s.stage < 3) quietStage(3);
        const [c, r] = g.station.localCell(here, g.player.position);
        g.fauna.debugPlace(kind, here.id, c + 3, r);
        s.toast(`DEV: ${kind}s moved next to you (hub stage ${s.stage}; ${kind === 'vitrel' ? 'trench and dock' : 'East Wing and trench'} groups only)`, 'info');
      },
      crackVisor: () => s.setFlag(s.has('visor_crack_1') ? 'visor_crack_2' : 'visor_crack_1'),
      save: () => g.save(),
      toast: (text) => s.toast(text, 'info'),
    };
  }

  /** The boarding call: choose who goes. Launching ends the run. */
  openBoarding(): void {
    this.openModal('boarding');
    this.boarding.open((choice) => {
      if (!choice) return this.closeModal();
      this.launch(choice);
    });
  }

  private launch(choice: Parameters<typeof composeEnding>[1]): void {
    this.mode = 'ending';
    this.silenceTools();
    this.state.setFlag('launched');
    this.state.chronicle.record('ending', `Launched: ${Object.entries(choice.crew).map(([k, v]) => `${k}=${v}`).join(' ')} vance=${choice.vance} bram=${choice.bram} specimen=${choice.specimen} accused=${choice.accused}`);
    const ending = composeEnding(this.state, choice);
    this.audio.coreStart();
    this.rig.shake(0.6);
    this.hud.fade(true, 'SEALING THE HATCH');
    this.after(2.4, () => {
      this.hud.show(false);
      this.hud.fade(false);
      this.menus.setMenuCursor(true);
      this.ending.show(ending, () => {
        clearSave();
        location.href = location.pathname;
      });
    });
  }

  /** Talk over an intercom: same dialogue tree, no one in the room. */
  talkRemote(id: CrewId): void {
    const tree = DIALOGUES[id];
    if (!tree) return;
    this.openModal('dialogue');
    this.state.learnOf(id);
    this.state.chronicle.record('talk', `Spoke with ${CREW[id].name} over the intercom`, {}, { npc: id, once: `intercom_${id}` });
    this.dialogue.open(tree, () => this.closeModal());
  }

  bark(id: CrewId, text: string, secs = 3.5): void {
    this.barks.set(id, { text, until: this.t + secs });
  }

  // =========================================================================
  // Per-frame
  // =========================================================================

  private update(dt: number): void {
    const input = this.input;
    const modeAtStart = this.mode;

    // ---- global mode keys ----
    if (modeAtStart === 'play' && this.dev && this.devJump) {
      this.dev.jumpTo(this.devJump);
      this.devJump = null;
    }
    if (modeAtStart === 'play' && this.dev && input.wasPressed('Backquote')) {
      this.openModal('dev');
      this.dev.show(true);
    } else if (modeAtStart === 'dev') {
      if (input.wasPressed('Backquote', 'Escape')) {
        this.dev?.show(false);
        this.closeModal();
      }
    } else if (modeAtStart === 'play') {
      if (input.wasPressed('Escape')) this.setPaused(true);
      else if (input.wasPressed('Tab', 'KeyM')) {
        this.openModal('dossier');
        this.dossier.show();
        this.hud.clearDossierPing();
        this.audio.beep(600, 0.05, 0.05);
      }
    } else if (modeAtStart === 'paused') {
      if (input.wasPressed('Escape')) this.setPaused(false);
    } else if (modeAtStart === 'dossier') {
      if (input.wasPressed('Digit1')) this.dossier.setPage('field');
      if (input.wasPressed('Digit2')) this.dossier.setPage('evidence');
      if (input.wasPressed('Digit3')) this.dossier.setPage('databank');
      if (input.wasPressed('Tab', 'KeyM', 'Escape')) {
        this.dossier.hide();
        this.closeModal();
      }
    } else if (modeAtStart === 'boarding') {
      if (input.wasPressed('Escape')) this.boarding.cancel();
    } else if (modeAtStart === 'ending') {
      if (input.wasPressed('Space', 'Enter', 'KeyE')) this.ending.advance();
    } else if (modeAtStart === 'intro') {
      this.menus.update(dt, input.wasPressed('Space', 'Escape', 'Enter'));
    }

    this.updateFps(dt);
    if (this.mode === 'paused' || this.mode === 'dev') return;
    this.t += dt;
    this.state.elapsed += dt;
    const t = this.t;
    const controlling = this.mode === 'play';

    // ---- scheduled story beats ----
    if (this.timers.length) {
      const due = this.timers.filter((x) => x.at <= t);
      this.timers = this.timers.filter((x) => x.at > t);
      due.forEach((x) => x.fn());
    }

    // ---- mouse aim (tools) ----
    this.raycaster.setFromCamera(input.ndc, this.rig.camera);
    this.hasAim = !!this.raycaster.ray.intersectPlane(this.ground, this.aimPoint);
    if (this.debugAim) {
      this.aimPoint.copy(this.debugAim);
      this.hasAim = true;
    }
    const aim = controlling && this.hasAim ? this.aimPoint : null;

    // ---- actors ----
    const collision = this.station.collision;
    const here = this.currentChunk;
    const [pc, pr] = here ? this.station.localCell(here, this.player.position) : [0, 0];
    const wading = !!here && here.isWading(pc, pr);
    this.player.speedScale = (wading ? 0.62 : 1) * (this.dev?.toggles.fast ? 1.8 : 1);
    this.player.god = !!this.dev?.toggles.god;
    this.player.update(dt, controlling ? input : null, aim, collision);
    for (const n of this.npcs) {
      n.attendTo = controlling && n.position.distanceTo(this.player.position) < 2.9 ? this.player.position : null;
      n.update(dt, collision);
    }
    for (let i = 0; i < this.npcs.length; i++) {
      separateActors(this.player.position, this.player.radius, this.npcs[i].position, this.npcs[i].radius, !this.npcs[i].talking);
      for (let j = i + 1; j < this.npcs.length; j++) separateActors(this.npcs[i].position, this.npcs[i].radius, this.npcs[j].position, this.npcs[j].radius, true);
    }
    collision.resolve(this.player.position, this.player.radius);

    // ---- tools ----
    const lmb = controlling && input.mouseDown(0);
    const scanning = (lmb || this.debugScanHold) && this.toolIndex === TOOL_SCANNER && this.tools[TOOL_SCANNER].owned;
    this.scanningNow = scanning;
    this.flashlight.scanTint.set(SCAN_MODES.find((m) => m.id === this.scanMode)!.tint);
    if (scanning !== this.wasScanning) {
      this.audio.setScanning(scanning);
      this.wasScanning = scanning;
    }
    this.updateInterference(dt);
    this.flashlight.update(dt, t, this.player.position, this.player.aimDir, aim, scanning);
    this.updateScan(dt * this.interference.scanFactor, scanning);
    this.research.update(dt * this.interference.scanFactor, aim);
    const los = (a: THREE.Vector3, b: THREE.Vector3) => this.station.lineOfSight(a, b);
    const hand = this.player.position.clone().addScaledVector(this.player.aimDir, 0.5).setY(1.1);
    this.tether.update(dt, controlling && this.toolIndex === TOOL_TETHER && input.mousePressed(0), hand, this.player.aimDir, los);
    if (controlling && this.toolIndex === TOOL_HARPOON && input.mousePressed(0) && !this.harpoon.fire(hand, this.player.aimDir) && this.harpoon.state === 'reload') this.audio.deny();
    this.harpoon.update(dt, hand, { solid: (p) => this.station.solidAt(p), hit: (p) => this.harpoonHit(p) });
    this.updateHaul(dt);
    const weld = this.welder.update(dt, t, controlling && this.toolIndex === TOOL_WELDER, lmb && this.toolIndex === TOOL_WELDER, this.player.position, this.player.aimDir);
    if (weld.welding || this.wasWelding) this.audio.setWelding(weld.welding, weld.inZone);
    this.wasWelding = weld.welding;
    // The arc is loud: drones nearby come to look while you weld.
    this.weldNoise -= dt;
    if (weld.welding && this.weldNoise <= 0) {
      this.weldNoise = 0.5;
      this.senses.noise(this.player.position, 'weld');
    }
    // Welder discharge: click with nothing to weld and a drone in arm's reach stuns it, at the cost of heat.
    if (controlling && this.toolIndex === TOOL_WELDER && !weld.target && input.mousePressed(0)) this.welderStun();
    if (controlling) this.handleToolKeys();

    // ---- hazards & world ----
    this.flora.update(dt, t, this.player, { lit: (p, from, range) => this.flashlight.inBeam(p, from, range) });
    const outside = here?.theme === 'exterior';
    this.hazards.externalDrain = this.flora.drain + (outside ? EXTERIOR_DRAIN : 0) + this.story.endgame.drain(here);
    this.hazards.update(dt, t, this.player);
    if (this.player.god) {
      this.player.oxygen = 100;
      this.player.integrity = 100;
    }
    this.security.update(
      dt,
      t,
      this.player,
      this.flashlight.on,
      (p) => this.isScanning('SIGNAL_LOGIC') && this.flashlight.inScanCone(p, this.player.position, 9),
      los,
      controlling && here?.id === 'north',
    );
    const stimuli = {
      player: this.player.position,
      lampOn: this.flashlight.on || scanning,
      chunk: controlling ? (here?.id ?? null) : null,
      los,
      inBeam: (p: THREE.Vector3) => this.flashlight.inBeam(p, this.player.position, 9),
    };
    this.drones.update(dt, t, stimuli);
    this.fauna.update(dt, t, stimuli);
    if (this.hazards.draining && this.player.oxygen < 35) {
      this.o2AlarmTimer -= dt;
      if (this.o2AlarmTimer <= 0) {
        this.o2AlarmTimer = 1;
        this.audio.o2Alarm();
      }
    }
    this.dust.update(dt);
    this.updateSparks(dt);
    this.station.update(t, dt);
    this.exterior.update(t);
    this.snow.update(t);
    this.updateChunk();
    this.updateCheckpoints();
    if (controlling && this.player.integrity <= 0) this.suitBreach();

    // ---- interaction ----
    const target = controlling ? this.interactions.update(this.player.position, this.player.aimDir) : null;
    if (controlling && target && input.wasPressed('KeyE')) target.onInteract();

    // ---- modal UIs (only if open at frame start, so the opening key isn't re-consumed) ----
    if (modeAtStart === 'dialogue') this.dialogue.update(dt, input);
    if (modeAtStart === 'terminal') this.terminal.update(dt, input);
    if (modeAtStart === 'keypad') this.keypad.update(dt, input);
    if (modeAtStart === 'relay') this.relay.update(dt, input);

    // ---- camera, light, labels, HUD ----
    // Lead toward where you're aiming, so you can see what the lamp is lighting.
    this.rig.update(dt, this.player.position, aim);
    // Shadow frustum follows the player so every wing gets crisp shadows.
    this.updateAmbient(dt);
    this.cullChunks();
    this.keyLight.position.set(this.player.position.x - 14, 34, this.player.position.z - 10);
    this.keyLight.target.position.set(this.player.position.x, 0, this.player.position.z);
    this.lights.stageIntensity = this.station.levels[0].stageIntensity;
    this.lights.update(t, dt, this.player.position);
    this.suitGlow.position.copy(this.player.position).setY(2.4);
    OCCLUSION.uOccTarget.value.copy(this.player.position).setY(0.9);
    OCCLUSION.uOccCam.value.copy(this.rig.camera.position);
    this.updateBarks(dt);
    this.story.update(dt);
    this.updateLabels(controlling ? this.interactions.current : null, weld);
    this.hud.setModal(this.mode !== 'play');
    this.hud.tick(dt);
    if (controlling) this.updateHint(scanning);
    this.hud.setVitals(this.player.oxygen, this.player.integrity, this.flashlight.on);
    const tracking = this.state.has('has_tracker');
    if (this.mode === 'play') {
      const things: Trackable[] = tracking
        ? [
            ...this.drones.list.map((d) => ({ id: `drone:${d.id}`, pos: d.pos, kind: 'drone' as const })),
            ...this.fauna.trackables(),
            ...this.npcs.filter((n) => n.model.root.visible).map((n) => ({ id: `crew:${n.id}`, pos: n.position, kind: 'crew' as const })),
          ]
        : [];
      const before = this.tracker.blips.length;
      this.tracker.update(dt, tracking, this.player.position, things, this.interference.level);
      // A soft ping when a new contact shows (ghosts ping too: the tracker can't tell).
      if (this.tracker.blips.length > before && this.t - this.lastTrackerPing > 0.7) {
        this.lastTrackerPing = this.t;
        this.audio.trackerPing();
      }
    }
    this.minimap.update(
      dt,
      this.player.position,
      this.player.aimDir,
      this.npcs.filter((n) => this.state.metCrew.has(n.id)).map((n) => n.position),
      this.interference.level,
      tracking ? { blips: this.tracker.blips, range: TRACKER_RANGE } : null,
    );
    this.hud.setHurt(this.player.hurtFlash * 0.6);
    this.updateVisor(dt);
    this.hud.setCursor(input.screen.x, input.screen.y, scanning || weld.welding);
    this.audio.update(dt);
  }

  private updateChunk(): void {
    const chunk = this.station.chunkAt(this.player.position);
    if (chunk && chunk !== this.currentChunk) {
      this.currentChunk = chunk;
      this.minimap.reveal(chunk.id);
      this.hud.setArea(chunk.name.toUpperCase());
      this.story.enterChunk(chunk);
    }
  }

  /** What a harpoon bolt hits at `p`: small creatures die; armour, drones and people only deflect it. */
  private harpoonHit(p: THREE.Vector3): 'kill' | 'glance' | null {
    const f = this.fauna.harpoonHit(p);
    if (f) return f;
    const near = (q: THREE.Vector3, r: number) => Math.hypot(q.x - p.x, q.z - p.z) < r;
    if (this.drones.list.some((d) => d.mode !== 'dead' && near(d.pos, 0.6))) return 'glance';
    if (this.npcs.some((n) => n.model.root.visible && near(n.position, 0.45))) return 'glance';
    return null;
  }

  /**
   * The harpoon's haul: drag the diver toward where the bolt bit, through
   * normal collision, so it stops at anything solid in the way (a sealed
   * door, a pit's edge) instead of skipping it.
   */
  private updateHaul(dt: number): void {
    const h = this.harpoon;
    if (!h.hauling) return;
    const p = this.player.position;
    const dx = h.anchor.x - p.x;
    const dz = h.anchor.z - p.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= HAUL_STOP || h.haulT > HAUL_MAX || this.mode !== 'play') return h.release();
    const step = Math.min(dist - HAUL_STOP + 0.01, HAUL_SPEED * dt);
    const before = p.clone();
    p.x += (dx / dist) * step;
    p.z += (dz / dist) * step;
    this.station.collision.resolve(p, this.player.radius);
    this.player.velocity.set(0, 0, 0);
    const moved = ((p.x - before.x) * dx + (p.z - before.z) * dz) / dist;
    // Blocked (something solid between you and the bolt): the line goes slack.
    if (moved < step * 0.3) h.release();
  }

  /**
   * Welder discharge (click with nothing to weld): a burst of heat at arm's
   * reach. Stuns a drone in front; kills every vitrel in the burst (their
   * weakness). Spikes the heat needle (overheating locks the welder out).
   */
  private welderStun(): void {
    const p = this.player.position;
    const found = this.drones.inFront(p, this.player.aimDir, 1.9);
    const d = found && found.mode !== 'stunned' ? found : null;
    const burst = p.clone().addScaledVector(this.player.aimDir, VITREL_TUNE.burstAhead).setY(0.9);
    const fish = this.fauna.inBurst(burst, VITREL_TUNE.burstRadius);
    // A crew member guarding a welded door (step 8): the last resort.
    if (!d && !fish && this.welder.heatOk() && this.story.standoff.tryStun(p, this.player.aimDir)) return;
    if (!d && !fish) return;
    const r = this.welder.discharge(d ? d.pos : burst);
    if (r === 'cooling') {
      this.audio.deny();
      return;
    }
    if (d) {
      this.drones.stun(d);
      this.state.chronicle.record('stealth', 'Stunned a drone with the welder', { pressure: 1 }, { once: 'drone_weld_stun' });
    }
    const killed = this.fauna.burn(burst, VITREL_TUNE.burstRadius);
    if (killed) {
      this.state.chronicle.record('hazard', `Burned ${killed} vitrel${killed > 1 ? 's' : ''} with the welder`, { recklessness: 1 }, { once: 'vitrel_burn' });
      if (this.state.setFlag('hint_vitrel_burn')) this.state.toast('Vitrels cook in a welder discharge. One burst takes everything inside it.', 'info');
    }
    this.senses.noise(p, 'zap');
    this.audio.zap(0.9);
    this.rig.shake(0.2);
    if (r === 'overheat') {
      this.audio.overheat();
      this.state.toast('Welder overheated — locked out while it cools.', 'warn');
    }
  }

  /** Interference field at the diver: lamp flicker, static crackle, HUD chip, optional O₂ drain. */
  private updateInterference(dt: number): void {
    const f = this.interference;
    f.update(dt, this.player.position);
    this.flashlight.interference = f.level;
    this.hud.setInterference(f.level);
    if (this.mode !== 'play' || f.level <= 0) return;
    if (Math.random() < f.level * dt * 1.5) this.audio.zap(0.15 + f.level * 0.35);
    if (f.drain > 0) this.player.oxygen = Math.max(0, this.player.oxygen - f.drain * dt);
  }

  /** Each wing has its own ambient: dark North until the breakers go in, a teal gloom outside. */
  private updateAmbient(dt: number): void {
    const l = this.currentChunk;
    const key = !l ? 'station' : l.blackedOut ? 'security' : l.theme === 'security' ? (l.powered ? 'securityLit' : 'security') : l.theme;
    const a = AMBIENT[key] ?? AMBIENT.station;
    const k = 1 - Math.exp(-dt * 2.5);
    this.hemi.intensity += (a.i - this.hemi.intensity) * k;
    this.hemi.color.lerp(new THREE.Color(a.sky), k);
    this.hemi.groundColor.lerp(new THREE.Color(a.ground), k);
    // Drifting silt belongs to open water: outdoors only (windows have their own).
    this.snow.points.visible = l?.theme === 'exterior';
  }

  /** Wings far from the diver aren't drawn at all (the station is far bigger than the screen). */
  private cullChunks(): void {
    const p = new THREE.Vector2(this.player.position.x, this.player.position.z);
    for (const l of this.station.levels) l.group.visible = l.bounds().expandByScalar(10).distanceToPoint(p) < 34;
  }

  private updateCheckpoints(): void {
    if (this.mode !== 'play') return;
    for (const l of this.station.levels)
      for (const cp of l.checkpoints) {
        if (cp.distanceTo(this.player.position) > 1.4 || cp.distanceTo(this.checkpoint) < 0.1) continue;
        this.checkpoint.copy(cp);
        this.save();
        this.audio.beep(1320, 0.08, 0.06, 'triangle');
      }
  }

  /** Visor crack stage from the run flags (0–2). */
  get visorCrack(): number {
    return this.state.has('visor_crack_2') ? 2 : this.state.has('visor_crack_1') ? 1 : 0;
  }

  /** A hard knock (at least VISOR_CRACK_AT damage) cracks the visor a stage; never more than one stage per blow. */
  private crackVisor(damage: number): void {
    if (damage < VISOR_CRACK_AT || this.crackCd > 0 || this.mode !== 'play') return;
    const s = this.state;
    const now = this.visorCrack;
    if (now >= 2) return;
    this.crackCd = 1.5;
    s.setFlag(now === 0 ? 'visor_crack_1' : 'visor_crack_2');
    this.audio.visorCrack(now === 1);
    s.chronicle.record('hazard', now === 0 ? 'Cracked the visor' : 'Splintered the visor', { recklessness: 1 });
    if (s.setFlag('hint_visor'))
      s.toast('VISOR CRACKED — your light is narrower. Any O₂ station patches it while you refill.', 'warn');
    else if (now === 1) s.toast('Visor splintering — get to an O₂ station.', 'alert');
  }

  /** Overlay, lamp cone, and the automatic patch at an O₂ station (a second of standing there). */
  private updateVisor(dt: number): void {
    this.crackCd = Math.max(0, this.crackCd - dt);
    const crack = this.visorCrack;
    if (crack > 0 && this.mode === 'play' && this.hazards.atStation) {
      this.patchT += dt;
      if (this.patchT >= 1) {
        this.patchVisor();
        this.state.toast('Visor patched at the O₂ station.', 'success');
        this.audio.visorPatch();
      }
    } else this.patchT = 0;
    const now = this.visorCrack;
    this.flashlight.crack = now;
    this.visor.set(now, dt);
  }

  private patchVisor(): void {
    this.state.clearFlag('visor_crack_1');
    this.state.clearFlag('visor_crack_2');
    this.patchT = 0;
  }

  /** Integrity hit zero: fade out, wake at the last checkpoint. World progress is kept. */
  private suitBreach(): void {
    this.mode = 'respawn';
    this.silenceTools();
    this.audio.impact(0.7);
    this.security.alarm = 0;
    this.hud.fade(true, 'SUIT BREACH — EMERGENCY SEAL ENGAGED');
    this.state.chronicle.record('breach', 'Suit breached; recovered at checkpoint', { recklessness: 2 });
    this.after(1.6, () => {
      this.player.position.copy(this.checkpoint);
      this.player.velocity.set(0, 0, 0);
      this.player.integrity = 100;
      this.player.oxygen = 100;
      this.player.hurtFlash = 0;
      this.patchVisor();
      this.rig.snapTo(this.player.position);
      this.hud.fade(false);
      this.mode = 'play';
      this.state.toast('Recovered at the last checkpoint. Your suit is patched.', 'info');
    });
  }

  private updateHint(scanning: boolean): void {
    if (this.forcedHint && this.forcedHint.until > this.t) {
      this.hud.setHint(this.forcedHint.html);
      return;
    }
    const h = this.hintState;
    h.playTime += 1 / 60;
    if (this.player.velocity.lengthSq() > 4) h.moved = true;
    if (scanning) h.scanned = true;
    if (this.player.isDashing) h.dashed = true;
    let hint: string | null = null;
    if (h.playTime < 1) hint = null;
    else if (this.story.prologue.active) hint = this.story.prologue.hint(h.moved);
    else if (!h.moved) hint = '<kbd>WASD</kbd> move · <kbd>Mouse</kbd> aim lamp';
    else if (!h.scanned) hint = '<kbd>Hold LMB</kbd> scan';
    else if (!h.dashed && h.playTime > 20) hint = '<kbd>Space</kbd> dash';
    this.hud.setHint(hint);
  }

  private handleToolKeys(): void {
    const input = this.input;
    let want = -1;
    for (let i = 0; i < this.tools.length; i++) if (input.wasPressed(`Digit${i + 1}`)) want = i;
    // Right click is the quick-draw for the Diagnostic Scanner.
    if (input.mousePressed(2)) want = TOOL_SCANNER;
    const wheel = input.consumeWheel();
    if (wheel !== 0) {
      const owned = this.tools.map((tl, i) => (tl.owned && !tl.passive ? i : -1)).filter((i) => i >= 0);
      const k = owned.indexOf(this.toolIndex);
      if (owned.length) want = owned[(k + wheel + owned.length) % owned.length];
    }
    if (want >= 0 && this.tools[want].passive) {
      if (this.tools[want].owned) this.state.toast('The hydro-suit is always on — it lets you survive the trench outside.', 'info');
      want = -1;
    }
    if (want >= 0 && want !== this.toolIndex) {
      if (this.tools[want].owned) {
        this.equip(want);
        this.audio.uiMove();
      } else {
        this.audio.deny();
        if (this.t - this.lastDenyToast > 3) {
          this.lastDenyToast = this.t;
          this.state.toast('That multi-tool module has not been recovered yet.', 'warn');
        }
      }
    }
    if (input.wasPressed('KeyQ')) this.cycleScanMode();
    if (input.wasPressed('KeyF')) {
      this.flashlight.on = !this.flashlight.on;
      this.audio.beep(this.flashlight.on ? 1200 : 700, 0.04, 0.06);
    }
  }

  /** Is the scanner sweeping right now, in the given mode? */
  isScanning(mode: ScanMode): boolean {
    return this.scanningNow && this.scanMode === mode;
  }

  /** Q: next scanner mode. Only while the scanner is in hand. */
  private cycleScanMode(): void {
    if (this.toolIndex !== TOOL_SCANNER || !this.tools[TOOL_SCANNER].owned) {
      if (this.tools[TOOL_SCANNER].owned && this.t - this.lastDenyToast > 3) {
        this.lastDenyToast = this.t;
        this.state.toast('Scanner modes: draw the scanner first ([1] or RMB), then [Q] to switch.', 'info');
      }
      return;
    }
    const i = SCAN_MODES.findIndex((m) => m.id === this.scanMode);
    const next = SCAN_MODES[(i + 1) % SCAN_MODES.length];
    this.scanMode = next.id;
    this.audio.beep(next.id === 'BIO_VITALS' ? 880 : next.id === 'SIGNAL_LOGIC' ? 1040 : 700, 0.05, 0.05, 'square');
    this.hud.setScanMode(next.tag, next.name, true);
  }

  /** Static heat sources the THERMAL_ENV mode can read from the start (crisis sources are added later). */
  private registerThermal(): void {
    const body = (n: Npc) => () => (n.inert ? 21 : 36.6 + Math.min(1.6, Math.max(0, (this.heartRate(n.id) - 80) / 25)));
    for (const n of this.npcs) this.thermal.push({ pos: n.position, temp: body(n) });
    for (const l of this.station.levels) {
      for (const c of l.consoles.values()) this.thermal.push({ pos: c.pos, temp: () => (l.powered ? 34 : 14) });
      for (const v of l.vents) this.thermal.push({ pos: v.pos, temp: () => (v.kind === 'smoker' ? 350 : 96) });
      for (const o of l.o2Stations) this.thermal.push({ pos: o, temp: () => 4 });
      if (l.corePos) this.thermal.push({ pos: l.corePos, temp: () => (l.coreOnline ? 612 : 71) });
    }
  }

  /** THERMAL_ENV: temperature tags on the nearest readable sources inside the sweep. */
  private thermalLabels(v: THREE.Vector3, cam: THREE.Camera): void {
    const p = this.player.position;
    const seen = [...this.thermal, ...this.fauna.thermal()]
      .filter((s) => this.flashlight.inScanCone(s.pos, p, 10))
      .sort((a, b) => a.pos.distanceTo(p) - b.pos.distanceTo(p))
      .slice(0, 6);
    seen.forEach((s, i) => {
      const t = s.temp() + (Math.random() - 0.5) * this.interference.level * 40;
      const cls = t >= 60 ? 'hot' : t <= 10 ? 'cold' : '';
      this.hud.label(`thermal-${i}`, v.copy(s.pos).setY(s.pos.y + 1.2), `<span class="${cls}">${t.toFixed(t < 100 ? 1 : 0)}°C</span>`, 'thermal', cam);
    });
  }

  private updateScan(dt: number, scanning: boolean): void {
    void scanning; // modes are read through isScanning()
    const s = this.state;
    for (const npc of this.npcs) {
      let st = this.scanTime.get(npc.id) ?? 0;
      if (this.isScanning('BIO_VITALS') && this.flashlight.inScanCone(npc.position, this.player.position, 9)) {
        st += dt;
        if (st >= 0.45) {
          if (!this.scanTagUntil.has(npc.id) || this.scanTagUntil.get(npc.id)! < this.t) this.audio.scanTick();
          this.scanTagUntil.set(npc.id, this.t + 2.5);
          if (s.setFlag(`scanned_${npc.id}`)) {
            s.chronicle.record('scan_crew', `Scanned ${npc.name} without asking`, { invasive: 2 }, { npc: npc.id, trust: -3 });
            const react = SCAN_REACT[npc.id];
            if (react && !npc.talking && !npc.inert) this.bark(npc.id, react, 3.2);
            s.addNote(`scan_${npc.id}`, `Biometrics: ${CREW[npc.id].short}`, `Scanner read ${CREW[npc.id].short}'s heart rate at ${this.heartRate(npc.id)} BPM.`);
          }
        }
      } else st = Math.max(0, st - dt);
      this.scanTime.set(npc.id, st);
    }

    // Generic scannables (keypad residue, …).
    for (const sc of this.scannables) {
      if (sc.done || (sc.enabled && !sc.enabled())) continue;
      const hit = this.isScanning(sc.mode ?? 'SIGNAL_LOGIC') && sc.points.some((p) => this.flashlight.inScanCone(p, this.player.position, 6));
      sc.progress = hit ? sc.progress + dt : Math.max(0, sc.progress - dt * 0.5);
      if (sc.progress >= sc.need) {
        sc.done = true;
        this.audio.scanTick();
        sc.onReveal();
      }
    }

    // Hidden conduit E-2 along the corridor wall.
    const c = this.station.level('atrium').conduit!;
    const found = s.has('saw_cut_conduit');
    const hit = this.isScanning('SIGNAL_LOGIC') && c.points.some((p) => this.flashlight.inScanCone(p, this.player.position, 9));
    if (hit) c.reveal = Math.min(1, c.reveal + dt * 1.4);
    else c.reveal = Math.max(found && !s.has('conduit_welded') ? 0.3 : 0, c.reveal - dt * 0.45);
    c.group.visible = c.reveal > 0.01;
    c.material.opacity = c.reveal * 0.9;
    c.sparkMaterial.opacity = s.has('conduit_welded') ? 0 : c.reveal * (Math.sin(this.t * 40) > 0 ? 1 : 0.3);
    if (!found && c.reveal >= 1) this.story.discoverConduit();
  }

  private updateSparks(dt: number): void {
    const sources = this.station.levels.flatMap((l) => l.sparkSources);
    sources.forEach((src, i) => {
      this.sparkTimers[i] -= dt;
      if (this.sparkTimers[i] > 0) return;
      this.sparkTimers[i] = 1.2 + (Math.random() * 3.5) / (1 + this.state.stage * 0.5);
      const n = 10 + Math.floor(Math.random() * 14);
      for (let k = 0; k < n; k++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 1 + Math.random() * 3;
        this.sparks.emit(src.x, src.y, src.z, Math.cos(a) * sp, Math.random() * 3, Math.sin(a) * sp, 0.4 + Math.random() * 0.5);
      }
      const d = src.distanceTo(this.player.position);
      if (d < 14) this.audio.zap(1 - d / 14);
    });
    this.sparks.update(dt);
  }

  /** Biometric reading. The saboteur's pulse runs a little hotter — subtle, but real. */
  heartRate(id: CrewId): number {
    const sab = (x: CrewId, a: number, b: number) => (this.state.isSaboteur(x) ? a : b);
    const base: Partial<Record<CrewId, number>> = {
      thorne: sab('thorne', 109, 96),
      toby: 121,
      sato: sab('sato', 104, 92),
      mercer: sab('mercer', 118, 108),
      sparks: sab('sparks', 112, 101),
      rostova: 72,
      bram: 0,
    };
    return (base[id] ?? 82) + Math.round(Math.sin(this.t * 1.7 + id.length) * 3);
  }

  private updateBarks(dt: number): void {
    if (this.mode !== 'play') return;
    for (const npc of this.npcs) {
      if (npc.talking || npc.inert) continue;
      const left = (this.nextBark.get(npc.id) ?? 10) - dt;
      this.nextBark.set(npc.id, left);
      if (left > 0) continue;
      this.nextBark.set(npc.id, 14 + Math.random() * 12);
      if (npc.position.distanceTo(this.player.position) > 11) continue;
      const custom = this.story.barkFor(npc.id);
      const lines = custom ? [custom] : IDLE_BARKS[npc.id];
      if (lines) this.bark(npc.id, lines[Math.floor(Math.random() * lines.length)]);
    }
  }

  private updateLabels(
    target: { id: string; position: THREE.Vector3; label: () => string; promptHeight?: number } | null,
    weld: { target: { pos: THREE.Vector3; label: string; progress: number } | null; heat: number },
  ): void {
    const hud = this.hud;
    const cam = this.rig.camera;
    const v = new THREE.Vector3();
    hud.beginLabels();
    // Contextual interaction prompt: fixed bottom-centre, only while standing next to something.
    hud.setPrompt(target && !weld.target ? `<kbd>E</kbd>${esc(target.label())}` : null);
    for (const npc of this.npcs) {
      const head = npc.model.height + 0.45;
      const bark = this.barks.get(npc.id);
      const isTarget = target?.id === `npc-${npc.id}`;
      if (bark && bark.until > this.t && !npc.talking) hud.label(`bark-${npc.id}`, v.copy(npc.position).setY(head + (isTarget ? 0.7 : 0.1)), esc(bark.text), 'bark', cam);
      else if (!isTarget && this.mode === 'play' && npc.position.distanceTo(this.player.position) < 4.5)
        hud.label(`name-${npc.id}`, v.copy(npc.position).setY(head), esc(this.state.metCrew.has(npc.id) ? CREW[npc.id].short : '???'), 'name', cam);
      if ((this.scanTagUntil.get(npc.id) ?? 0) > this.t) {
        const hr = this.heartRate(npc.id) + Math.round((Math.random() - 0.5) * this.interference.level * 50);
        const stress = hr > 115 ? 'HIGH' : hr > 100 ? 'ELEVATED' : 'MODERATE';
        const bio = this.story.evidence.bioReading(npc.id);
        hud.label(`scan-${npc.id}`, v.copy(npc.position).setY(0.2), `<b>${esc(CREW[npc.id].short.toUpperCase())}</b> · HR <span class="hi">${hr}</span> BPM<br/>STRESS ${stress} · ${bio ? `<span class="hi">${bio}</span>` : 'O₂ SAT 96%'}`, 'scan', cam);
      }
    }
    if (this.toolIndex === TOOL_TETHER && this.mode === 'play' && !this.tether.busy) {
      const pick = this.tether.pick(this.player.position.clone().setY(1.1), this.player.aimDir, (a, b) => this.station.lineOfSight(a, b));
      if (pick) hud.label('tether', v.copy(pick.pos()).setY(pick.pos().y + 0.6), `◎ ${esc(pick.label)}`, 'weldmark', cam);
    }
    if (this.security.watched > 0.04 && this.mode === 'play')
      hud.label('watched', v.copy(this.player.position).setY(2.7), `<span class="hi">◉ SEEN</span><div class="prog"><i style="width:${Math.round(this.security.watched * 100)}%"></i></div>`, 'weld', cam);
    else if (this.security.alarm > 0 && this.mode === 'play') hud.label('watched', v.copy(this.player.position).setY(2.7), '<span class="hi">⚠ ALARM</span>', 'weld', cam);
    const c = this.station.level('atrium').conduit!;
    if (c.reveal > 0.5 && !this.state.has('conduit_welded')) hud.label('conduit', v.copy(c.cutPos).setY(2.2), '⚠ CONDUIT E-2 · <span class="hi">SEVERED</span>', 'scan', cam);
    this.story.prologue.labels((id, pos, html, cls) => hud.label(id, v.copy(pos), html, cls, cam));
    if (this.mode === 'play') this.research.labels((id, pos, html, cls) => hud.label(id, v.copy(pos), html, cls, cam));
    if (this.mode === 'play' && this.state.debug) this.story.evidence.debugLabels((id, pos, html, cls) => hud.label(id, v.copy(pos), html, cls, cam));
    if (this.mode === 'play' && this.state.debug) hud.label('warden-dbg', v.copy(this.player.position).setY(3.4), `<span>WARDEN ${esc(this.story.warden.debugReadout())} · ${esc(this.story.finale.debugReadout())}<br>${esc(this.fauna.debugReadout())} · harpoon ${this.harpoon.state}/${this.harpoon.last} aim ${this.player.aimDir.x.toFixed(2)},${this.player.aimDir.z.toFixed(2)} @${this.currentChunk ? this.station.localCell(this.currentChunk, this.player.position).join(',') : '?'}<br>${esc(this.story.standoff.debug())}</span>`, 'research', cam);

    // Welder: gauge on the active target, small markers on nearby weld points.
    if (this.toolIndex === TOOL_WELDER && this.mode === 'play') {
      if (weld.target) {
        const heatPct = Math.min(100, weld.heat * 100);
        hud.label(
          'weld',
          v.copy(weld.target.pos).setY(weld.target.pos.y + 1.1),
          `<span>${esc(weld.target.label)}</span><div class="heat ${weld.heat > SWEET_MAX ? 'hot' : ''}"><i class="zone" style="left:${SWEET_MIN * 100}%;width:${(SWEET_MAX - SWEET_MIN) * 100}%"></i><b class="needle" style="left:${heatPct}%"></b></div><div class="prog"><i style="width:${weld.target.progress * 100}%"></i></div>`,
          'weld',
          cam,
        );
      }
      for (const p of this.welder.points) {
        if (p.done || p === weld.target || (p.enabled && !p.enabled()) || p.pos.distanceTo(this.player.position) > 9) continue;
        hud.label(`wm-${p.id}`, v.copy(p.pos).setY(p.pos.y + 0.4), '✕ WELD', 'weldmark', cam);
      }
    }
    if (this.isScanning('THERMAL_ENV') && this.mode === 'play') this.thermalLabels(v, cam);
    hud.endLabels();
  }

  private updateFps(dt: number): void {
    const f = this.fpsAccum;
    f.frames++;
    f.time += dt;
    if (f.time >= 0.5) {
      f.value = f.frames / f.time;
      f.frames = 0;
      f.time = 0;
    }
    this.hud.setFps(this.settings.showFps && this.mode !== 'title', f.value);
  }
}
