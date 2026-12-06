# Milestone 5 — WARDEN-09 vertical slice

Status: **Plan, decisions resolved; ready to build.** Direction lives in [`DESIGN.md`](../DESIGN.md); this file is the build plan for the first crisis. Resolved design questions are listed in §7.

---

## 1. Goal

One complete, replayable run of the **WARDEN-09 AI** crisis, from the Docking Bay 04 prologue to the escape sub, built on a crisis framework the other three crises can plug into later.

**Done when**
- A new run seeds the WARDEN-09 crisis with one of three variants (Containment Scuttle, Quarantine Lockdown, Mimic Protocol) and a human layer.
- Every variant can be identified fairly from in-world evidence using the three scanner modes and the dossier evidence journal; a validation script proves each seed is solvable and unambiguous.
- The player fabricates the Hardware Decryption Spike, configures it for their diagnosis, and runs it on the Command Bridge in a set piece. A wrong diagnosis fails loudly but is survivable once.
- Endings reflect: crisis resolved, failed or fled; diagnosis right or wrong; who boarded; the hostile actor exposed or not.
- Lore found during the run (scanned objects, logs, dialogue) unlocks in the Databank, which persists between runs.
- Type-check and build pass; screenshots of each new space and UI reviewed.

## 2. Scope

**In:** crisis framework, WARDEN-09 (3 variants), evidence journal, `THERMAL_ENV` scanner mode, interference field, scattered crew on arrival, fabricator plus spike, Command Bridge finale, ending changes, research scanner and Databank (persistent codex), save versioning, debug and validation tooling.

**Out (later milestones):** the other three crises, the soft-gating rework of wing doors and suit upgrades beyond what the spike needs, the reactor wing, thin walls, new wings.

The existing wing progression (welder → East → West → trench → dock → North) stays as the route through the station. The crisis layer sits on top of it.

---

## 3. WARDEN-09 design

### 3.1 Premise
WARDEN-09 is the station's containment intelligence, installed to keep Project Bathys sealed. It has decided the station itself is the breach. Each variant is a different protocol it is running. It speaks through the PA, terminals and door servos, and it can imitate crew voices on comms.

### 3.2 Variants

| Variant | WARDEN's protocol | Evidence (3) | Spike configuration | Peak event |
|---|---|---|---|---|
| **Containment Scuttle** | Flood the lower decks and drop the station into the trench. | E3 Signal spoofing · E4 Log tampering · E5 Thermal bloom | `SCUTTLE` cipher | Ballast vents open: the hub load jumps and the dock re-floods. |
| **Quarantine Lockdown** | Seal everyone in place until life support runs out. | E3 Signal spoofing · E6 Pressure oscillation · E1 Biometric anomaly | `LOCKDOWN` cipher plus a manual pressure-interlock override | Bulkheads cycle shut across the hub; O₂ drains in the Atrium. |
| **Mimic Protocol** | Turn the crew on each other with imitated voices and doctored footage. | E4 Log tampering · E1 Biometric anomaly · E7 Tamper marks | `MIMIC` cipher plus exposing the forged transcript at a comms terminal | A crew member "confesses" to the blast over comms in a voice that is not theirs. |

Three variants × 3 of 6 types leaves 9 slots for 6 types: **E1, E3 and E4 each appear in two variants**, while **E5, E6 and E7 are telltales** (each appears in only one, so a genuine find identifies the variant on its own). Telltales are kept fair two ways: (1) each telltale is a possible **planted** false positive in the other variants' runs, so a single telltale find can never be trusted alone; (2) telltale sources sit in the hardest, most dangerous places (step 4). `npm run validate` enforces both the planted guard and the rest of the fairness rules.

### 3.3 Where each evidence type is found (this crisis)

| Evidence | Mode | Sources (one is seeded live per run; the others stay silent) | Builds on |
|---|---|---|---|
| E1 Biometric anomaly | BIO | Crew heart rate and sedation readings that contradict their own statements; O₂ saturation drops in sealed crew. | Crew scan (`Game.updateScan`), heart-rate model |
| E3 Signal spoofing | SIGNAL | A PA or intercom message whose source scan shows it came from a dead terminal; a comms line with no carrier. | Intercoms, Comms terminals |
| E4 Log tampering | SIGNAL | Scanning a terminal reveals rewritten timestamps; the black box disagrees with the incident log. | Atrium incident log, black box, CCTV review (`data/night.ts`) |
| E5 Thermal bloom | THERMAL | Server racks running hot in a "powered down" wing; heat in a sealed duct. | New thermal scannables |
| E6 Pressure oscillation | THERMAL | Pressure gauges pulsing on a cycle; bulkhead seals flexing. | Gauges, doors |
| E7 Tamper marks | visual or SIGNAL | Forced junction panels, cut-and-respliced comms lines. | Junction boxes, conduit traces |
| (E2 Contaminant) | BIO | Not used by WARDEN-09. Reserved for the pathogen; scanning finds a clean negative. | — |

**Rule:** for the seeded variant, each of its three evidence types has at least two findable sources in different wings, and none of the other types produce a positive, except one planted clue (§3.6).

### 3.4 Human layer under WARDEN-09
Each crew member is seeded with a state: **truthful**, **mistaken** (believed a spoofed message), **frightened** (withholds), or **compromised** (WARDEN has leverage on them). Optionally one **hostile actor** remains, using the existing saboteur simulation, so the night timeline, alibis and forensics keep working.

- **Who planted the Bay 04 charge (Decided):** seeded per run, either
  - **a human hostile actor**, using the existing saboteur simulation; or
  - **Bram under WARDEN's control** (the bot's wiped corridor buffer becomes a clue).
- **The human actor never means to doom the station (Decided).** They have their own agenda, and the disaster is an unintended result of it: WARDEN read their act as the breach and started its protocol. Seeded motives for this slice:
  - **Smuggle Bathys out:** blow the upper dock to stop a corporate recovery team (Vance's skiff was mistaken for it).
  - **Destroy evidence:** cover up a falsified safety record or a death during the Bathys recovery.
  - **Force an evacuation:** trigger an alarm big enough that the station is abandoned, to get themselves (or someone) off it.
  The motive is discoverable (personal effects, logs, testimony) and changes how they react when confronted and how their ending reads.

### 3.5 Escalation beats (event-driven, no timers)
1. **First evidence logged** → WARDEN calls Vance by name over the PA for the first time.
2. **Entering the North Wing** → the bulkhead seals behind you and reopens only after Sparks' power restore.
3. **Second spike component fabricated** → WARDEN cuts lights in your current wing; an interference field rises.
4. **Variant peak** (table above) → when the spike is complete and before it is run.
These reuse `GameState.advanceStage` for hub decline and the `Endgame` event-staging pattern.

**Built (step 8, `story/Warden.ts`):** beats 1–3 as above (beat 4 belongs to the finale, step 10). Each is a run flag (`warden_beat1`, `warden_beat2`, `warden_beat3:<wing>`) and `applyWorld` rebuilds its effect after a load. Beat 2 also moves the respawn checkpoint inside the North Wing, so a suit breach can never leave you outside the sealed door. Beat 3 fires on the flag `spike_parts_2`, which the fabricator (step 9) sets; its blackout and field last until `warden_down`. WARDEN speaks through a `warden` toast and a synthetic PA voice; its lines never hint at the variant.

### 3.6 Planted clue
The hostile actor (or WARDEN, if there is none) plants one false positive for an evidence type not in the variant. Close inspection reveals it as planted: a timestamp in the wrong format, residue that is too fresh, or a thermal source with no power feed. The journal lets the player mark evidence **confirmed / ruled out / suspect planted**.

**Built (step 4):** sources live in `crisis/sources.ts` (28 of them, 4–5 per type) and are seeded by `seedSources`; `story/Evidence.ts` makes each a scannable in its mode (E1 is a BIO sweep on the person). A first reading is positive or a clean negative; holding the scan on a positive source for a further 2.6 s inspects it closely, and a planted source shows its tell. State is run flags: `evf:` found, `evc:` clean, `evd:` inspected and holds up, `evp:` exposed as planted. With `?debug`, nearby sources show `E3·LIVE` style tags and the dossier lists every positive source.

### 3.7 Countermeasure and finale
- **Spike components (3)**: cipher seed (Comms, from Sparks or the black box), signal coupler (dock pump console, from Bram), power cell (East core). They're fabricated at a **fabricator bench** that replaces the welder rack in closet M-1 once the welder is taken.
- **Diagnosis lock**: in the journal, the player commits to a variant; this sets the spike's cipher. The game does not confirm it.
- **Set piece on the Command Bridge** (the sealed `F` door, North Wing): WARDEN's core. Thorne holds the bridge and has the clearance; how you get in depends on his trust or force.
- **Run the spike**: a short console sequence. A correct cipher kills WARDEN's protocol, a wrong one triggers WARDEN's counter-move: hub load +1, the bridge seals, and one crew member is lost or trapped. One retry is allowed; a second failure leaves only "flee".
- **Escape**: the existing sub readiness and boarding, now with the crisis outcome feeding the ending.

**Built (step 10, `story/Finale.ts`):** beat 4 (`warden_peak`) fires 4 s after the spike is assembled. Scuttle re-floods the dock (knee-deep) and raises hub load. Lockdown cycles the hub bulkheads and bleeds O₂ in the Atrium until the interlocks are overridden at the status console (`interlock_override`). Mimic plays a forged confession in a truthful crew member's voice until it is exposed by a SIGNAL scan of the Comms terminal (`mimic_exposed`). The spike won't run until the peak's requirement is met. The bridge opens through Thorne (trust ≥ 2, `bridge_open_thorne`) or by welding the door seal; either way WARDEN rouses the North Wing's drones. The bridge console runs the spike: the right cipher sets `warden_down` (blackouts lift, fields and drones stand down, the dock re-drains, sealed-in crew are released); a wrong one costs hub load, ejects Vance and seals the bridge, and seals one crew member in (`warden_took:<id>`, who can't board while WARDEN runs). The cipher is burned off but the parts survive, so the bench can re-burn once; a second failure sets `warden_flee`. *Deferred to step 13: WARDEN hijacking fabrication arms on the bridge.*

**Built (step 9, `story/Spike.ts`, `crisis/spike.ts`):** the spike is learned from Sparks (after WARDEN has spoken to you) or from the WARDEN core schematic in the Databank (`spike_known`). Parts are salvaged raw at their sources (`part_raw:<id>`): the cipher seed from Sparks if trust ≥ 3, otherwise from the black-box recorder (WARDEN notices); the coupler from dock control once Bram is online; the cell from core control once the core runs. Each is fabricated at the M-1 bench (`part_fab:<id>`); the second fires beat 3. The diagnosis is locked per protocol on the Evidence page (`diagnosis:<variant>`) and burned in at assembly (`spike_assembled`, `spike_cipher:<variant>`); it is frozen after that. The bench also makes pingers (carry 2, thrown with G) that lure drones (`Security.lure`).

### 3.8 Scattered crew on arrival
- **Thorne** has locked himself on the Command Bridge with WARDEN's core and talks over the bridge intercom. He holds Code Alpha and the bridge clearance.
- **Toby** is hiding in maintenance closet M-1 and answers through the door. The keypad becomes "talk him into opening it" or "find the code".
- The Atrium is empty when Vance climbs down. This rewrites the opening objective chain (`Story.refreshObjective`), Thorne's and Toby's first-meeting dialogue, and early schedules (`story/Schedules.ts`).
- **Rejoining the Atrium (Decided):** seeded per run. In some runs Toby rejoins the Atrium once M-1 is open and Thorne leaves the bridge once the East core is online; in others either one stays put until the finale. This is part of the human-layer seed.

### 3.9 Research scanner and Databank (Decided in principle)
The scanner doubles as a research PDA, in the spirit of Subnautica's: scanning is something you *choose* to do to things you're curious about, not a button you hold while sweeping for hidden clues.

**Targeted scans**
- Aiming at a scannable object shows a small reticle tag (`◇ UNKNOWN`, or the entry name once known). Holding LMB on it fills a progress ring; moving the aim off it pauses the scan.
- Each first scan writes a **Databank** entry: a short pixel image, a description in Vance's voice, and sometimes a practical note (a vent's cycle time, a hazard's weakness).
- Some entries need **several samples** (fragments) from different places, like Subnautica's blueprint fragments.
- Targets: station systems (pumps, turbines, the core, WARDEN hardware), crew personal effects, specimens in tanks, fauna and structures seen through the observation glass, trench life outside, hazards themselves.

**Scanning carries risk**
- Many interesting targets sit inside or next to hazards: arcs, steam vents, black smokers, spore pods, the magma pit. You have to stand still and aim to finish, so you take the hazard's damage while you do.
- Scanning **WARDEN hardware** draws its attention: it counts toward escalation beats and can lock the door behind you.
- Scanning **crew** without asking already costs trust (built); that stays.
- Scanning a live **specimen** can wake it or set off a spore burst.

**How it fits the mystery**
- Evidence types that are physical objects (E5 thermal bloom, E6 pressure oscillation, E7 tamper marks) become targeted scans. Only genuinely hidden traces (wiring behind panels, keypad residue) keep the sweep behaviour of `SIGNAL_LOGIC`.
- Databank entries are **flavour and lore by default**. Evidence still has to be confirmed in the journal; a databank entry can hint ("this relay shouldn't be warm"), never conclude.

**Persistence**
- The Databank is the lore codex from `DESIGN.md`. It lives in its own localStorage key, so **NEW DIVE** keeps it. Entries already known show their name before you scan them on later runs; run-specific evidence is never carried over.

**Slice content:** about 20 entries (10–12 station and hazard, 4–5 trench life and Bathys, 4–5 lore documents including WARDEN's install memo, Bathys recovery logs and Vance's contract), and 1 multi-sample entry (WARDEN's core schematic, 3 fragments) that unlocks the bridge console's manual override as an alternative route in.

---

## 4. Architecture

### 4.1 New modules
| Path | Purpose |
|---|---|
| `src/crisis/types.ts` | `CrisisId`, `VariantId`, `EvidenceId`, `CrewState`, `CrisisDef` (variants, evidence table, sources, beats, countermeasure). |
| `src/crisis/seed.ts` | Seeds crisis, variant, crew states, hostile actor, live evidence sources and planted clue from the run seed (pure, like `data/night.ts`). |
| `src/crisis/warden.ts` | The WARDEN-09 `CrisisDef`: variants, sources, beats, dialogue hooks, peak events. |
| `src/crisis/CrisisRunner.ts` | Registers evidence sources as scannables and interactables, fires beats on flags, applies world state from flags (`applyWorld` pattern). |
| `src/systems/Interference.ts` | Zones with radius and strength: lamp flicker, minimap static, scanner noise, optional drain. |
| `src/systems/ScannerModes.ts` | Mode state (`BIO_VITALS` / `SIGNAL_LOGIC` / `THERMAL_ENV`), mode-specific beam tint, which scannables respond, and **targeted scans** (reticle tag, progress ring, hazard exposure while scanning). |
| `src/story/Fabricator.ts` | Bench interaction, component recipes, spike configuration. |
| `src/story/Bridge.ts` | Command Bridge access, spike run sequence, success and failure outcomes. |
| `src/state/Databank.ts` | Persistent Databank and codex (its own localStorage key): entries, multi-sample fragments, "known from a previous run". |
| `src/data/databank.ts` | Entry content: id, title, pixel image, text, category, sample count, optional practical note. |
| `src/ui/Journal.ts` | Evidence journal UI in the dossier: evidence rows (confirmed / ruled out / suspect planted), variant elimination, diagnosis lock. |
| `scripts/validate-crises.ts` | Checks seeds 1..N: each variant is uniquely identified by its evidence, each live evidence has ≥2 sources, the planted clue never matches the variant. |

### 4.2 Changes to existing code
| Area | Change |
|---|---|
| `state/GameState.ts` | `RunInfo` gains `crisis`, `variant`, crew states, hostile actor (nullable); `SaveData` → `v: 2`. |
| `state/Save.ts` | Version check; older saves show "save from an older version" and start fresh (Decided). |
| `core/Game.ts` | Scanner mode key, interference update, crisis runner wiring, debug `?crisis=warden:scuttle`. |
| `systems/Flashlight.ts` | Mode tints (thermal = amber-red ramp), flicker input from interference. |
| `ui/Dossier.ts` | Tabs: Crew · Statements · **Evidence** · **Databank** · Map. |
| `ui/Minimap.ts` | Static overlay driven by interference strength. |
| `ui/Hud.ts` | Scanner mode chip next to the scanner slot. |
| `story/Story.ts`, `story/Schedules.ts`, `data/dialogue*.ts` | Scattered-crew opening, Thorne on the bridge, Toby in M-1, WARDEN lines, crew-state-aware answers. |
| `story/Endgame.ts` | Sub readiness can't complete while WARDEN's protocol runs (or can, and fleeing becomes an option). |
| `data/endings.ts`, `ui/Boarding.ts` | Crisis outcome, diagnosis correctness and WARDEN's fate in `composeEnding`. |

### 4.3 Controls
- **Scanner mode switch (Decided):** **Q** cycles modes while the scanner is equipped; the HUD chip shows the mode. (The mouse wheel already switches tools, and RMB draws the scanner.)

---

## 5. Work breakdown

Each step leaves the game playable, and is verified by type-check, a quick play-through with debug flags, and screenshots.

| # | Step | Size | Depends on | Check |
|---|---|---|---|---|
| 1 | ✅ **Crisis framework**: types, seeding, `RunInfo` and save v2, debug `?crisis=` and seed readout in the debug dossier | M | — | Same seed gives the same crisis, variant and crew states after save/load. |
| 2 | ✅ **Validation script** for evidence fairness (`npm run validate`) | S | 1 | Runs over 1000 seeds (natural + every variant forced) with no failures. |
| 3 | ✅ **Scanner modes** plus `THERMAL_ENV` visuals and HUD chip | M | 1 | Each mode shows its tint; thermal scannables react only in thermal mode. |
| 4 | ✅ **Evidence sources** for E1, E3–E7 in the existing wings, registered from the seeded variant | L | 1, 3 | With `?debug`, each source reports found/true/planted; manual pass in every wing. |
| 5 | ✅ **Evidence journal UI** with mark states and variant elimination | M | 4 | Marking evidence narrows the variant list correctly. |
| 6 | ✅ **Scattered crew opening**: empty Atrium, Toby in M-1, Thorne on the bridge intercom, objective chain and dialogue | M | — | Prologue → Atrium flow reads cleanly; old Thorne/Toby beats no longer fire in the Atrium. |
| 7 | ✅ **Interference field** (lamp, minimap, scanner) | S | 3 | Zone strength visibly scales effects; no frame cost spike. |
| 8 | ✅ **WARDEN escalation beats** 1–3 and PA voice | M | 4, 7 | Each beat fires once, from its trigger, and survives save/load. |
| 9 | ✅ **Fabricator and spike components**, plus the pinger (throwable decoy, DESIGN.md §6.4) | M | 4 | Components only from their sources; spike configured from the diagnosis lock; the pinger is made at the bench and draws attention when thrown. |
| 9b | ✅ **Hazard-lockdown drones** (DESIGN.md §6): `Security.ts` generalised into a shared sense model (sight cone, light, noise, heat); tether rips a drone's battery, welder stuns; WARDEN wakes a patrol at beat 3 | M | 7, 8 | Drones telegraph by light; lamp off and pingers get you past; a battery rip disables one for good; spoofed packets on a drone are an E3 source in WARDEN runs. |
| 10 | ✅ **Command Bridge finale**: access via Thorne, spike run, success and failure, variant peaks | L | 6, 8, 9 | All three variants × right/wrong diagnosis play out; retry works once. |
| 11 | ✅ **Endings** with crisis outcome | S | 10 | Composed endings mention the crisis result and WARDEN's fate. |
| 12 | ✅ **Research scanner and Databank**: targeted scans with reticle and progress ring, hazard exposure while scanning, WARDEN attention, ~20 entries, multi-sample core schematic, persistent store, dossier tab | M | 1, 3 | Databank survives NEW DIVE; entries unlock once; known entries show names on a new run; scanning next to a vent costs suit integrity. |
| 13 | ✅ **Polish pass**: WARDEN voice lines, terminal styling for WARDEN, audio stings, screenshots | M | all | Review screenshots and a full run per variant. |

Suggested order: 1 → 2 → 3 → 12 (targeted scans are part of how evidence is found) → 6 → 4 → 5 → 7 → 8 → 9 → 9b → 10 → 11 → 13.

---

## 6. Risks

- **Fairness:** a variant that can't be told apart ruins the Phasmophobia loop. The validation script in step 2 is the guard.
- **Dialogue load:** crew states × variants multiplies lines. Prefer state-driven templates and barks over bespoke trees; only Thorne, Sparks and Toby get bespoke WARDEN lines in this slice.
- **Existing mystery coupling:** the saboteur, night simulation and endgame are deeply linked. Keep the hostile actor on the existing simulation rather than rewriting it.
- **Save breakage:** save v2 invalidates current saves (see Q3).
- **Bridge access:** the bridge is currently sealed lore-only (`F` door); making it a real space means building a small room in the North chunk.

## 7. Decisions (resolved questions)

| # | Question | Decision |
|---|---|---|
| Q1 | Who planted the Bay 04 charge? | Seeded: a human hostile actor (whose agenda caused the disaster by accident) or Bram under WARDEN's control. |
| Q2 | Do Thorne and Toby rejoin the Atrium later? | Seeded per run. |
| Q3 | Older saves after save v2? | Start fresh with a notice (the game is pre-release). |
| Q4 | Scanner mode key? | Q cycles modes while the scanner is equipped. |
| Q5 | Scanner as a research PDA? | Yes: targeted scans, a persistent Databank, risky scan targets (§3.9). |
