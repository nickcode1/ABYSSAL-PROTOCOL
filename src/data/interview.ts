import type { GameState } from '../state/GameState';
import { CREW, type CrewId } from './crew';
import type { Choice, DialogueTree, DNode } from './dialogue';
import { night, PLACE_NAME } from './night';
import { Endgame, type EventId } from '../story/Endgame';

/** The run's simulated night, for the current state. */
export const nightOf = (s: GameState) => night(s.run.seed, s.run.saboteur);

/** Flags recording which statements the player has actually heard (the dossier reads these). */
export const heardAlibi = (id: CrewId) => `heard_alibi_${id}`;
export const heardSeen = (id: CrewId) => `heard_seen_${id}`;

const REFUSE_BELOW = -6;

const REFUSALS: Record<CrewId, string> = {
  thorne: "I don't answer to a contractor. Not about that.",
  sato: "You've burned that bridge. Ask someone who likes you.",
  mercer: 'No. No more questions. Go away from the glass.',
  sparks: "Interrogate me after you've earned it. Not before.",
  rostova: "I'll answer that when you stop treating this like a cross-examination.",
  toby: "I — I don't want to talk to you.",
  bram: 'QUERY DENIED. TRUST METRIC BELOW THRESHOLD.',
};

/** "Where were you / did you see anyone" for every crew member, plus pressing Toby on a contradiction. */
function interviewNodes(id: CrewId): Record<string, DNode> {
  const nodes: Record<string, DNode> = {
    q_alibi: {
      speaker: id,
      mood: 'guarded',
      text: (s) => nightOf(s).claims[id].text,
      effects: [
        { type: 'flag', flag: heardAlibi(id) },
        {
          type: 'note',
          id: `alibi_${id}`,
          title: `Statement: ${CREW[id].short}`,
          text: (s) => {
            const c = nightOf(s).claims[id];
            return `${CREW[id].short} says they were in ${PLACE_NAME[c.place]} from 03:00 to 03:15${c.with ? `, with ${CREW[c.with].short}` : ', alone'}.`;
          },
        },
      ],
      next: 'hub',
    },
    q_seen: {
      speaker: id,
      text: (s) => nightOf(s).sightings[id],
      effects: [
        { type: 'flag', flag: heardSeen(id) },
        { type: 'note', id: `seen_${id}`, title: `What ${CREW[id].short} saw`, text: (s) => `${CREW[id].short}: "${nightOf(s).sightings[id]}"` },
      ],
      next: 'hub',
    },
    ...Object.fromEntries(
      (['ev1', 'ev2'] as EventId[]).map((ev) => [
        `q_${ev}`,
        {
          speaker: id,
          text: (s: GameState) => Endgame.witnessLine(s, id, ev),
          effects: [
            { type: 'flag', flag: `heard_${ev}_${id}` },
            {
              type: 'note',
              id: `${ev}_${id}`,
              title: `${CREW[id].short} on the ${ev === 'ev1' ? 'scrubber' : 'clamps'}`,
              text: (s: GameState) => `${CREW[id].short}: "${Endgame.witnessLine(s, id, ev)}"`,
            },
          ],
          next: 'hub',
        } as DNode,
      ]),
    ),
    q_refuse: {
      speaker: id,
      mood: 'angry',
      text: REFUSALS[id],
      next: null,
    },
  };
  if (id === 'toby') {
    nodes.q_press_soft = {
      speaker: 'toby',
      mood: 'nervous',
      text: (s) => {
        const n = nightOf(s);
        return `...${CREW[n.saboteur].short} told me to say it. Said if anyone asked, I was with them, and that it would keep me safe. I was really with ${CREW[n.tobyWith].short}. I'm sorry. I'm so sorry.`;
      },
      effects: [
        { type: 'flag', flag: 'toby_recanted' },
        { type: 'trust', npc: 'toby', amount: 4 },
        {
          type: 'note',
          id: 'toby_recant',
          title: 'Toby recants',
          text: (s) => {
            const n = nightOf(s);
            return `Toby admitted ${CREW[n.saboteur].short} coached him to give them an alibi. He was really with ${CREW[n.tobyWith].short}. ${CREW[n.saboteur].short} had no reason to need one — unless they weren't where they claimed.`;
          },
        },
      ],
      next: null,
    };
    nodes.q_press_hold = {
      speaker: 'toby',
      mood: 'nervous',
      text: (s) => `I was with ${CREW[nightOf(s).saboteur].short}. I was. Please stop asking.`,
      effects: [{ type: 'flag', flag: 'toby_pressed' }],
      next: null,
    };
    nodes.q_press_hard = {
      speaker: 'toby',
      mood: 'nervous',
      text: (s) => {
        const n = nightOf(s);
        return `OKAY! Okay. ${CREW[n.saboteur].short} told me to say it. I was with ${CREW[n.tobyWith].short}. ...Are you happy? Everyone yells at me.`;
      },
      effects: [
        { type: 'flag', flag: 'toby_recanted' },
        { type: 'flag', flag: 'toby_cold' },
        { type: 'trust', npc: 'toby', amount: -8 },
        { type: 'trait', trait: 'pressure', amount: 2 },
        {
          type: 'note',
          id: 'toby_recant',
          title: 'Toby recants (under pressure)',
          text: (s) => {
            const n = nightOf(s);
            return `I pushed Toby until he broke: ${CREW[n.saboteur].short} coached him into a false alibi. He was really with ${CREW[n.tobyWith].short}. He won't look at me now.`;
          },
        },
      ],
      next: null,
    };
  }
  return nodes;
}

/** Interview choices offered from each crew member's conversation hub. */
function interviewChoices(id: CrewId): Choice[] {
  const ok = (s: GameState) => s.chronicle.trustOf(id) >= REFUSE_BELOW;
  const no = (s: GameState) => !ok(s);
  const choices: Choice[] = [
    { text: 'Where were you when the blast hit?', tone: 'suspicious', ifNotFlag: heardAlibi(id), when: ok, next: 'q_alibi' },
    { text: 'Where were you when the blast hit?', tone: 'suspicious', ifNotFlag: heardAlibi(id), when: no, next: 'q_refuse' },
    { text: 'Did you see anyone moving around that night?', tone: 'pragmatic', ifNotFlag: heardSeen(id), when: ok, next: 'q_seen' },
    { text: 'Did you see anyone moving around that night?', tone: 'pragmatic', ifNotFlag: heardSeen(id), when: no, next: 'q_refuse' },
    { text: 'Did you see anyone near the scrubber before it failed?', tone: 'suspicious', ifFlag: 'ev1_fired', ifNotFlag: `heard_ev1_${id}`, when: ok, next: 'q_ev1' },
    { text: 'Did you see anyone at dock control before the clamps locked?', tone: 'suspicious', ifFlag: 'ev2_fired', ifNotFlag: `heard_ev2_${id}`, when: ok, next: 'q_ev2' },
  ];
  if (id === 'toby') {
    // Only once the contradiction is on the table: Toby's story and his real companion's story disagree.
    const caught = (s: GameState) => {
      const n = nightOf(s);
      return n.coached && s.has(heardAlibi('toby')) && s.has(heardAlibi(n.tobyWith)) && !s.has('toby_recanted');
    };
    choices.unshift(
      {
        text: (s) => `${CREW[nightOf(s).tobyWith].short} says you were with them, Toby. You're not in trouble.`,
        tone: 'empathetic',
        when: (s) => caught(s) && s.chronicle.trustOf('toby') >= 3,
        next: 'q_press_soft',
      },
      {
        text: (s) => `${CREW[nightOf(s).tobyWith].short} says you were with them, Toby. You're not in trouble.`,
        tone: 'empathetic',
        when: (s) => caught(s) && s.chronicle.trustOf('toby') < 3,
        next: 'q_press_hold',
      },
      { text: 'You lied to me about where you were. Who told you to?', tone: 'blunt', when: caught, next: 'q_press_hard' },
    );
  }
  return choices;
}

/**
 * Splice the interview into every crew tree: the questions appear in each
 * person's repeat (hub) node, and answers return to that hub.
 */
export function addInterviews(trees: Partial<Record<CrewId, DialogueTree>>): void {
  for (const id of Object.keys(trees) as CrewId[]) {
    const tree = trees[id]!;
    const hub = tree.nodes.repeat;
    if (!hub) continue;
    Object.assign(tree.nodes, interviewNodes(id));
    tree.nodes.hub = hub;
    const questions = interviewChoices(id);
    if (hub.choices) hub.choices = [...questions, ...hub.choices];
    else {
      hub.choices = [...questions, { text: 'Nothing for now.', next: null }];
      delete hub.next;
    }
  }
}
