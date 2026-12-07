import * as THREE from 'three';
import type { Game } from '../core/Game';
import { hdr, toon } from '../graphics/materials';
import { EVIDENCE } from '../crisis/evidence';
import { CLEAN, PLANTED_TELL, SOURCE_MODE, SOURCES, seedSources, type EvidenceSource, type SourceStatus } from '../crisis/sources';

/** Seconds of steady scanning to take a first reading, then to inspect it closely. */
const READ = 1.3;
const DEEP = 2.6;

/**
 * Evidence sources in the station (docs/M5-WARDEN-09.md §3.3, §3.6).
 *
 * Every source in `crisis/sources.ts` becomes a scannable in its mode. A first
 * reading is positive (live or planted) or a clean negative. Holding the scan
 * on a positive source inspects it closely: a live source holds up, a planted
 * one shows its tell. Everything is recorded as run flags, so it saves:
 *   `evf:<id>` positive found · `evc:<id>` clean reading
 *   `evd:<id>` inspected, holds up · `evp:<id>` inspected, looks planted
 */
export class Evidence {
  private cache: { key: string; status: Record<string, SourceStatus> } | null = null;
  private relayLamps: THREE.Mesh[] = [];
  /** BIO scan time on each crew source this sweep. */
  private crewScan = new Map<string, number>();

  constructor(private g: Game) {
    for (const src of SOURCES) if (!src.crew) this.registerPlace(src);
    for (const src of SOURCES) if (src.relay) this.buildRelay(src);
    // Thermal bloom sources show their heat in THERMAL mode whether or not they're the live ones.
    for (const src of SOURCES)
      if (src.evidence === 'E5' && src.at) {
        const pos = this.posOf(src).setY(1);
        g.thermal.push({ pos, temp: () => (this.statusOf(src.id) === 'silent' ? 13.5 : src.id.endsWith('cab') ? 36.2 : 40.8) });
      }
  }

  private get s() {
    return this.g.state;
  }

  /** This run's status for every source (recomputed if the run changes, e.g. after loading a save). */
  status(): Record<string, SourceStatus> {
    const s = this.s;
    const key = `${s.run.seed}:${JSON.stringify(s.crisis)}`;
    if (this.cache?.key !== key) this.cache = { key, status: seedSources(s.run.seed, s.crisis) };
    return this.cache.status;
  }

  statusOf(id: string): SourceStatus {
    return this.status()[id] ?? 'silent';
  }

  private posOf(src: EvidenceSource): THREE.Vector3 {
    if (src.drone) return this.g.drones.byId(src.drone)?.pos.clone() ?? new THREE.Vector3();
    const [c, r] = src.at!;
    return this.g.station.level(src.chunk).cellCenter(c, r);
  }

  private registerPlace(src: EvidenceSource): void {
    const g = this.g;
    const s = this.s;
    // A drone source is scanned wherever the drone is: point at its live position.
    const p = (src.drone && g.drones.byId(src.drone)?.pos) || this.posOf(src).setY(1);
    g.addScannable({
      id: `ev:${src.id}`,
      points: [p],
      need: READ,
      mode: SOURCE_MODE[src.evidence],
      enabled: () => !s.has(`evf:${src.id}`) && !s.has(`evc:${src.id}`),
      onReveal: () => this.read(src),
    });
    g.addScannable({
      id: `evd:${src.id}`,
      points: [p],
      need: DEEP,
      mode: SOURCE_MODE[src.evidence],
      enabled: () => s.has(`evf:${src.id}`) && !s.has(`evd:${src.id}`) && !s.has(`evp:${src.id}`),
      onReveal: () => this.inspect(src),
    });
  }

  /** A squat hull relay on the seabed: junction box on a post, conduit into the silt, one blinking lamp. */
  private buildRelay(src: EvidenceSource): void {
    const p = this.posOf(src);
    const g = new THREE.Group();
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.7, 0.18), toon({ color: 0x3a4443 }));
    post.position.y = 0.35;
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.5, 0.42), toon({ color: 0x566360 }));
    box.position.y = 0.92;
    box.castShadow = true;
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.06, 0.48), toon({ color: 0x2a3332 }));
    lid.position.y = 1.2;
    const conduit = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.1, 0.1), toon({ color: 0x283333 }));
    conduit.position.set(0.8, 0.05, 0);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.04), hdr(0xe0453a, 2.2));
    lamp.position.set(0.2, 1.02, 0.23);
    g.add(post, box, lid, conduit, lamp);
    g.position.set(p.x, 0, p.z);
    this.g.scene.add(g);
    this.relayLamps.push(lamp);
  }

  // ---------------------------------------------------------------------------
  // Readings
  // ---------------------------------------------------------------------------

  private read(src: EvidenceSource): void {
    const g = this.g;
    const s = this.s;
    const ev = EVIDENCE[src.evidence];
    const st = this.statusOf(src.id);
    if (st === 'silent') {
      s.setFlag(`evc:${src.id}`);
      s.chronicle.record('evidence', `Clean reading: ${src.name}`, { diligence: 1 }, { once: `evc_${src.id}` });
      s.addNote(`ev_${src.id}`, `${src.name}: clean (${ev.name})`, CLEAN[src.evidence]);
      s.toast(`Scanner · ${src.name}: no ${ev.name.toLowerCase()}.`, 'info');
      return;
    }
    s.setFlag(`evf:${src.id}`);
    s.chronicle.record('evidence', `Positive reading: ${ev.name} at ${src.name}`, { curiosity: 2 }, { once: `evf_${src.id}` });
    s.addNote(`ev_${src.id}`, `${ev.name}: ${src.name}`, src.live);
    g.audio.itemGet();
    g.hud.dossierPing(ev.name);
    s.toast(`EVIDENCE · ${ev.name.toUpperCase()} — ${src.name}. Keep the scanner on it to inspect it closely.`, 'alert');
  }

  private inspect(src: EvidenceSource): void {
    const s = this.s;
    const ev = EVIDENCE[src.evidence];
    if (this.statusOf(src.id) === 'planted') {
      s.setFlag(`evp:${src.id}`);
      s.chronicle.record('evidence', `Exposed a planted reading at ${src.name}`, { diligence: 2, suspicion: 1 });
      s.addNote(`ev_${src.id}_close`, `${ev.name}: ${src.name} (suspect planted)`, `${src.live} — On close inspection: ${PLANTED_TELL[src.evidence]}`);
      this.g.audio.deny();
      s.toast(`Close inspection · ${src.name}: something about this reading is staged.`, 'warn');
    } else {
      s.setFlag(`evd:${src.id}`);
      s.chronicle.record('evidence', `Confirmed ${ev.name} at ${src.name}`, { diligence: 1 });
      s.addNote(`ev_${src.id}_close`, `${ev.name}: ${src.name} (inspected)`, `${src.live} — Close inspection: the reading holds up. Nothing about it looks staged.`);
      this.g.audio.uiConfirm();
      s.toast(`Close inspection · ${src.name}: the reading holds up.`, 'success');
    }
  }

  // ---------------------------------------------------------------------------
  // Per frame: crew vitals (E1) are read with the BIO sweep on a person
  // ---------------------------------------------------------------------------

  update(rawDt: number): void {
    const dt = rawDt * this.g.interference.scanFactor;
    const g = this.g;
    const s = this.s;
    const p = g.player.position;
    // Fauna tells: a school circles its source while the source reads positive (live or planted), and drifts free when it's silent.
    for (const src of SOURCES) if (src.school) g.fauna.setOrbit(src.school, this.statusOf(src.id) === 'silent' ? null : this.posOf(src));
    const blink = Math.floor(performance.now() / 600) % 3 === 0;
    for (const l of this.relayLamps) l.visible = blink;
    for (const src of SOURCES) {
      if (!src.crew) continue;
      const npc = g.npc(src.crew);
      let t = this.crewScan.get(src.id) ?? 0;
      if (g.isScanning('BIO_VITALS') && !npc.inert && g.flashlight.inScanCone(npc.position, p, 9)) t += dt;
      else t = Math.max(0, t - dt);
      this.crewScan.set(src.id, t);
      if (t >= READ && !s.has(`evf:${src.id}`) && !s.has(`evc:${src.id}`)) this.read(src);
      if (t >= READ + DEEP && s.has(`evf:${src.id}`) && !s.has(`evd:${src.id}`) && !s.has(`evp:${src.id}`)) this.inspect(src);
    }
  }

  /** Extra line for the BIO scan tag on a crew member whose vitals are a positive source. */
  bioReading(id: string): string | null {
    const src = SOURCES.find((x) => x.crew === id);
    if (!src || this.statusOf(src.id) === 'silent') return null;
    return src.id === 'e1_rostova' ? 'HR LOCKED · REGULATED' : src.id === 'e1_toby' ? 'O₂ SAT 88% ↓' : 'SEDATIVE TRACE';
  }

  // ---------------------------------------------------------------------------
  // Debug (?debug): tags on nearby sources, and a readout for the dossier
  // ---------------------------------------------------------------------------

  debugLabels(add: (id: string, pos: THREE.Vector3, html: string, cls: string) => void): void {
    const p = this.g.player.position;
    for (const src of SOURCES) {
      const pos = src.crew ? this.g.npc(src.crew).position.clone() : this.posOf(src);
      if (pos.distanceTo(p) > 14) continue;
      const st = this.statusOf(src.id);
      add(`evdbg-${src.id}`, pos.setY(src.crew ? 3.2 : 2.4), `<span>${src.evidence}·${st.toUpperCase()}${this.found(src.id) ? ' ✓' : ''}</span>`, `research${st === 'silent' ? ' done' : ''}`);
    }
  }

  private found(id: string): string {
    const s = this.s;
    return s.has(`evp:${id}`) ? 'exposed' : s.has(`evd:${id}`) ? 'inspected' : s.has(`evf:${id}`) ? 'found' : s.has(`evc:${id}`) ? 'clean' : '';
  }

  debugReadout(): string {
    const st = this.status();
    return SOURCES.filter((x) => st[x.id] !== 'silent')
      .map((x) => `${x.evidence}:${x.id}=${st[x.id]}${this.found(x.id) ? `(${this.found(x.id)})` : ''}`)
      .join('  ');
  }
}
