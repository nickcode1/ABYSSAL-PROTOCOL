# Abyssal Protocol

Top-down 2.5D mystery-adventure aboard **Station Erebus-9**, 6,000 m down in the Calypso Trench.
The look is modern-retro pixel 3D: a low-res render, crisp nearest-neighbour textures, toon lighting, dithering and 10 FPS stepped animation.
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
| `?debug` | Shows the hidden run state (saboteur, playstyle traits, trust) in the dossier and exposes `window.__game`. |
| `?autostart` | Skips the title screen and intro. |

Saves are a single checkpoint slot in localStorage. **NEW DIVE** on the title screen wipes it.

## Controls

| Input | Action |
|---|---|
| WASD / Arrows | Move. The diver's body always faces the way they walk |
| Mouse | Aim the suit lamp and tools (scanner, welder, tether) independently of the body |
| Hold Left Click | Use the equipped tool. Scanner: crew biometrics, hidden wiring, keypad residue, laser tripwires. Welder: feather the trigger and keep the heat needle in the green |
| Click (Mag-Tether) | Fire the grapple at the ◎ plate you're aiming near: levers out of reach, security drones |
| E | Interact / talk |
| Space / Right Click | Dash (brief invulnerability) |
| F | Lamp on/off |
| 1–3 / Wheel | Switch multi-tool module (1 Scanner, 2 Arc Welder, 3 Mag-Tether). The Hydro-Suit is passive |
| Tab / M | Field dossier |
| Esc | Pause and settings: resolution (Retro 360p / Crisp 540p / Native), dithering, CRT scanlines, shadows, FPS, volume |

## Structure

```
src/
  core/       Game loop and orchestration, input, 2D collision, seeded RNG, event bus
  state/      GameState (flags, notes, event-driven station stage), Chronicle (playstyle ledger), Settings
  data/       Crew definitions, dialogue trees, ASCII level maps   ← story content lives here
  world/      Station (all chunks in one space + shared collision + line of sight), Level builder (grid → instanced diorama),
              build/ (per-wing builders: bio, dock, security, exterior trench), LightPool, particles
  story/      Story (Atrium + East) and one module per wing (WestWing, SouthWing, NorthWing): interactables, weld points,
              terminals, objectives and scripted beats. World state is always derived from flags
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
| Central Atrium | station | — | hub | Thorne, Toby |
| East · Geothermal Core | station | weld conduit E-2 | steam vents, arc gates, turbine bridge | Sato (Code Beta) |
| West · Hydroponics & Bio-Lab | bio | W-1 intercom → decon | light-shy vines (lamp them), spore pods (burst when lit) | Rostova, Mercer (Code Gamma) |
| Calypso Trench (outside) | exterior | Hydro-Suit + airlock W-X | O₂ drains outside, black smokers, catwalk over the chasm | — |
| South · Submersible Dock | dock | airlock S-X from the trench | flood water (wading), Mag-Tether the drain lever | Bram |
| North · Sonar & Comms | security | dock pressure balance → N-1 | dark; sweeping cameras, laser tripwires, patrol drone | Sparks |

Each wing has a `theme` in `maps.ts` that sets its wall/floor tint, lamp spacing, ambient light and special builders.

## Art direction rules

The style target is the reference image: a dark, rusted deep-sea station in an isometric "HD pixel-art" look.

**Camera**
- The camera is isometric-style, looking in from the south-west with a 45° yaw and about a 46° pitch (`CameraRig.VIEW_YAW`). WASD moves relative to the screen.
- Walls the camera looks at are full height (`WALL_HEIGHT` 2.5). Walls between the camera and a room are cut down to a low parapet (`Level.isFront`).
- Tall walls dissolve in an ordered-dither hole wherever they hide the player (`occluding()` in `materials.ts`).

**Palette**
- Weathered warm metal (`PAL.metal0–6`) with grime, rust and brass.
- Light comes from amber caged lamps, green CRT screens, and cyan bioluminescence in the glass observation domes.
- The trench outside is pitch black.

**Textures**
- Every texture comes from `PixelTextureGenerator`. It is drawn in the shared `PAL` palette, using noise plus ordered-dither ramps, so shading looks hand-placed.
- Textures are 64 px per cell for floors, walls and doors, sampled with `NearestFilter` and no mipmaps.

**Lighting**
- Lit surfaces use `toon()`, which is `MeshToonMaterial` with a 4-step ramp.
- Bulbs, coral and screens use `hdr()` or `glow()`, which are unlit. HDR values above 1 feed the bloom pass.
- Every light emitter registers a `LightSource`. A fixed `LightPool` of 12 real point lights follows the player, so dozens of lamps cost the same as 12.

**Post-processing**
- The chain is: low-res render → bloom → ACES → colour grade (teal shadows, amber highlights, vignette) → Bayer dither and quantise → integer upscale.

**Geometry and animation**
- Geometry is boxes, low-segment cylinders and faceted polyhedra. There are no smooth capsules or plastic.
- Props and characters animate on `stepped(t, fps)` (8–12 FPS). The camera and movement stay smooth.
- Transparency is dithered (Bayer threshold or alpha-tested textures), never smooth alpha.

**HUD**
- Portrait, a heart icon with the integrity bar, and an icon slot row sit top-left.
- A framed minimap sits top-right. It reveals each wing as you enter it.
- Every widget uses the gunmetal bevel frame (`.hud-frame`).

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

## Desktop build (later)

`vite.config.ts` uses `base: './'`, so `dist/` loads from `file://`. Add `electron` + `electron-builder` (or Tauri) and point the main window at `dist/index.html`.
