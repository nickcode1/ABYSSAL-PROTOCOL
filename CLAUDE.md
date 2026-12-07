# CLAUDE.md

Guidance for AI coding agents working in this repo.

## Read first
- **`DESIGN.md`** is the source of truth for direction and decided rules. If a request, a pasted summary or an older note conflicts with its "Canonical decisions" table, ask before changing course. Items marked **Proposal** are not agreed yet.
- **`README.md`** covers running the game, controls, structure and the art-direction rules.

## Commands
- `npm run dev`: dev server at http://localhost:5173
- `npm run typecheck` (or `npx tsc --noEmit`): must pass before any commit
- `npm run build`: type-check plus production build
- `npm run validate`: crisis fairness rules over 1000 seeds (`src/crisis/validate.ts`); run it whenever crisis or evidence data changes

## Testing URL parameters
- `?seed=123` fixed run · `?autostart` skip the title · `?skipprologue` start in the Atrium
- `?dev` (or any `?debug`) enables the developer panel on [`] (`ui/DevPanel.ts`, wired through `Game.devHost()`): god mode, fast move, milestone jumps M0–M7 (cumulative flag bundles, then `applyWorld`), teleports, give items, hub stage, M6 triggers, and a playtest checklist kept in localStorage (`abyssal-checklist`) with a copyable report. `&devjump=m4` jumps once the run reaches play; `&devpanel=tools|check` opens it. Keep the milestone bundles in step when story flags change.
- With `?debug`: `&at=chunk:c,r` place the diver, `&flags=a,b` set story flags, `&warp=3` simulate N seconds before the first frame (settled lights for screenshots), `&crisis=warden:mimic` force the crisis/variant, `&rejoin=thorne,toby` force who rejoins the Atrium, `&talk=<crew>` open a dialogue remotely, `&interfere=0.8` interference zone at the start position, `&fire=a,b` set flags with their events (spike: `spike_known`, `part_raw:cipher|coupler|cell`, `part_fab:…`, `diagnosis:<variant>`, `pinger_a`) (story reactions run; `&flags` does not), a `WARDEN beats=… N-1=… drones=…` debug tag floats over the diver, `&lampoff` starts with the lamp off, `&term=core|status` opens a terminal, `&spikerun=N` runs the seated spike (finale: flags `warden_peak`, `bridge_open`, `interlock_override`, `mimic_exposed`, `spike_failed_1|2`, `warden_down`, `warden_flee`, `warden_took:<id>`), `&pingat=chunk:c,r` drops a pinger, `drone_dead:<id>` flags kill drones (ids `north_0`, `warden_<wing>`), `&wardenrole=bystander` plays WARDEN's bystander line set (`role=` on the debug tag), flag `has_tracker` gives the minimap motion tracker (red blips for moving drones and fauna; ghosts under `&interfere`), flag `standoff:<crew>:<y|s>` starts the crew standoff at W-1 or S-1 (also needs the loop flags, e.g. `rostova_released,decon_done,z_open,i_open,dock_drained,has_welder`; a `standoff …` line joins the debug tag), `&face` opens the standoff dialogue, `&standoffdo=talk|evidence|stun|far|near|heal|self` acts a resolution out after `&standoffat=N` seconds (default 1.5; pair with `&warp`), flags `medpack_a,medpack_known` give a med-pack ([H]), flags `visor_crack_1` / `visor_crack_2` crack the visor (patched at any O₂ station; beware cells beside trench smokers, whose bursts crack it too), `&stage=N` starts at hub stage N and `&stageup=T` raises it once after T seconds (fauna wake by stage: nothing at 0, so fauna tests need `&stage=3`; groups still asleep show `zz`), `&vitrelat=chunk:c,r` moves a vitrel school onto a cell (fauna; a `vitrels n/m school:mode` line joins the debug tag), `&discharge=N` fires a welder discharge at the nearest school after N seconds (pair with `&warp` > N), `fauna_dead:vitrel:<school>:<n>` flags kill vitrels, `&thermoat=chunk:c,r` moves a thermopod nest (`pods n/m nest:modes` on the debug tag: i idle, s seek, f flee, x flipped), `&aimat=chunk:c,r` pins the lamp aim (flip tests), `fauna_dead:thermopod:<nest>:<n>` kills thermopods, `&fireharpoon=N` equips the harpoon and fires it along the aim after N seconds (`&harpoonpod` aims at the nearest thermopod instead; the debug tag shows `harpoon <state>/<kill|glance|bite|miss>`), flag `has_harpoon` gives it, `&scanmode=thm&scanhold` scanner mode + sweep, `&dossier=evidence` open the dossier on a page (`field|evidence|databank`), `&dbadd=vitrel,thermopod` catalogue Databank entries (they persist like a real scan). Journal marks are flags `mark:E3:confirmed` (also `ruled_out`, `planted`), so `&flags=` can preset them. Flags set via `&flags` do not fire flag events or mark crew met; the dossier debug block prints every crew member's wing. Headless shots can freeze CSS transitions and animations part-way (the likely cause of whole-page dimming, and why the ending's fade-in beats look empty), so check text with `--dump-dom` instead of a screenshot. Headless Chrome may run only a few frames (game time stuck near 0.2 s), so anything timed needs `&warp=N` to simulate it before the first frame; `&ending` (or `&ending=stay`, delayed by `&endat=N`) launches the sub at once and reveals every beat — use it with `&warp=8`

## Conventions
- World state is **derived from story flags** (`applyWorld`), so a save rebuilds the station exactly. New story state goes through flags.
- **No real-time timers** end the game. Escalation is event-driven (`GameState.advanceStage`).
- Colours come from `BRIEF` / `PAL` in `src/graphics/PixelTextureGenerator.ts`; no new neon hexes.
- Characters are outlined low-poly 3D models (not 2D sprites). The camera is orthographic isometric.
- Tune lighting by screenshot, not by numbers: three.js divides ambient by π.
- Every light emitter registers a `LightSource` (shared `LightPool`); do not add raw `PointLight`s.
- Keep the code typed and commented in the existing style; content (dialogue, maps, crew) lives in `src/data/`.

## Git
- Work on the user's current branch (`Adam-1.0`); commit or push only when asked.
