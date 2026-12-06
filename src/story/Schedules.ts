import * as THREE from 'three';
import type { Game } from '../core/Game';
import type { CrewId } from '../data/crew';
import type { Waypoint } from '../entities/Npc';
import { Pathfinder } from '../world/Pathfinder';

/**
 * Station-wide crew routines. Each phase of the story gives each person a loop
 * of places to be; they walk between them through whatever doors are open
 * (pathfinding), so as the station opens up the crew start to move through it.
 * Schedules are a pure function of story flags, so saves restore them.
 */
export class Schedules {
  private anchors: Record<string, Waypoint>;
  private current = new Map<CrewId, string>();
  private held = new Set<CrewId>();
  private pathfinder: Pathfinder;

  constructor(private g: Game) {
    this.pathfinder = new Pathfinder(g.station);
    const st = g.station;
    const at = (id: Parameters<typeof st.level>[0], c: number, r: number, wait: number, face?: number): Waypoint => {
      const l = st.level(id);
      return { x: l.wx(c), z: l.wz(r), wait, face };
    };
    const S = Math.PI;
    this.anchors = {
      atrium_console: at('atrium', 8, 3.8, 24, S),
      atrium_table: at('atrium', 14, 8, 20),
      atrium_galley: at('atrium', 17, 10, 22, 0),
      atrium_north: at('atrium', 12, 1.5, 14, S),
      atrium_east: at('atrium', 30, 6, 10),
      medbay: at('west', 24, 3, 28, 0),
      medbay_beds: at('west', 21, 3, 18, -S / 2),
      vestibule: at('west', 23, 11, 12),
      core_console: at('east', 32, 3.6, 30, S),
      core_floor: at('east', 31, 6, 18, S / 2),
      east_ante: at('east', 4, 8, 10),
      dock_walk: at('south', 18, 7, 22, 0),
      dock_pump: at('south', 31, 8, 24, S),
      dock_bay: at('south', 6, 15, 12),
      comms_cctv: at('north', 30, 2.6, 30, S),
      comms_desk: at('north', 32, 5, 16),
      north_check: at('north', 12, 21, 14),
      sonar: at('north', 5, 6.5, 16),
      bridge_holo: at('north', 16, 5, 26, S),
      bridge_desk: at('north', 20, 3, 18, 0),
      closet: at('atrium', 26, 1, 30, -S / 2),
    };
    // Gathering spots along the dock walkway, facing the sub.
    (['thorne', 'sato', 'rostova', 'sparks', 'bram'] as CrewId[]).forEach((id, i) => (this.anchors[`gather_${id}`] = at('south', 12 + i * 3, 7.5, 999, 0)));
    for (const n of g.npcs) n.pathfinder = (a, b) => this.pathfinder.find(a, b);
    g.state.bus.on('flag', () => g.after(0.5, () => this.refresh()));
  }

  /** Story control of one NPC (a staged sabotage): routines leave them alone until released. */
  hold(id: CrewId): void {
    this.held.add(id);
  }

  release(id: CrewId): void {
    this.held.delete(id);
    this.current.delete(id);
    this.refresh();
  }

  /** Which loop each person should be on right now (null = leave their scripted behaviour alone). */
  private plan(id: CrewId): string[] | null {
    const s = this.g.state;
    const f = (x: string) => s.has(x);
    // The hub is collapsing: everyone who can walk makes for the dock.
    if (f('ev2_fired') && id !== 'mercer' && id !== 'toby') return [`gather_${id}`];
    switch (id) {
      case 'thorne':
        // Sealed on the Command Bridge until (in some runs) the core comes back.
        if (this.g.story.thorneOnBridge()) return ['bridge_holo', 'bridge_desk'];
        return ['atrium_console', 'atrium_table', ...(f('north_equalised') ? ['north_check'] : []), ...(f('decon_done') ? ['atrium_galley'] : []), 'atrium_north'];
      case 'sato':
        if (!f('sato_freed') || !f('core_online')) return null;
        // "Constantly moving between the Core and Life Support" — the dock pumps once they run.
        return ['core_console', 'core_floor', ...(f('dock_drained') ? ['east_ante', 'atrium_east', 'dock_pump', 'dock_walk'] : f('m2_reported') ? ['atrium_east', 'atrium_table'] : [])];
      case 'rostova':
        if (!f('decon_done')) return null;
        return ['medbay', 'medbay_beds', ...(f('m3a_done') || f('dock_drained') ? ['vestibule', 'atrium_table', 'atrium_galley'] : ['vestibule'])];
      case 'sparks':
        if (!f('north_power')) return null;
        return ['comms_cctv', 'comms_desk', 'sonar', 'north_check', 'atrium_galley'];
      case 'bram':
        if (!f('bram_online')) return null;
        return ['dock_pump', 'dock_walk', 'dock_bay', ...(f('dock_drained') ? ['atrium_table', 'atrium_east', 'east_ante'] : [])];
      case 'toby':
        // In closet M-1 until it opens; then (in some runs) back out to the hub.
        return this.g.story.tobyOut() ? ['atrium_galley', 'atrium_table', ...(this.g.story.thorneOnBridge() ? [] : ['atrium_console'])] : ['closet'];
      default:
        // Mercer stays barricaded behind his glass.
        return null;
    }
  }

  refresh(): void {
    for (const npc of this.g.npcs) {
      if (npc.inert || this.held.has(npc.id)) continue;
      const stops = this.plan(npc.id);
      if (!stops) continue;
      const key = stops.join('>');
      if (this.current.get(npc.id) === key) continue;
      this.current.set(npc.id, key);
      npc.setBehaviour({ kind: 'route', stops: stops.map((k) => ({ ...this.anchors[k] })) });
    }
  }

  /** Debug / tests: path between two world points. */
  path(a: THREE.Vector3, b: THREE.Vector3): THREE.Vector3[] | null {
    return this.pathfinder.find(a, b);
  }
}
