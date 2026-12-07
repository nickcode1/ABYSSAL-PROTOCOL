import * as THREE from 'three';
import { TOOL_SCANNER, type Game } from '../core/Game';
import { ENTRY, type DatabankEntry } from '../data/databank';
import { CELL, type ChunkId } from '../data/maps';
import { prologueRefs } from '../world/build/prologue';
import type { Level } from '../world/Level';
import { WARDEN_SAYS } from '../data/wardenLines';
import { esc } from '../ui/dom';

/** How far a research target can be from the diver and still be scanned. */
const RANGE = 8;
/** How close (world units) the cursor must be to a target to pick it. */
const PICK = 2.2;

interface Target {
  /** Unique per placement, e.g. `steam_vent:east:2`. */
  id: string;
  entry: DatabankEntry;
  pos: THREE.Vector3;
  /** Height of the tag above `pos`. */
  tagY: number;
}

/**
 * The research scanner (docs/M5-WARDEN-09.md §3.9): aim at something
 * interesting, hold LMB, and a progress ring fills; the first completed scan
 * writes a Databank entry. Works in every scanner mode, alongside the mode's
 * own sweep. Many targets sit in or beside hazards, so finishing a scan means
 * standing still where it hurts; WARDEN hardware notices being probed.
 */
export class Research {
  private targets: Target[] = [];
  /** Targets on living things that move (fauna schools), keyed by school. */
  private liveTargets = new Map<string, Target>();
  private progress = new Map<string, number>();
  /** The target under the cursor (null: none in reach). */
  hover: Target | null = null;
  private scanningTarget: Target | null = null;

  constructor(private g: Game) {
    this.place();
  }

  private get s() {
    return this.g.state;
  }

  // ---------------------------------------------------------------------------
  // Placement: every target hangs off something the level builders already made
  // ---------------------------------------------------------------------------

  private add(entryId: string, chunk: ChunkId, list: THREE.Vector3[], tagY = 1.6, max = 99): void {
    const entry = ENTRY[entryId];
    if (!entry) return;
    list.slice(0, max).forEach((p, i) => this.targets.push({ id: `${entryId}:${chunk}:${i}`, entry, pos: p.clone().setY(0), tagY }));
  }

  /** World centres of every cell holding `ch` in a level. */
  private cells(l: Level, ch: string): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    for (let r = 0; r < l.rows; r++) for (let c = 0; c < l.cols; c++) if (l.cell(c, r) === ch) out.push(l.cellCenter(c, r));
    return out;
  }

  private place(): void {
    const st = this.g.station;
    const L = (id: ChunkId) => st.level(id);
    const con = (id: ChunkId, ch: string) => {
      const c = L(id).consoles.get(ch);
      return c ? [c.pos] : [];
    };
    // Station systems
    this.add('status_console', 'atrium', con('atrium', 'C'));
    this.add('holo_table', 'atrium', [L('atrium').tablePos], 2.2);
    const core = L('east').corePos;
    if (core) this.add('geo_core', 'east', [core], 3.4);
    this.add('turbine', 'east', this.cells(L('east'), 'U'), 1.2, 2);
    for (const l of st.levels) this.add('o2_station', l.id, l.o2Stations, 1.9);
    const sub = L('south').sub;
    if (sub) this.add('escape_sub', 'south', [sub.pos], 2.6);
    this.add('security_cam', 'north', L('north').cameras.map((c) => c.pos), 2.4);
    for (const l of st.levels) {
      const inward = (v: { center: THREE.Vector3; out: THREE.Vector3 }) => v.center.clone().addScaledVector(v.out, -CELL * 0.9);
      this.add(l.id === 'prologue' ? 'trench' : 'observation_glass', l.id, l.viewports.map(inward), 2.0);
    }
    // Docking Bay 04
    const pro = prologueRefs(L('prologue'));
    if (pro.scorch) this.add('skiff_lock', 'prologue', [pro.scorch], 2.2);
    if (pro.gauge) this.add('depth_gauge', 'prologue', [pro.gauge], 2.0);
    if (pro.breaker) this.add('breaker_d4', 'prologue', [pro.breaker.pos], 2.0);
    // Hazards (you stand in them to finish the scan)
    this.add('steam_vent', 'east', L('east').vents.filter((v) => v.kind !== 'smoker').map((v) => v.pos), 1.4);
    this.add('arc_pylon', 'east', L('east').pylons.map((p) => p.pos), 2.6);
    this.add('magma', 'east', this.cells(L('east'), '~').filter((_, i) => i % 23 === 0), 0.8, 4);
    this.add('black_smoker', 'trench', L('trench').vents.filter((v) => v.kind === 'smoker').map((v) => v.pos), 2.0);
    this.add('spore_pod', 'west', L('west').pods.map((p) => p.pos), 1.4);
    // Trench life
    this.add('vines', 'west', L('west').vines.map((v) => v.pos), 2.2, 4);
    this.add('glow_moss', 'west', this.cells(L('west'), 'f'), 0.8);
    this.add('planter', 'atrium', this.cells(L('atrium'), 'p'), 1.6);
    this.add('specimen_tank', 'west', this.cells(L('west'), 't'), 2.2);
    this.add('coral', 'trench', this.cells(L('trench'), 'y'), 1.2);
    // Records
    this.add('vance_contract', 'prologue', con('prologue', 'C'), 2.2);
    this.add('warden_memo', 'north', con('north', 'C'), 2.2);
    this.add('bathys_log', 'west', con('west', 'Q'), 2.2);
    // WARDEN core schematic: three relay panels in three wings
    this.add('warden_core', 'east', con('east', 'R'), 2.2);
    this.add('warden_core', 'south', con('south', 'C'), 2.2);
    this.add('warden_core', 'north', con('north', 'Q'), 2.2);
  }

  // ---------------------------------------------------------------------------
  // Per frame
  // ---------------------------------------------------------------------------

  /** Fragments of `entry` found this run (run flags, so they save with the checkpoint). */
  fragments(entry: DatabankEntry): number {
    let n = 0;
    for (const f of this.s.flags) if (f.startsWith(`frag:${entry.id}:`)) n++;
    return n;
  }

  /** Live fauna to scan: a risky target, since standing still beside a school is how you get bitten. */
  private living(): Target[] {
    const out: Target[] = [];
    for (const sc of this.g.fauna.schools) {
      if (!this.g.fauna.alive(sc)) continue;
      let t = this.liveTargets.get(sc.id);
      if (!t || t.pos !== sc.scanPos) {
        t = { id: `vitrel:${sc.id}`, entry: ENTRY.vitrel, pos: sc.scanPos, tagY: 1.6 };
        this.liveTargets.set(sc.id, t);
      }
      out.push(t);
    }
    return out;
  }

  private doneThisRun(t: Target): boolean {
    return (t.entry.samples ?? 1) > 1 ? this.s.has(`frag:${t.entry.id}:${t.id}`) : this.g.databank.has(t.entry.id);
  }

  update(dt: number, aim: THREE.Vector3 | null): void {
    const g = this.g;
    const p = g.player.position;
    const drawn = g.toolIndex === TOOL_SCANNER && g.tools[TOOL_SCANNER].owned && g.mode === 'play';
    this.hover = null;
    if (drawn) {
      let best: Target | null = null;
      let bestD = Infinity;
      for (const t of [...this.targets, ...this.living()]) {
        if (t.pos.distanceTo(p) > RANGE) continue;
        // Cursor pick when there is one; otherwise (no mouse yet) the nearest thing in the beam.
        const d = aim ? Math.hypot(t.pos.x - aim.x, t.pos.z - aim.z) : g.flashlight.inScanCone(t.pos, p, RANGE) ? t.pos.distanceTo(p) : Infinity;
        if (d > (aim ? PICK : RANGE) || d >= bestD) continue;
        if (!g.station.lineOfSight(p, t.pos)) continue;
        best = t;
        bestD = d;
      }
      this.hover = best;
      if (best && !this.s.has('hint_research')) {
        this.s.setFlag('hint_research');
        g.forceHint('<kbd>Hold LMB</kbd> on a <b>◇</b> to catalogue it in the Databank', 6);
      }
    }

    // Scanning: only the hovered target fills; others drain slowly (so a flinch doesn't lose it all).
    const live = g.scanningNow && this.hover && !this.doneThisRun(this.hover) ? this.hover : null;
    for (const [id, v] of this.progress) if (id !== live?.id) this.progress.set(id, Math.max(0, v - dt * 0.35));
    this.scanningTarget = live;
    if (!live) return;
    const need = live.entry.scanTime ?? 1.6;
    const v = (this.progress.get(live.id) ?? 0) + dt;
    const step = Math.floor((v / need) * 4);
    if (step !== Math.floor(((this.progress.get(live.id) ?? 0) / need) * 4)) g.audio.blip(500 + step * 120);
    this.progress.set(live.id, v);
    if (v >= need) this.complete(live);
  }

  private complete(t: Target): void {
    const g = this.g;
    const s = this.s;
    const e = t.entry;
    this.progress.delete(t.id);
    g.audio.scanTick();
    s.chronicle.record('research', `Scanned: ${e.title}`, { curiosity: 1 }, { once: `research_${t.id}` });

    if (e.warden) this.wardenNotices(t);
    if (e.id === 'specimen_tank') {
      g.rig.shake(0.2);
      g.audio.impact(0.25);
      g.after(0.6, () => s.toast('Something in the tank turned to face the light.', 'warn'));
    }

    const samples = e.samples ?? 1;
    if (samples > 1) {
      s.setFlag(`frag:${e.id}:${t.id}`);
      const n = this.fragments(e);
      if (n < samples) {
        g.audio.uiConfirm();
        s.toast(`DATABANK · fragment ${n}/${samples}: ${e.title}`, 'info');
        return;
      }
    }
    if (!g.databank.add(e.id)) return;
    g.audio.itemGet();
    g.hud.itemGet('scanner', `DATABANK · ${e.title.toUpperCase()}`, e.note ?? e.text.split(/(?<=[.!?])\s/)[0]);
    g.hud.dossierPing(e.title);
  }

  /** Probing WARDEN hardware is noticed (escalation beats in step 8 build on this). */
  private wardenNotices(t: Target): void {
    const s = this.s;
    s.setFlag(`warden_probe:${t.id}`);
    if (s.setFlag('warden_noticed')) {
      this.g.story.warden.say(WARDEN_SAYS.hardwareProbed, 1.0);
    }
  }

  // ---------------------------------------------------------------------------
  // Labels
  // ---------------------------------------------------------------------------

  labels(add: (id: string, pos: THREE.Vector3, html: string, cls: string) => void): void {
    const t = this.hover;
    if (!t) return;
    const e = t.entry;
    const samples = e.samples ?? 1;
    const known = this.g.databank.has(e.id);
    const done = this.doneThisRun(t);
    const name = esc(this.g.interference.garble(known || done ? e.title : samples > 1 ? `FRAGMENT ${this.fragments(e)}/${samples}` : 'UNKNOWN'));
    const pct = Math.min(100, ((this.progress.get(t.id) ?? 0) / (e.scanTime ?? 1.6)) * 100);
    const bar = this.scanningTarget === t || pct > 0 ? `<div class="prog"><i style="width:${pct.toFixed(0)}%"></i></div>` : '';
    const mark = done ? '✓' : '◇';
    add('research', t.pos.clone().setY(t.tagY), `<span><span class="mk">${mark}</span> ${name}${e.warden && !done ? ' <span class="hi">·NET</span>' : ''}</span>${bar}`, `research${done ? ' done' : ''}`);
  }
}
