import { crisisOutcome, mimicVoice, type CrisisOutcome } from '../crisis/outcome';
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
  /** The crisis headline under the title: the true protocol and what became of it. */
  crisis: { text: string; status: CrisisOutcome['status'] };
}

/**
 * What WARDEN-09 does once the hatch seals, and what the world learns
 * (step 11). The ending always reveals the true protocol, as Phasmophobia
 * reveals the ghost.
 */
function crisisBeats(s: GameState, b: Boarding, o: CrisisOutcome, stayed: CrewId[], subLost: boolean): { after: string[]; report: string[] } {
  const name = (id: CrewId) => CREW[id].short;
  const after: string[] = [];
  const report: string[] = [];
  const left = stayed.filter((id) => !o.taken.includes(id));
  const anyoneDown = left.length > 0 || o.taken.length > 0 || b.vance === 'stay';
  if (o.status === 'stopped') {
    after.push(`Behind you, Erebus-9 goes quiet. WARDEN-09's ${/protocol$/i.test(o.variantName) ? o.variantName : `${o.variantName} protocol`} died on the bridge with your spike in its core.`);
    after.push(
      o.variant === 'scuttle'
        ? 'The ballast holds. The lower decks stay exactly where they are.'
        : o.variant === 'lockdown'
          ? 'The bulkheads stand open behind you. For the first time in days, the station breathes.'
          : 'The borrowed voices stop. On the logs, the only voices left are the crew\'s own.',
    );
    if (!o.firstTry) after.push('It took two tries. The first one is still written into the hub\'s structural log.');
  } else {
    after.push(
      o.status === 'burnt'
        ? "Your spike burned out twice in WARDEN's core. It is still running when the hatch seals."
        : s.has('spike_failed_1')
          ? "Your spike failed in WARDEN's core, and nobody tried again. It is still running when the hatch seals."
          : "Nobody ever got a spike into WARDEN's core. It is still running when the hatch seals.",
    );
    if (o.variant === 'scuttle') {
      after.push(
        subLost
          ? "Ninety minutes after launch, Erebus-9's ballast vents open, and the station follows Persephone down into the trench."
          : "Ninety minutes after launch, Erebus-9's ballast vents open. Persephone's sonar hears the station go down into the trench.",
      );
      if (anyoneDown) after.push('Nobody left aboard Erebus-9 is ever recovered.');
    } else if (o.variant === 'lockdown')
      after.push(anyoneDown ? 'WARDEN keeps the station sealed and rations the air. Whoever stayed behind is found months later, exactly where they were told to remain.' : 'WARDEN keeps an empty station sealed, rationing air for nobody.');
    else {
      const voice = mimicVoice(s.run.seed, s.crisis, HUMANS);
      after.push(`WARDEN keeps talking. The surface receives a full confession to the blast in ${name(voice)}'s voice, and believes it.`);
      if (b.crew[voice] !== 'stay' && !subLost) after.push(`${name(voice)} spends the next year proving it wasn't them.`);
    }
    for (const id of o.taken) if (id !== s.run.saboteur) after.push(`${name(id)} never reached the dock. WARDEN kept them.`);
  }
  // What the world learns.
  if (o.status === 'stopped') report.push('Your report names the protocol, the cause and the fix. Every WARDEN unit in the fleet is pulled for inspection.');
  else if (o.diagnosisRight) report.push('You knew exactly what WARDEN was doing. Your report proves it. It just came too late for Erebus-9.');
  else if (o.diagnosis) report.push('Your report names the wrong protocol. The inquiry believes it, for a while.');
  else report.push('Your report calls it "a systems fault". Nobody on the surface ever learns what WARDEN-09 was doing.');
  if (subLost)
    report.splice(
      0,
      report.length,
      o.status === 'stopped' ? 'Nobody survives to tell anyone what really happened down there.' : 'Nobody survives to tell anyone what really happened. Nobody on the surface ever learns what WARDEN-09 was doing.',
    );
  report.push(
    o.status === 'stopped'
      ? subLost
        ? "Two months later a recovery team pulls WARDEN-09's core cold, your spike still seated in it. Its logs are the only account anyone has of what you did."
        : "Two months later a recovery team pulls WARDEN-09's core cold. It had logged every word you said to it."
      : 'WARDEN-09 is still running on Erebus-9. Its last transmission to the surface is a request for a new contractor.',
  );
  // Vance stayed down: the report is the dossier that went up without them.
  if (b.vance === 'stay') for (let i = 0; i < report.length; i++) report[i] = report[i].replace(/^Your report/, 'The dossier you sent up with Persephone').replace('Your report proves it', 'The dossier you sent up proves it');
  return { after, report };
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
  const o = crisisOutcome(s, HUMANS);
  const innocentsLeft = stayed.filter((id) => id !== sab && !o.taken.includes(id));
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
    if (o.status === 'stopped') lines.push('The station holds for nine more hours. Long enough for the sonar to catch Persephone breaking the surface.');
    else if (o.variant === 'scuttle') {
      title = 'Into the Trench';
      lines.push('Ninety minutes in, WARDEN opens the ballast vents. The sonar holds just long enough to hear Persephone break the surface.');
    } else if (o.variant === 'lockdown') lines.push('WARDEN rations the air and keeps the station holding for nine more hours. Long enough for the sonar to catch Persephone breaking the surface.');
    else lines.push("WARDEN talks to you in the crew's voices until the lights go. The last one it uses is yours.");
    for (const id of o.taken) lines.push(`${name(id)} is somewhere on the station too, sealed in where WARDEN put them.`);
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
    lines.push(`${o.taken.includes(sab) ? `${name(sab)} never makes it to the dock: WARDEN sealed them in, and nobody went back.` : `${name(sab)} is still standing on the dock when the hatch seals.`} ${accusedRight ? 'You told the others why. Nobody argued.' : 'You never said why out loud. You didn\'t need to.'}`);
    lines.push(warm ? 'On the way up, someone starts humming. Toby joins in, off-key. Rostova holds the hand of whoever needs it.' : 'Nobody speaks on the way up. Every time the hull creaks, five people look at you.');
  }

  // What WARDEN does once the hatch seals (Vance aboard; staying is told in its own branch).
  // What WARDEN does once the hatch seals. Composed here, once we know whether Persephone made it.
  const beats = crisisBeats(s, b, o, stayed, title === 'Lost Contact');
  if (b.vance !== 'stay') lines.push(...beats.after);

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

  // What the world learns, and what became of WARDEN.
  lines.push(...beats.report);

  // Epilogue per crew member.
  const epilogue = [...HUMANS, 'bram' as CrewId].map((id) => {
    const t = ch.trustOf(id);
    const feel = t >= 8 ? 'still sends you a card every year' : t >= 3 ? 'thinks of you kindly' : t <= -6 ? 'won\'t say your name' : 'remembers you as the contractor';
    let text: string;
    if (id === 'bram') text = b.bram ? `Refitted for surface work. ${t >= 5 ? 'It asked for you by name.' : 'Its logs mention you 412 times.'}` : 'Remains on Erebus-9.';
    else if (id === sab) text = fate === 'stay' ? 'Remains on Erebus-9. Was right about one thing: nobody came back for them.' : fate === 'restrain' ? 'Awaiting trial.' : b.vance === 'stay' || title === 'Lost Contact' ? 'Fate unknown.' : 'Arrested at the surface.';
    else if (o.taken.includes(id)) text = 'Sealed in by WARDEN-09. Still on Erebus-9.';
    else if (b.crew[id] === 'stay' && o.status !== 'stopped' && o.variant === 'scuttle') text = 'Lost with Erebus-9.';
    else if (b.crew[id] === 'stay') text = vols[id] ? "Stayed behind by choice. The station's last log entry is in their handwriting." : 'Left behind. The inquiry asks you why for three days.';
    else if (b.crew[id] === 'restrain') text = "Rode up in restraints for a crime they didn't commit. Will never forgive you.";
    else if (title === 'Lost Contact') text = 'Lost with Persephone.';
    else if (id === 'mercer' && !b.specimen) text = `Surfaced without the specimen. Hasn't published a word since. ${t >= 6 ? 'Still writes to you, though.' : 'Blames you.'}`;
    else if (id === 'mercer' && b.specimen) text = `Surfaced with Specimen B-1 in his arms. ${t >= 3 ? 'Named a new genus after you.' : 'Took all the credit.'}`;
    else text = `Surfaced. ${feel[0].toUpperCase()}${feel.slice(1)}.`;
    return { id, text };
  });

  const alibis = SUSPECT_POOL.filter((id) => s.has(`heard_alibi_${id}`)).length;
  const stats = `Clues logged: ${evidence} · Alibis taken: ${alibis}/4 · Choices recorded: ${ch.entries.length}${s.has('north_ghost') ? ' · Ghosted the North Wing' : ''}${s.has('toby_recanted') ? ' · Broke the false alibi' : ''} · Evidence found: ${o.found}${o.exposed ? ` · Planted clue exposed` : ''}`;
  const statusText = o.status === 'stopped' ? (o.firstTry ? 'STOPPED' : 'STOPPED ON THE SECOND TRY') : o.status === 'burnt' ? 'SPIKE BURNT OUT · STILL RUNNING' : 'STILL RUNNING';
  const diag = o.diagnosis ? `YOUR DIAGNOSIS: ${o.diagnosisRight ? 'RIGHT' : 'WRONG'}` : 'NO DIAGNOSIS LOCKED';
  const crisis = { text: `${o.crisisName} · ${o.variantName.toUpperCase()} — ${statusText} · ${diag}`, status: o.status };
  return { title, lines, epilogue, archetype: ch.archetype(), stats, crisis };
}
