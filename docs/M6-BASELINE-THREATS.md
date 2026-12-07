# Milestone 6 — Baseline threats

Status: **Plan, open questions in §7.** Direction lives in [`DESIGN.md`](../DESIGN.md) §6 (Threats); this file is the build plan. It comes after the WARDEN-09 slice ([`M5-WARDEN-09.md`](M5-WARDEN-09.md)) and before the Trench Pathogen crisis.

---

## 1. Goal

Make the station dangerous **in every run, whatever the crisis**, with a small set of threats you read, avoid and outsmart, and that the next three crises can change the behaviour of without ever adding a giveaway enemy.

**Done when**
- Trench fauna live in the exterior trench, the flooded dock and warm ducts: a light-hungry swarmer and a light-shy crawler, both small enough to fight, both sensed by the same model as the drones.
- One crew member per run can turn a frightened standoff into an obstacle you resolve without combat.
- Hard hits crack the visor (narrowed vision) until patched; a minimap tracker shows moving things and lies under interference.
- WARDEN-09 is restructured as a **baseline voice**: its lines know whether it is the cause of the crisis or a bystander, ready for the next crisis.
- `npm run validate` gains cross-crisis rules: no threat type belongs to only one crisis, and every behavioural tell is declared for at least two crises.
- Pressure scales with escalation: the early station is quiet enough to investigate.
- Type-check, validation and build pass; screenshots of each threat and UI reviewed; a run per WARDEN variant still plays end to end.

## 2. Scope

**In:** a shared sense model, two fauna types, fighting small creatures, crew standoffs (and baseline treatment), the cracked visor, the minimap tracker, WARDEN as a baseline voice, a threat registry and the cross-crisis validator rules, escalation-scaled spawning, Databank entries for the new creatures.

**Out (later milestones):** the Apex stalker (Apex Organism crisis), Pathogen-specific infection and antigen (Pathogen crisis), resonance anomalies (Resonance crisis), new wings, suit upgrades beyond a visor patch.

Only WARDEN-09 exists as a crisis today, so the "crisis changes behaviour" hooks are built here with WARDEN's tells wired and the others **declared** for the crises still to come.

---

## 3. Design

### 3.1 One sense model for everything that hunts
`systems/Drones.ts` already senses by sight cone (longer with your lamp on), hearing (footsteps, dashes, welding, pingers) and heat (right underneath). Lift that into `systems/Senses.ts` so drones, fauna and, later, the Apex stalker share it. Each creature type picks its senses and weights:

| Threat | Sight | Hearing | Heat | Light |
|---|---|---|---|---|
| Lockdown drone | cone, doubles with your lamp | yes | close range | — |
| Swarmer | short, any direction | footsteps, splashing | — | **drawn to it** |
| Crawler | none | vibration (dashes) | **drawn to warmth** | **flees the beam** |

Pingers lure anything that hears.

### 3.2 Trench fauna
Original creatures (working names, see Q1), small and sparse: 3–6 alive at once in the whole station.

- **Swarmers**: finger-length, translucent, eel-like, in loose groups of three to five. Washed in through flooded locks. They drift toward light and movement and nip on contact (a little integrity each). Lamp off and stand still and they lose interest; a pinger pulls them away. Live in the exterior trench, the flooded dock and shallow water.
- **Crawlers**: palm-sized, armoured, isopod-like. They cluster on warm vents, ducts and the core loop, and skitter out of the lamp beam (like the light-shy vines). In tight corridors they block the way until lit aside. Bump one in the dark and it bites.
- **Fighting them**: a welder discharge (the same move that stuns a drone, with the same heat cost) kills one; the tether can yank one off you. Groups are the danger, not individuals.
- **Spawning**: seeded per run in their habitats, topped up on escalation beats (hub stage), never respawning in a room you are standing in. Each type has a Databank entry; scanning a live one is a risky research target.
- **No giveaways**: both types exist in every run. A crisis may change how they behave (§3.6), never whether they appear.

### 3.3 Crew under strain
- **Standoffs**: one crew member per run (seeded, from those marked *frightened* or *compromised*) barricades a room or blocks a route at an escalation beat: a welded hatch, a shoved-over crate stack, a stun baton raised. You resolve it by **talking** (trust threshold), **showing evidence** (a confirmed journal entry that answers their fear), **another route** (every standoff blocks a shortcut, never the only path), or as a last resort a **welder stun** (they drop, trust falls hard, and the Chronicle remembers). Never combat.
- **Baseline treatment** (Q3): crew hurt by hazards, drones or arms can be patched with a med-pack from the MedBay (made at the fabricator once Rostova is free). It restores them and raises trust. The Pathogen crisis later adds the antigen on the same hook.

### 3.4 Cracked visor
- A hit above a threshold (drone zap, fabrication arm, crawler bite in the dark, a breach in a hazard) cracks the visor: a hairline overlay and a narrower field of light. A second hard hit splinters it further.
- It never kills; a full breach is still the existing checkpoint respawn.
- Patched at an O₂ station, or with a sealant from the fabricator (Q5).

### 3.5 Minimap tracker
- Acoustic blips on the minimap for moving things within range: drones, fauna, crew walking fast. Stillness is invisible to it, which is the point.
- Earned rather than given (Q4): a tracker module from the sonar console once North power is on.
- **It lies under interference**: false blips, dropouts, smeared positions, scaled by field strength. Since WARDEN, resonance and reactor zones all cause interference, a corrupted tracker is a symptom shared across crises.

### 3.6 WARDEN-09 as a baseline voice
WARDEN is installed in every run (it was put there to contain Bathys), so it must speak in every run without giving the crisis away.

- `data/wardenLines.ts` gains a **role**: `cause` (WARDEN-09 runs: today's lines) and `bystander` (other crises: it enforces a real quarantine, glitches, or is frightened). The same events (first evidence, sealing a wing, the hull dropping) trigger both; only the wording differs, and both sound equally sinister.
- Its presence proves nothing; its packets and logs (E3, E4) are the evidence. The drone command link (E3) already reads clean in non-WARDEN logic.
- In this milestone the bystander lines are written and wired, but they only play once a second crisis exists; a debug flag plays them for review.

### 3.7 Threat registry and the validator
- `crisis/threats.ts`: every threat type, the crises it appears in (must be **all**), and its **behavioural tells**: each tell names the crisis, the evidence type it counts as, and its scanner mode.
- New validator rules:
  - **threat-baseline**: every threat type appears in every crisis (no giveaway enemies).
  - **tell-shared**: every tell's evidence type appears in at least two crises (enforced fully once a second crisis exists; today it checks the declarations).
  - **tell-is-evidence**: every tell maps to an evidence type and a scanner mode; it is registered as a source like any other (step 4 of M5) so it can be live, silent or planted.
- WARDEN tells wired now: drone command link (E3, built); swarmers circling a WARDEN relay panel (E3, SIGNAL; interference field disturbing them). Declared for later: crawlers massing on a contaminated duct (Pathogen, BIO), swarmers spiralling round a resonance pocket (Resonance, THERMAL), fauna fleeing a sub-level (Apex, BIO).

### 3.8 Pressure
- Spawn caps and patrol counts are set by hub stage (`GameState.stage`): at stage 0 the Atrium and the first wings are quiet.
- Escalation beats can add threats (as WARDEN's beat 3 adds a patrol), never a timer.

---

## 4. Architecture

### 4.1 New modules
| Path | Purpose |
|---|---|
| `src/systems/Senses.ts` | Shared perception: sight cone, hearing events, heat, light attraction/aversion; used by drones and fauna. |
| `src/systems/Fauna.ts` | Swarmers and crawlers: spawning by habitat and stage, flocking, attacks, death, persistence flags. |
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
| `story/Spike.ts` (bench) | Med-pack and sealant recipes. |
| `data/databank.ts` | Swarmer and crawler entries. |

---

## 5. Work breakdown

| # | Step | Size | Depends on | Check |
|---|---|---|---|---|
| 1 | **Senses refactor**: `Senses.ts`, drones on it, no behaviour change | S | — | Drone behaviour unchanged (lamp cone, hearing, pinger lure, alarm). |
| 2 | **Threat registry and validator rules** | S | — | `npm run validate` passes with the new rules; a deliberately crisis-only threat fails it. |
| 3 | **Swarmers**: spawning, light attraction, nips, welder kill, tether yank, Databank | M | 1 | Lamp off and still loses them; a pinger pulls them; one discharge kills one. |
| 4 | **Crawlers**: warm clustering, beam aversion, blocking, bites in the dark, Databank | M | 1 | Lit aside from a corridor; bite only when unlit; cluster reads hot in THERMAL. |
| 5 | **Pressure scaling** by hub stage and beats | S | 3, 4 | Stage 0 quiet; caps rise with stage; nothing spawns in your room. |
| 6 | **Cracked visor**: overlay, narrowed light, two stages, patch | S | — | Hits crack it; patch restores; survives save/load. |
| 7 | **Minimap tracker**: earned at sonar, blips, interference lies | S | 3 | Moving things blip, still things don't; false blips scale with field. |
| 8 | **Crew standoff** plus baseline treatment (med-pack) | M | — | Each resolution path works; never the only route; Chronicle and trust react. |
| 9 | **WARDEN baseline voice**: roles, bystander lines, debug preview | S | — | WARDEN runs unchanged; `?debug&wardenrole=bystander` plays the other set. |
| 10 | **Fauna tells for WARDEN** wired as evidence sources | S | 2, 3 | Validator passes; a live tell reads positive under the right mode. |
| 11 | **Polish**: sounds, Databank art, screenshots, a run per WARDEN variant | S | all | Review screenshots; each variant still plays end to end. |

Suggested order: 1 → 2 → 3 → 4 → 5 → 6 → 7 → 9 → 10 → 8 → 11.

## 6. Risks

- **Difficulty creep**: fauna plus drones plus hazards can bury the investigation. Pressure scaling (step 5) and the quiet early station are the guard; tune with screenshots and play.
- **Performance**: flocking creatures in a forward renderer. Keep counts tiny, share geometry, no per-creature lights (fauna glow is emissive only).
- **Giveaways sneaking back**: any new threat must go through the registry, or the validator fails.
- **Standoffs blocking progress**: every standoff blocks a shortcut, never the critical path; a soft-lock test per standoff site.
- **WARDEN voice drift**: two line sets for one character. Keep them side by side in one file.

## 7. Open questions

| # | Question | Recommendation |
|---|---|---|
| Q1 | Fauna look and names (original creatures, not from any existing game) | Working names **swarmers** (translucent, eel-like, light-hungry) and **crawlers** (armoured, isopod-like, light-shy). Rename freely. |
| Q2 | How do you fight small creatures? | Welder discharge (kills one, costs heat) and tether yank. No new weapon tool. |
| Q3 | Baseline treatment | A med-pack (fabricator, once Rostova is free) patches injured crew; Pathogen's antigen later uses the same hook. |
| Q4 | Minimap tracker: from the start, or earned? | Earned at the sonar console after North power, so the first half of a run is blind. |
| Q5 | Visor patch | O₂ stations patch it, so it's a detour, not a resource grind. |
| Q6 | How many standoffs per run? | One, seeded, at an escalation beat. |
