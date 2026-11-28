import * as THREE from 'three';

export interface Interactable {
  id: string;
  position: THREE.Vector3;
  range: number;
  /** Prompt verb + target, e.g. "Talk to Dr. Thorne". */
  label: () => string;
  enabled?: () => boolean;
  /** Height at which the prompt floats. */
  promptHeight?: number;
  onInteract: () => void;
}

/** Picks the best interactable near the player, preferring things in front of them. */
export class InteractionSystem {
  readonly items: Interactable[] = [];
  current: Interactable | null = null;

  add(item: Interactable): void {
    this.items.push(item);
  }

  update(playerPos: THREE.Vector3, aimDir: THREE.Vector3): Interactable | null {
    let best: Interactable | null = null;
    let bestScore = Infinity;
    for (const it of this.items) {
      if (it.enabled && !it.enabled()) continue;
      const dx = it.position.x - playerPos.x;
      const dz = it.position.z - playerPos.z;
      const d = Math.hypot(dx, dz);
      if (d > it.range) continue;
      const facing = d > 0.01 ? (dx * aimDir.x + dz * aimDir.z) / d : 1;
      const score = d - facing * 0.8;
      if (score < bestScore) {
        bestScore = score;
        best = it;
      }
    }
    this.current = best;
    return best;
  }
}
