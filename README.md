# Dhaka City Driving Simulator

A browser-based 3D open-world driving game set in **Uttara, Dhaka, Bangladesh** — drive freely through the sector road network, encounter realistic Dhaka traffic (cars, buses, CNG auto-rickshaws, cycle rickshaws, motorcycles), stop at working traffic lights, and explore from both a cockpit (first-person) and chase (third-person) camera.

Built with **React 19 + TypeScript + Vite**, **Three.js / React Three Fiber / Drei**, **Rapier** for physics props, **Zustand** state, and map data from **OpenStreetMap**.

## ▶ Play it

```bash
npm install
npm run dev        # http://localhost:5173
```

Production build (verified):

```bash
npm run build      # type-check + build to dist/
npm run preview    # serve the production build
```

Deploy `dist/` to **Netlify** or **GitHub Pages** as-is (`base: './'` is configured, so it also works under a sub-path).

## Controls

| Key | Action |
|---|---|
| `W` / `↑` | Accelerate |
| `S` / `↓` | Brake / reverse |
| `A` / `←`, `D` / `→` | Steer |
| `Space` | Handbrake |
| `C` | Switch cockpit ⇄ chase camera |
| `R` | Reset vehicle (and refuel) |
| `H` | Horn |
| `Esc` | Pause menu |

On-screen touch buttons are included for mobile/tablet play.

## Features

- **Player vehicle** — low-poly sedan with animated steering wheels + steering wheel, bicycle-model dynamics (speed-sensitive steering, drag, handbrake turns), brake lights, headlights, suspension bob/pitch/roll, building & traffic collision, fuel simulation, synthesized engine sound + horn (WebAudio, no assets).
- **Cameras** — cockpit view with dashboard + turning steering wheel; smooth chase camera with rooftop collision avoidance. Switching never resets the car.
- **AI traffic** — route-following vehicles on the road graph that respect one-way flags from the data, slow for junctions, stop at red lights (30 s NS/EW signal cycle, also rendered as 3D signal heads), keep following distance, and yield behind you. Density is adjustable (0–40).
- **City** — instanced roads, footpaths, lane markings, ~340 buildings placed clear of roads with generated facades and colourful shop awnings, trees, street lights, a mosque with minaret and a water tower. Fully instanced rendering for the 45–60 FPS target on integrated graphics; Low quality mode for ~30 FPS.
- **HUD** — analogue-style speedometer (with digital readout), gear indicator (P/R/N/D), fuel gauge, FPS counter, camera-mode chip, pause/reset buttons, and a live **minimap** showing the real road network, buildings, traffic, your position/heading, nearby road name and zoom controls.
- **Menus** — main menu (Start Driving, Vehicle Selection with 8 colours, Map Selection, Settings, Credits), pause menu, and settings for graphics quality/shadows, render distance (fog), traffic density, volume and camera sensitivity.
- **Sound** — synthesized engine (RPM/load reactive), horn and city ambience with a volume control. No audio files needed.

## 🗺️ Map data: OpenStreetMap pipeline (important, honest status)

The game loads its world from **`public/maps/uttara/roads.geojson`** and **`buildings.geojson`** — no runtime dependency on the Overpass API. The loader (`src/maps/loadNetwork.ts`) projects lon/lat to local metres, builds the junction graph, preserves road names/classes, one-way flags and building footprints.

**To generate the bundled files from exact OSM geometry**, run on a machine with internet access to the Overpass API:

```bash
npm run extract:uttara     # scripts/extract-uttara.mjs → writes both GeoJSON files
```

> ⚠️ In the sandbox where this project was built, outbound access to `overpass-api.de` is blocked (verified: the extractor reports `BLOCKED: could not reach the Overpass API` and exits without touching existing data). So the shipped GeoJSON files were produced by `scripts/generate-fallback-geojson.mjs` — an **offline fallback that mirrors the Uttara sector-grid topology** (Sectors 4/6/7/9/11/13/14, Jashimuddin Avenue, Sonargaon Janapath, Airport Road) so the game is fully playable anywhere. It is labelled as a fallback in-game (Map Selection + Credits) and in every feature's `source` property. **Run the extractor once on a connected machine to replace it with exact OSM cul-de-sacs, curves and footprints** — the game will pick the real data up automatically, with no code changes.

Map attribution: **© OpenStreetMap contributors, ODbL 1.0** (shown in-game on menus and the corner credit).

## Architecture

```
src/
  App.tsx               app shell: canvas, screen routing, global hotkeys
  stores/               Zustand game/settings/HUD state
  maps/                 types, fallback network, GeoJSON loader, traffic-signal logic
  vehicles/             PlayerCar (model + physics + cameras)
  traffic/              Traffic AI (graph routing, signals, car following)
  components/           Scene (lighting/fog/Rapier cones), City (instanced roads/buildings/trees/signals)
  ui/                   HUD, minimap, menus/settings
  systems/              keyboard input, mutable player ref, synthesized sound engine
  utils/                lon/lat ⇄ local-metre projection
scripts/                extract-uttara.mjs (Overpass), generate-fallback-geojson.mjs
public/maps/uttara/     roads.geojson, buildings.geojson (loaded at runtime)
```

Per-frame state lives in mutable refs (`playerRef`, traffic dots) so driving never triggers React re-renders; Zustand is only written at HUD refresh rate.

## Performance notes

- Everything static is an `InstancedMesh` (roads, footpaths, dashes, buildings, trees, lamps, signal heads): ~400 road segments and ~340 buildings render in a handful of draw calls.
- Distant AI uses the same cheap graph logic (no per-vehicle physics bodies); Rapier bodies are used only for props (knockable cones).
- Quality presets: Low (dpr 1, no shadows, short fog) / Medium (dpr ≤1.5, 1024 shadows) / High (dpr ≤2, 2048 shadows). Default resolution behaviour targets 1280×720-class laptops.

## Testing performed

- `npm run build` — TypeScript + Vite production build ✅ (only a chunk-size warning for the Three.js/Rapier bundle).
- Dev server smoke test — `GET /`, `GET /maps/uttara/roads.geojson`, `GET /maps/uttara/buildings.geojson` all `200` ✅.
- Map generation — 412 road segments, 311 building footprints, all buildings verified clear of road centrelines by the placement algorithm ✅.
- Extractor failure mode — exits cleanly with instructions when Overpass is unreachable, leaving existing data untouched ✅.
- A headless browser was not available in the build sandbox, so in-browser drive testing is via the live preview; known minor items: traffic cones use Rapier dynamics but the player car's own collision is the custom AABB system (stable, no tunnelling at supported speeds).

## Known limitations / roadmap

- Bundled map is the labelled sector-grid fallback until `npm run extract:uttara` is run with internet (see above) — after extraction, curves/cul-de-sacs and exact footprints render automatically.
- Additional cities (Gulshan/Banani, Mirpur) are stubbed in Map Selection for Phase 2.
- GLB vehicle models can be dropped into `public/models/`; the current sedan/traffic are procedural low-poly models (zero download asset weight).
