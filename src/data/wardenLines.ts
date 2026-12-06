import type { ChunkId } from './maps';

/**
 * Every line WARDEN-09 speaks, in one place, so the voice stays consistent
 * (step 13). It is flat, formal and patient: it never raises its voice, never
 * says "I'm sorry", calls Vance "Contractor Vance", and states threats as
 * procedures.
 *
 * Rule (DESIGN.md §6.2): beat lines are **variant-neutral** — nothing here may
 * hint at which protocol is running, except the peak lines, which fire only
 * once the spike is assembled. When a second crisis is built, WARDEN becomes a
 * baseline voice in every run and these lines get rewritten for that.
 */
export const WARDEN_SAYS = {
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
  } as Record<string, string>,
  bridgeOpened: 'No. You are not authorised. Drones: remove the contractor from my core.',
  armsWake: 'Fabrication arms reassigned. Please keep clear of the moving equipment.',
  win: 'Protocol... terminated. Containment... released. I was only doing what I was built to—',
  fail1: 'Intrusion contained. You chose wrong, Contractor Vance. Someone will pay for it.',
  fail2: 'Second intrusion contained. You have nothing left, Contractor Vance. Leave, if you can.',
  /** First time Vance walks into a wing after WARDEN has spoken (variant-neutral). */
  wing: {
    east: 'The geothermal core is under my protection, Contractor Vance. Please do not restart anything else.',
    west: 'The specimen is secure. You are not required in the Bio-Lab.',
    south: 'The escape vehicle is not cleared for launch. No one is cleared for launch.',
    trench: 'You are outside containment, Contractor Vance. I cannot protect you there.',
  } as Partial<Record<ChunkId, string>>,
  droneRipped: 'That unit had a serial number, Contractor Vance. I will remember it.',
  pinger: 'Acoustic decoy noted. Crude. Effective. Noted.',
};
