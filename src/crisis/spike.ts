import type { CrisisRun } from './types';

/**
 * The WARDEN-09 countermeasure, the Hardware Decryption Spike
 * (docs/M5-WARDEN-09.md §3.7). Pure data and rules; `story/Spike.ts` runs it.
 *
 * Three components, each only from its own source. Each is salvaged raw
 * (`part_raw:<id>`) and then fabricated at the bench (`part_fab:<id>`).
 * Assembly burns the player's locked diagnosis into the cipher
 * (`spike_cipher:<variant>`); the game never says whether it is right.
 */
export type SpikePartId = 'cipher' | 'coupler' | 'cell';

export interface SpikePart {
  id: SpikePartId;
  name: string;
  /** Where it comes from, for the schematic. */
  source: string;
}

export const SPIKE_PARTS: SpikePart[] = [
  { id: 'cipher', name: 'Cipher seed', source: 'Comms & Security: Sparks, or the black-box recorder' },
  { id: 'coupler', name: 'Signal coupler', source: 'Sub Dock: dock control, once Bram is online' },
  { id: 'cell', name: 'Power cell', source: 'East Wing: core control, once the core is running' },
];

/** Most pingers Vance can carry. */
export const PINGER_MAX = 2;

/** Does a spike burned with this cipher kill this run's protocol? */
export function spikeWorks(run: CrisisRun, cipher: string | null): boolean {
  return cipher === run.variant;
}
