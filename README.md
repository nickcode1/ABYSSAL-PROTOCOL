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
| WASD / Arrows | Move |
| Mouse | Aim the suit lamp |
| Hold Left Click | Use the equipped tool. Scanner: crew biometrics, hidden wiring, keypad residue. Welder: feather the trigger and keep the heat needle in the green |
| E | Interact / talk |
| Space / Right Click | Dash (brief invulnerability) |
| F | Lamp on/off |
| 1–4 / Wheel | Switch multi-tool module (1 Scanner, 2 Arc Welder) |
| Tab / M | Field dossier |
| Esc | Pause and settings: resolution (Retro 360p / Crisp 540p / Native), dithering, CRT scanlines, shadows, FPS, volume |

## Structure

```
src/
  core/       Game loop and orchestration, input, 2D collision, seeded RNG, event bus
  state/      GameState (flags, notes, event-driven station stage), Chronicle (playstyle ledger), Settings
  data/       Crew definitions, dialogue trees, ASCII level maps   ← story content lives here
  world/      Station (all chunks in one space + shared collision), Level builder (grid → instanced diorama), exterior, particles
  story/      Story: per-wing interactables, weld points, terminals and scripted beats. World state is derived from flags
  entities/   Player, NPC, procedural character model
  systems/    Flashlight/scanner, hazards (steam vents), interaction targeting
  graphics/   PixelTextureGenerator (palette + every pixel-art texture, portrait, icon), toon materials, Bayer dither GLSL
  render/     Low-res pixel renderer (integer upscale, dither/quantise pass), camera rig
  audio/      Web Audio synthesiser (ambience, sonar, SFX)
  ui/         HUD, dialogue, terminal, dossier, menus, CSS
```

## Art direction rules

- Every texture comes from `PixelTextureGenerator`. It is drawn at 8–64 px in the shared `PAL` palette and sampled with `NearestFilter`, with no mipmaps.
- Lit surfaces use `toon()`, which is `MeshToonMaterial` with a 4-step ramp. Screens, LEDs and glows use `glow()`, which is unlit.
- Geometry is boxes and low-segment cylinders. No smooth capsules or spheres.
- Props and characters animate on `stepped(t, fps)` (8–12 FPS). The camera and movement stay smooth.
- Transparency is dithered (Bayer threshold or alpha-tested textures), never smooth alpha.

## Design principles

- **No real-time timer.** The hub's structural decline (`GameState.advanceStage`) only advances on story events.
- **The Chronicle records how you play.** Every dialogue choice's tone, every scan of a crew member without asking, every hazard you blunder into, every log you read. Endings and NPC attitudes read from it, so different players get different runs.
- **The saboteur is seeded per run.** Dialogue lines and clues can be functions of the hidden truth (`s.isSaboteur('thorne')`), so the same evidence reads differently each run.

## Roadmap

1. ✅ **M1** — Engine, Atrium + East corridor, lamp/scanner, console, 2 NPCs
2. ✅ **M2** — East Wing (Geothermal Core):
   - Arc Welder from closet M-1, which opens one of three ways: Toby's trust, keypad-residue deduction, or pressuring Toby
   - Welding with a heat gauge, and a relay-routing puzzle that powers the bridge
   - Hazards: steam vents, electrical arcs, hull-breach O₂ drain with refill stations
   - Sato and Override Code Beta, then the core restart, which escalates the hub and plays the first sabotage foreshadow
   - Checkpoint saves with Continue. A suit breach sends you back to the last checkpoint
3. **M3a** — All four wings and their traversal · **M3b** — 8 crew, schedules, truth-model clue generation
4. **M4** — Live sabotage events, full dossier and accusation, playstyle-driven endings

## Desktop build (later)

`vite.config.ts` uses `base: './'`, so `dist/` loads from `file://`. Add `electron` + `electron-builder` (or Tauri) and point the main window at `dist/index.html`.
