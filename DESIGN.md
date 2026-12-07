# Abyssal Protocol — Design

The single source of truth for direction. When a chat log, pasted summary or older note disagrees with this file, this file wins. Change it deliberately, and mark anything not yet agreed as a **proposal**.

Status labels: **Decided** · **Proposal** (not yet agreed) · **Built** (in the game today) · **Planned**.

---

## 1. Pitch

A top-down isometric survival mystery aboard **Station Erebus-9**, 6,000 m down in the Calypso Trench. You are **Vance**, a salvage contractor whose skiff is cut loose minutes after docking. Something has gone wrong with the station. Each run you work out *what* (the crisis) and *who* (the people around you), build the one countermeasure that will work, and decide who leaves on the last submersible.

**Pillars**
1. **Diagnose, don't guess.** You win by reading evidence and eliminating options (Phasmophobia), not by voting.
2. **People are the second mystery.** Every run has a human layer: frightened, compromised or self-serving crew, and someone who may be working against you.
3. **The deep is the third character.** Dread comes from darkness, pressure, sound and the trench outside the glass, never from a countdown.
4. **Grounded and bleak.** S.T.A.L.K.E.R., Signalis, Subnautica, *Alien* / *The Abyss*. No neon, no cartoon.

---

## 2. Canonical decisions (Decided)

| Topic | Decision |
|---|---|
| Platform | Browser first (Vite + TypeScript + Three.js), no runtime network calls; wrap with Electron or Tauri later. |
| Camera | Orthographic isometric view, 45° yaw, about 46° pitch. |
| Resolution | Fixed pixel grid, 960×540 default or 640×360, integer upscale, nearest filtering. Retro dither and scanlines are opt-in. |
| Characters | **Outlined low-poly 3D models**, 20% scale-up, grounded proportions, worn gear. Not 2D billboard sprites. |
| Look | Pixel-art textures on low-poly geometry, 1-pixel ink outlines from the depth buffer, desaturated olive-slate palette (`BRIEF` in `PixelTextureGenerator.ts`). |
| Lighting | Described by look, not numbers: unlit floors and walls read as dark olive-slate mid-tones; lamps, CRTs and the suit lamp cut warm and cold pools; the void outside rooms is near-black. (Three.js divides ambient by π, so "0.12 ambient" style numbers are meaningless here.) |
| Walls | Full-cell walls for now. Thin walls were prototyped and deferred. |
| Controls | WASD move · mouse aims lamp and tools · hold LMB use tool · **RMB draws the scanner** · **E interacts** · Space dash · F lamp · 1–3 / wheel switch tools · Tab/M dossier · Esc pause. |
| HUD | Flat 1-px `#4A5755` frames on dark slate panels; Silkscreen headers, VT323 text; portrait and SUIT/PRES bars top-left, wireframe map top-right, `[E]` prompt bottom-centre only next to something usable. |
| Opening | The isolated Docking Bay 04 prologue (airlock → flooded catwalk → checkpoint → ladder to the Atrium). **Built.** |
| Crew on arrival | **Scattered** across the station when Vance reaches the Atrium, not barricaded together. Built (M5 step 6): Thorne is sealed on the Command Bridge and talks over the hub intercom; Toby hides in closet M-1 and talks through the door. Whether each rejoins the Atrium is seeded per run. |
| Mystery model | Phasmophobia-style diagnosis of one seeded crisis per run, replacing a pure traitor vote. |
| First crisis | **WARDEN-09 AI**, built end to end before any other crisis, with three variants: Containment Scuttle, Quarantine Lockdown, Mimic Protocol. |
| Lore across runs | A lore codex persists between runs. |
| Scanner as research PDA | Targeted scans of anything interesting write entries to a persistent **Databank** (the codex); interesting targets can be dangerous to scan. See `docs/M5-WARDEN-09.md` §3.9. |
| Hostile actor | Never intends the disaster: their own agenda sets it off by accident. In WARDEN runs the charge is planted by them or by Bram under WARDEN's control (seeded). |
| Timers | No real-time clock ends the game. Escalation is event-driven (`GameState.advanceStage`). |
| Threats | Mostly **evade, outsmart, stun**: fear comes from a few dangerous things you read and avoid. Small creatures can be fought, Subnautica-style; nothing big can. No guns. The same baseline threats appear in every run, and a crisis changes how they behave, never which ones exist. See §6. |

---

## 3. Shape of a run

1. **Prologue** (fixed): alone in Docking Bay 04. Learn movement, the lamp and the scanner. Learn the blast was fired from inside by `USER: UNKNOWN_ADMIN`.
2. **Arrival**: the Atrium is empty or nearly so; the crew are scattered across the wings, reachable by comms.
3. **Investigation**: explore the wings, gather evidence with the three scanner modes, talk to crew, survive the hazards.
4. **Diagnosis**: commit to a crisis variant in the dossier.
5. **Countermeasure**: fabricate the variant-specific device and execute it at the crisis site (a set piece).
6. **Escape**: ready the submersible, decide who boards, launch. Endings compose from what you knew, what you fixed and who you saved.

The prologue's `UNKNOWN_ADMIN` clue is deliberately compatible with every crisis (an AI using an admin account, an infected crew member, a smuggler covering tracks, someone trying to scuttle the dock to kill something).

---

## 4. The crisis system

Each run seeds two independent layers:

- **The crisis**: one of four types, each with sub-variants. It drives evidence, hazards, events and the required countermeasure.
- **The human layer**: per-crew states (truthful, mistaken, frightened, compromised, self-serving) and optionally one hostile actor (the existing seeded saboteur, generalised). It drives testimony, sabotage and the boarding drama.

Crises × human layer gives the variety. The same crisis plays differently when Sparks is the liar instead of Sato.

### 4.1 Scanner modes

| Mode | Reads | Status |
|---|---|---|
| `BIO_VITALS` | Crew heart rate and stress, contaminant swabs, organic residue. | Partly built (crew biometrics). |
| `SIGNAL_LOGIC` | Hidden wiring, relay tampering, comms and log integrity, keypad residue, tripwires. | Partly built (conduit traces, residue, tripwires). |
| `THERMAL_ENV` | Heat and cold signatures, power draw, pressure and resonance oscillation. | Planned. |

### 4.2 Evidence matrix (Proposal, first draft)

As in Phasmophobia, each crisis **variant** is identified by exactly **3 of ~7 evidence types**. Evidence overlaps across crises, so early finds never give the answer away; the player eliminates variants in a dossier journal (an evolution of the current statements board).

Draft evidence types:

| # | Evidence | Mode |
|---|---|---|
| E1 | Biometric anomaly (stress, fever, sedation) in crew | BIO |
| E2 | Contaminant trace (swab) | BIO |
| E3 | Signal spoofing (comms or PA contradicts the source) | SIGNAL |
| E4 | Log or timestamp tampering | SIGNAL |
| E5 | Thermal bloom (heat where there should be none) | THERMAL |
| E6 | Pressure or resonance oscillation | THERMAL |
| E7 | Physical tamper marks (tool marks, residue, forced panels) | any / visual |

**Decided** WARDEN-09 variants (evidence combos may be tuned during the milestone):

| Variant | Evidence | Countermeasure |
|---|---|---|
| Containment Scuttle | E3 · E4 · E5 | Hardware Decryption Spike in the server core |
| Quarantine Lockdown | E3 · E6 · E1 | Manual pressure-interlock override plus a spike |
| Mimic Protocol (the AI imitates crew) | E4 · E1 · E7 | Spike plus exposing the mimicked voice on comms |

**Rule:** every evidence type must have a fair, findable source in every run where it is true, and no false positive except a clearly detectable **planted** clue (see §9).

### 4.3 The four crises

| Order | Crisis | Premise | Human layer leans | Countermeasure | Reuses |
|---|---|---|---|---|---|
| 1 | **WARDEN-09 AI** | The containment AI has started a scuttle or lockdown protocol and spoofs comms and footage. | Crew turned against each other by false information. | Hardware Decryption Spike | Terminals, logs, CCTV, black box, Sparks/Comms, lying interviews, doors from flags. |
| 2 | **Trench Pathogen** | A microbe from the trench is loose in life support. | Paranoia, hallucination, hoarding. | Antigen synthesised in the MedBay, life-support purge | Rostova, MedBay, Mercer, spores and flora, heart-rate scans. |
| 3 | **Trench Resonance** | Spatial and gravity anomalies radiate from an unshielded specimen. | Greed: smuggling fragments, trading favours. | Harmonic Dampener on the vault | Vault and specimen hooks, Mercer. |
| 4 | **Apex Organism** | A pressure-adapted creature is loose in the wet dock. | Panic: welded doors, hiding, unreliable sightings. | Lure plus trap or expulsion | Dock, flood, tether; needs creature AI (largest new tech). |

---

## 5. Soft gating and dread (Decided in principle)

- Dangerous areas are **reachable early but costly**: hazards drain O₂ and suit integrity or impair the senses until the player has the right gear.
- Gear is upgraded at **one fabricator from salvage** (a single resource), a handful of upgrades only (pressure/O₂, heat, filtration, shielding). No crafting tree. **Proposal** on scope.
- Depth and damage degrade perception: shorter lamp reach in silt, breathing and hull audio, visor and minimap static, harder return routes.
- **Interference field** (Built, M5 step 7, `systems/Interference.ts`): a reusable zone that flickers the lamp, adds minimap static and scanner noise, and drains by distance. It serves the reactor wing, AI spoofing and resonance anomalies.
- **Suit breach** (Proposal): you still wake at the last checkpoint, but drop the samples and evidence carried in that zone, so going back has a cost.
- **Reactor wing** (Planned, future): radiation ticks and lamp flicker by proximity, gated by shielding.

---

## 6. Threats (Decided)

Vance is a salvage diver, not a soldier. Fear comes from a few dangerous things that you read, avoid and outsmart; his tools are his defence.

### 6.1 Rules

- **Mostly evade, outsmart, stun.** Most threats cannot be killed. You avoid them, distract them, seal them out, stun them, or disable them.
- **Small creatures can be fought** (Subnautica-style), and **each has a weakness** to one kind of tool (heat, light, or the harpoon), so the right tool matters more than the attack. Nothing large ever can be fought. **No guns.** The one weapon-like tool is the **harpoon**: it hurts small creatures and, fired into a solid surface, hauls Vance across to it (§6.4). It never affects crew, drones or anything large.
- **Few and dangerous.** Threats are sparse and a hit hurts: suit integrity, a cracked visor (narrowed vision until patched). Nothing kills outright; a full breach wakes you at the last checkpoint.
- **Telegraphed by light and sound.** A spotlight cone under a door before you hear treads, a thud in the ceiling vents, static on the visor, blips on the minimap tracker.
- **Every threat reads in at least one scanner mode**, so scanning is how you survive as well as how you investigate.
- **Pressure follows escalation** (hub stage and crisis beats): early wings stay quiet enough to investigate.
- **Crew are never combat enemies.** Infected, frightened or desperate crew barricade, threaten and shove; you resolve it by talking, trust, evidence, a stun, treatment or another route. They stay suspects, witnesses and passengers.

### 6.2 No giveaway enemies

- **The same baseline threats in every run**, justified by the Bay 04 breach at 6,000 m. A crisis changes how they behave, never which enemies exist.
- **Behaviour clues are evidence sources.** A behavioural tell (spoofed packets on a drone, crawlers clustering on a warm duct) maps onto an evidence type in the matrix (§4.2), is seeded like any other source, and passes `npm run validate`: it appears in at least two crises, true sources sit in two wings, and it can be planted. Behaviour that maps to no evidence type is atmosphere and proves nothing.
- **Overlapping symptoms.** Every strange event has at least two plausible explanations until scanned. A welded door: a survivor hiding, an infected crew member, or a lockdown. A hostile crew member: infected, fed spoofed comms, or protecting a fragment. Flicker and static: blast damage, a reactor leak, or a resonance field.
- **WARDEN-09 is a baseline voice.** It is installed in every run (it was put there to contain Bathys) and speaks on the PA in all of them: in WARDEN runs it is the cause; in others it enforces a real quarantine, glitches, or is frightened. Its presence proves nothing; its packets and logs (E3, E4) do. *All of WARDEN's lines live in `src/data/wardenLines.ts`; they are WARDEN-run only today and must be rewritten as baseline when the Pathogen crisis is built.*
- **The Apex Organism is never clearly seen before the diagnosis is locked.** Before that it shows only through shared symptoms (fauna fleeing, vents rattling, unreliable crew reports) and scanner readings that another crisis also produces. Huge shapes outside the glass are a baseline in every run.

### 6.3 Baseline threats

| Threat | In every run | How a crisis changes it (each change is an evidence source) |
|---|---|---|
| **Hazard-lockdown drones** | The station's maintenance and security units enter lockdown when hull pressure drops: they patrol dark wings with sweeping spotlights and treat an unregistered contractor as an intruder. (The North Wing security is the first instance.) | WARDEN: spoofed command packets (E3). Elsewhere: clean lockdown logic. |
| **Trench fauna** | Vitrels and thermopods (§6.4) washed in through flooded locks and breached ballast. Some are drawn to light, heat or movement; some are light-shy (like the vines), so the lamp is never a simple on/off. The small ones can be fought. | Clustering, disorientation or flight, read under THERMAL or BIO. |
| **Crew under strain** | Barricades, hoarding, refusals, standoffs. | Pathogen: vitals anomaly (E1). WARDEN: believes a spoofed message. Resonance: protecting a fragment. |
| **WARDEN-09's voice** | On the PA in every run. | Cause or bystander, read through E3 and E4. |

### 6.4 Tools against threats

| Tool | Against threats |
|---|---|
| **Lamp** | Off to slip past drones. On to drive off light-shy fauna, but it draws the light-hungry ones. |
| **Welder** | Weld a door shut behind you. Close-range stun discharge that spikes the heat needle (overheating locks the welder out); kills a small creature. |
| **Mag-tether** | Rip the battery out of a drone (disables it for good and leaves a power cell). Pull crates into a threat's path. Yank yourself clear. |
| **Scanner** | Read what a threat is before committing; the readings are evidence. |
| **Pinger** | A throwable acoustic decoy made at the fabricator: draws drones and fauna away; in Resonance runs it also maps anomalies (the S.T.A.L.K.E.R. bolt). |
| **Harpoon** (Decided, M6) | A bolt on a line. Hits and kills a small creature (bounces off armour unless the creature is exposed); fired into a solid surface it hauls Vance across to it, for crossing water, closing distance or escaping. Collision still applies, so it can't skip a gated route. |

**Fauna and their weaknesses (Decided, M6):**

| Species (working names) | Behaviour | Weak to | Shrugs off |
|---|---|---|---|
| ***Vitrelis photophaga*** ("vitrel") | Translucent, eel-like, in loose schools; drawn to light and movement; nips. | **Heat**: a welder discharge kills every vitrel in its burst. The harpoon kills one. | Light (it wants more of it). |
| ***Thermopoda erebensis*** ("thermopod") | Armoured, isopod-like; clusters on warm vents and ducts; flees the beam; bites in the dark. | **Light**: hold the lamp on one and it curls and flips, exposing its belly to the harpoon or the welder. | Heat (it basks in a welder discharge) and harpoons while upright (they glance off the shell). |

Ripping a drone's battery out is the earned "win": permanent, risky (you must get close), and it never touches the crew.

### 6.5 Build order

1. **M5 (WARDEN-09), built in step 9b:** hazard-lockdown drones, generalising `systems/Security.ts` into a shared sense model (sight cone, light, noise, heat); tether battery-rip and welder stun; WARDEN wakes a patrol at beat 3 and turns drones (and hijacked fabrication arms) on you in the finale. The pinger is a fabricator recipe (step 9).
2. **Baseline threats milestone, before Pathogen:** fauna on the same sense model (including small, fightable ones), crew standoffs and treatment, the cracked visor, the minimap tracker, WARDEN as a baseline voice, and cross-crisis checks in the validator.
3. **Apex Organism:** the stalker AI, built on the same sense model and validator.

---

## 7. Lore (Proposal, except where marked Decided)

Lore is **layered and optional**: never required to diagnose, always rewarding to find.

- **Anchor (Built):** *Project Bathys*, a living organism recovered from the trench floor. Mercer studies it; it can take a seat on the escape sub.
- **Spine:** Erebus-9 exists for Bathys. Each crisis is a different way that went wrong. WARDEN-09 was installed to contain it; the pathogen came up with the samples; the resonance radiates from it; the apex organism is something that followed it up.
- **Delivery:** terminal logs, personal effects, crew conversations, CCTV, and Vance's own contract. The distress ping was "automated": who, or what, sent it and why a salvage contractor?
- **Across runs (Decided):** lore fragments persist in a codex between runs (separate from the single run save), so replays slowly assemble the larger picture even though each run's crisis differs.

---

## 8. Finale (Proposal)

1. **Commit**: lock a diagnosis in the dossier. The game does not tell you if it is right.
2. **Build**: gather 2–3 components from different wings and fabricate the countermeasure.
3. **Execute**: a set piece at the crisis site (server core, life support, vault, wet dock).
4. **Escape**: the existing submersible and boarding system: 6 seats, who goes, who stays, whom you accuse.

- **Wrong diagnosis is not game over.** The device fails loudly and the station escalates; you can try again with less margin and fewer people.
- **You can leave without fixing it.** That is a valid, darker ending (the problem reaches the surface, or the station implodes behind you).
- **Endings compose** from: crisis resolved? truth understood? hostile actor exposed? who boarded? the Chronicle archetype? (The existing `composeEnding` already works this way.)

---

## 9. What already exists and how it maps

| Built system | Becomes |
|---|---|
| Seeded saboteur, night simulation, alibis, lying interviews (`data/night.ts`, `data/interview.ts`) | The human layer. The saboteur becomes the optional hostile actor; lies become "compromised or frightened" testimony; under WARDEN-09, also spoofed comms. |
| Dossier statements board | Evidence journal plus statements. |
| Scanner (crew biometrics, conduit traces, residue, tripwires) | `BIO_VITALS` and `SIGNAL_LOGIC`. |
| Hazards (steam, arcs, O₂, spores, smokers, flood) | Soft-gating hazards. |
| Live sabotage events, forensics, witness statements (`story/Endgame.ts`) | Crisis events and the hostile actor's moves. |
| Boarding and composed endings (`ui/Boarding.ts`, `data/endings.ts`) | The escape and its outcome. |
| Chronicle (playstyle ledger) | Endings and NPC attitude, unchanged. |

---

## 10. Suspense and variety (Proposal)

- **Overlapping evidence:** early clues never single out a crisis.
- **One planted clue per run:** the hostile actor plants one false piece of evidence, detectable as planted on close inspection (residue too fresh, a timestamp in the wrong format). This rewards care and punishes snap judgements.
- **Crisis acts on beats, not timers:** each crisis has 3–4 escalation events triggered by player progress (finding key evidence, entering a wing, fabricating parts). For example, WARDEN-09 seals a door you just used or plays a crew voice on the PA.
- **Unreliable people, fairly:** each crew member's reliability is seeded and hinted (stress readings, contradictions on the statements board). Never make a lie undetectable.
- **Run-to-run variety:** crisis variant, crew states, which wings are damaged, where fabricator parts and evidence sources spawn.
- **Quiet beats:** dread needs contrast. Keep safe rooms, a lit galley, and crew who simply talk.
- **Pacing:** quiet → contact → escalation → peak (countermeasure) → escape.

---

## 11. Roadmap

1. ✅ Engine, wings, saboteur mystery, endgame (M1–M4).
2. ✅ Art direction and the Docking Bay 04 prologue.
3. ✅ Art pass: clean image, orthographic camera, lighting, ink outlines, characters, clutter, windows.
4. ✅ **WARDEN-09 vertical slice**: crisis framework, evidence matrix and journal, `THERMAL_ENV`, scattered crew, interference field, hazard-lockdown drones, decryption spike, finale set piece, endings. Plan: `docs/M5-WARDEN-09.md`.
5. ▶ Baseline threats: trench fauna, crew standoffs and treatment, cracked visor, minimap tracker, WARDEN as a baseline voice (§6.5). Plan: `docs/M6-BASELINE-THREATS.md`.
6. Trench Pathogen.
7. Trench Resonance.
8. Apex Organism.
9. Reactor wing, cross-run codex, desktop build.
