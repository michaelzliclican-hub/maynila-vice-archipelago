# MAYNILA: Vice Archipelago

> **A 100% procedural WebGPU open-world Metro Manila sandbox** — drive ornate Jeepneys and Coastal GTs across Roxas Baywalk, BGC, Intramuros, and the Elevated Skyway; captain Bangkas across Manila Bay; outrun 5-star PNP pursuits; capture golden-hour shots in Photo Mode; and reshape the city in real time with the built-in AI World Director.

![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)
![Three.js](https://img.shields.io/badge/Three.js-0.176_WebGPU_%2B_TSL-000000?style=flat-square&logo=three.js&logoColor=white)
![Rapier3D](https://img.shields.io/badge/Rapier3D-WASM_0.19-FF5C00?style=flat-square)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![Zustand](https://img.shields.io/badge/Zustand-5-443E38?style=flat-square)
![Vite](https://img.shields.io/badge/Vite-6-646CFF?style=flat-square&logo=vite&logoColor=white)
![Vitest](https://img.shields.io/badge/Vitest-3-6E9F18?style=flat-square&logo=vitest&logoColor=white)

Repository: [github.com/michaelzliclican-hub/maynila-vice-archipelago](https://github.com/michaelzliclican-hub/maynila-vice-archipelago)

---

## Feature Overview

### Open-World Metro Manila Map
- **Roxas Baywalk & Manila Bay** — sunset promenade, curved palms, street-food stalls, and open bay waters.
- **Sunset Pier & Maynila Eye** — boardwalk pier landmark with oceanfront boat launch.
- **BGC / Makati Glass CBD** — dense commercial towers with parallax interiors and neon night skylines.
- **Intramuros & Poblacion Market** — historic walled district archway, vibrant market blocks, and narrow TODA loops.
- **Elevated Metro Skyway** — full north–south elevated expressway with climbable toll ramps and overpass views.
- **Pasig River & Twin Cable-Stayed Bridges** — river crossing linking central Manila to the northern waterfront.
- **North Harbor Port & Tropical Cove** — industrial container yard, east port bridge, and sandy tropical cove getaway.

### Next-Gen Procedural WebGPU Graphics
- **Procedural TSL PBR Pipeline** — custom Three.js Shading Language (TSL) materials with Sobel-derived normal, roughness, and ambient occlusion maps (zero external texture packs).
- **3D Interior Parallax Skyscrapers** — multi-room depth cues across CBD glass facades that react to time of day.
- **3-Cascade CSM Shadows** — configurable 1–3 shadow cascades up to `4096px` resolution with headlight shadows, contact grounding (staggered cascade throttling for smooth framerates), and an accurate unclamped real-FPS telemetry counter.
- **Post-Processing Stack** — GTAO with denoising, screen-space reflections (SSR), HDR Bloom, TRAA+CAS anti-aliasing (or FXAA/off), optional Depth of Field, lens flare, cloud shadows, and speed-reactive motion blur.
- **Water & Weather Systems** — directional ocean swells with Fresnel reflections and soft wake foam, Monsoon rain with puddle raindrop ripples, four weather presets (`Tropical Sun`, `Manila Sunset`, `Monsoon Storm`, `Neon Night`), and dynamic streetlamp pooling.
- **Automatic WebGL2 Fallback** — boots on `WebGPURenderer` when available and gracefully falls back to WebGL2 / WebGL on unsupported browsers.
- **Ultra-Max `1.0×` Native Default** — defaults to `1.0×` render scale with four graphics presets (`Low`, `Medium`, `High`, `Ultra-Max`), persisted in `localStorage`.

### Vehicles, Marine Boats & Simulation
- **4 Land Vehicles** — *Ornate Jeepney*, *TODA Tricycle*, *Coastal GT*, and *PNP Patrol Cruiser* with distinct Rapier3D handling specs and garage tuning multipliers.
- **2 Drivable Marine Boats** — *Manila Bay Bangka* (at Sunset Pier) and *Cove Outrigger GT* speedboat (at Tropical Cove) simulated with 4-point wave buoyancy and wake foam.
- **Progressive Damage & Repair** — 0–100% vehicle integrity (`pristine`, `scratched`, `cracked`, `critical`), cracked glass, impact sparks, and interactive repair bays priced in `₱`.
- **Lean Surface FX** — pooled skidmarks, drift smoke puffs, and wet-weather tire spray.

### Living City, Missions & Progression
- **Concept-Grade Hero Protagonist** — sculpted rig with 17 swept-back hair locks, a 46-link gold chain, 5-finger hands, a 1024px palm and Philippine geometric camp-collar shirt, fitted crossbody sling strap, wristwatch/bracelet, cream/coral sneakers, and toggleable sunglasses.
- **Traffic & Crosswalk Life** — yielding traffic obeying a 16-second signal cycle and 36 contoured street pedestrians (55 shared geometries) with district regulars, crosswalk waiting, 3 hair styles, domed Monsoon umbrellas, dark-slate app-UI smartphones, backpacks, canvas totes, crossbody slings, watches, and hats.
- **Coastal & Street Atmosphere** — swaying festival banderitas, street-food cart steam wisps (12 pooled wisps), 10 soaring seagulls in two V-formations, 2 distant horizon ships (coastal Ro-Ro ferry & container cargo ship), and destructible roadside props.
- **1–5 Star Police Pursuits** — escalating PNP wanted heat with pursuing units, roadblocks, and helicopter pressure.
- **6 Handcrafted Missions** — *Jeepney Pasada*, *Skyway Express*, *North Harbor Hot Cargo*, *TODA Street Rush*, *Baywalk Coastal Sprint*, and *Evade the Precinct* with checkpoints, timers, and best-time tracking; abandoning pursuit missions clears injected wanted stars automatically.
- **Stunts, Economy & Baywalk Garage** — live Drift, Big Air, Speed, and Slalom Buoy combos awarding `₱` Pesos to spend on paints, finishes (`gloss`, `metallic`, `matte`), underglow, repairs, and 3-tier tuning (`Engine Power`, `Grip & Brakes`, `Drift Boost`).

#### Racing Circuits & Trophies
- **3 AI Racing Circuits (2 laps each, 3 rubber-banded rivals, `₱` podium prizes)** — includes best-lap ghost car/boat replay (`localStorage` `maynila_race_ghosts_v1`), live checkpoint split deltas (e.g. `-0.4s` / `+0.4s`), pooled gates/rivals (no AI rival shadow/spotlight overhead), and best times/wins persisted in `localStorage` (`maynila_races_v1`):
  - *Roxas Sunset Grand Prix* (car) — `₱15,000` / `₱7,500` / `₱3,500`
  - *BGC Midnight Circuit* (car) — `₱18,000` / `₱9,000` / `₱4,000`
  - *Manila Bay Bangka Regatta* (boat) — `₱20,000` / `₱10,000` / `₱5,000`
- **12 Philippine-Themed Trophy Achievements (`₱28,500` total bonuses)** — milestone rewards unlocked dynamically during play (from *Roxas Cruiser* and *Drift Lolo* to *Poblacion Tycoon* and *Grand Prix Champion*) with toast alerts and `localStorage` persistence (`maynila_achievements_v1`).
- **15 Heritage Relics & Celebration Fireworks**
  - **15 Golden Sampaguita / Heritage Relics** placed across Roxas Baywalk, Sunset Pier, Manila Bay, BGC CBD, Intramuros/Poblacion, Elevated Skyway (Y-gated), Pasig Bridge, North Harbor & Tropical Cove (`₱1,000` each + `₱25,000` jackpot at `15/15`, `localStorage` `maynila_collectibles_v1`, amber diamond minimap blips, HUD `✦ X/15` pill, and a collapsible checklist with reset in `F1` → `Missions` → `Trophies`).
  - **1-draw-call pooled `InstancedMesh` confetti & Manila Bay firework bursts** (`CelebrationFxSystem.ts`) triggered on podium finishes, mission completions, trophy unlocks, relic pickups/jackpot, and the **Launch Pier Fireworks** button in `F1` Studio `Atmos`.
- **6 Highway Speed Traps & Unified Player Save (`.maynila-save.json`)**
  - **6 pooled radar gantries** (Roxas Blvd, Ayala Ave, Central EDSA, Intramuros Ave, Y-gated Metro Skyway, Pasig Bridge) with 1–3★ tiers (`18` total stars), strobe flash, `₱750 / ₱1,500 / ₱2,500` cumulative bonuses + `₱300` PB reward, rose-amber radar minimap blips, and `localStorage` persistence (`maynila_speed_traps_v1`).
  - **Unified `.maynila-save.json` Export / Import** inside `F1` Studio `I/O` bundling all 9 verified `localStorage` keys with strict allowlist, schema, and 2 MB validation (`PlayerSaveSystem.ts`).
- **100% Manila Mastery Tracker (`MasterySystem.ts`)** — weighted 5-pillar completion card (`Missions` 25%, `Races` 20%, `Trophies` 20%, `Relics` 20%, `Speed Traps` 15%) pinned atop `F1` → `Missions`, paired with a 6-tier Filipino rank ladder from *Baguhan* to *Vice Archipelago King*.

### Audio, Photo Mode & AI World Director
- **Procedural WebAudio Engine & 4 FM Radio Stations** — synthesized engine/horn/SFX audio (including procedural race, trophy, relic, firework & speed-trap SFX in `AudioEngine.ts`: `playRaceCountdown`, `playLapChime`, `playPodiumFinish`, `playAchievement`, `playCollectiblePickup`, `playFireworkBurst`, and `playSpeedTrapFlash`) plus four zero-asset FM stations:
  - `89.9` **Baywalk Lo-Fi** (*Golden Hour on Roxas*)
  - `94.7` **BGC Night Synth** (*Ayala Neon Drift*)
  - `101.3` **Poblacion Funk** (*Jeepney Disco*)
  - `105.1` **Manila Monsoon FM** (*Pasig Mist & Chords*)
- **Frameless Photo Mode (`P`)** — free orbit/zoom camera, rule-of-thirds composition grid, vignette & DoF controls, 5 live filters (`None`, `Sunset Gold`, `Noir`, `Neon Cyber`, `Tropical Film`), HUD toggle, and PNG export.
- **`F1` Live World Studio (7 Tabs)** — `Atmos`, `Graphics`, `Garage`, `Spawn`, `Missions` (with a `Missions | Races | Trophies` sub-switcher), `I/O` (JSON snapshot save/load), and `AI`.
- **AI World Director** — natural-language world controller that executes up to 8 structured engine commands per prompt. Runs **offline-first** via a deterministic local command parser with 6 one-click presets, plus an optional bring-your-own-key (**BYOK**) Gemini API mode.

---

## Controls

| Key | Action |
| --- | --- |
| `WASD` / `Arrow Keys` | Move on foot / Drive vehicle or boat / Fly in studio camera |
| `Shift` | Sprint on foot / Boost studio camera fly speed |
| `Space` | Jump on foot / Handbrake & drift in vehicle / Ascend in studio camera |
| `E` / `F` | Enter or exit nearby vehicle or boat (`E` also ascends in studio camera) |
| `H` | Vehicle horn |
| `C` | Cycle camera preset |
| `R` | Flip / upright overturned vehicle |
| `G` | Toggle protagonist sunglasses |
| `B` | Cycle FM radio station |
| `P` / `Esc` | Toggle Photo Mode / close active overlay or mode |
| `1` – `4` | Quick weather presets (Tropical Sun, Manila Sunset, Monsoon Storm, Neon Night) |
| `F1` | Toggle Live World Studio drawer (7 tabs) |
| `F2` / `F3` | Debug wanted heat: add 1★ (`F2`) / clear wanted level (`F3`) |

> **Mouse:** Drag (or pointer-lock) on canvas to orbit camera; scroll wheel to zoom.

---

## Quick Start & Scripts

**Requirements:** Node.js 20+ (recommended) and `pnpm`.

```bash
git clone https://github.com/michaelzliclican-hub/maynila-vice-archipelago.git
cd maynila-vice-archipelago
pnpm install
pnpm dev
```

| Command | Description |
| --- | --- |
| `pnpm dev` | Start Vite dev server with HMR |
| `pnpm exec tsc --noEmit` | Run strict TypeScript typecheck (also aliased as `pnpm typecheck`) |
| `pnpm test -- --run` | Run Vitest unit test suite (22 test files, 174 tests) once |
| `pnpm run build` | Build production bundle with vendor chunk splitting (`dist/`) |
| `pnpm preview` | Preview the production build locally |

---

## Architecture Tree

```text
src/
├── App.tsx                       # Root shell mounting canvas, HUD, Photo Mode & Studio drawer
├── main.tsx                      # React 19 entry point
├── index.css                     # Tailwind v4 styles & HUD glass utilities
├── audio/
│   ├── AudioEngine.ts            # Procedural WebAudio SFX, ambience & engine synth
│   └── RadioSystem.ts            # 4 procedural FM radio stations
├── engine/
│   ├── CommandBus.ts             # Typed command dispatch, undo stack & snapshot I/O
│   ├── Engine.ts                 # Main WebGPU/WebGL2 + Rapier3D simulation loop & post-FX
│   ├── InputManager.ts           # Keyboard/mouse bindings & mode-aware input handling
│   ├── WorldDirectorAI.ts        # Offline-first NL command parser + optional BYOK Gemini client
│   └── types.ts                  # Shared engine types, presets, teleport coordinates & defaults
├── gameplay/
│   ├── AchievementSystem.ts      # 12 Philippine-themed trophy achievements & ₱28,500 bonuses
│   ├── AmbientPropsSystem.ts     # Festival banderitas & pooled food-cart steam wisps
│   ├── BoatController.ts         # Marine boat handling & steering
│   ├── BoatFactory.ts            # Bangka & Outrigger GT geometry builders
│   ├── CelebrationFxSystem.ts    # Pooled 1-draw-call confetti & Manila Bay firework bursts
│   ├── CoastalLifeSystem.ts      # 10 soaring seagulls & 2 horizon ships
│   ├── CollectibleSystem.ts      # 15 Y-gated Golden Sampaguita / Heritage Relics & jackpot
│   ├── DestructiblePropsSystem.ts# Physics-reactive roadside props
│   ├── GarageSystem.ts           # Paints, finishes, underglow & 3-tier tuning costs/multipliers
│   ├── MasterySystem.ts          # Weighted 5-pillar 100% mastery & 6-tier Filipino rank ladder
│   ├── MissionDefinitions.ts     # 6 handcrafted Metro Manila mission specs
│   ├── MissionSystem.ts          # Active mission timers, checkpoints & progression
│   ├── PedestrianSystem.ts       # 36 contoured NPCs w/ phones, bags, hats & domed umbrellas
│   ├── PlayerController.ts       # Third-person locomotion, vehicle/boat entry & studio cam
│   ├── PlayerSaveSystem.ts       # Unified .maynila-save.json export/import w/ strict validation
│   ├── ProtagonistFactory.ts     # Concept-grade hero rig, accessories & sunglasses toggle
│   ├── RaceSystem.ts             # 3 AI racing circuits, pooled gates/rivals, ghosts & splits
│   ├── SpeedCameraSystem.ts      # 6 pooled highway speed traps, 1–3★ tiers & PB/bonus tracking
│   ├── StuntComboSystem.ts       # Drift, Big Air, Speed & Slalom Buoy combo scoring
│   ├── SurfaceFxSystem.ts        # Pooled skidmarks, drift smoke & tire spray
│   ├── TrafficSystem.ts          # Signal-yielding autonomous street traffic
│   ├── VehicleController.ts      # Rapier3D vehicle physics, drift & boost surge
│   ├── VehicleDamage.ts          # 0–100% integrity, damage stages & repair pricing
│   ├── VehicleFactory.ts         # Jeepney, Tricycle, Coastal GT & PNP Cruiser builders
│   ├── VehicleSpecs.ts           # Per-vehicle handling & dimension specifications
│   ├── WantedSystem.ts           # 1–5 star police heat, roadblocks & pursuit logic
│   └── WaterPhysics.ts           # Wave height sampling & 4-point boat buoyancy
├── rendering/
│   ├── AtmosphereSystem.ts       # Sun/moon sky dome, weather transitions & rain FX
│   ├── ShadowCascadeSystem.ts    # 1–3 cascade CSM shadow management
│   ├── StreetLightPool.ts        # Dynamic proximity-pooled streetlamp lights
│   ├── proceduralTextures.ts     # Canvas PBR & Sobel normal/roughness/AO generators
│   └── tslMaterials.ts           # TSL shaders (parallax glass, ocean swells, wet asphalt)
├── state/
│   └── gameStore.ts              # Zustand store syncing engine telemetry to React UI
├── ui/
│   ├── HudOverlay.tsx            # Speedometer, wanted stars, combos, mission & radio HUD
│   ├── Minimap.tsx               # Live district map & blips
│   ├── PhotoModeOverlay.tsx      # Frameless Photo Mode controls, filters & capture
│   └── WorldStudioDrawer.tsx     # F1 Live World Studio drawer (7 tabs)
├── world/
│   ├── CityBuilder.ts            # Procedural districts, Skyway, bridges, pier & dressing
│   └── CityLayout.ts             # Road grid, district bounds, stalls & spawn coordinates
└── __tests__/                    # 22 Vitest suites (174 tests) covering physics, AI, economy & systems
```

---

## Browser Support & WebGPU Notes

- **Best Experience:** Chromium-based browsers (Chrome / Edge) with hardware WebGPU enabled run the full `WebGPURenderer` + TSL PostProcessing stack (GTAO, SSR, HDR Bloom, TRAA+CAS, motion blur, and DoF).
- **Automatic Fallback:** If `WebGPURenderer` cannot initialize or does not select a WebGPU backend, the engine automatically switches to WebGL2 (or WebGL). Some WebGPU-only post-processing passes are skipped in fallback mode while core rendering, physics, missions, radio, and World Studio remain playable.
- **Performance Tip:** If running on integrated graphics or a high-DPI display, open `F1` → **Graphics** to step down from `Ultra-Max` (`4096px` shadows, `3-CSM`, `TRAA`) to `High`, `Medium`, or `Low`.

---

## BYOK Gemini Privacy Note

The **AI World Director** (`F1` → **AI**) works completely **offline** by default using a deterministic local parser—no API key or network call is required.

If you optionally enable Gemini mode by supplying your own API key:
- Your key is stored **only in your browser's `localStorage`** under `maynila_gemini_api_key_v1`.
- It is **never** sent to any intermediate backend owned by this project—requests go directly from your browser to the Gemini API when you submit a prompt in Gemini mode.
- You can remove the stored key at any time from the **AI** tab in the World Studio drawer.

---

## License

No license file is currently specified in this repository. All rights reserved by the repository author unless stated otherwise.
