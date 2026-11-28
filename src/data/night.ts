import { hashString, mulberry32 } from '../core/rng';
import { CREW, SUSPECT_POOL, type CrewId } from './crew';

/**
 * The night of the blast, simulated from the run seed. This is the single
 * source of truth for alibis, sightings, camera footage and Bram's log: every
 * clue the player finds is *derived* from it, so the evidence always agrees
 * with who really did it — and innocent crew always tell the same truth.
 *
 * The saboteur's route: their post (02:55) → the dock to collect the charge
 * (03:05, logged by Bram at 03:09) → through the Bio-Lab's B-2 door to the
 * lower vault (03:10, B-2 cycles 03:11:52) → back to their post by 03:20,
 * cutting conduit E-2 on the way (03:12:40).
 */

export type Place = 'bridge' | 'comms' | 'galley' | 'atrium' | 'medbay' | 'biolab' | 'core' | 'dock' | 'vault';
export const SLOTS = ['02:55', '03:05', '03:10', '03:20'] as const;
export type Slot = (typeof SLOTS)[number];

export const PLACE_NAME: Record<Place, string> = {
  bridge: 'the Command Bridge',
  comms: 'Comms & Security',
  galley: 'the Atrium galley',
  atrium: 'the Atrium',
  medbay: 'the MedBay',
  biolab: 'the Bio-Lab',
  core: 'the Geothermal Core',
  dock: 'the Submersible Dock',
  vault: 'the lower vault',
};

/** Where each person belongs on a normal night shift. */
const POST: Record<CrewId, Place> = {
  thorne: 'bridge',
  sato: 'core',
  mercer: 'biolab',
  sparks: 'comms',
  rostova: 'medbay',
  toby: 'galley',
  bram: 'dock',
};

/** What a witness can make out of someone under red emergency lighting. Pairs are deliberately ambiguous. */
export const GLIMPSE: Record<CrewId, { vague: string; pair: CrewId[]; exact: string }> = {
  thorne: { vague: 'a long coat — dark, or maybe just the light', pair: ['thorne', 'mercer'], exact: 'NAVY COAT · TALL · BRASS CARD CLIP' },
  mercer: { vague: 'a long coat — pale, or maybe just the light', pair: ['thorne', 'mercer'], exact: 'WHITE LAB COAT · GLASSES' },
  sato: { vague: 'a work jumpsuit, dark under the red lights', pair: ['sato', 'sparks'], exact: 'ORANGE ENGINEERING SUIT · WELDING PACK' },
  sparks: { vague: 'a work jumpsuit, dark under the red lights', pair: ['sato', 'sparks'], exact: 'PURPLE SECURITY JUMPSUIT · HEADSET' },
  rostova: { vague: 'a white uniform', pair: ['rostova'], exact: 'MEDICAL WHITES' },
  toby: { vague: 'a cap', pair: ['toby'], exact: 'BLUE JUMPSUIT · ORANGE CAP' },
  bram: { vague: 'a robot', pair: ['bram'], exact: 'UNIT-04' },
};

export interface Claim {
  /** Where they say they were from 03:00 to 03:15. */
  place: Place;
  /** Who they say can vouch for them. */
  with: CrewId | null;
  /** Spoken account. */
  text: string;
}

export interface Night {
  saboteur: CrewId;
  actual: Record<CrewId, Record<Slot, Place>>;
  /** Toby has been talked into backing the saboteur's alibi. */
  coached: boolean;
  /** Who Toby was really with at 03:10. */
  tobyWith: CrewId;
  /** An innocent the saboteur tries to frame. */
  framed: CrewId;
  /** Innocent in the Atrium at 03:05 who glimpsed the saboteur crossing toward the West bulkhead. */
  glimpser: CrewId | null;
  claims: Record<CrewId, Claim>;
  /** What each person says they saw (innocents: true; saboteur and coached Toby: false). */
  sightings: Record<CrewId, string>;
}

const cache = new Map<string, Night>();

export function night(seed: number, saboteur: CrewId): Night {
  const key = `${seed}:${saboteur}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const rng = mulberry32(seed ^ hashString('night'));
  const innocents = SUSPECT_POOL.filter((id) => id !== saboteur);
  const ids = Object.keys(POST) as CrewId[];
  const actual = Object.fromEntries(ids.map((id) => [id, Object.fromEntries(SLOTS.map((s) => [s, POST[id]]))])) as Night['actual'];

  // Routine variation for the innocent.
  actual.rostova['02:55'] = 'biolab'; // checked on Mercer (B-2 log, 02:58)
  const tobyWith = (['sato', 'sparks', 'rostova'] as CrewId[]).filter((id) => id !== saboteur)[Math.floor(rng() * 2)] ?? 'rostova';
  actual.toby['03:05'] = 'galley';
  actual.toby['03:10'] = POST[tobyWith];
  actual.toby['03:20'] = 'atrium';
  const sparksCoffee = saboteur !== 'sparks' && rng() < 0.6;
  if (sparksCoffee) actual.sparks['03:05'] = 'galley';
  actual.bram['03:10'] = 'atrium';
  actual.bram['03:20'] = 'atrium';

  // The saboteur's route.
  actual[saboteur]['03:05'] = 'dock';
  actual[saboteur]['03:10'] = 'vault';

  const coached = rng() < 0.6;
  const framed = innocents[Math.floor(rng() * innocents.length)];
  const glimpser: CrewId | null = sparksCoffee ? 'sparks' : coached ? null : 'toby';
  const g = GLIMPSE[saboteur];
  const thorneMercerCall = saboteur !== 'thorne' && saboteur !== 'mercer';

  const claims = {} as Record<CrewId, Claim>;
  const sightings = {} as Record<CrewId, string>;

  // ---- alibis ----
  const truthful = (id: CrewId): Claim => {
    const place = actual[id]['03:10'];
    const companion = id === tobyWith ? 'toby' : null;
    return { place, with: companion, text: '' };
  };
  for (const id of ids) claims[id] = truthful(id);
  claims.toby = { place: actual.toby['03:10'], with: tobyWith, text: '' };
  // Thorne and Mercer were arguing over the intercom at 03:10 — if both are innocent.
  if (thorneMercerCall) {
    claims.thorne.with = 'mercer';
    claims.mercer.with = 'thorne';
  }
  // The saboteur claims their post. If Toby's been coached, Toby is their alibi.
  claims[saboteur] = { place: POST[saboteur], with: coached ? 'toby' : null, text: '' };
  if (coached) claims.toby = { place: POST[saboteur], with: saboteur, text: '' };

  const n = CREW;
  const at = (p: Place) => PLACE_NAME[p];
  claims.thorne.text =
    claims.thorne.with === 'mercer'
      ? 'On the bridge. Arguing with Julian over the intercom about the Bathys classification, if you must know. Then the lockdown hit and I was sealed in for forty minutes.'
      : claims.thorne.with === 'toby'
        ? 'On the bridge. Toby was with me — running numbers for me. Ask him.'
        : `On the bridge. Alone. ${saboteur === 'mercer' ? 'I was trying to raise the Bio-Lab — Julian never answered.' : 'Then the lockdown, and forty minutes of dark.'}`;
  claims.sato.text =
    claims.sato.with === 'toby'
      ? 'Core control, babysitting the turbines. Toby was with me — he likes the warm side of the station.'
      : 'Core control. Alone, like every night shift. The console logs will show me logged in.';
  claims.mercer.text =
    claims.mercer.with === 'thorne'
      ? 'In the lab. On the intercom with Thorne — he was trying to bury my work. Then the floor jumped.'
      : claims.mercer.with === 'toby'
        ? 'In the lab. The boy was with me. Toby. He was... holding a sample tray.'
        : `In the lab. With the specimens. ${saboteur === 'thorne' ? 'I tried calling the bridge — nobody answered.' : 'Alone.'}`;
  claims.sparks.text =
    claims.sparks.with === 'toby'
      ? 'At my desk in Comms. Toby was there, eating my crackers. Cameras on, feeds clean.'
      : `At my desk in Comms, watching feeds. ${sparksCoffee ? 'Ran down to the galley for coffee around three. Back by ten past.' : 'Alone. Cameras are my company.'}`;
  claims.rostova.text =
    claims.rostova.with === 'toby'
      ? 'In the MedBay. Toby came in with a headache around three and stayed. I gave him a sweet. He\'s twelve, emotionally.'
      : 'In the MedBay, restocking. I\'d looked in on Julian just before three. Then the blast.';
  claims.toby.text = coached
    ? `I was with ${n[saboteur].short}! In ${at(POST[saboteur])}. The whole time. ${n[saboteur].short} can tell you. ...Can I go?`
    : `With ${n[tobyWith].short}, in ${at(POST[tobyWith])}. Before that I was in the galley. ${tobyWith === 'rostova' ? 'I had a headache.' : 'I didn\'t want to be alone.'}`;
  claims.bram.text = 'UNIT-04 LOCATION LOG: 02:55 DOCK · 03:09 DOCK · 03:10 ATRIUM · 03:20 ATRIUM. BUFFER INTEGRITY: 29%.';

  // ---- sightings ----
  for (const id of ids) sightings[id] = 'Nobody. I was where I said I was.';
  sightings.thorne = 'Nobody — the bridge has no window onto anything. That\'s rather the point of a bridge.';
  sightings.sato = 'Nobody came through the Core. Somebody cut the E-2 conduit after the blast, though — I felt the relay drop at about quarter past.';
  sightings.mercer =
    saboteur === 'mercer'
      ? 'I saw nothing. I hear nothing. I study things that live in the dark — I am used to not looking.'
      : `Someone came through B-2 just before the blast. Straight past my office toward the vault hatch. I saw ${g.vague} through the glass. I didn't — I didn't go out.`;
  sightings.rostova = 'Julian, at about five to three — through the glass, pacing. Nobody else. I was in the MedBay after that.';
  sightings.sparks =
    glimpser === 'sparks'
      ? `On my coffee run, about five past: someone crossing the Atrium toward the West bulkhead, carrying something heavy. Couldn't see a face. Just ${g.vague}.`
      : 'Feeds only, and two of them went to static right before the blast. Somebody looped my cameras. Somebody who knew how.';
  sightings.toby = coached
    ? `I — I saw ${n[framed].short}. Near the dock. Around three. That's what I saw.`
    : glimpser === 'toby'
      ? `Someone went past the galley around five past three, fast, carrying something. I only saw ${g.vague}. I didn't say anything. I'm sorry.`
      : 'Nobody. I was with someone. I keep saying.';
  sightings.bram = 'CORRIDOR LOG PARTIAL. 03:09:44 DOCK ACCESS · ID [CORRUPTED] · CARRYING CYLINDRICAL OBJECT 4.1 KG. FULL RECOVERY REQUIRES COMMS UPLINK.';
  // The saboteur points at someone else.
  const frameLine = `If you want my opinion, ask ${n[framed].short} where they were. I saw ${n[framed].short} heading toward the dock not long before the blast.`;
  sightings[saboteur] = saboteur === 'mercer' ? `${frameLine} I notice these things. People think I don't.` : frameLine;

  const result: Night = { saboteur, actual, coached, tobyWith, framed, glimpser, claims, sightings };
  cache.set(key, result);
  return result;
}

/** Statement check for the dossier: is a heard alibi backed up, contradicted, or nobody's said yet? */
export type Verdict = 'corroborated' | 'contradicted' | 'unconfirmed';

export function verdict(nt: Night, id: CrewId, heard: (id: CrewId) => boolean): { verdict: Verdict; why: string } {
  const c = nt.claims[id];
  if (!c.with) return { verdict: 'unconfirmed', why: 'No one to vouch for it.' };
  if (!heard(c.with)) return { verdict: 'unconfirmed', why: `Ask ${CREW[c.with].short}.` };
  const other = nt.claims[c.with];
  if (other.with === id) {
    // Two people backing each other — unless a third heard statement puts one of them elsewhere.
    for (const x of Object.keys(nt.claims) as CrewId[]) {
      if (x === id || x === c.with || !heard(x)) continue;
      if (nt.claims[x].with === c.with) return { verdict: 'contradicted', why: `${CREW[x].short} says ${CREW[c.with].short} was with them.` };
      if (nt.claims[x].with === id) return { verdict: 'contradicted', why: `${CREW[x].short} says ${CREW[id].short} was with them.` };
    }
    return { verdict: 'corroborated', why: `${CREW[c.with].short} backs it up.` };
  }
  return { verdict: 'contradicted', why: other.with ? `${CREW[c.with].short} says they were with ${CREW[other.with].short}.` : `${CREW[c.with].short} says they were alone.` };
}
