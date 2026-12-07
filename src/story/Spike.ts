import * as THREE from 'three';
import type { Game } from '../core/Game';
import { PINGER_MAX, SPIKE_PARTS, type SpikePartId } from '../crisis/spike';
import { CRISES } from '../crisis/warden';
import type { CrisisDef } from '../crisis/types';
import { hdr, toon } from '../graphics/materials';
import { PAL } from '../graphics/PixelTextureGenerator';
import type { TermLine, TermMenu } from '../ui/Terminal';
import type { Level } from '../world/Level';
import { MEDPACK_MAX } from './Standoff';

/** Seconds a thrown pinger keeps calling. */
const PINGER_LIFE = 9;
/** How far Vance can lob one (world units). */
const PINGER_REACH = 7;

interface LivePinger {
  group: THREE.Group;
  light: THREE.MeshBasicMaterial;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  nextPing: number;
}

/**
 * The fabricator bench and the Hardware Decryption Spike (docs/M5-WARDEN-09.md
 * §3.7, step 9), plus the pinger (DESIGN.md §6.4).
 *
 * - The bench replaces the welder rack in closet M-1 once the welder is taken.
 * - The spike's design becomes known from Sparks, or from the WARDEN core
 *   schematic in the Databank (`spike_known`).
 * - Each component is salvaged raw at its own source (`part_raw:<id>`, set by
 *   the source's terminal or dialogue) and fabricated here (`part_fab:<id>`).
 *   The second one fabricated sets `spike_parts_2`, WARDEN's beat 3.
 * - Assembly burns the locked diagnosis (`diagnosis:<variant>`, set in the
 *   evidence journal) into the cipher: `spike_assembled`, `spike_cipher:<v>`.
 * - Pingers: up to two carried (`pinger_a`, `pinger_b`); G throws one, which
 *   pings for a few seconds and draws drones to it.
 */
export class Spike {
  private atrium: Level;
  private bench: THREE.Group | null = null;
  private screen: THREE.MeshBasicMaterial | null = null;
  private live: LivePinger[] = [];

  constructor(private g: Game) {
    this.atrium = g.station.level('atrium');
    this.buildBench();
    this.register();
    g.state.bus.on('flag', (f) => this.onFlag(f));
  }

  private get s() {
    return this.g.state;
  }

  // ---------------------------------------------------------------------------
  // State (all run flags, so it saves)
  // ---------------------------------------------------------------------------

  get known(): boolean {
    return this.s.has('spike_known');
  }

  partState(id: SpikePartId): 'missing' | 'raw' | 'fab' {
    return this.s.has(`part_fab:${id}`) ? 'fab' : this.s.has(`part_raw:${id}`) ? 'raw' : 'missing';
  }

  get fabricated(): number {
    return SPIKE_PARTS.filter((p) => this.s.has(`part_fab:${p.id}`)).length;
  }

  /** The variant the player has locked in the evidence journal (null: none). */
  get diagnosis(): string | null {
    for (const f of this.s.flags) if (f.startsWith('diagnosis:')) return f.slice('diagnosis:'.length);
    return null;
  }

  /** The cipher burned into the assembled spike (null: not assembled). */
  get cipher(): string | null {
    for (const f of this.s.flags) if (f.startsWith('spike_cipher:')) return f.slice('spike_cipher:'.length);
    return null;
  }

  get pingers(): number {
    return (this.s.has('pinger_a') ? 1 : 0) + (this.s.has('pinger_b') ? 1 : 0);
  }

  private variantName(id: string): string {
    const def = CRISES[this.s.crisis.crisis] as CrisisDef;
    return def.variants.find((v) => v.id === id)?.name ?? id;
  }

  private onFlag(f: string): void {
    const g = this.g;
    const s = this.s;
    if (f === 'spike_known') {
      g.audio.discovery();
      s.addNote('spike_plan', 'Countermeasure: decryption spike', `A hardware decryption spike on WARDEN-09's core can kill whatever protocol it is running, if its cipher matches. Parts: ${SPIKE_PARTS.map((p) => `${p.name.toLowerCase()} (${p.source})`).join('; ')}. Fabricate them at the bench in closet M-1, lock a diagnosis in the evidence journal, then assemble.`);
      s.toast('New plan: a decryption spike. Salvage three parts and build them at the M-1 bench. (Tab · Evidence lists them.)', 'info');
      g.hud.dossierPing('Decryption spike');
    }
    if (f.startsWith('part_raw:')) {
      const part = SPIKE_PARTS.find((p) => p.id === f.slice('part_raw:'.length));
      if (!part) return;
      g.audio.itemGet();
      g.hud.itemGet('scanner', part.name.toUpperCase(), 'Salvaged for the spike. Fabricate it at the bench in closet M-1.');
      s.chronicle.record('spike', `Salvaged the ${part.name.toLowerCase()}`, { diligence: 1 });
      g.save();
    }
    if (f.startsWith('part_fab:')) {
      const n = this.fabricated;
      if (n >= 2) s.setFlag('spike_parts_2');
      if (n >= 3) s.setFlag('spike_parts_3');
    }
  }

  // ---------------------------------------------------------------------------
  // The bench
  // ---------------------------------------------------------------------------

  /** A small fabricator rig on the welder bench: printer housing, gantry arm, status screen. */
  private buildBench(): void {
    const rack = this.atrium.welderRack;
    if (!rack) return;
    const grp = new THREE.Group();
    grp.position.copy(rack.pos);
    const body = toon({ color: 0x3a4443 });
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 0.6), body);
    housing.position.set(0.2, 0.95, 0.3);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.5, 0.08), toon({ color: 0x8e9c98 }));
    arm.position.set(-0.45, 1.05, 0.3);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.08, 0.12), toon({ color: 0x8e9c98 }));
    head.position.set(-0.32, 1.3, 0.3);
    this.screen = hdr(PAL.amber2, 1.4);
    const screen = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.02), this.screen);
    screen.position.set(0.2, 1.05, 0.61);
    for (const m of [housing, arm, head]) m.castShadow = true;
    grp.add(housing, arm, head, screen);
    grp.visible = false;
    this.atrium.group.add(grp);
    this.bench = grp;
  }

  private register(): void {
    const g = this.g;
    const rack = this.atrium.welderRack;
    if (!rack) return;
    g.interactions.add({
      id: 'fabricator',
      position: rack.pos,
      range: 2.4,
      promptHeight: 2.2,
      label: () => 'Use fabricator bench',
      enabled: () => this.s.has('has_welder'),
      onInteract: () => this.openBench(),
    });
  }

  private openBench(): void {
    const g = this.g;
    const s = this.s;
    let changed = false;
    const items: TermMenu['items'] = [
      {
        label: 'SPIKE SCHEMATIC',
        run: (): TermLine[] => {
          if (!this.known)
            return [
              { text: 'NO COUNTERMEASURE SCHEMATIC ON FILE', cls: 'warn' },
              { text: '' },
              { text: '> Someone on this station knows WARDEN-09\'s hardware. So does its own core schematic.', cls: 'dimln' },
            ];
          const tag = { missing: 'MISSING', raw: 'SALVAGED — FABRICATE', fab: 'FABRICATED' } as const;
          const lock = this.diagnosis;
          return [
            { text: 'HARDWARE DECRYPTION SPIKE — 3 COMPONENTS' },
            { text: '─'.repeat(64), cls: 'dimln' },
            ...SPIKE_PARTS.flatMap((p): TermLine[] => [
              { text: `${p.name.toUpperCase().padEnd(18)}${tag[this.partState(p.id)]}`, cls: this.partState(p.id) === 'fab' ? undefined : 'warn' },
              { text: `  ${p.source}`, cls: 'dimln' },
            ]),
            { text: '' },
            { text: `DIAGNOSIS LOCK ..... ${lock ? this.variantName(lock).toUpperCase() : 'NONE (evidence journal)'}`, cls: lock ? undefined : 'warn' },
            s.has('warden_down')
              ? { text: 'SPIKE .............. SPENT · WARDEN-09 IS DOWN' }
              : s.has('warden_flee')
                ? { text: 'SPIKE .............. BURNT OUT · NO TRIES LEFT', cls: 'bad' }
                : this.cipher
                  ? { text: `SPIKE .............. ASSEMBLED · CIPHER ${this.variantName(this.cipher).toUpperCase()}` }
                  : { text: `SPIKE .............. NOT ASSEMBLED${s.has('spike_failed_1') ? ' · ONE RETRY LEFT' : ''}`, cls: 'dimln' },
          ];
        },
      },
    ];
    for (const p of SPIKE_PARTS) {
      if (this.partState(p.id) !== 'raw') continue;
      items.push({
        label: `FABRICATE ${p.name.toUpperCase()}`,
        run: (): TermLine[] => {
          if (this.partState(p.id) === 'fab') return [{ text: 'ALREADY FABRICATED.', cls: 'dimln' }];
          s.setFlag(`part_fab:${p.id}`);
          s.chronicle.record('spike', `Fabricated the ${p.name.toLowerCase()}`, { diligence: 1 });
          changed = true;
          g.audio.uiConfirm();
          return [{ text: `> MILLING ............ OK` }, { text: `> ${p.name.toUpperCase()} FABRICATED (${this.fabricated}/3)` }];
        },
      });
    }
    if (this.known && !this.cipher && !s.has('warden_flee') && !s.has('warden_down') && SPIKE_PARTS.every((p) => this.partState(p.id) !== 'missing'))
      items.push({
        label: 'ASSEMBLE SPIKE',
        run: (): TermLine[] => {
          if (this.cipher) return [{ text: 'SPIKE ALREADY ASSEMBLED.', cls: 'dimln' }];
          if (this.fabricated < 3) return [{ text: 'FABRICATE ALL THREE COMPONENTS FIRST.', cls: 'warn' }];
          const lock = this.diagnosis;
          if (!lock)
            return [
              { text: 'NO DIAGNOSIS LOCKED.', cls: 'warn' },
              { text: '> The cipher has to target one protocol. Lock your diagnosis in the evidence journal (Tab · 2).', cls: 'dimln' },
            ];
          s.setFlag('spike_assembled');
          s.setFlag(`spike_cipher:${lock}`);
          s.chronicle.record('spike', `Assembled the spike for ${lock}`, { diligence: 2 });
          changed = true;
          g.audio.itemGet();
          return [
            { text: '> SEATING CIPHER SEED ........ OK' },
            { text: '> BRIDGING SIGNAL COUPLER .... OK' },
            { text: '> CHARGING CELL .............. OK' },
            { text: '' },
            { text: `CIPHER BURNED: ${this.variantName(lock).toUpperCase()}` },
            { text: '> The bench cannot tell you whether it is the right one.', cls: 'dimln' },
          ];
        },
      });
    items.push({
      label: `FABRICATE PINGER (${this.pingers}/${PINGER_MAX})`,
      run: (): TermLine[] => {
        if (this.pingers >= PINGER_MAX) return [{ text: `CARRYING ${PINGER_MAX}/${PINGER_MAX}. THROW ONE FIRST [G].`, cls: 'dimln' }];
        s.setFlag(s.has('pinger_a') ? 'pinger_b' : 'pinger_a');
        s.setFlag('pinger_known');
        changed = true;
        g.audio.uiConfirm();
        return [
          { text: `> PINGER FABRICATED (${this.pingers}/${PINGER_MAX})` },
          { text: '> Acoustic decoy. Throw with [G]: anything that hunts by sound goes to look.', cls: 'dimln' },
        ];
      },
    });
    // Med-packs (docs/M6-BASELINE-THREATS.md §3.3): Rostova's field kit, once she is free.
    if (s.has('rostova_released')) {
      const packs = () => (s.has('medpack_a') ? 1 : 0) + (s.has('medpack_b') ? 1 : 0);
      items.push({
        label: `FABRICATE MED-PACK (${packs()}/${MEDPACK_MAX})`,
        run: (): TermLine[] => {
          if (packs() >= MEDPACK_MAX) return [{ text: `CARRYING ${MEDPACK_MAX}/${MEDPACK_MAX}.`, cls: 'dimln' }];
          s.setFlag(s.has('medpack_a') ? 'medpack_b' : 'medpack_a');
          if (s.setFlag('medpack_known')) s.chronicle.record('medpack', "Fabricated a med-pack from Rostova's pattern", { diligence: 1 });
          changed = true;
          g.audio.uiConfirm();
          return [
            { text: `> MED-PACK FABRICATED (${packs()}/${MEDPACK_MAX})` },
            { text: "> Rostova's field pattern: sealant foam, stims, a suit patch. [H] restores your suit; use one on an injured crew member to treat them.", cls: 'dimln' },
          ];
        },
      });
    }
    g.openModal('terminal');
    g.terminal.open({ title: 'M-1 FABRICATOR — SALVAGE BENCH', items }, () => {
      g.closeModal();
      if (changed) g.save();
    });
  }

  // ---------------------------------------------------------------------------
  // Sources (called from the terminals and dialogue that hold each part)
  // ---------------------------------------------------------------------------

  /** Terminal menu item that salvages a part, offered only once the spike is known. */
  sourceItem(id: SpikePartId, label: string, lines: string[], after?: () => void): TermMenu['items'] {
    if (!this.known || this.partState(id) !== 'missing') return [];
    return [
      {
        label,
        run: (): TermLine[] => {
          if (this.partState(id) !== 'missing') return [{ text: 'ALREADY SALVAGED.', cls: 'dimln' }];
          this.s.setFlag(`part_raw:${id}`);
          after?.();
          return lines.map((text) => ({ text }));
        },
      },
    ];
  }

  // ---------------------------------------------------------------------------
  // Per frame: bench state, pinger throws
  // ---------------------------------------------------------------------------

  applyWorld(): void {
    if (this.bench) this.bench.visible = this.s.has('has_welder');
  }

  update(dt: number): void {
    const g = this.g;
    const s = this.s;
    if (this.bench) {
      this.bench.visible = s.has('has_welder');
      if (this.screen) this.screen.color.set(this.cipher ? PAL.green : PAL.amber2).multiplyScalar(Math.floor(g.t * 2) % 2 ? 1.6 : 1.1);
    }
    // The WARDEN core schematic in the Databank teaches the spike too (and it persists across runs).
    if (!this.known && s.has('prologue_done') && g.databank.has('warden_core')) s.setFlag('spike_known');
    g.hud.setPingers(this.pingers, s.has('pinger_known'));
    if (g.mode === 'play' && g.input.wasPressed('KeyG')) this.throwPinger();
    this.animatePingers(dt);
  }

  private throwPinger(): void {
    const g = this.g;
    const s = this.s;
    if (!this.pingers) {
      if (s.has('pinger_known')) {
        g.audio.deny();
        s.toast('No pingers. Fabricate more at the M-1 bench.', 'warn');
      }
      return;
    }
    s.clearFlag(s.has('pinger_b') ? 'pinger_b' : 'pinger_a');
    const p = g.player.position;
    const from = p.clone().setY(1.2);
    // Lob it along the aim, stopping short of the first wall.
    let reach = PINGER_REACH;
    const to = new THREE.Vector3();
    while (reach > 0.8) {
      to.copy(p).addScaledVector(g.player.aimDir, reach).setY(0);
      if (g.station.lineOfSight(p, to)) break;
      reach -= 0.5;
    }
    this.dropPinger(to, from);
    g.audio.dash();
    s.chronicle.record('pinger', 'Threw a pinger', {}, { once: 'pinger_first' });
    g.story.warden.remark('pinger');
  }

  /** A live pinger flying from `from` (default: straight down) to `to` (also the debug ?pingat= entry). */
  dropPinger(to: THREE.Vector3, from = to.clone().setY(1.2)): void {
    const grp = new THREE.Group();
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.28, 6), toon({ color: 0x3a4443 }));
    const light = hdr(PAL.amber2, 2.4);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.08, 0.12), light);
    cap.position.y = 0.18;
    grp.add(shell, cap);
    grp.position.copy(from);
    this.g.scene.add(grp);
    this.live.push({ group: grp, light, from: from.clone(), to: to.clone().setY(0), t: 0, nextPing: 0.5 });
  }

  private animatePingers(dt: number): void {
    const g = this.g;
    for (const k of [...this.live]) {
      k.t += dt;
      const fly = Math.min(1, k.t / 0.5);
      k.group.position.lerpVectors(k.from, k.to, fly);
      k.group.position.y = THREE.MathUtils.lerp(k.from.y, 0.15, fly) + Math.sin(fly * Math.PI) * 1.2;
      if (fly < 1) continue;
      k.nextPing -= dt;
      const on = Math.floor(k.t * 4) % 2 === 0;
      k.light.color.set(PAL.amber2).multiplyScalar(on ? 2.6 : 0.4);
      if (k.nextPing <= 0) {
        k.nextPing = 1.2;
        const d = k.to.distanceTo(g.player.position);
        if (d < 22) g.audio.sonarPing();
        // Anything that hunts by sound goes to look (drones now; fauna and the stalker later).
        g.senses.lure(k.to, Math.max(2, PINGER_LIFE - k.t + 1));
      }
      if (k.t > PINGER_LIFE) {
        g.scene.remove(k.group);
        this.live.splice(this.live.indexOf(k), 1);
      }
    }
  }
}
