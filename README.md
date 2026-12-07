# Abyssal Protocol

Top-down 2.5D mystery-adventure aboard **Station Erebus-9**, 6,000 m down in the Calypso Trench.
The look is a bleak, grounded, industrial pixel-3D diorama: a fixed low-res render, crisp nearest-neighbour textures, toon lighting, dithering and 10 FPS stepped animation (see [Art direction](#art-direction-abyssal-protocol)).
The game uses vanilla Three.js, TypeScript and Vite. Audio and assets are procedural, so it makes no network calls at runtime and can be wrapped in Electron or Tauri.

## Run

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check + production build to dist/
npm run preview    # serve the production build
```

### URL parameters (for testing)

| Param | Effect |
|---|---|
| `?seed=123` | Fixed run seed. Same saboteur and same world variation every time. |
| `?debug` | Shows the hidden run state (saboteur, crisis, variant, crew states, playstyle traits, trust) in the dossier and exposes `window.__game`. |
| `?debug&crisis=warden:mimic` | Debug only: forces the crisis and/or variant (`warden`, `warden:scuttle`, `lockdown`, `mimic`). |
| `?autostart` | Skips the title screen and intro (a new run still starts in the Docking Bay 04 prologue). |
| `?skipprologue` | Starts in the Central Atrium with the scanner, as before the prologue existed. |
| `?debug&at=prologue:14,4` | Debug only: puts the diver on a local cell of a chunk (`atrium`, `east`, `west`, `trench`, `south`, `north`, `prologue`). |
| `?debug&flags=pro_scanner,pro_breaker` | Debug only: sets story flags before play (the world is rebuilt from them). |
| `?debug&warp=3` | Debug only: simulates N seconds before the first frame, so lights and ambience have settled (handy for screenshots). |
| `?debug&rejoin=thorne,toby` | Debug only: override the seeded rejoin roll (list who rejoins the Atrium; `?debug&rejoin=` for neither). |
| `?debug&fire=spike_parts_2` | Debug only: set flags *with* their events (unlike `flags`), so story reactions run — e.g. WARDEN beats. |
| `?debug&warp=8&ending` | Debug only: launch the sub at once (everyone who can boards; `ending=stay` keeps Vance behind) and show the whole ending. |
| `?debug&term=core` | Debug only: open WARDEN-09's core console (`core`) or the Atrium status console (`status`) right after start. |
| `?debug&stage=3` | Debug only: start at hub stage N (fauna wake by stage: none at 0). `&stageup=T` raises it once after T seconds. |
| `?debug&stage=3&vitrelat=trench:12,7` | Debug only: move a vitrel school onto a cell. Add `&discharge=3&warp=4` to fire a welder discharge into it. |
| `?debug&stage=3&thermoat=trench:11,6&aimat=trench:13,6` | Debug only: move a thermopod nest onto a cell and pin the lamp aim on another (hold the beam to flip them). |
| `?debug&stage=3&at=trench:12,6&aimat=trench:17,6&fireharpoon=0.3&warp=2.5` | Debug only: equip the harpoon and fire it along the aim after N seconds (here into the trench wall, hauling Vance over). `&harpoonpod` aims at the nearest thermopod instead. |
| `?debug&spikerun=6` | Debug only: run the seated spike after N seconds, as the bridge console would (blockers included). Pair with `&crisis=warden:<variant>` and `&fire=spike_assembled,spike_cipher:<variant>`. |
| `?debug&interfere=0.8` | Debug only: drop an interference zone of that strength (0–1, radius 14) where the diver starts. |
| `?debug&talk=toby` | Debug only: open a crew member's dialogue remotely right after start. |
| `?debug&dossier=evidence` | Debug only: open the dossier on a page (`field`, `evidence` or `databank`) right after start. |
| `?debug&scanmode=thm&scanhold` | Debug only: start in a scanner mode (`bio`, `sig`, `thm`) and keep the scanner sweeping without a mouse. |

Saves are a single checkpoint slot in localStorage. **NEW DIVE** on the title screen wipes it.

## Developer mode (playtesting)

Open the game with `?dev` (for example `http://localhost:5173/?dev`; any `?debug` URL has it too) and press **\`** (backquote) to open the developer panel. The game pauses while it's open; **\`** or **Esc** closes it. A small `DEV` chip at the bottom of the screen shows what's switched on and how much of the checklist is ticked.

**Tools tab**
- **God mode**: knocks still push you, but nothing damages the suit and O₂ never runs out. **Fast move** walks at 1.8×.
- **Jump to milestone** (M0–M7): adds the story flags a real playthrough has at that point, rebuilds the station from them and saves. M0 is the Atrium with the scanner, M2 the core online, M4 the dock drained (the crew standoff can fire), M6 the spike built with the right cipher, M7 the finale. Jumps only move forward; reload the page to undo one.
- **Teleport** to any wing, **Give** any tool, pingers, med-packs or a full suit and O₂, set the **hub stage** (quietly, or raise it with its event), and **M6 triggers**: start the standoff now, pull creatures next to you, crack the visor, save.

**Checklist tab**: what to confirm on a playthrough (main route, creatures, gear, the standoff, WARDEN and polish), plus a notes box. Ticks and notes stay in the browser between runs. **Copy report** puts the list and notes on the clipboard to paste back into a chat or issue.

URL shortcuts: `?dev&devjump=m4` starts a new run at a milestone (`m0`…`m7`); `?dev&devpanel=check` opens the panel on a tab at the start.

## Controls

| Input | Action |
|---|---|
| WASD / Arrows | Move. The diver's body always faces the way they walk |
| Mouse | Aim the suit lamp and tools (scanner, welder, tether) independently of the body |
| Hold Left Click | Use the equipped tool. Scanner: aim at a ◇ tag and hold to catalogue it in the Databank (persists between runs; some targets sit in hazards or alert WARDEN-09); crew biometrics, hidden wiring, keypad residue, laser tripwires. Welder: feather the trigger and keep the heat needle in the green |
| Click (Mag-Tether) | Fire the grapple at the ◎ plate you're aiming near: levers out of reach, security drones |
| Right Click | Draw the Diagnostic Scanner (quick-switch) |
| Q | Scanner mode (with the scanner drawn): BIO / VITALS (crew biometrics), SIGNAL / LOGIC (wiring, residue, tripwires), THERMAL / ENV (temperatures) |
| E | Interact / talk (the prompt appears bottom-centre when you're next to something) |
| Space | Dash (brief invulnerability) |
| F | Lamp on/off |
| 1–3 / Wheel | Switch multi-tool module (1 Scanner, 2 Arc Welder, 3 Mag-Tether). The Hydro-Suit is passive |
| Drones | Their floor cone shows what they see: it doubles with your lamp on. Footsteps close by, dashes and welding draw them. Tether one to knock it down, then latch it again up close to rip its battery out (it stays down; the battery is a power cell). Welder: click a drone at arm's reach to stun it (spikes the heat needle) |
| G | Throw a pinger (acoustic decoy, made at the M-1 fabricator): drones go to look |
| \` | Developer panel (only with `?dev` or `?debug`) |
| H | Use a med-pack (made at the M-1 fabricator once Rostova is free): restores suit integrity |
| Tab / M | Field dossier; inside it, 1 / 2 / 3 switch between the dossier, the evidence journal (mark evidence confirmed / ruled out / planted and watch the protocols narrow) and the research Databank |
| Esc | Pause and settings: resolution (960×540 / 640×360 pixel grid), optional retro dithering and CRT scanlines (off by default), shadows, FPS, volume |

## Structure

```
src/
  core/       Game loop and orchestration, input, 2D collision, seeded RNG, event bus
  state/      GameState (flags, notes, event-driven station stage), Chronicle (playstyle ledger), Settings
  data/       Crew definitions, dialogue trees, ASCII level maps   ← story content lives here
  world/      Station (all chunks in one space + shared collision + line of sight), Level builder (grid → instanced diorama),
              build/ (per-wing builders: bio, dock, security, exterior trench, prologue), LightPool, particles
  story/      Story (Atrium + East) and one module per wing (Prologue, WestWing, SouthWing, NorthWing): interactables, weld
              points, terminals, objectives and scripted beats. World state is always derived from flags
  entities/   Player, NPC, procedural character model
  systems/    Flashlight/scanner, hazards (vents, smokers, O₂), Flora (vines + spore pods), Tether, Security (cameras,
              tripwires, drone), welder, interaction targeting
  graphics/   PixelTextureGenerator (palette + every pixel-art texture, portrait, icon), toon materials, Bayer dither GLSL
  render/     Low-res pixel renderer (integer upscale, dither/quantise pass), camera rig
  audio/      Web Audio synthesiser (ambience, sonar, SFX)
  ui/         HUD, dialogue, terminal, dossier, menus, CSS
```

## Station layout

| Wing | Theme | Gate | Traversal | Crew |
|---|---|---|---|---|
| Docking Bay 04 (upper ring, prologue) | prologue | — | linear: airlock → flooded catwalk → checkpoint → ladder down | — |
| Central Atrium | station | — | hub | Thorne, Toby |
| East · Geothermal Core | station | weld conduit E-2 | steam vents, arc gates, turbine bridge | Sato (Code Beta) |
| West · Hydroponics & Bio-Lab | bio | W-1 intercom → decon | light-shy vines (lamp them), spore pods (burst when lit) | Rostova, Mercer (Code Gamma) |
| Calypso Trench (outside) | exterior | Hydro-Suit + airlock W-X | O₂ drains outside, black smokers, catwalk over the chasm | — |
| South · Submersible Dock | dock | airlock S-X from the trench | flood water (wading), Mag-Tether the drain lever | Bram |
| North · Sonar & Comms | security | dock pressure balance → N-1 | dark; sweeping cameras, laser tripwires, patrol drone | Sparks |

Each wing has a `theme` in `maps.ts` that sets its wall/floor tint, lamp spacing, ambient light and special builders.

### Opening: Docking Bay 04

A new run starts in an isolated, linear prologue on the upper docking ring, minutes after the blast (`story/Prologue.ts`, `world/build/prologue.ts`). There are no NPCs and no branches; every door except the one maintenance route is a sealed emergency bulkhead.

1. **Wrecked airlock.** Lit only by a dying red beacon, emergency strobes and sparks from the severed skiff lock. Scorch on the inner frame shows the blast came from inside; a cracked gauge reads 6,120 m. Take the Diagnostic Scanner from the open emergency locker (MAINT-04 then opens).
2. **Flooded observation catwalk.** Glass on one side, the trench beyond, water seeping through a hairline fracture, the hull groaning. Bulkhead D4-2 is dead: equip the scanner (`1` or right click), trace its feed behind the panels to a blown junction box, reset the breaker.
3. **Security checkpoint.** A flickering CRT and a still-warm coffee. The terminal log shows a manual override (`USER: UNKNOWN_ADMIN`) fired the Bay 04 charge four minutes ago; a comms intercept has the Atrium survivors arguing over the escape sub's codes. Release the pressure interlock.
4. **Descent.** Cycle the manual pressure wheel; the fade brings you down the access ladder into the Central Atrium.

The prologue isn't joined to the station grid (it's the upper deck); the hatch is a scripted transition. Saves made before the prologue existed load straight into the Atrium.

## Art direction: "Abyssal Protocol"

Top-down isometric 2.5D pixel-3D diorama. Bleak, grounded, claustrophobic and utilitarian (S.T.A.L.K.E.R., Signalis, Crow Country): no vibrant sci-fi neon, glossy surfaces or cartoon proportions.

**Palette** (`BRIEF` / `PAL` in `PixelTextureGenerator.ts`, `--*` variables in `styles.css`). Saturation stays low so light sources and warnings carry the contrast.

| Role | Hex |
|---|---|
| Abyssal pitch black (unlit exterior, fog, background) | `#070B0E` |
| Deep trench silt / cliff shadow | `#0E171D` |
| Trench mid-fog | `#17262E` |
| Corroded olive-slate bulkhead | `#283333` |
| Damp concrete / deck plating | `#3A4443` |
| Worn steel highlight / pipe trim | `#566360` |
| Oxidised rust & grime | `#4E2A1E` / `#6E3B26` |
| Cold fluorescent tube | `#B8D4CE` |
| Dim cage lamp (tungsten) | `#B87D3B` |
| Flashlight core / spill | `#DCE8E2` / `#6E827E` |
| Emergency beacon / hazard red | `#9E2A22` |
| CRT phosphor green | `#4E9A62` |
| Worn gear (suits, canvas, rubber) | `#2E3532` `#474B44` `#6B6559` |

The named hexes are the on-screen targets; texture ramps are albedos built around them (plates average `#3A4443`, bulkheads `#283333`) so they land there under the dim lighting. Crew wear scuffed, muted work suits; no clean primary colours.

**Rendering**
- Fixed internal resolution (≈960×540 by default, or ≈640×360), integer upscale with nearest filtering. The orthographic camera shows 17 world units top to bottom, so at 540p one 64-texel floor tile spans about 64 pixels. The HUD is sized in game pixels (`--px`).
- Chain: scene render + 1-pixel ink outlines (`OutlinePass.ts`: a Laplacian over the depth buffer inks silhouettes `#090D10`) → soft bloom → ACES → grade (low saturation, cool shadows, light vignette, black lifted to `#070B0E`) → optional dither/quantise → integer upscale. Beams and glass use smooth alpha, not dither patterns.

**Lighting**
- Ambient (hemisphere) light is high enough that unlit floors and walls read as dark olive-slate mid-tones, as in the concept art (three.js divides ambient by π, hence the large numbers in `Game.ts`). Deep shadow lives in the void around the rooms; lamps add the warm and cold pools.
- Practical lights do the work: the narrow flashlight cone (`#DCE8E2` core, `#6E827E` beam haze), sparse wall fixtures alternating cold fluorescent tubes and tungsten cage lamps, flickering overhead cage lamps, CRT spill, red emergency beacons.
- Every emitter registers a `LightSource`; a fixed `LightPool` of 12 real point lights follows the player.

**Thalassophobic exterior.** Observation glass (`W` cells) looks onto `Level.buildTrenchView`: a broken rock shelf, sheer trench walls that dissolve into exactly the background black a few metres down, 1–2 px silt drifting on a stepped clock, and every so often a very large shape passing far below, within a few percent of the fog colour. Felt, not seen.

**Camera**
- The camera is an orthographic isometric view from the south-west: 45° yaw, about 46° pitch (`CameraRig`), so walls, tiles and pipes form clean diagonals. WASD moves relative to the screen.
- Walls the camera looks at are full height (`WALL_HEIGHT` 2.5). Walls between the camera and a room are cut down to a low parapet (`Level.isFront`).
- Tall walls dissolve in an ordered-dither hole wherever they hide the player (`occluding()` in `materials.ts`).

**Textures and materials**
- Every texture comes from `PixelTextureGenerator`. It is drawn in the shared `PAL` palette, using noise plus ordered-dither ramps, so shading looks hand-placed.
- Textures are 64 px per cell for floors, walls and doors, sampled with `NearestFilter` and no mipmaps.
- Lit surfaces use `toon()` (`MeshToonMaterial` with a 4-step ramp). Bulbs and screens use `hdr()` or `glow()`, which are unlit; HDR values above 1 feed the bloom pass.

**Geometry and animation**
- Geometry is boxes, low-segment cylinders and faceted polyhedra. There are no smooth capsules or plastic.
- Props and characters animate on `stepped(t, fps)` (8–12 FPS). The camera and movement stay smooth.
- Transparency is dithered (Bayer threshold or alpha-tested textures), never smooth alpha.

**UI and typography**
- Fonts are un-aliased pixel faces only: **Silkscreen** for headers and sector codes (8 px grid), **VT323** for logs, dialogue and terminal readouts.
- Flat, utilitarian frames: 1 game-pixel solid `#4A5755` borders over `rgba(10, 15, 18, 0.88)` panels. No rounded corners, drop shadows or metallic gradients.
- A sparse HUD: portrait with compact SUIT / PRES (pressure, O₂) bars top-left with the objective log line beneath; a minimal wireframe sector map top-right (sections appear as you enter them); a bottom-centre `[E]` prompt only while you're next to something usable.

## Design principles

- **No real-time timer.** The hub's structural decline (`GameState.advanceStage`) only advances on story events.
- **The Chronicle records how you play.** Every dialogue choice's tone, every scan of a crew member without asking, every hazard you blunder into, every log you read. Endings and NPC attitudes read from it, so different players get different runs.
- **The saboteur is seeded per run, and so is the whole night.** Clues are derived from one simulated timeline (`night(seed, saboteur)`), so evidence always agrees with itself: innocents' stories corroborate each other, the saboteur's never quite does. No single clue is conclusive (seeded red herrings, ambiguous glimpses); the strongest ones take the most work to reach.

## Roadmap

1. ✅ **M1** — Engine, Atrium + East corridor, lamp/scanner, console, 2 NPCs
2. ✅ **M2** — East Wing (Geothermal Core):
   - Arc Welder from closet M-1, which opens one of three ways: Toby's trust, keypad-residue deduction, or pressuring Toby
   - Welding with a heat gauge, and a relay-routing puzzle that powers the bridge
   - Hazards: steam vents, electrical arcs, hull-breach O₂ drain with refill stations
   - Sato and Override Code Beta, then the core restart, which escalates the hub and plays the first sabotage foreshadow
   - Checkpoint saves with Continue. A suit breach sends you back to the last checkpoint
3. ✅ **M3a** — All four wings and their traversal:
   - West Wing: Rostova's intercom and decon, light-shy vines and spore pods, Mercer behind the glass (Code Gamma), three ways into the dive locker (trust, Rostova's override, weld bypass), the Hydro-Suit
   - The trench outside: O₂ drain, black smokers, catwalk, an optional sample for Mercer
   - Submersible Dock: flood water, the Mag-Tether, the drain lever, Bram's reboot, the S-1 shortcut, the escape sub
   - North Wing: dark security gauntlet (cameras, tripwires, drone), black box, Sparks, power restored
   - First truth-dependent clues: the injury log (with a seeded red herring), door B-2, black box, CCTV gaps, Bram's buffer
4. ✅ **M3b** — The investigation:
   - `data/night.ts` simulates the night of the blast from the seed: where everyone really was (02:55–03:20), the saboteur's route (dock → B-2 → vault → conduit E-2), who saw what, and whether Toby was coached into a false alibi
   - Every crew member can be asked where they were and what they saw (`data/interview.ts`); innocents tell the truth, the saboteur lies and frames someone. Toby can be pressed into recanting (gently with trust, or by force)
   - Dossier statements board: each heard alibi is marked corroborated / contradicted / unconfirmed; crew cards show where each person was last seen
   - The black box, CCTV review and Bram's recovered corridor log (Comms access terminal, once he's online and the North has power) are all generated from the same night
   - Crew walk the whole station on story-phase routines with grid A* pathfinding through open doors (`world/Pathfinder.ts`, `story/Schedules.ts`)
5. ✅ **M4** — The endgame (`story/Endgame.ts`, `data/endings.ts`, `ui/Boarding.ts`):
   - Readying the sub: charge the battery at dock control, break the ballast intake free from outside (tether), collect Alpha (Thorne, once the sub has power); withheld Beta/Gamma are handed over once it's charged
   - Two live sabotage events, staged by the saboteur physically walking to the site (crew or you can witness it): the CO₂ scrubber (cuts the charge; weld it) and the cradle clamps (hub → COLLAPSE IMMINENT; tether both releases). Each leaves forensics (keycard clearance + residue, a dropped personal item) and witness statements
   - Boarding: 6 seats for 7 humans. Board, restrain or leave each person; Bram and the Bathys case each cost a seat; crew who trust you volunteer to stay; you can stay at the manual release yourself; naming the saboteur is optional
   - Endings composed from the outcome (The Long Ascent, Left in the Dark, Chain of Custody, Six Kilometres Up, Lost Contact, Mutiny, The Last Light), plus Bathys, Bram, every abandoned or volunteering crew member, a per-crew epilogue driven by trust, and your Chronicle archetype
6. ✅ **Art direction + opening** — "Abyssal Protocol" palette, lighting and HUD pass (see Art direction), and the Docking Bay 04 prologue replacing the open Atrium start

## Desktop build (later)

`vite.config.ts` uses `base: './'`, so `dist/` loads from `file://`. Add `electron` + `electron-builder` (or Tauri) and point the main window at `dist/index.html`.
