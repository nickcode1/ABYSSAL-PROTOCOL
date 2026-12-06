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

## 6. Lore (Proposal, except where marked Decided)

Lore is **layered and optional**: never required to diagnose, always rewarding to find.

- **Anchor (Built):** *Project Bathys*, a living organism recovered from the trench floor. Mercer studies it; it can take a seat on the escape sub.
- **Spine:** Erebus-9 exists for Bathys. Each crisis is a different way that went wrong. WARDEN-09 was installed to contain it; the pathogen came up with the samples; the resonance radiates from it; the apex organism is something that followed it up.
- **Delivery:** terminal logs, personal effects, crew conversations, CCTV, and Vance's own contract. The distress ping was "automated": who, or what, sent it and why a salvage contractor?
- **Across runs (Decided):** lore fragments persist in a codex between runs (separate from the single run save), so replays slowly assemble the larger picture even though each run's crisis differs.

---

## 7. Finale (Proposal)

1. **Commit**: lock a diagnosis in the dossier. The game does not tell you if it is right.
2. **Build**: gather 2–3 components from different wings and fabricate the countermeasure.
3. **Execute**: a set piece at the crisis site (server core, life support, vault, wet dock).
4. **Escape**: the existing submersible and boarding system: 6 seats, who goes, who stays, whom you accuse.

- **Wrong diagnosis is not game over.** The device fails loudly and the station escalates; you can try again with less margin and fewer people.
- **You can leave without fixing it.** That is a valid, darker ending (the problem reaches the surface, or the station implodes behind you).
- **Endings compose** from: crisis resolved? truth understood? hostile actor exposed? who boarded? the Chronicle archetype? (The existing `composeEnding` already works this way.)

---

## 8. What already exists and how it maps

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

## 9. Suspense and variety (Proposal)

- **Overlapping evidence:** early clues never single out a crisis.
- **One planted clue per run:** the hostile actor plants one false piece of evidence, detectable as planted on close inspection (residue too fresh, a timestamp in the wrong format). This rewards care and punishes snap judgements.
- **Crisis acts on beats, not timers:** each crisis has 3–4 escalation events triggered by player progress (finding key evidence, entering a wing, fabricating parts). For example, WARDEN-09 seals a door you just used or plays a crew voice on the PA.
- **Unreliable people, fairly:** each crew member's reliability is seeded and hinted (stress readings, contradictions on the statements board). Never make a lie undetectable.
- **Run-to-run variety:** crisis variant, crew states, which wings are damaged, where fabricator parts and evidence sources spawn.
- **Quiet beats:** dread needs contrast. Keep safe rooms, a lit galley, and crew who simply talk.
- **Pacing:** quiet → contact → escalation → peak (countermeasure) → escape.

---

## 10. Roadmap

1. ✅ Engine, wings, saboteur mystery, endgame (M1–M4).
2. ✅ Art direction and the Docking Bay 04 prologue.
3. ✅ Art pass: clean image, orthographic camera, lighting, ink outlines, characters, clutter, windows.
4. ▶ **WARDEN-09 vertical slice**: crisis framework, evidence matrix and journal, `THERMAL_ENV`, scattered crew, interference field, decryption spike, finale set piece, endings. (Milestone plan to follow.)
5. Trench Pathogen.
6. Trench Resonance.
7. Apex Organism.
8. Reactor wing, cross-run codex, desktop build.
