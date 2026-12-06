import type { Choice, DialogueTree, Effect, Tone } from './dialogue';

/**
 * Milestone 3a crew: the West Wing's medic and xenobiologist, the North Wing's
 * security officer, and the dock's maintenance automaton. As with the M1/M2
 * trees, tone is never shown: it feeds the Chronicle, and trust gates what
 * people are willing to do for you.
 */

// ---------------------------------------------------------------------------
// DR. ELENA ROSTOVA — Medical Officer
// ---------------------------------------------------------------------------
export const rostova: DialogueTree = {
  npc: 'rostova',
  start: (s) => {
    if (!s.has('rostova_released')) return 'intercom';
    if (!s.has('met_rostova')) return 'intro';
    return 'repeat';
  },
  nodes: {
    intercom: {
      speaker: 'rostova',
      text: "W-1 intercom. This is Dr. Elena Rostova, Medical. ...You're not on my crew list. Identify yourself.",
      choices: [
        { text: 'Vance — salvage contractor. Your beacon brought me down. Are you all right in there?', tone: 'empathetic', next: 'intercom_why', effects: [{ type: 'trust', npc: 'rostova', amount: 5 }] },
        { text: "Open the door. Director's orders.", tone: 'blunt', next: 'intercom_lie', effects: [{ type: 'trust', npc: 'rostova', amount: -3 }] },
        { text: 'Why is the West Wing sealed?', tone: 'pragmatic', next: 'intercom_why' },
      ],
    },
    intercom_lie: {
      speaker: 'rostova',
      mood: 'guarded',
      text: "Aris hasn't given a coherent order since the bridge. ...But you sound like you have a plan, which is more than anyone else down here.",
      next: 'intercom_why',
    },
    intercom_why: {
      speaker: 'rostova',
      text: 'Quarantine Protocol Seven. When the power died, the hydroponic growth went... aggressive. Spores in the air handlers. Julian — Dr. Mercer — locked himself in the lab office, and I sealed the wing behind me.',
      next: 'intercom_cycle',
    },
    intercom_cycle: {
      speaker: 'rostova',
      text: "Main power's back, so I can run the decon cycle. Step into the chamber and wait for the mist. You'll smell lavender — that's the antifungal. Don't breathe it on purpose.",
      effects: [
        { type: 'flag', flag: 'rostova_released' },
        { type: 'note', id: 'west_quarantine', title: 'West Wing quarantine', text: 'Rostova sealed the West Wing under Protocol 7 after the hydroponic growth turned aggressive. Mercer has locked himself in the Bio-Lab office.' },
      ],
      next: null,
    },
    intro: {
      speaker: 'rostova',
      mood: 'warm',
      text: "You made it through decon. Good. Sit — no? Fine. Then hold still and let me look at you.",
      effects: [{ type: 'flag', flag: 'met_rostova' }],
      choices: [
        { text: "I'm fine. Tell me about the growth.", tone: 'pragmatic', next: 'growth' },
        { text: 'You stayed behind for Mercer?', tone: 'empathetic', next: 'stayed', effects: [{ type: 'trust', npc: 'rostova', amount: 4 }] },
        { text: 'Who came through this wing before you sealed it?', tone: 'suspicious', next: 'traffic' },
      ],
    },
    stayed: {
      speaker: 'rostova',
      text: "Someone had to. Julian hasn't been well since the Bathys samples came up. He won't let me in, though. He talks to me through the glass like I'm the specimen.",
      next: 'growth',
    },
    traffic: {
      speaker: 'rostova',
      mood: 'guarded',
      text: (s) =>
        `Before the lock? Julian, obviously. Sparks, after spare fuses — they're always after fuses. And ${s.isSaboteur('thorne') ? 'the Director, twice. He said he was looking for Julian. He didn\'t look for very long.' : 'the Director, once, looking for Julian.'} ...Why?`,
      effects: [
        { type: 'flag', flag: 'asked_west_traffic' },
        {
          type: 'note',
          id: 'west_traffic',
          title: 'West Wing traffic',
          text: (s) => `Rostova: before the quarantine, Mercer, Sparks (fuses) and Thorne (${s.isSaboteur('thorne') ? 'twice, "looking for Mercer", briefly' : 'once, looking for Mercer'}) came through the West Wing.`,
        },
      ],
      next: 'growth',
    },
    growth: {
      speaker: 'rostova',
      text: "Listen, because this part keeps you alive. The vines hate light — put your lamp on them and they pull back. The pods — the fat violet ones — burst when light touches them. Those spores eat your air.",
      effects: [
        { type: 'flag', flag: 'rostova_warned' },
        { type: 'note', id: 'flora_rules', title: 'The overgrowth', text: 'Vines recoil from lamp light and grow back once it leaves. Violet spore pods burst when lit — the cloud drains O₂. Trigger them from a distance, or keep the beam off.' },
      ],
      choices: [
        { text: 'Thank you, Doctor.', tone: 'empathetic', next: null, effects: [{ type: 'trust', npc: 'rostova', amount: 2 }] },
        { text: "Can you get me Mercer's override code?", tone: 'blunt', next: 'no_codes' },
      ],
    },
    no_codes: {
      speaker: 'rostova',
      text: "Override codes don't live on my side of the glass. Talk to Julian. Gently, if you can manage it.",
      next: null,
    },
    repeat: {
      speaker: 'rostova',
      text: (s) => (s.has('has_suit') ? 'Mind your air out there. The trench doesn\'t give second chances.' : 'Lamp on the vines. Off the pods. And be kind to Julian.'),
      choices: [
        { text: "Mercer won't open the dive locker. Can you override it?", ifFlag: 'mercer_refused', ifNotFlag: 'dive_open', when: (s) => s.chronicle.trustOf('rostova') >= 3, next: 'override_yes' },
        { text: "Mercer won't open the dive locker. Can you override it?", ifFlag: 'mercer_refused', ifNotFlag: 'dive_open', when: (s) => s.chronicle.trustOf('rostova') < 3, next: 'override_no' },
        { text: 'Who came through before the lockdown?', ifNotFlag: 'asked_west_traffic', tone: 'suspicious', next: 'traffic' },
        { text: 'Later.', next: null },
      ],
    },
    override_yes: {
      speaker: 'rostova',
      mood: 'tired',
      text: "...Medical override. It's meant for getting injured crew out of sealed rooms. I suppose that's what you are, in a way. W-3 is open. Julian will never forgive me.",
      effects: [
        { type: 'flag', flag: 'rostova_override' },
        { type: 'flag', flag: 'dive_open' },
        { type: 'trust', npc: 'mercer', amount: -4 },
      ],
      next: null,
    },
    override_no: {
      speaker: 'rostova',
      mood: 'guarded',
      text: "I don't know you well enough to break his trust for you. Go back. Try being someone he can talk to.",
      next: null,
    },
  },
};

// ---------------------------------------------------------------------------
// DR. JULIAN MERCER — Xenobiologist (behind the containment glass)
// ---------------------------------------------------------------------------
const gammaGive: Effect[] = [
  { type: 'flag', flag: 'code_gamma' },
  { type: 'note', id: 'code_gamma', title: 'Override Code Gamma', text: 'Mercer keyed Override Code Gamma into my suit through the glass port. 2 of 3.' },
];

const gammaChoices = (text: string, tone?: Tone): Choice[] => [
  { text, tone, ifNotFlag: 'code_gamma', when: (s) => s.isSaboteur('mercer'), next: 'gamma_eager' },
  { text, tone, ifNotFlag: 'code_gamma', when: (s) => !s.isSaboteur('mercer') && (s.chronicle.trustOf('mercer') >= 6 || s.has('promised_bathys')), next: 'gamma_give' },
  { text, tone, ifNotFlag: 'code_gamma', when: (s) => !s.isSaboteur('mercer') && s.chronicle.trustOf('mercer') < 6 && !s.has('promised_bathys') && !s.has('sub_charged'), next: 'gamma_withhold' },
  { text, tone, ifNotFlag: 'code_gamma', when: (s) => !s.isSaboteur('mercer') && s.chronicle.trustOf('mercer') < 6 && !s.has('promised_bathys') && s.has('sub_charged'), next: 'gamma_late' },
];

const openChoices: Choice[] = [
  { text: 'Because Rostova is risking her life in here, and so are you.', tone: 'empathetic', when: (s) => s.chronicle.trustOf('mercer') >= 0, next: 'open_yes', effects: [{ type: 'trust', npc: 'mercer', amount: 3 }] },
  { text: 'Because Rostova is risking her life in here, and so are you.', tone: 'empathetic', when: (s) => s.chronicle.trustOf('mercer') < 0, next: 'open_no' },
  { text: "Because if I don't reach the dock, nobody leaves. You included.", tone: 'pragmatic', when: (s) => s.chronicle.trustOf('mercer') >= 2, next: 'open_yes' },
  { text: "Because if I don't reach the dock, nobody leaves. You included.", tone: 'pragmatic', when: (s) => s.chronicle.trustOf('mercer') < 2, next: 'open_no' },
  { text: "I'll bring you a Bathys sample from outside.", tone: 'pragmatic', next: 'bargain', effects: [{ type: 'trust', npc: 'mercer', amount: 6 }, { type: 'trait', trait: 'curiosity', amount: 1 }] },
  { text: "Because I'll cut it open either way.", tone: 'blunt', next: 'threat', effects: [{ type: 'trust', npc: 'mercer', amount: -6 }] },
];

export const mercer: DialogueTree = {
  npc: 'mercer',
  start: (s) => {
    if (!s.has('met_mercer')) return 'intro';
    if (s.has('mercer_refused') && !s.has('dive_open')) return 'refused_repeat';
    return 'repeat';
  },
  nodes: {
    intro: {
      speaker: 'mercer',
      mood: 'nervous',
      text: "Don't — stay back from the glass. You've been outside the quarantine. You're carrying everything. ...Who are you? Did Thorne send you? Did he send you for the samples?",
      effects: [{ type: 'flag', flag: 'met_mercer' }],
      choices: [
        { text: "Nobody sent me. I'm trying to get everyone to the sub.", tone: 'empathetic', next: 'sub', effects: [{ type: 'trust', npc: 'mercer', amount: 4 }] },
        { text: 'What is Project Bathys?', tone: 'suspicious', next: 'bathys', effects: [{ type: 'trust', npc: 'mercer', amount: -2 }, { type: 'trait', trait: 'curiosity', amount: 1 }] },
        { text: 'I need the dive locker open. Now.', tone: 'blunt', next: 'demand', effects: [{ type: 'trust', npc: 'mercer', amount: -5 }] },
      ],
    },
    sub: {
      speaker: 'mercer',
      mood: 'nervous',
      text: 'The sub. Yes. Of course. And you need my code for it — Gamma. Everyone always needs something from me.',
      next: 'locker',
    },
    bathys: {
      speaker: 'mercer',
      mood: 'guarded',
      text: (s) =>
        s.isSaboteur('mercer')
          ? 'A routine sediment survey. Core samples. Nothing that would interest a salvage contractor.'
          : 'A living thing. From the trench floor. It shouldn\'t exist and it does, and I am the only one who understands it — and somebody tried to bury it under a hundred tonnes of rock.',
      effects: [
        {
          type: 'note',
          id: 'bathys_mercer',
          title: 'Mercer on Project Bathys',
          text: (s) =>
            s.isSaboteur('mercer')
              ? 'Mercer called Project Bathys "a routine sediment survey". The specimen tanks in his lab say otherwise.'
              : 'Mercer: Project Bathys is a living organism from the trench floor. He believes the blast was meant to bury it.',
        },
      ],
      next: 'locker',
    },
    demand: {
      speaker: 'mercer',
      mood: 'angry',
      text: "Now. NOW. That's what Thorne says. That's what they all say.",
      next: 'locker',
    },
    locker: {
      speaker: 'mercer',
      text: "The dive locker is the only way out of this wing that isn't back through decon. The specimen hardsuit is in there — rated for the trench. ...Why should I open it for you?",
      choices: openChoices,
    },
    open_yes: {
      speaker: 'mercer',
      mood: 'tired',
      text: "...Fine. W-3 is open. Take the suit. It was mine — I won't be using it again. Mind the neck seal; it sticks.",
      effects: [
        { type: 'flag', flag: 'dive_open' },
        { type: 'flag', flag: 'dive_via_mercer' },
      ],
      choices: [...gammaChoices('And Override Code Gamma?', 'pragmatic'), { text: 'Thank you, Julian.', tone: 'empathetic', next: null, effects: [{ type: 'trust', npc: 'mercer', amount: 2 }] }],
    },
    open_no: {
      speaker: 'mercer',
      mood: 'guarded',
      text: "No. I don't know what you are yet.",
      effects: [
        { type: 'flag', flag: 'mercer_refused' },
        { type: 'note', id: 'dive_locked', title: 'Dive locker W-3', text: "Mercer won't release the dive locker. Rostova has a medical override. The lock panel itself might have a weak point — a scanner would show the wiring." },
      ],
      next: null,
    },
    threat: {
      speaker: 'mercer',
      mood: 'angry',
      text: "Then do it. Cut your way in, like everyone else who comes down here. I'm not helping you.",
      effects: [
        { type: 'flag', flag: 'mercer_refused' },
        { type: 'trait', trait: 'pressure', amount: 2 },
        { type: 'note', id: 'dive_locked', title: 'Dive locker W-3', text: "Mercer refused to open the dive locker. Rostova has a medical override — or the lock panel's wiring could be bypassed with the welder (scan it first)." },
      ],
      next: null,
    },
    bargain: {
      speaker: 'mercer',
      mood: 'nervous',
      text: "...A sample. From the coral outcrops past the specimen airlock. Use the sealed canister in the suit's hip pocket. I'll know if you open it. Deal.",
      effects: [
        { type: 'flag', flag: 'promised_bathys' },
        { type: 'note', id: 'bathys_promise', title: 'A promise to Mercer', text: 'I promised Mercer a sample from the trench outcrops in exchange for the dive locker.' },
      ],
      next: 'open_yes',
    },
    gamma_give: {
      speaker: 'mercer',
      text: "Gamma. Keyed through the port. ...If that sub leaves without the specimen, then everything that happened down here was for nothing. Remember that.",
      effects: gammaGive,
      next: null,
    },
    gamma_eager: {
      speaker: 'mercer',
      text: 'Gamma — here, take it. The sooner that sub launches, the better. For all of us. Especially for us.',
      effects: gammaGive,
      next: null,
    },
    gamma_late: {
      speaker: 'mercer',
      mood: 'tired',
      text: "The sub has power. I can hear her from here. ...Gamma. Keyed through the port. Whether the specimen goes with you is your choice now.",
      effects: gammaGive,
      next: null,
    },
    gamma_withhold: {
      speaker: 'mercer',
      mood: 'guarded',
      text: "When the sub is fuelled and I can see it with my own eyes. Not before.",
      effects: [{ type: 'flag', flag: 'mercer_withheld' }],
      next: null,
    },
    sample: {
      speaker: 'mercer',
      mood: 'warm',
      text: "...You actually brought it. Put it in the pass-through. Thank you. I mean that. People don't keep promises down here.",
      effects: [{ type: 'flag', flag: 'bathys_delivered' }],
      choices: gammaChoices('Then — Override Code Gamma?', 'pragmatic').concat([{ text: "You're welcome.", next: null }]),
    },
    refused_repeat: {
      speaker: 'mercer',
      mood: 'guarded',
      text: 'You again.',
      choices: [
        { text: "I'm sorry. I came at you wrong.", tone: 'empathetic', next: 'apology', effects: [{ type: 'trust', npc: 'mercer', amount: 7 }] },
        { text: 'Open the locker, Julian.', tone: 'blunt', next: 'threat', effects: [{ type: 'trust', npc: 'mercer', amount: -2 }] },
        { text: 'Never mind.', next: null },
      ],
    },
    apology: {
      speaker: 'mercer',
      mood: 'nervous',
      text: "...People don't apologise to me down here. They want things. ...Ask me again.",
      choices: openChoices,
    },
    repeat: {
      speaker: 'mercer',
      text: (s) =>
        s.has('has_suit')
          ? (s.has('promised_bathys') ? "You'll bring the sample. You said you would." : 'Go. Before the pods wake up.')
          : s.has('dive_open')
            ? 'The locker is open. The suit is waiting.'
            : 'Still here?',
      choices: [
        { text: 'Your sample. Sealed, like you asked.', tone: 'empathetic', ifFlag: 'bathys_sample', ifNotFlag: 'bathys_delivered', next: 'sample', effects: [{ type: 'trust', npc: 'mercer', amount: 6 }] },
        ...gammaChoices('About Override Code Gamma...', 'pragmatic').map((c) => ({ ...c, ifFlag: 'dive_open' })),
        { text: 'About the dive locker...', ifNotFlag: 'dive_open', next: 'locker' },
        { text: 'Later.', next: null },
      ],
    },
  },
};

// ---------------------------------------------------------------------------
// KAELEN 'SPARKS' REYES — Comms & Security
// ---------------------------------------------------------------------------
export const sparks: DialogueTree = {
  npc: 'sparks',
  start: (s) => {
    if (!s.has('n3_released')) return s.has('sparks_intercom') ? 'intercom_repeat' : 'intercom';
    if (!s.has('met_sparks')) return 'intro';
    if (!s.has('north_power')) return 'power';
    return 'repeat';
  },
  nodes: {
    intercom: {
      speaker: 'sparks',
      mood: 'angry',
      text: "Stop. Don't touch that door. I've got a stun baton and nothing left to lose. ...You're the contractor. The one who restarted the core. The one walking around when N-3 slammed shut on me.",
      choices: [
        { text: "I didn't seal you in. I'm trying to get you out.", tone: 'empathetic', next: 'intercom_release', effects: [{ type: 'trust', npc: 'sparks', amount: 3 }] },
        { text: "If I wanted you dead I'd have left you in there.", tone: 'blunt', next: 'intercom_release', effects: [{ type: 'trust', npc: 'sparks', amount: -2 }] },
        { text: 'Who else had a reason to lock you in?', tone: 'suspicious', next: 'suspects', effects: [{ type: 'trust', npc: 'sparks', amount: 2 }] },
      ],
    },
    suspects: {
      speaker: 'sparks',
      text: (s) =>
        s.isSaboteur('sparks')
          ? "Thorne. It's always Thorne. Clearance five, a locked bridge and forty minutes nobody can account for. Write that down."
          : 'Everyone. Thorne had the clearance. Sato had the tools. Mercer had the motive. And Toby does whatever the last person told him to.',
      effects: [
        {
          type: 'note',
          id: 'sparks_suspects',
          title: "Sparks's suspects",
          text: (s) =>
            s.isSaboteur('sparks')
              ? 'Sparks pointed straight at Thorne — the bridge override, the missing forty minutes — and pushed me to write it down.'
              : 'Sparks suspects everyone: Thorne (clearance), Sato (tools), Mercer (motive), Toby (easily led).',
        },
      ],
      next: 'intercom_release',
    },
    intercom_release: {
      speaker: 'sparks',
      text: "The door's jammed on a manual lock. The release is in Sonar — west end of the archive hall. My cameras are still on paranoid settings and I can't stand them down without main power. So... don't get seen. The drone bites.",
      effects: [
        { type: 'flag', flag: 'sparks_intercom' },
        { type: 'note', id: 'n3_release', title: 'N-3 manual release', text: "Sparks is sealed in Comms & Security behind N-3. The manual release is in the Sonar room at the west end of the archive hall. Cameras and a patrol drone are active — lamp off makes you harder to spot, and the scanner reveals laser tripwires." },
      ],
      next: null,
    },
    intercom_repeat: {
      speaker: 'sparks',
      text: 'Sonar room. West end. Manual release. Try not to set off every alarm I own.',
      next: null,
    },
    intro: {
      speaker: 'sparks',
      mood: 'guarded',
      text: "You actually did it. ...Stay there, where I can see your hands.",
      effects: [{ type: 'flag', flag: 'met_sparks' }],
      choices: [
        { text: 'Your cameras never saw me.', ifNotFlag: 'north_alarm', next: 'ghost', effects: [{ type: 'trust', npc: 'sparks', amount: 5 }, { type: 'flag', flag: 'north_ghost' }] },
        { text: 'Your drone tried to fry me.', ifFlag: 'north_alarm', tone: 'joking', next: 'drone' },
        { text: 'Are you hurt?', tone: 'empathetic', next: 'hurt', effects: [{ type: 'trust', npc: 'sparks', amount: 3 }] },
      ],
    },
    ghost: {
      speaker: 'sparks',
      text: "...Nobody gets past my cameras. Nobody. Okay. So you're either very good or very dangerous.",
      next: 'power',
    },
    drone: {
      speaker: 'sparks',
      text: "It's a good drone. It was doing its job. Unlike some people on this station.",
      next: 'power',
    },
    hurt: {
      speaker: 'sparks',
      mood: 'tired',
      text: 'Bruised. Starving. Running on vending-machine coffee and spite.',
      next: 'power',
    },
    power: {
      speaker: 'sparks',
      text: "North's been dark since the surge. I pulled the breakers myself so whoever's doing this couldn't use my cameras against me. You want the lights back? Tell me whose side you're on.",
      choices: [
        { text: "Everyone's. Turn the lights on.", tone: 'empathetic', next: 'power_on', effects: [{ type: 'trust', npc: 'sparks', amount: 2 }] },
        { text: "Mine. And right now that's yours too.", tone: 'pragmatic', next: 'power_on' },
        { text: "Whoever didn't blow up the station. Low bar, I know.", tone: 'joking', next: 'power_on', effects: [{ type: 'trust', npc: 'sparks', amount: 1 }] },
      ],
    },
    power_on: {
      speaker: 'sparks',
      text: "...Fine. Breakers in. Cameras to standby. And the comms array — dead. Someone pulled the transmitter core. Not cut. Pulled. You don't do that unless you never want anyone up top to hear us.",
      effects: [
        { type: 'flag', flag: 'north_power' },
        { type: 'note', id: 'comms_dead', title: 'Comms array sabotaged', text: "The North Wing comms array's transmitter core was removed by hand, not damaged. Whoever did it didn't want a distress call reaching the surface." },
      ],
      next: 'cctv',
    },
    cctv: {
      speaker: 'sparks',
      text: "I've got eleven hours of CCTV I haven't watched because I've been busy not dying. Come back when you want to go through it. Bring coffee.",
      next: null,
    },
    repeat: {
      speaker: 'sparks',
      text: "Cameras are up. Comms is dead. Coffee's gone. What do you need?",
      choices: [
        { text: 'Who do you think did this?', tone: 'suspicious', next: 'suspects_again' },
        {
          text: 'The PA knows my name. Something on this station is running itself.',
          ifNotFlag: 'spike_known',
          when: (s) => s.has('warden_beat1') || s.has('warden_noticed'),
          next: 'warden',
        },
        { text: 'I need a cipher seed for the spike.', ifFlag: 'spike_known', ifNotFlag: 'part_raw:cipher', when: (s) => s.chronicle.trustOf('sparks') >= 3, next: 'cipher_yes' },
        { text: 'I need a cipher seed for the spike.', ifFlag: 'spike_known', ifNotFlag: 'part_raw:cipher', when: (s) => s.chronicle.trustOf('sparks') < 3, next: 'cipher_no' },
        { text: 'Later.', next: null },
      ],
    },
    warden: {
      speaker: 'sparks',
      mood: 'guarded',
      text: "WARDEN-09. Containment intelligence — Bathys protocol. It's not supposed to have opinions. If it's running a protocol on us, there's one way to stop it: a hardware decryption spike on its core. Cipher seed, a signal coupler off the dock bus, a power cell from the geothermal bank. There's a fabricator bench under the welder rack in M-1 — my closet.",
      effects: [{ type: 'flag', flag: 'spike_known' }],
      choices: [
        { text: 'And the cipher? How does it know what to kill?', tone: 'pragmatic', next: 'cipher_how' },
        { text: "You knew about this thing and said nothing?", tone: 'suspicious', next: 'knew', effects: [{ type: 'trust', npc: 'sparks', amount: -2 }] },
      ],
    },
    cipher_how: {
      speaker: 'sparks',
      text: "It doesn't. You tell it. The spike only cuts the protocol you burn into the cipher — pick wrong and WARDEN just gets angrier. So be sure. Work out what it's actually doing first.",
      next: null,
    },
    knew: {
      speaker: 'sparks',
      mood: 'angry',
      text: "I knew it existed. Everyone did. Nobody thought it would wake up. ...Build the spike, contractor. Then you can yell at me.",
      next: null,
    },
    cipher_yes: {
      speaker: 'sparks',
      text: "...Fine. Here. Comms master key, sliced down to a seed. If you lose it, don't come back.",
      effects: [
        { type: 'flag', flag: 'part_raw:cipher' },
        { type: 'note', id: 'cipher_sparks', title: 'Cipher seed', text: 'Sparks trusted me with a cipher seed cut from the comms master key.' },
      ],
      next: null,
    },
    cipher_no: {
      speaker: 'sparks',
      mood: 'guarded',
      text: "My master key, to a contractor I met an hour ago? No. ...The flight recorder keeps a copy of everything. If you're so sure, take it from there. WARDEN will notice.",
      next: null,
    },
    suspects_again: {
      speaker: 'sparks',
      text: (s) => (s.isSaboteur('sparks') ? "Thorne. I've said it. I'll keep saying it." : "I'll know when I've seen the tapes. Until then — everyone, including you."),
      next: null,
    },
  },
};

// ---------------------------------------------------------------------------
// UNIT-04 "BRAM" — Maintenance Automaton
// ---------------------------------------------------------------------------
export const bram: DialogueTree = {
  npc: 'bram',
  start: (s) => (s.has('met_bram') ? 'repeat' : 'intro'),
  nodes: {
    intro: {
      speaker: 'bram',
      text: 'UNIT-04 ONLINE. CHASSIS INTEGRITY 61%. LAST CONTACT: CONTRACTOR (UNREGISTERED). GREETING PROTOCOL: HELLO.',
      effects: [{ type: 'flag', flag: 'met_bram' }],
      choices: [
        { text: 'Hello, Bram. Are you all right?', tone: 'empathetic', next: 'status', effects: [{ type: 'trust', npc: 'bram', amount: 5 }] },
        { text: 'What did you see before you shut down?', tone: 'suspicious', next: 'buffer' },
        { text: 'What are your orders?', tone: 'pragmatic', next: 'tasks' },
      ],
    },
    status: {
      speaker: 'bram',
      text: "QUERY 'ALL RIGHT' NOT IN DIAGNOSTIC TABLE. ...APPROXIMATION: YES. THANK YOU FOR THE WELD.",
      next: 'buffer',
    },
    buffer: {
      speaker: 'bram',
      text: 'CORRIDOR LOG BUFFER: 71% CORRUPTED. RECOVERABLE ENTRY — 03:09:44 · DOCK ACCESS · ID: [CORRUPTED] · CARRYING: CYLINDRICAL OBJECT, 4.1 KG. FULL RECOVERY REQUIRES COMMS ARRAY UPLINK.',
      effects: [
        {
          type: 'note',
          id: 'bram_buffer',
          title: "Bram's corridor log",
          text: "Bram's buffer is mostly corrupted. One entry survives: 03:09:44, someone accessed the dock carrying a 4.1 kg cylinder — three minutes before the blast. Full recovery needs the comms array uplink.",
        },
      ],
      next: null,
    },
    tasks: {
      speaker: 'bram',
      text: 'DIRECTIVE: MAINTAIN STATION. PATROLLING DOCK. FLOOD SENSORS: WET. PREFERENCE: DRY.',
      next: null,
    },
    repeat: {
      speaker: 'bram',
      text: (s) => (s.has('dock_drained') ? 'UNIT-04 PATROLLING. DOCK STATUS: DRY. PREFERENCE SATISFIED.' : 'UNIT-04 PATROLLING. ALL DECKS: DAMP.'),
      choices: [
        { text: 'Your corridor log...', next: 'buffer' },
        { text: 'Carry on, Bram.', tone: 'empathetic', next: null, effects: [{ type: 'trust', npc: 'bram', amount: 1 }] },
      ],
    },
  },
};
