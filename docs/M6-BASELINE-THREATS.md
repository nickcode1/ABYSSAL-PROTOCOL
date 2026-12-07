# Milestone 6 — Baseline threats

Status: **Plan, decisions resolved (§7); ready to build.** Direction lives in [`DESIGN.md`](../DESIGN.md) §6 (Threats); this file is the build plan. It comes after the WARDEN-09 slice ([`M5-WARDEN-09.md`](M5-WARDEN-09.md)) and before the Trench Pathogen crisis.

---

## 1. Goal

Make the station dangerous **in every run, whatever the crisis**, with a small set of threats you read, avoid and outsmart, and that the next three crises can change the behaviour of without ever adding a giveaway enemy.

**Done when**
- Trench fauna live in the exterior trench, the flooded dock and warm ducts: a light-hungry vitrel and a light-shy thermopod, each with a tool weakness, both small enough to fight (with the welder, the lamp or the new harpoon), both sensed by the same model as the drones.
- One crew member per run can turn a frightened standoff into an obstacle you resolve without combat.
- Hard hits crack the visor (narrowed vision) until patched; a minimap tracker shows moving things and lies under interference.
- WARDEN-09 is restructured as a **baseline voice**: its lines know whether it is the cause of the crisis or a bystander, ready for the next crisis.
- `npm run validate` gains cross-crisis rules: no threat type belongs to only one crisis, and every behavioural tell is declared for at least two crises.
- Pressure scales with escalation: the early station is quiet enough to investigate.
- Type-check, validation and build pass; screenshots of each threat and UI reviewed; a run per WARDEN variant still plays end to end.

## 2. Scope

**In:** a shared sense model, two fauna types with tool weaknesses, the harpoon, fighting small creatures, crew standoffs (and baseline treatment), the cracked visor, the minimap tracker, WARDEN as a baseline voice, a threat registry and the cross-crisis validator rules, escalation-scaled spawning, Databank entries for the new creatures.

**Out (later milestones):** the Apex stalker (Apex Organism crisis), Pathogen-specific infection and antigen (Pathogen crisis), resonance anomalies (Resonance crisis), new wings, suit upgrades beyond a visor patch.

Only WARDEN-09 exists as a crisis today, so the "crisis changes behaviour" hooks are built here with WARDEN's tells wired and the others **declared** for the crises still to come.

---

## 3. Design

### 3.1 One sense model for everything that hunts
`systems/Drones.ts` already senses by sight cone (longer with your lamp on), hearing (footsteps, dashes, welding, pingers) and heat (right underneath). Lift that into `systems/Senses.ts` so drones, fauna and, later, the Apex stalker share it. Each creature type picks its senses and weights:

| Threat | Sight | Hearing | Heat | Light |
|---|---|---|---|---|
| Lockdown drone | cone, doubles with your lamp | yes | close range | — |
| Vitrel | short, any direction | footsteps, splashing | — | **drawn to it** |
| Thermopod | none | vibration (dashes) | **drawn to warmth** | **flees the beam** |

Pingers lure anything that hears.

### 3.2 Trench fauna
Original creatures with scientific names (Vance's Databank entries use both), small and sparse: 3–6 alive at once in the whole station. Each has a **weakness** to one kind of tool and shrugs off another, so the right tool matters more than the attack.

- ***Vitrelis photophaga*** ("vitrel", *glass light-eater*): a glass triskel: three hooked lobes pinwheeling round a hollow lens lined with teeth, in loose schools of three to five; it spins as it swims, and spin speed shows its mood. Washed in through flooded locks. They drift toward light and movement and nip on contact (a little integrity each). Lamp off and stand still and they lose interest; a pinger pulls them away. Live in the exterior trench, the flooded dock and shallow water.
  - **Weak to heat**: a welder discharge kills every vitrel in its burst. The harpoon kills one.
  - **Shrugs off light**: the lamp only brings more.
- ***Thermopoda erebensis*** ("thermopod", *heat-foot of Erebus*): the "hex kiln": a palm-sized six-sided plated dome on a fringe of twelve stilts, ember pores venting the heat it drinks, a pale lattice belly with one soft core. They cluster on warm vents, ducts and the core loop, and skitter out of the lamp beam (like the light-shy vines). In tight corridors they block the way until lit aside. Bump one in the dark and it bites.
  - **Weak to light**: hold the lamp on one and it curls and flips onto its back, exposing its belly to the harpoon or the welder.
  - **Shrugs off heat and upright harpoons**: it basks in a welder discharge, and bolts glance off its shell until it is flipped.
- **Groups are the danger**, not individuals. A school of vitrels in the dark trench or a nest of thermopods in a duct is the encounter.

- **Built (step 3):** `systems/Fauna.ts` + `data/fauna.ts`. Two trench schools and one in the dock's shallow water, seeded per run (clear of O₂ stations), 3–5 each. They see only the lamp (7 m, any direction, needs a clear line), hear steps/dashes/welding through `Senses`, answer pingers, and lose interest 3 s after the last stimulus. Within 2.4 m the members dart in and nip (3 integrity, 1.1 s per member). A welder discharge (click with nothing to weld) burns everything within 1.5 m of a point 1.2 m ahead; survivors scatter. Once the dock drains they retreat to the moon pool. Deaths are `fauna_dead:<id>` run flags. Live schools are research targets (Databank: *Vitrelis photophaga*). Debug: `&vitrelat=chunk:c,r`, `&discharge=N`.

- **Look (decided after concept sheets):** vitrel = *Triskel*, thermopod = *Hex kiln*; both chosen to read as non-Earth body plans (radial symmetry, no heads).
- **Built (step 4):** nests of 3–5 on warm vents (two on East Wing steam vents, one on a trench smoker), seeded per run. Blind; they feel dashes, welding and pingers through `Senses` (not footsteps) and your warmth within 2.4 m. In the lamp beam (9 m, clear line) they skitter away; 1.4 s of steady beam flips one belly-up for 4.5 s. A welder discharge kills a flipped one; upright ones bask (embers flare, no damage) and the vibration draws them in. They bite only unlit (7 integrity, 1.6 s cooldown). Live they read 64 °C in THERMAL (94 °C while basking). Debug: `&thermoat=chunk:c,r`, `&aimat=chunk:c,r` (fixed lamp aim), `&discharge=N` now steps up to the nearest creature, flipped thermopods first.

### 3.2b The harpoon (Decided)
A new tool: a compressed-gas bolt on a line, found in the dive locker next to the hydro-suit (or made at the bench if missed).
- **Against creatures**: a hit kills a small creature (vitrel, or a flipped thermopod). It never affects crew, drones or anything large.
- **Against solid surfaces**: the bolt bites and the line hauls Vance across to the impact point: crossing water, closing distance, escaping a school. Collision still applies along the haul, so it can't skip a sealed door, a pit or a gated route.
- **Cost**: a short reload, and the line is loud (drones and fauna hear the shot and the haul).
- It sits in the tool row as slot 4, after the tether (the tether keeps magnets, plates and drones; the harpoon is for flesh and walls).
- **Built (step 4b):** `systems/Harpoon.ts`. A rack hangs on the dive-locker wall beside the suit (`has_harpoon`; the bench spare is dropped, since the rack shares the suit's locker and can't be missed). The bolt flies 32 m/s out to 14 m (7 cells). Hits within reach of a vitrel or a flipped thermopod kill it (`fauna_dead:` flags as usual). Upright thermopods, drones and crew deflect it. A bolt that reaches a solid cell (wall, door, rock) bites, and the line hauls Vance at 13 m/s, stopping 0.9 m short. The haul runs through normal collision and goes slack if blocked (glass, a pit's edge, deep water, a closed door between), so it can't skip anything. It crosses open floor and shallow water; deep water and the moon pool stop it like a pit. 1.1 s reload. The shot and the bite are harpoon-loud (6) on the `Senses` bus. Debug: `&fireharpoon=N` equips and fires along the aim (`&aimat`, or `&harpoonpod` for the nearest thermopod); the debug tag shows `harpoon <state>/<last result>`.
- **Spawning**: seeded per run in their habitats, topped up on escalation beats (hub stage), never respawning in a room you are standing in. Each type has a Databank entry; scanning a live one is a risky research target.
- **No giveaways**: both types exist in every run. A crisis may change how they behave (§3.6), never whether they appear.

### 3.3 Crew under strain
- **Standoffs**: one crew member per run (seeded, from those marked *frightened* or *compromised*) barricades a room or blocks a route at an escalation beat: a welded hatch, a shoved-over crate stack, a stun baton raised. You resolve it by **talking** (trust threshold), **showing evidence** (a confirmed journal entry that answers their fear), **another route** (every standoff blocks a shortcut, never the only path), or as a last resort a **welder stun** (they drop, trust falls hard, and the Chronicle remembers). Never combat.
- **Baseline treatment** (Decided): a **med-pack**, made at the fabricator once Rostova is free (carry two). Used on injured crew it restores them and raises trust; used on yourself it restores suit integrity. The Pathogen crisis later adds the antigen on the same hook.
- **Standoffs per run** (Decided): one, seeded, triggered by an escalation beat.
- **Built (step 8):** `story/Standoff.ts`, with the sites in `data/standoffSites.ts`. The station has one real loop once the dock is drained: Atrium, W-1, West Wing, specimen airlock, trench, dock airlock, dock, S-1, Atrium. So the two sites are the Atrium's W-1 and S-1 bulkheads, and each always has the long way round through the trench. The standoff fires at the first hub stage of 2 or more once that loop exists, while Vance is outside the Atrium. The site is seeded. The crew member is seeded from whoever could be at the hub then (Rostova, Sato, Sparks, Thorne off the bridge, Toby out of the closet; never the actor, Mercer or Bram), frightened or compromised first, then mistaken, then anyone. They weld the door shut from the Atrium side, shove crates either side and stand guard. A toast reports the sealed bulkhead, and they bark when you come close. Facing them opens a standoff dialogue in place of their own:
  - **Talk**: works at trust 6 or more (+3 trust, empathy). Below that they refuse and point you at the evidence or the trench.
  - **Evidence**: offered once any journal entry is confirmed. It works only if a confirmed entry is really part of this run's variant (+2 trust). A wrong one costs 2 trust.
  - **Around**: from the far side, cut the weld with the welder (a 2.2 s weld). This has no trust cost.
  - **Stun**: "[Welder] Raise the welder", then discharge, or simply aim a welder discharge at them. They drop (−20 trust, pressure and recklessness), the weld stays, and you cut it yourself from their side. They lie injured until you use a med-pack on them (+6 trust).
  The first two have them cut their own weld and go back to their routine. If the finale peaks or the sub sequence starts first, they give up and open the door, and the finale's door cycling skips a welded door. Flags: `standoff:<crew>:<y|s>`, `standoff_end:<talk|evidence|around|stun|yield>`, `standoff_open`, `standoff_down`, `standoff_healed`. **Soft-lock test:** `npm run validate` walks the grid for each site with its door welded and checks that the far side is still reachable, and that the door really is the shorter way. Shutting the specimen airlock, or leaving the dock flooded, makes it fail.
- **Built (step 8), med-packs:** once Rostova is released, the M-1 bench offers FABRICATE MED-PACK (carry two: `medpack_a`, `medpack_b`, with `medpack_known` showing the HUD slot). [H] restores suit integrity to full (refused above 95%). On injured crew it's a dialogue choice; for now the only injured crew member is a stunned standoff guard, and the Pathogen crisis can add more on the same hook.

### 3.4 Cracked visor
- A hit above a threshold (drone zap, fabrication arm, thermopod bite in the dark, a breach in a hazard) cracks the visor: a hairline overlay and a narrower field of light. A second hard hit splinters it further.
- It never kills; a full breach is still the existing checkpoint respawn.
- **Patched automatically at any O₂ station** while you refill (Decided): no extra button, no resource, so it's a detour and never a chore.
- **Built (step 6):** `ui/Visor.ts` plus `Flashlight.crack`. Any knock of 5+ suit damage cracks it one stage (at most one stage per 1.5 s): thermopod bites, steam vents and smokers, arcs, drone zaps and finale hits. Vitrel nips (3) and welder overheat don't. Stage 1 is a hairline running in from the upper right, with the lamp cone at 75% width and 85% reach. Stage 2 adds an impact star low on the left, splinters and rim frosting, with the cone at 55% width and 70% reach. The narrower cone also shrinks what the beam lights for drones and fauna. The cracks stay at the screen edges so the middle stays readable. One second standing at an O₂ station patches it, and so does a suit-breach respawn. The state is the run flags `visor_crack_1` and `visor_crack_2`, so it survives save/load.

### 3.5 Minimap tracker
- Acoustic blips on the minimap for moving things within range: drones, fauna, crew walking fast. Stillness is invisible to it, which is the point.
- Earned rather than given (Decided): a tracker module from the sonar console once North power is on, so the first half of a run is blind.
- **It lies under interference**: false blips, dropouts, smeared positions, scaled by field strength. Since WARDEN, resonance and reactor zones all cause interference, a corrupted tracker is a symptom shared across crises.
- **Built (step 7):** `systems/Tracker.ts` plus a layer in `ui/Minimap.ts`. Once North power is on (and N-3 is released), the sonar console's prompt becomes *Pull the sonar tracker module*, which sets `has_tracker`. The minimap then shows a faint 26 m range ring with a sweep arm, and a red blip for each moving drone, vitrel school or thermopod, lingering about 0.9 s after the last movement. Things only register above 0.7 m/s, so thermopods pottering at their nest and anything holding still never show. Crew register only above 2.4 m/s, which today means Toby in a hurry. Under interference, returns drop out (up to half), positions smear (up to 4 m), and ghost blips that look exactly like real ones appear in range, more and more often as the field rises.

### 3.6 WARDEN-09 as a baseline voice
WARDEN is installed in every run (it was put there to contain Bathys), so it must speak in every run without giving the crisis away.

- `data/wardenLines.ts` gains a **role**: `cause` (WARDEN-09 runs: today's lines) and `bystander` (other crises: it enforces a real quarantine, glitches, or is frightened). The same events (first evidence, sealing a wing, the hull dropping) trigger both; only the wording differs, and both sound equally sinister.
- Its presence proves nothing; its packets and logs (E3, E4) are the evidence. The drone command link (E3) already reads clean in non-WARDEN logic.
- In this milestone the bystander lines are written and wired, but they only play once a second crisis exists; a debug flag plays them for review.
- **Built (step 9):** `data/wardenLines.ts` now holds two complete sets side by side, `cause` and `bystander`, typed by one `WardenLines` interface so neither can miss a line. `Warden.role` is `cause` when the run's crisis is WARDEN-09, otherwise `bystander`, and `Warden.lines` picks the set. Every caller (beats, wing remarks, cipher, hardware probe, peak, bridge, win and fail lines) speaks through `g.story.warden.lines`. The bystander WARDEN keeps the flat register but frays: it enforces a quarantine it can't explain, repeats itself, and is quietly afraid of what it is containing. Debug: `?debug&wardenrole=bystander` (or `cause`), and the debug tag shows `role=`.

### 3.7 Threat registry and the validator
- `crisis/threats.ts`: every threat type, the crises it appears in (must be **all**), and its **behavioural tells**: each tell names the crisis, the evidence type it counts as, and its scanner mode.
- New validator rules:
  - **threat-baseline**: every threat type appears in every crisis (no giveaway enemies).
  - **tell-shared**: every tell's evidence type appears in at least two crises (enforced fully once a second crisis exists; today it checks the declarations).
  - **tell-is-evidence**: every tell maps to an evidence type and a scanner mode; it is registered as a source like any other (step 4 of M5) so it can be live, silent or planted.
  - **tell-in-crisis** (added in build): a tell's evidence type is one its own crisis can make true.
- **Built (step 2):** the registry covers five threats (drone, vitrel, thermopod, crew, WARDEN's voice). Crises not built yet carry a **draft evidence footprint** (`PLANNED_EVIDENCE`) so tell-shared can run today; a crisis's real `CrisisDef` replaces its draft when it is built. Tells for a built crisis must name registered sources. Draft footprints: Pathogen E1 E2 E4 E5 E7 · Resonance E3 E4 E5 E6 E7 · Apex E1 E2 E5 E6 E7.
- WARDEN tells wired now: drone command link (E3, built); vitrels circling a WARDEN relay panel (E3, SIGNAL; interference field disturbing them). Declared for later: thermopods massing on a contaminated duct (Pathogen, BIO), vitrels spiralling round a resonance pocket (Resonance, THERMAL), fauna fleeing a sub-level (Apex, BIO).
- **Built (step 10):** the vitrel tell is a real E3 source, `e3_vitrels`: a hull relay box on the trench floor (cell 15,9, beside the catwalk), seeded live, planted or silent like any other source. While it reads positive, trench school `trench0` holds a tight ring round the relay whenever it's drifting. Light, sound and pingers still pull it off, and the scanner beam counts as light, so it scatters off the ring when you scan. While silent, the school drifts as normal. A SIGNAL scan of the relay gives the reading. Sources gained `school` (a school that carries the tell) and `relay` (build the relay prop). The registry now has 9 tells, and validation passes.

### 3.8 Pressure
- Spawn caps and patrol counts are set by hub stage (`GameState.stage`): at stage 0 the Atrium and the first wings are quiet.
- Escalation beats can add threats (as WARDEN's beat 3 adds a patrol), never a timer.
- **Built (step 5):** every fauna group carries the stage it wakes at (`habitat` in `data/fauna.ts` lists one wake stage per group), and members past a group's first three join one stage later each. Stage 0 has no fauna anywhere. Stage 1 (the Atrium aftershock): one trench school and one East Wing nest, three each. Stage 2 (core surge, dock drain or WARDEN's blackout): the second trench school, the dock school and the trench smoker nest, plus fourth members. Stage 3 brings the second East Wing nest and fifth members; stage 4 the last stragglers. Whatever wakes in the wing you're standing in waits until you leave it, so nothing appears in front of you. A new run or a load wakes everything due at once. Drone patrols are unchanged (WARDEN's beats already set them). Thermopod bites softened from 7 suit damage every 1.6 s to 5 every 2.2 s. Debug: `&stage=N` starts at stage N; `&stageup=T` raises it once after T s; the debug tag shows the stage and `zz` for groups still asleep.

---

## 4. Architecture

### 4.1 New modules
| Path | Purpose |
|---|---|
| `src/systems/Senses.ts` | Shared perception: sight cone, hearing events, heat, light attraction/aversion; used by drones and fauna. |
| `src/systems/Fauna.ts` | Vitrels and thermopods: spawning by habitat and stage, schooling, attacks, weaknesses (heat, light, harpoon), flipping, death, persistence flags. |
| `src/systems/Harpoon.ts` | The harpoon: bolt flight, creature hits, surface bite and haul (collision-checked), reload, noise. |
| `src/crisis/threats.ts` | Threat registry, tells per crisis, pure (validated). |
| `src/story/Standoff.ts` | Seeded standoff: who, where, how it resolves, trust and Chronicle effects. |
| `src/ui/Visor.ts` | Crack overlay and vision narrowing, patch interaction. |
| `src/data/fauna.ts` | Fauna Databank entries and tunables. |

### 4.2 Changes to existing code
| Area | Change |
|---|---|
| `systems/Drones.ts` | Senses moved out to `Senses.ts`; drones become one user of it. |
| `core/Game.ts` | Fauna update, welder discharge hits fauna too, visor state, tracker feed. |
| `ui/Minimap.ts` | Tracker blips, interference ghosts. |
| `data/wardenLines.ts`, `story/Warden.ts` | Role-aware lines (`cause` / `bystander`). |
| `crisis/validate.ts` | threat-baseline, tell-shared, tell-is-evidence. |
| `crisis/sources.ts` | Fauna tells registered as evidence sources. |
| `story/Spike.ts` (bench) | Med-pack recipe. |
| `data/databank.ts` | Vitrel and thermopod entries (scientific and common names). |

---

## 5. Work breakdown

| # | Step | Size | Depends on | Check |
|---|---|---|---|---|
| 1 | ✅ **Senses refactor**: `Senses.ts`, drones on it, no behaviour change | S | — | Drone behaviour unchanged (lamp cone, hearing, pinger lure, alarm). |
| 2 | ✅ **Threat registry and validator rules** | S | — | `npm run validate` passes with the new rules; a deliberately crisis-only threat fails it. |
| 3 | ✅ **Vitrels**: schools, light attraction, nips, heat weakness (welder kills the burst), Databank | M | 1 | Lamp off and still loses them; a pinger pulls them; one discharge kills the school in its burst. |
| 4 | ✅ **Thermopods**: warm clustering, beam aversion, flipping under a held beam, heat immunity, blocking, bites in the dark, Databank | M | 1 | Lit aside from a corridor; held beam flips one; welder does nothing to it; bite only when unlit; cluster reads hot in THERMAL. |
| 4b | ✅ **Harpoon**: dive-locker pickup, bolt, creature kills (glances off upright thermopods), surface haul with collision, reload, noise | M | 3, 4 | Kills a vitrel and a flipped thermopod; hauls across open floor and water; never through a sealed door or pit. |
| 5 | ✅ **Pressure scaling** by hub stage and beats | S | 3, 4 | Stage 0 quiet; caps rise with stage; nothing spawns in your room. |
| 6 | ✅ **Cracked visor**: overlay, narrowed light, two stages, patch | S | — | Hits crack it; patch restores; survives save/load. |
| 7 | ✅ **Minimap tracker**: earned at sonar, blips, interference lies | S | 3 | Moving things blip, still things don't; false blips scale with field. |
| 8 | ✅ **Crew standoff** plus med-packs (heal crew or yourself) | M | — | Each resolution path works; never the only route; Chronicle and trust react. |
| 9 | ✅ **WARDEN baseline voice**: roles, bystander lines, debug preview | S | — | WARDEN runs unchanged; `?debug&wardenrole=bystander` plays the other set. |
| 10 | ✅ **Fauna tells for WARDEN** wired as evidence sources | S | 2, 3 | Validator passes; a live tell reads positive under the right mode. |
| 11 | ✅ **Polish**: sounds, Databank art, screenshots, a run per WARDEN variant | S | all | Review screenshots; each variant still plays end to end. |

**Built (step 11):**
- **Sounds** (`AudioEngine`, all synthesised like the rest): harpoon fire (a pneumatic thunk) and hit (a wet crunch); thermopod bite (a stilt clack and a crunch), flip (a hollow plate knock) and scatter (a patter of stilts as they run from the beam, through the new `Fauna.onScatter`); visor crack (a glassy snap, sharper on the second stage) and patch (a sealant hiss); a motion-tracker ping when a new contact shows (ghost contacts ping too); a med-pack hiss; and a weld seal when a standoff starts.
- **Databank art** (`ui/databankArt.ts`): 96×56 pixel plates drawn in code on a scanner field, scaled up crisp in the entry. The vitrel plate shows the three hooked glass lobes round the toothed mouth and the lamp it hunts. The thermopod plate shows the hex dome on twelve stilts with ember pores, plus an inset of the flipped belly with its soft red core. `?debug&dbadd=vitrel,thermopod&dossier=databank` shows them.
- **A run per WARDEN variant** (headless, seed 7, `&crisis=warden:<variant>`): Scuttle, Lockdown and Mimic each loaded the opening, triggered the standoff at stage 2 (Sato, compromised, at W-1), killed WARDEN with the right cipher (`DOWN`), counted a failure with a wrong cipher (`fails=1`, bridge sealed), and composed the ending, with no console errors. This is a scripted smoke run through the debug hooks, not a hands-on play-through.
- **Screenshots** reviewed: vitrels drawn to the lamp with a stage-2 visor crack and a tracker blip; the standoff guard and dialogue; the stunned guard with the med-pack choice; the Databank plates.


Suggested order: 1 → 2 → 3 → 4 → 4b → 5 → 6 → 7 → 9 → 10 → 8 → 11.

## 6. Risks

- **Difficulty creep**: fauna plus drones plus hazards can bury the investigation. Pressure scaling (step 5) and the quiet early station are the guard; tune with screenshots and play.
- **Performance**: flocking creatures in a forward renderer. Keep counts tiny, share geometry, no per-creature lights (fauna glow is emissive only).
- **Giveaways sneaking back**: any new threat must go through the registry, or the validator fails.
- **Standoffs blocking progress**: every standoff blocks a shortcut, never the critical path; a soft-lock test per standoff site.
- **WARDEN voice drift**: two line sets for one character. Keep them side by side in one file.

## 7. Decisions (resolved questions)

| # | Question | Decision |
|---|---|---|
| Q1 | Fauna names | Scientific-style names for original creatures: ***Vitrelis photophaga*** ("vitrel") and ***Thermopoda erebensis*** ("thermopod"). Still open to renaming. |
| Q2 | Fighting small creatures | Each creature has a **weakness** to one kind of tool and shrugs off another (vitrel: weak to heat; thermopod: weak to light, which flips it for the kill). Plus a new **harpoon**: kills small creatures, and fired into a surface it hauls Vance across (§3.2b). |
| Q3 | Treatment | A med-pack from the fabricator (once Rostova is free) heals injured crew **or Vance**. |
| Q4 | Minimap tracker | Earned at the sonar console after North power. |
| Q5 | Visor patch | Automatic at any O₂ station while refilling; never a chore. |
| Q6 | Standoffs per run | One, seeded, at an escalation beat. |
