import type { GameState } from '../state/GameState';
import type { Trait } from '../state/Chronicle';
import type { CrewId } from './crew';
import { bram, mercer, rostova, sparks } from './dialogueWings';
import { addInterviews } from './interview';

/**
 * Dialogue is pure data. Lines can be functions of GameState so the same tree
 * reads differently depending on the run's hidden truth (who the saboteur is)
 * and on how the player has behaved so far.
 */
export type Text = string | ((s: GameState) => string);

/** Tone is never shown to the player — it is how the game reads them. */
export type Tone = 'empathetic' | 'blunt' | 'suspicious' | 'pragmatic' | 'joking';

export const TONE_TRAITS: Record<Tone, Partial<Record<Trait, number>>> = {
  empathetic: { empathy: 2 },
  blunt: { pressure: 2 },
  suspicious: { suspicion: 2 },
  pragmatic: { diligence: 1 },
  joking: { levity: 2 },
};

export type Effect =
  | { type: 'flag'; flag: string }
  | { type: 'note'; id: string; title: string; text: Text }
  | { type: 'objective'; text: string }
  | { type: 'trust'; npc: CrewId; amount: number }
  | { type: 'trait'; trait: Trait; amount: number }
  | { type: 'stage'; reason: string };

export interface Choice {
  text: Text;
  next: string | null;
  tone?: Tone;
  effects?: Effect[];
  ifFlag?: string;
  ifNotFlag?: string;
  /** Arbitrary condition (trust thresholds, run truth, …). */
  when?: (s: GameState) => boolean;
}

export interface DNode {
  speaker: CrewId | 'vance';
  text: Text;
  /** Optional mood shown as an emote above the speaker's portrait. */
  mood?: 'neutral' | 'tired' | 'nervous' | 'angry' | 'warm' | 'guarded';
  choices?: Choice[];
  next?: string | null;
  effects?: Effect[];
}

export interface DialogueTree {
  npc: CrewId;
  start: (s: GameState) => string;
  nodes: Record<string, DNode>;
}

// ---------------------------------------------------------------------------
// DR. ARIS THORNE — Station Director
// ---------------------------------------------------------------------------
const thorne: DialogueTree = {
  npc: 'thorne',
  start: (s) => {
    if (!s.has('met_thorne')) return 'intro';
    if (s.has('scanned_thorne') && !s.has('thorne_scan_raised')) return 'scan_raised';
    if (s.has('sub_charged') && !s.has('code_alpha')) return 'alpha';
    if (s.has('core_online') && !s.has('m2_reported')) return 'after_core';
    if (s.has('m2_reported') && !s.has('rostova_released') && !s.has('thorne_west')) return 'west_hint';
    if (s.has('console_checked') && !s.has('thorne_after_console')) return 'after_console';
    if (s.has('saw_cut_conduit') && !s.has('thorne_conduit')) return 'after_console';
    return 'repeat';
  },
  nodes: {
    intro: {
      speaker: 'thorne',
      mood: 'tired',
      text: "You're the salvage contractor. So the ping actually reached someone. ...Wonderful. And now you're as stuck as the rest of us.",
      effects: [{ type: 'flag', flag: 'met_thorne' }],
      choices: [
        { text: 'Are you hurt? What happened down here?', tone: 'empathetic', next: 'what_happened', effects: [{ type: 'trust', npc: 'thorne', amount: 5 }] },
        { text: "My tether's been cut. I need a way off this station.", tone: 'blunt', next: 'way_off' },
        {
          text: "That ping was automated. Why didn't anyone send a manual call?",
          tone: 'suspicious',
          next: 'why_auto',
          effects: [{ type: 'trust', npc: 'thorne', amount: -4 }],
        },
      ],
    },
    what_happened: {
      speaker: 'thorne',
      mood: 'tired',
      text: 'A seismic charge— a seismic *event*. The trench wall shifted and half the relays went with it. I was on the Command Bridge. Locked in. Forty minutes.',
      next: 'bridge',
    },
    bridge: {
      speaker: 'thorne',
      text: 'When the doors released I came straight here. Seven of us left. Eight if you count Bram. Nine, now, with you.',
      choices: [
        { text: "What's the fastest way to get everyone out?", tone: 'pragmatic', next: 'way_off' },
        {
          text: "You said 'seismic charge.' Charges are planted.",
          tone: 'suspicious',
          next: 'slip',
          effects: [
            { type: 'trust', npc: 'thorne', amount: -3 },
            {
              type: 'note',
              id: 'thorne_slip',
              title: "Thorne's slip",
              text: "Thorne called the quake a 'seismic charge', then corrected himself. Exhaustion — or something he knows?",
            },
          ],
        },
        { text: 'Forty minutes alone in the dark. That must have been awful.', tone: 'empathetic', next: 'awful', effects: [{ type: 'trust', npc: 'thorne', amount: 8 }] },
      ],
    },
    why_auto: {
      speaker: 'thorne',
      mood: 'guarded',
      text: "Because the comms array is in the North Wing and the North Wing is sealed. The automated beacon was all we had. Ask Sparks if you don't believe me — they guard that array like it's their firstborn.",
      effects: [{ type: 'note', id: 'north_sealed', title: 'North Wing sealed', text: 'Comms array is behind the sealed North bulkhead. Sparks (security) is responsible for it.' }],
      next: 'way_off',
    },
    slip: {
      speaker: 'thorne',
      mood: 'angry',
      text: "...A figure of speech. I've been awake for thirty hours, contractor. Choose your words carefully when you've had that little sleep, and I'll choose mine.",
      next: 'way_off',
    },
    awful: {
      speaker: 'thorne',
      mood: 'warm',
      text: '...It was. Thank you. Nobody else has asked.',
      next: 'way_off',
    },
    way_off: {
      speaker: 'thorne',
      text: 'There is one submersible left, in the South Dock. Launching it takes three override codes and a fuelled ballast system. I hold one code. Sato and Mercer hold the others.',
      effects: [
        { type: 'note', id: 'escape_plan', title: 'The escape sub', text: 'One sub left in the South Dock. Needs 3 override codes (Thorne: Alpha, Sato: Beta, Mercer: Gamma) and fuelled ballast.' },
      ],
      choices: [
        { text: "Then give me yours and I'll get the other two.", tone: 'blunt', next: 'give_code', effects: [{ type: 'flag', flag: 'asked_thorne_code' }] },
        { text: "What's stopping you from launching it yourself?", tone: 'suspicious', next: 'stopping' },
        { text: 'Where do I start?', tone: 'pragmatic', next: 'start' },
      ],
    },
    give_code: {
      speaker: 'thorne',
      mood: 'guarded',
      text: "Not yet. Not until the sub has power and I know who's getting on it. Forgive me — you're a stranger who arrived ten minutes before the walls started screaming.",
      next: 'start',
    },
    stopping: {
      speaker: 'thorne',
      text: (s) =>
        s.isSaboteur('thorne')
          ? 'Power. The East relays are dead; without the geothermal core nothing below this deck moves. And the crew. I— I need to know who is still... accounted for.'
          : "Power. The East relays are dead; without the geothermal core nothing below this deck moves. And Sato is still out there. I won't leave her.",
      next: 'start',
    },
    start: {
      speaker: 'thorne',
      text: "The status console by the north wall. It'll tell you what's still alive on this station. Then the East Wing — Mira Sato went to restart the core. We lost contact an hour ago.",
      effects: [{ type: 'flag', flag: 'thorne_briefed' }],
      next: null,
    },
    after_console: {
      speaker: 'thorne',
      mood: 'tired',
      text: "You've seen it, then. The East bulkhead servo is dead. If Sato were here she'd have it open in a minute. ...She isn't.",
      effects: [{ type: 'flag', flag: 'thorne_after_console' }],
      choices: [
        { text: "We'll find her.", tone: 'empathetic', next: null, effects: [{ type: 'trust', npc: 'thorne', amount: 3 }] },
        {
          text: 'The conduit to the East Wing was cut. Clean edges. Not blast damage.',
          tone: 'suspicious',
          ifFlag: 'saw_cut_conduit',
          ifNotFlag: 'thorne_conduit',
          next: 'conduit',
          effects: [{ type: 'flag', flag: 'thorne_conduit' }],
        },
        { text: 'Nothing. Just checking in.', next: null },
      ],
    },
    conduit: {
      speaker: 'thorne',
      mood: 'guarded',
      text: (s) =>
        s.isSaboteur('thorne')
          ? "Cut? ...Debris does strange things under six hundred atmospheres. Don't go spreading theories in front of the crew. Panic is a hull breach of its own."
          : "Cut. ...Then someone on this station wanted the East Wing isolated. Keep that between us until we know who. Please.",
      effects: [
        {
          type: 'note',
          id: 'thorne_conduit_reaction',
          title: "Thorne on the cut conduit",
          text: (s) =>
            s.isSaboteur('thorne')
              ? 'Thorne dismissed the cut conduit as debris damage and asked me not to tell the crew.'
              : 'Thorne accepted the conduit was cut deliberately and asked me to keep it quiet.',
        },
      ],
      next: null,
    },
    scan_raised: {
      speaker: 'thorne',
      mood: 'angry',
      text: 'Before you say anything — I saw that scanner sweep across me. My heart rate is elevated because the ocean is trying to get in. Ask next time.',
      effects: [{ type: 'flag', flag: 'thorne_scan_raised' }],
      choices: [
        { text: "You're right. I'm sorry.", tone: 'empathetic', next: 'repeat', effects: [{ type: 'trust', npc: 'thorne', amount: 4 }] },
        { text: 'Everyone gets scanned. No exceptions.', tone: 'blunt', next: 'repeat', effects: [{ type: 'trait', trait: 'invasive', amount: 1 }] },
      ],
    },
    after_core: {
      speaker: 'thorne',
      mood: 'warm',
      text: (s) =>
        s.has('sato_freed')
          ? "You found Mira. ...And the core's breathing again. I felt the deck warm under my feet."
          : "The core's running. But Sato — you didn't bring her back? ...You left her down there?",
      effects: [{ type: 'flag', flag: 'm2_reported' }],
      choices: [
        { text: 'Sato gave me Override Code Beta.', tone: 'pragmatic', ifFlag: 'code_beta', next: 'beta' },
        {
          text: 'A bulkhead slammed shut the moment the core came back. Where were you?',
          tone: 'suspicious',
          next: 'where',
          effects: [{ type: 'trust', npc: 'thorne', amount: -3 }],
        },
        { text: 'Is everyone okay up here?', tone: 'empathetic', next: 'okay', effects: [{ type: 'trust', npc: 'thorne', amount: 4 }] },
      ],
    },
    beta: {
      speaker: 'thorne',
      text: (s) =>
        s.isSaboteur('thorne')
          ? 'Good. Good. ...Keep it somewhere safe. Somewhere I could find it, if — if something were to happen to you.'
          : "Two to go, then. Mine — when the sub has power. Mercer's — when we can reach the Bio-Lab.",
      next: null,
    },
    where: {
      speaker: 'thorne',
      mood: 'guarded',
      text: (s) =>
        s.isSaboteur('thorne')
          ? 'Here. With Toby. Ask him. ...Ask him.'
          : "Here, watching Toby count rivets. The bulkhead was in the North Wing — Sparks's side of the station.",
      effects: [
        {
          type: 'note',
          id: 'thorne_where_surge',
          title: 'Thorne during the surge',
          text: (s) =>
            s.isSaboteur('thorne')
              ? 'Thorne says he was in the Atrium with Toby when the bulkhead sealed. He repeated "ask him" twice.'
              : 'Thorne says he was in the Atrium with Toby when the bulkhead sealed. Says it was in the North Wing.',
        },
      ],
      next: null,
    },
    okay: {
      speaker: 'thorne',
      mood: 'warm',
      text: 'As okay as anyone can be six kilometres down. Thank you for asking. Again.',
      next: null,
    },
    alpha: {
      speaker: 'thorne',
      mood: 'tired',
      text: (s) =>
        s.isSaboteur('thorne')
          ? "The sub has power. Then here — Alpha. Keyed. ...We're leaving together, contractor. All of us. That's how this ends."
          : s.chronicle.trustOf('thorne') >= 0
            ? 'She has power. I said I would, so — Alpha. Keyed. Get them home, Vance. Get them all home.'
            : "Power's up. Fine. Alpha. Don't make me regret it.",
      effects: [
        { type: 'flag', flag: 'code_alpha' },
        { type: 'note', id: 'code_alpha', title: 'Override Code Alpha', text: 'Thorne keyed Override Code Alpha into my suit once the sub had power.' },
      ],
      next: null,
    },
    west_hint: {
      speaker: 'thorne',
      text: "Julian Mercer has the last code I can't give you myself. He's in the West Wing — and Elena sealed it. Quarantine. If anyone can talk her into running the decon, it might as well be you. The intercom's by the west bulkhead.",
      effects: [
        { type: 'flag', flag: 'thorne_west' },
        { type: 'note', id: 'west_hint', title: 'Code Gamma', text: 'Mercer (West Wing, Bio-Lab) holds Override Code Gamma. Rostova sealed the wing — try the W-1 intercom by the west bulkhead.' },
      ],
      next: null,
    },
    repeat: {
      speaker: 'thorne',
      text: (s) =>
        s.has('north_power')
          ? 'Sparks is out? And the comms array... gutted. Of course it is. Of course.'
          : s.has('dock_drained')
            ? "You drained the dock. The sub's sitting dry in her cradle — I can see her on the status board. We're close."
            : s.has('has_suit')
              ? "You've been outside? In the trench? ...Mira will want to know how the hull looks."
              : s.has('m2_reported')
                ? 'The West Wing. Elena and Julian. Then we see about the dock.'
                : s.has('console_checked')
                  ? 'The East Wing, contractor. Everything below this deck depends on that core.'
                  : 'The status console by the north wall. Then the East Wing.',
      next: null,
    },
  },
};

// ---------------------------------------------------------------------------
// TOBY LIN — Junior Technician
// ---------------------------------------------------------------------------
const toby: DialogueTree = {
  npc: 'toby',
  start: (s) => {
    if (!s.has('met_toby')) return 'intro';
    if (s.has('scanned_toby') && !s.has('toby_scan_raised')) return 'scan_raised';
    if (s.has('toby_cold')) return 'cold_repeat';
    return 'repeat';
  },
  nodes: {
    intro: {
      speaker: 'toby',
      mood: 'nervous',
      text: "Oh! Oh — you're real. Sorry. I thought — sorry. Toby. Toby Lin, junior tech. Are you here to get us out?",
      effects: [{ type: 'flag', flag: 'met_toby' }],
      choices: [
        { text: "That's the plan. Stay close and you'll be fine.", tone: 'empathetic', next: 'reassured', effects: [{ type: 'trust', npc: 'toby', amount: 8 }] },
        { text: "I'm here to get me out. You're welcome to tag along.", tone: 'blunt', next: 'hurt', effects: [{ type: 'trust', npc: 'toby', amount: -6 }] },
        { text: 'Where were you when the blast hit?', tone: 'suspicious', next: 'alibi', effects: [{ type: 'trust', npc: 'toby', amount: -2 }] },
      ],
    },
    reassured: {
      speaker: 'toby',
      mood: 'warm',
      text: "Okay. Okay, good. I'll stick near Director Thorne. He knows what he's doing. ...Mostly.",
      next: 'gossip',
    },
    hurt: {
      speaker: 'toby',
      mood: 'nervous',
      text: "Right. Sure. That's... fine. I've got, um. A filter to check.",
      effects: [{ type: 'flag', flag: 'toby_cold' }],
      next: null,
    },
    alibi: {
      speaker: 'toby',
      mood: 'nervous',
      text: 'Me? I was here! In the Atrium, re-seating fuses for Sparks. Bram saw me — ask Bram! Bram logs everything.',
      effects: [{ type: 'note', id: 'toby_alibi', title: "Toby's alibi", text: 'Toby says he was in the Atrium re-seating fuses for Sparks during the blast. Claims Bram can confirm.' }],
      next: 'gossip',
    },
    gossip: {
      speaker: 'toby',
      text: "Can I tell you something? Before the quake I heard arguing in the Bio-Lab. Dr. Mercer and somebody — I couldn't see who. Mercer's been jumpy ever since.",
      effects: [
        { type: 'note', id: 'toby_argument', title: 'Argument in the Bio-Lab', text: 'Toby overheard Mercer arguing with someone in the Bio-Lab shortly before the blast. Didn’t see who.' },
      ],
      choices: [
        { text: 'Thanks, Toby. That helps.', tone: 'pragmatic', next: null, effects: [{ type: 'trust', npc: 'toby', amount: 2 }] },
        { text: "Or you're pointing me at Mercer so I don't look at you.", tone: 'suspicious', next: 'defensive', effects: [{ type: 'trust', npc: 'toby', amount: -5 }] },
        { text: 'Scientists arguing. Truly the darkest secret on the station.', tone: 'joking', next: 'laugh', effects: [{ type: 'trust', npc: 'toby', amount: 5 }] },
      ],
    },
    laugh: {
      speaker: 'toby',
      mood: 'warm',
      text: 'Ha — heh. Yeah. Okay. Thanks. I needed that.',
      next: null,
    },
    defensive: {
      speaker: 'toby',
      mood: 'angry',
      text: "I — no! I'm just telling you what I heard! Forget it. Forget I said anything.",
      effects: [{ type: 'flag', flag: 'toby_cold' }],
      next: null,
    },
    scan_raised: {
      speaker: 'toby',
      mood: 'nervous',
      text: 'Were you... scanning me before? Is something wrong with me? Is it the air? Be honest.',
      effects: [{ type: 'flag', flag: 'toby_scan_raised' }],
      choices: [
        { text: "You're fine. Just a routine check. Sorry for not asking.", tone: 'empathetic', next: null, effects: [{ type: 'trust', npc: 'toby', amount: 4 }] },
        { text: "Your heart's racing. Something you want to tell me?", tone: 'suspicious', next: 'defensive' },
      ],
    },
    repeat: {
      speaker: 'toby',
      text: "I'm sticking close to the Director. Shout if you need a hand with anything technical. Small, technical things.",
      choices: [
        {
          text: 'Do you know the code for the maintenance closet?',
          ifFlag: 'closet_seen',
          ifNotFlag: 'closet_code_known',
          when: (s) => s.chronicle.trustOf('toby') >= 5,
          next: 'closet_yes',
        },
        {
          text: 'Do you know the code for the maintenance closet?',
          ifFlag: 'closet_seen',
          ifNotFlag: 'closet_code_known',
          when: (s) => s.chronicle.trustOf('toby') < 5,
          next: 'closet_no',
        },
        { text: 'Never mind.', next: null },
      ],
    },
    closet_yes: {
      speaker: 'toby',
      mood: 'warm',
      text: (s) => `Sparks's closet? Yeah — it's *${s.secrets.closetCode}*. They swear they change it every week. They don't.`,
      effects: [
        { type: 'flag', flag: 'closet_code_known' },
        { type: 'flag', flag: 'closet_by_toby' },
        { type: 'note', id: 'closet_code', title: 'Closet M-1 code', text: (s) => `Toby gave me the maintenance closet code freely: ${s.secrets.closetCode}.` },
      ],
      next: null,
    },
    closet_no: {
      speaker: 'toby',
      mood: 'nervous',
      text: "That's Sparks's closet. I'm... really not supposed to give that out.",
      choices: [
        {
          text: 'Toby. The station is coming apart. The code. Now.',
          tone: 'blunt',
          next: 'closet_coerced',
          effects: [
            { type: 'trust', npc: 'toby', amount: -12 },
            { type: 'flag', flag: 'toby_coerced' },
          ],
        },
        { text: "What if I promise not to tell Sparks? Pinky swear.", tone: 'joking', next: 'closet_joke', effects: [{ type: 'trust', npc: 'toby', amount: 2 }] },
        {
          text: "Okay. I won't make you. I'll find another way.",
          tone: 'empathetic',
          next: null,
          effects: [{ type: 'trust', npc: 'toby', amount: 4 }],
        },
      ],
    },
    closet_coerced: {
      speaker: 'toby',
      mood: 'angry',
      text: (s) => `...*${s.secrets.closetCode}*. It's ${s.secrets.closetCode}. You didn't have to— forget it.`,
      effects: [
        { type: 'flag', flag: 'closet_code_known' },
        { type: 'flag', flag: 'closet_by_toby' },
        { type: 'flag', flag: 'toby_cold' },
        { type: 'note', id: 'closet_code', title: 'Closet M-1 code', text: (s) => `I pressured Toby into giving up the closet code: ${s.secrets.closetCode}.` },
      ],
      next: null,
    },
    closet_joke: {
      speaker: 'toby',
      mood: 'warm',
      text: (s) => `...Pfft. Fine. *${s.secrets.closetCode}*. You didn't hear it from me.`,
      effects: [
        { type: 'flag', flag: 'closet_code_known' },
        { type: 'flag', flag: 'closet_by_toby' },
        { type: 'note', id: 'closet_code', title: 'Closet M-1 code', text: (s) => `Toby slipped me the closet code after a bad joke: ${s.secrets.closetCode}.` },
      ],
      next: null,
    },
    cold_repeat: {
      speaker: 'toby',
      mood: 'guarded',
      text: '...Busy.',
      choices: [
        {
          text: 'Toby — I was out of line earlier. I need your help.',
          tone: 'empathetic',
          next: 'thaw',
          effects: [
            { type: 'trust', npc: 'toby', amount: 6 },
            { type: 'trait', trait: 'empathy', amount: 1 },
          ],
        },
        { text: 'I need the maintenance closet code, Toby.', tone: 'blunt', ifFlag: 'closet_seen', ifNotFlag: 'closet_code_known', next: 'closet_no' },
        { text: '(Leave him be.)', next: null },
      ],
    },
    thaw: {
      speaker: 'toby',
      mood: 'warm',
      text: '...Okay. Apology accepted. Mostly.',
      next: 'gossip',
    },
  },
};

// ---------------------------------------------------------------------------
// MIRA SATO — Chief Hydro-Engineer (East Wing)
// ---------------------------------------------------------------------------
const giveCode: Effect[] = [
  { type: 'flag', flag: 'code_beta' },
  { type: 'note', id: 'code_beta', title: 'Override Code Beta', text: 'Sato keyed Override Code Beta into my suit. 1 of 3.' },
];

const codeChoices = (text: string, tone?: Tone): Choice[] => [
  { text: 'The sub has power, Mira. We need Beta. Now.', tone: 'pragmatic', ifNotFlag: 'code_beta', when: (s) => s.has('sub_charged') && s.has('sato_withheld'), next: 'code_late' },
  { text, tone, ifNotFlag: 'code_beta', when: (s) => !s.has('core_online'), next: 'code_core_first' },
  { text, tone, ifNotFlag: 'code_beta', when: (s) => s.has('core_online') && s.isSaboteur('sato'), next: 'code_eager' },
  { text, tone, ifNotFlag: 'code_beta', when: (s) => s.has('core_online') && !s.isSaboteur('sato') && s.chronicle.trustOf('sato') >= 0, next: 'code_give' },
  { text, tone, ifNotFlag: 'code_beta', when: (s) => s.has('core_online') && !s.isSaboteur('sato') && s.chronicle.trustOf('sato') < 0, next: 'code_refuse' },
];

const sato: DialogueTree = {
  npc: 'sato',
  start: (s) => {
    if (!s.has('sato_freed')) return 'trapped';
    if (!s.has('met_sato')) return 'intro';
    if (s.has('core_online') && !s.has('sato_after_core')) return 'after_core';
    return 'repeat';
  },
  nodes: {
    trapped: {
      speaker: 'sato',
      mood: 'angry',
      text: "Hey! You — whoever you are — get me out of here! The grate's sealed shut. You'll need a welder.",
      effects: [{ type: 'flag', flag: 'sato_heard' }],
      next: null,
    },
    intro: {
      speaker: 'sato',
      mood: 'tired',
      text: (s) =>
        s.has('closet_by_toby')
          ? "You cut through that? With— that's MY spare welder. ...Toby gave you the closet code, didn't he."
          : "You cut through that? With— that's MY spare welder. From the closet. ...How'd you get in there?",
      effects: [{ type: 'flag', flag: 'met_sato' }],
      choices: [
        { text: 'Are you hurt?', tone: 'empathetic', next: 'hurt', effects: [{ type: 'trust', npc: 'sato', amount: 6 }] },
        { text: 'I need your override code.', tone: 'blunt', next: 'demand', effects: [{ type: 'trust', npc: 'sato', amount: -5 }] },
        { text: 'How did you end up behind a sealed grate?', tone: 'suspicious', next: 'sealed' },
      ],
    },
    hurt: {
      speaker: 'sato',
      mood: 'warm',
      text: 'Burned my hand on a relay and my pride on that grate. I\'ll live. ...Thanks for asking. Nobody down here asks.',
      next: 'sealed',
    },
    demand: {
      speaker: 'sato',
      mood: 'angry',
      text: "Wow. Not even a hello. You're a salvage contractor, right? Figures — you see a station and count the parts.",
      next: 'core_talk',
    },
    sealed: {
      speaker: 'sato',
      text: (s) =>
        s.isSaboteur('sato')
          ? "The grate jammed. Pressure warp — happens down here more than you'd think. Bad luck, that's all."
          : 'I came down to restart the core. Someone sealed the grate behind me. From the *outside*. I heard the torch.',
      effects: [
        {
          type: 'note',
          id: 'sato_sealed',
          title: "Sato's account",
          text: (s) =>
            s.isSaboteur('sato')
              ? 'Sato says her grate "jammed from pressure warp". She brushed it off quickly.'
              : 'Sato says someone sealed her grate from the outside with a torch while she worked on the core.',
        },
      ],
      next: 'core_talk',
    },
    core_talk: {
      speaker: 'sato',
      text: (s) =>
        s.has('core_online')
          ? 'And you got the core breathing again. Fine. I owe you twice.'
          : "The core. Nothing below the hub moves until it's running. Control console's on the north side — just bring it up, I'll watch the temps.",
      choices: [...codeChoices('About your override code...', 'pragmatic'), { text: "I'm on it.", next: null }],
    },
    code_core_first: {
      speaker: 'sato',
      text: 'Core first. Then we talk codes.',
      next: null,
    },
    code_give: {
      speaker: 'sato',
      mood: 'warm',
      text: 'Code Beta. Hold still — keying it into your suit. ...Get us out of here.',
      effects: giveCode,
      next: null,
    },
    code_eager: {
      speaker: 'sato',
      mood: 'warm',
      text: "Beta? Here — keying it in now. We're on the same side, you and me. Remember that when people start pointing fingers.",
      effects: giveCode,
      next: null,
    },
    code_late: {
      speaker: 'sato',
      mood: 'guarded',
      text: "...I still don't trust you. But I trust drowning less. Beta. Keyed.",
      effects: giveCode,
      next: null,
    },
    code_refuse: {
      speaker: 'sato',
      mood: 'guarded',
      text: "Not yet. Not until I know who you're working for. You've been... a lot.",
      effects: [{ type: 'flag', flag: 'sato_withheld' }],
      next: null,
    },
    after_core: {
      speaker: 'sato',
      mood: 'warm',
      text: "Listen to that hum. That's two hundred megawatts saying thank you. ...Something else just tripped upstairs, though. A bulkhead. I felt the pressure change.",
      effects: [{ type: 'flag', flag: 'sato_after_core' }],
      choices: [...codeChoices('About your override code...', 'pragmatic'), { text: 'Stay safe down here.', tone: 'empathetic', next: null, effects: [{ type: 'trust', npc: 'sato', amount: 2 }] }],
    },
    repeat: {
      speaker: 'sato',
      text: (s) =>
        s.has('code_beta')
          ? 'Go. Get everyone to that sub. I\'ll keep the core from cooking us.'
          : s.has('sato_withheld')
            ? 'Prove me wrong about you.'
            : 'Core console, north side. I\'ll watch the temps.',
      choices: [
        {
          text: "Please. We need that code — all of us. I'm sorry for how I came in.",
          tone: 'empathetic',
          ifFlag: 'sato_withheld',
          ifNotFlag: 'code_beta',
          next: 'apology',
          effects: [{ type: 'trust', npc: 'sato', amount: 8 }],
        },
        ...codeChoices('About your override code...', 'pragmatic').map((c) => ({ ...c, ifFlag: undefined })).filter((c) => c.next !== 'code_refuse'),
        { text: 'Later.', next: null },
      ],
    },
    apology: {
      speaker: 'sato',
      text: '...Fine. Apology noted.',
      choices: codeChoices('So — the code?', 'pragmatic'),
    },
  },
};

export const DIALOGUES: Partial<Record<CrewId, DialogueTree>> = { thorne, toby, sato, rostova, mercer, sparks, bram };
addInterviews(DIALOGUES);

export function resolveText(t: Text, s: GameState): string {
  return typeof t === 'function' ? t(s) : t;
}
