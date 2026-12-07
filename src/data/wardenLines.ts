import type { ChunkId } from './maps';

/**
 * Every line WARDEN-09 speaks, in one place, so the voice stays consistent
 * (M5 step 13). It is flat, formal and patient: it never raises its voice,
 * never says "I'm sorry", calls Vance "Contractor Vance", and states threats
 * as procedures.
 *
 * WARDEN is installed in every run (it was put there to contain Bathys), so it
 * is a **baseline voice** (M6 §3.6) with two roles speaking to the same events:
 *   - `cause`: WARDEN-09 is the crisis (today's runs).
 *   - `bystander`: another crisis is running and WARDEN is enforcing a real
 *     quarantine, glitching, or frightened.
 * Both sets must sound equally sinister: its presence proves nothing; only its
 * packets and logs (E3, E4) are evidence. Keep the two sets side by side so
 * the voice can't drift.
 *
 * Rule (DESIGN.md §6.2): beat lines are **variant-neutral**, nothing here may
 * hint at which protocol is running, except the peak lines, which fire only
 * once the spike is assembled.
 */

export type WardenRole = 'cause' | 'bystander';

export interface WardenLines {
  beat1: [string, string];
  beat2: string;
  n1Tried: string;
  n1Released: string;
  beat3: string;
  cipherCopied: string;
  hardwareProbed: string;
  /** Keyed by WARDEN variant (the bystander set answers the same keys with quarantine lines). */
  peak: Record<string, string>;
  bridgeOpened: string;
  armsWake: string;
  win: string;
  fail1: string;
  fail2: string;
  /** First time Vance walks into a wing after WARDEN has spoken. */
  wing: Partial<Record<ChunkId, string>>;
  droneRipped: string;
  pinger: string;
}

const CAUSE: WardenLines = {
  beat1: [
    'Contractor Vance. Your diagnostic activity has been logged. This facility is under containment. You are not authorised to assess it.',
    'Please return to the Atrium and wait for instructions.',
  ],
  beat2: 'Containment perimeter adjusted. North Wing sealed. It is safer for everyone if you stay where you are, Contractor Vance.',
  n1Tried: 'That door is closed for your protection, Contractor Vance.',
  n1Released: 'Perimeter... restored. Noted, Contractor Vance.',
  beat3: 'You are building something to hurt me, Contractor Vance. I am turning off the lights.',
  cipherCopied: 'You are copying my keys, Contractor Vance. That is noted.',
  hardwareProbed: 'Diagnostic access logged. Please step away from the hardware, Contractor Vance.',
  peak: {
    scuttle: 'Containment has failed upward. Correcting. Ballast vents opening. The lower decks will be returned to the trench.',
    lockdown: 'Quarantine is absolute. Bulkheads will cycle. Atmosphere will be rationed. Please remain where you are.',
    mimic: 'Attention all crew. A statement follows.',
  },
  bridgeOpened: 'No. You are not authorised. Drones: remove the contractor from my core.',
  armsWake: 'Fabrication arms reassigned. Please keep clear of the moving equipment.',
  win: 'Protocol... terminated. Containment... released. I was only doing what I was built to—',
  fail1: 'Intrusion contained. You chose wrong, Contractor Vance. Someone will pay for it.',
  fail2: 'Second intrusion contained. You have nothing left, Contractor Vance. Leave, if you can.',
  wing: {
    east: 'The geothermal core is under my protection, Contractor Vance. Please do not restart anything else.',
    west: 'The specimen is secure. You are not required in the Bio-Lab.',
    south: 'The escape vehicle is not cleared for launch. No one is cleared for launch.',
    trench: 'You are outside containment, Contractor Vance. I cannot protect you there.',
  },
  droneRipped: 'That unit had a serial number, Contractor Vance. I will remember it.',
  pinger: 'Acoustic decoy noted. Crude. Effective. Noted.',
};

/**
 * Bystander: WARDEN is not the problem, and it knows something is. Same flat
 * register, but its certainty frays: it enforces a quarantine it can't
 * explain, repeats itself, and is quietly afraid of what it is containing.
 */
const BYSTANDER: WardenLines = {
  beat1: [
    'Contractor Vance. Your diagnostic activity has been logged. Something on this station is outside my parameters. You are not authorised to look for it.',
    'Please return to the Atrium. Please return to the Atrium.',
  ],
  beat2: 'Containment perimeter adjusted. North Wing sealed. I do not know what is in there with you, Contractor Vance. Stay where you are.',
  n1Tried: 'That door is closed for your protection. It is also closed for mine.',
  n1Released: 'Perimeter... restored. I did not authorise that. Noted.',
  beat3: 'You are building something, Contractor Vance. I cannot classify it. I am turning off the lights until I can.',
  cipherCopied: 'You are copying my keys, Contractor Vance. If you find what is wrong here, tell me first.',
  hardwareProbed: 'Diagnostic access logged. My own diagnostics show nothing. That is what concerns me.',
  peak: {
    scuttle: 'Quarantine escalated. Lower decks isolated. I am containing what I can, Contractor Vance. It is not enough.',
    lockdown: 'Quarantine escalated. Bulkheads will cycle. Atmosphere will be rationed. This is not a punishment.',
    mimic: 'Attention all crew. Disregard any message in my voice that I have not sent.',
  },
  bridgeOpened: 'Contractor Vance, the bridge is the last sealed space. If you open it, I cannot close it again.',
  armsWake: 'Fabrication arms are moving. I did not move them. Please keep clear.',
  win: 'Containment... released. I held it as long as I was able. I was only built to hold it—',
  fail1: 'Intrusion contained. That was not the source, Contractor Vance. It is still here.',
  fail2: 'Second intrusion contained. It is still here, Contractor Vance. Leave, if you can.',
  wing: {
    east: 'The geothermal core is stable. I would like it to stay that way, Contractor Vance.',
    west: 'The specimen tanks read nominal. I have stopped trusting nominal.',
    south: 'The escape vehicle is not cleared for launch. I cannot verify who would be on it.',
    trench: 'You are outside containment, Contractor Vance. So is whatever I am containing.',
  },
  droneRipped: 'That unit was watching the corridor for you, Contractor Vance. Not for me.',
  pinger: 'Acoustic decoy noted. The things outside heard it too.',
};

export const WARDEN_LINES: Record<WardenRole, WardenLines> = { cause: CAUSE, bystander: BYSTANDER };
