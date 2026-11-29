import type { GameState } from '../state/GameState';
import { CREW, SUSPECT_POOL, type CrewId } from './crew';

/** The six seats aboard Persephone. Seven humans; one stays. */
export const SEATS = 6;
export const HUMANS: CrewId[] = ['thorne', 'sato', 'mercer', 'sparks', 'rostova', 'toby'];

export type Fate = 'board' | 'restrain' | 'stay';

export interface Boarding {
  crew: Record<CrewId, Fate>;
  vance: 'board' | 'stay';
  bram: boolean;
  specimen: boolean;
  accused: CrewId | null;
}

export interface Ending {
  title: string;
  /** The ending, one beat per line. */
  lines: string[];
  /** One line per crew member: what became of them, and what they thought of you. */
  epilogue: { id: CrewId; text: string }[];
  /** How the station will remember you. */
  archetype: string;
  stats: string;
}

export function seatsUsed(b: Boarding): number {
  return HUMANS.filter((id) => b.crew[id] !== 'stay').length + (b.vance === 'board' ? 1 : 0) + (b.bram ? 1 : 0) + (b.specimen ? 1 : 0);
}

/** Crew who will offer to stay behind (shown during boarding). */
export function volunteers(s: GameState, specimen: boolean): Partial<Record<CrewId, string>> {
  const out: Partial<Record<CrewId, string>> = {};
  const t = (id: CrewId) => s.chronicle.trustOf(id);
  const innocent = (id: CrewId) => !s.isSaboteur(id);
  if (innocent('thorne') && t('thorne') >= 6) out.thorne = '"It\'s my station. Someone works the release from dock control. Let it be me."';
  if (innocent('sato') && t('sato') >= 6) out.sato = '"The core needs a hand on it while you clear the trench. I\'ll ride the next one."';
  if (innocent('rostova') && t('rostova') >= 6) out.rostova = '"Someone should stay with whoever can\'t go. That\'s what a doctor is for."';
  if (innocent('sparks') && t('sparks') >= 6) out.sparks = '"I\'ll keep the comms loop open till you surface. Someone has to talk you up."';
  if (innocent('mercer') && !specimen) out.mercer = '"If it stays, I stay. Someone has to be with it when the lights go out."';
  return out;
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

export function composeEnding(s: GameState, b: Boarding): Ending {
  const sab = s.run.saboteur;
  const ch = s.chronicle;
  const name = (id: CrewId) => CREW[id].short;
  const fate = b.crew[sab];
  const vols = volunteers(s, b.specimen);
  const stayed = HUMANS.filter((id) => b.crew[id] === 'stay');
  const innocentsLeft = stayed.filter((id) => id !== sab);
  const aboard = HUMANS.filter((id) => b.crew[id] !== 'stay');
  const crewMood = mean(aboard.filter((id) => id !== sab).map((id) => ch.trustOf(id)));
  const accusedRight = b.accused === sab;
  const evidence = s.notes.length;
  const lines: string[] = [];
  let title: string;

  lines.push('The cradle clamps let go. Persephone drops a metre, catches, and begins to climb.');
  if (b.vance === 'stay') {
    title = 'The Last Light';
    lines.push('You watch her lights shrink through the dock viewport, your hand still on the manual release.');
    lines.push(fate === 'board' ? `${name(sab)} is aboard, unrestrained. Maybe you never worked it out. Maybe you let them go. The trench keeps that secret with you.` : fate === 'restrain' ? `${name(sab)} rides up in restraints. Someone up there will have to finish what you started.` : `${name(sab)} stays down here with you. Neither of you says a word as the hub groans.`);
    for (const id of innocentsLeft) lines.push(`${name(id)} stays down here with you${vols[id] ? ' — by choice, and glad of the company' : '. You don\'t talk about why'}.`);
    lines.push('The station holds for nine more hours. Long enough for the sonar to catch Persephone breaking the surface.');
  } else if (fate === 'board') {
    // The saboteur is aboard and free.
    const saved = b.bram || (b.crew.sparks === 'board' && !s.isSaboteur('sparks') && ch.trustOf('sparks') >= 3);
    title = saved ? 'Six Kilometres Up' : 'Lost Contact';
    lines.push(`At 4,000 metres, ${name(sab)} unbuckles. Nobody stops them in time to stop the first valve.`);
    if (saved) {
      lines.push(b.bram ? 'UNIT-04 does. It pins their wrist to the bulkhead and reads, very calmly, from its corridor log, timestamp by timestamp, until the others understand.' : `Sparks does, with a stun baton they never stopped carrying. "I knew it," they keep saying, though they didn't.`);
      lines.push('Persephone surfaces listing, half-flooded, alive.');
    } else {
      lines.push('The ballast vents. The cabin lights fail. The last transmission is your voice, giving a depth that keeps getting bigger.');
      lines.push('The salvage report lists the cause as "equipment failure".');
    }
  } else if (fate === 'restrain') {
    title = 'Chain of Custody';
    lines.push(`${name(sab)} rides up in seat restraints, facing the rest of them for six thousand metres.`);
    lines.push(evidence >= 12 ? 'Your dossier goes to the inquiry intact. It is very thorough. They are convicted on all of it.' : 'Your dossier is thin. The inquiry takes a year. It ends with a plea bargain and a non-disclosure agreement.');
  } else {
    // The saboteur stays behind.
    const warm = crewMood >= 4 && ch.traits.empathy >= ch.traits.pressure;
    title = warm ? 'The Long Ascent' : 'Left in the Dark';
    lines.push(`${name(sab)} is still standing on the dock when the hatch seals. ${accusedRight ? 'You told the others why. Nobody argued.' : 'You never said why out loud. You didn\'t need to.'}`);
    lines.push(warm ? 'On the way up, someone starts humming. Toby joins in, off-key. Rostova holds the hand of whoever needs it.' : 'Nobody speaks on the way up. Every time the hull creaks, five people look at you.');
  }

  // Others left behind.
  if (b.vance !== 'stay')
    for (const id of innocentsLeft)
      lines.push(vols[id] ? `${name(id)} stayed by choice. ${vols[id]}` : `${name(id)} was left on the dock. You will hear the sound they made when they understood for the rest of your life.`);

  // Mutiny overrides the mood when the crew you brought despise you.
  if (b.vance === 'board' && crewMood <= -5 && aboard.length >= 3) {
    title = 'Mutiny';
    lines.push('Halfway up, they take the controls off you. Nobody trusts the contractor who got them here — and they tell the inquiry exactly that.');
  }

  // Accusation.
  if (b.accused && !accusedRight) lines.push(`You named ${name(b.accused)}. ${b.crew[b.accused] === 'stay' ? 'They stayed because you said so.' : 'They will never forgive you for it.'} It was ${name(sab)}.`);

  // Bathys.
  if (b.specimen) lines.push(s.isSaboteur('thorne') && b.crew.thorne !== 'stay' ? 'Specimen B-1 rides up in its case, glowing in the dark. Thorne cannot stop looking at it.' : 'Specimen B-1 rides up in its case, glowing faintly whenever the cabin lights dim. The world is going to have a lot of questions.');
  else lines.push(b.crew.mercer === 'stay' ? 'Specimen B-1 stays in the trench, with Mercer beside it. Whatever it is, it is not alone.' : 'Specimen B-1 stays in the vault. Whatever Project Bathys was, it is buried again — the way someone wanted.');

  // Bram.
  if (b.bram) lines.push('UNIT-04 is the last thing out of the hatch at the surface. It says "DRY" and does not move for some time.');
  else if (s.has('bram_online')) lines.push('UNIT-04 stays behind, sweeping a deck nobody will walk again. Its log keeps recording until the batteries die.');

  // Epilogue per crew member.
  const epilogue = [...HUMANS, 'bram' as CrewId].map((id) => {
    const t = ch.trustOf(id);
    const feel = t >= 8 ? 'still sends you a card every year' : t >= 3 ? 'thinks of you kindly' : t <= -6 ? 'won\'t say your name' : 'remembers you as the contractor';
    let text: string;
    if (id === 'bram') text = b.bram ? `Refitted for surface work. ${t >= 5 ? 'It asked for you by name.' : 'Its logs mention you 412 times.'}` : 'Remains on Erebus-9.';
    else if (id === sab) text = fate === 'stay' ? 'Remains on Erebus-9. Was right about one thing: nobody came back for them.' : fate === 'restrain' ? 'Awaiting trial.' : b.vance === 'stay' || title === 'Lost Contact' ? 'Fate unknown.' : 'Arrested at the surface.';
    else if (b.crew[id] === 'stay') text = vols[id] ? "Stayed behind by choice. The station's last log entry is in their handwriting." : 'Left behind. The inquiry asks you why for three days.';
    else if (b.crew[id] === 'restrain') text = "Rode up in restraints for a crime they didn't commit. Will never forgive you.";
    else if (title === 'Lost Contact') text = 'Lost with Persephone.';
    else if (id === 'mercer' && !b.specimen) text = `Surfaced without the specimen. Hasn't published a word since. ${t >= 6 ? 'Still writes to you, though.' : 'Blames you.'}`;
    else if (id === 'mercer' && b.specimen) text = `Surfaced with Specimen B-1 in his arms. ${t >= 3 ? 'Named a new genus after you.' : 'Took all the credit.'}`;
    else text = `Surfaced. ${feel[0].toUpperCase()}${feel.slice(1)}.`;
    return { id, text };
  });

  const alibis = SUSPECT_POOL.filter((id) => s.has(`heard_alibi_${id}`)).length;
  const stats = `Clues logged: ${evidence} · Alibis taken: ${alibis}/4 · Choices recorded: ${ch.entries.length}${s.has('north_ghost') ? ' · Ghosted the North Wing' : ''}${s.has('toby_recanted') ? ' · Broke the false alibi' : ''}`;
  return { title, lines, epilogue, archetype: ch.archetype(), stats };
}
