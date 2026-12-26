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
| `E` / `Q` (or mouse wheel) | Gear up / gear down (4-speed gearbox; takes manual control in Auto) |
| `C` | Switch cockpit ⇄ chase camera |
| `R` | Reset vehicle (and refuel) |
| `H` | Horn |
| `Esc` | Pause menu |

On-screen touch buttons are included for mobile/tablet play.

## Features

- **Player vehicle** — shaped low-poly sedan in the style of the reference white Toyota (extruded hood/glasshouse/roof profile with a low sloped nose, sharp wraparound LED headlights, chrome grille wing, black lower intake with fog lamps, 10-spoke alloy wheels, mirrors, wipers) plus a detailed cockpit: two-tone dashboard, glowing twin-dial instrument cluster, centre touchscreen infotainment, air vents, emblem steering wheel. Animated steering wheels + steering wheel, bicycle-model dynamics (speed-sensitive steering, drag, handbrake turns), brake lights, headlights, suspension bob/pitch/roll, building & traffic collision, fuel simulation, synthesized engine sound + horn (WebAudio, no assets).
- **Cameras** — cockpit view with dashboard + turning steering wheel; smooth chase camera with rooftop collision avoidance. Switching never resets the car.
- **Redesigned traffic vehicles** — BRTC-style red city buses (sloped windshield, LED destination board reading “UTTARA - AIRPORT”, black window band, white stripe, yellow-trimmed doors, mirrors) and Honda-style motorcycles (sculpted tank, raked chrome fork, segmented front mudguard, engine + chrome exhaust, red rear shocks, spoked wheels, rider with helmet).
- **AI traffic** — route-following vehicles on the road graph that drive on the **left** (Bangladesh), slow for junctions, stop at red lights (30 s NS/EW signal cycle, also rendered as 3D signal heads), keep following distance, and yield behind you. Half the traffic spawns near the player so streets are alive immediately. Density is adjustable (0–80, default 42); vehicles that wander >1 km from the player are recycled onto nearby roads so the streets around you stay busy everywhere.
- **Sky** — clear sky-blue (`#87CEEB`) sky and matching horizon fog with drifting low-poly clouds.
- **Fuel pumps + tow service** — 26 fuel stations beside real roads spread across the whole map (the farthest road point is ~955 m of driving from the nearest pump) (canopy, pump islands, DHAKA FUEL signboard, shop, price totem), marked with blue **F** icons on the minimap. Park on the forecourt to refuel — and repair damage — automatically. When the tank hits zero the **engine dies** (rev counter falls to 0, engine sound stalls out — you coast to a stop). The same happens if damage reaches **100% (car wrecked)**. Stop for a moment and a **tow truck guaranteed to arrive within ~20 s** (flashing beacon, TOW SERVICE livery) drives to you via the road graph — if the depot is far it is dispatched from a road point ~255 m away, behind your car — hooks up, and tows you to the nearest fuel pump **by road distance** (refuel + repair there) — the truck routes by the shortest road path (over the overbridge too when that's shorter) and picks the pump with the shortest actual drive from where you broke down. Its pace follows the road class like your gearbox: black branch streets in 2nd gear (~15 m/s), red mains in 3rd (~23 m/s), ramps ~18 m/s, and the yellow overbridge in 4th (~30 m/s). While stranded, a pulsing **box above the speedometer** shows “🚛 TOW TRUCK COMING” with a live seconds countdown, and the truck's position blinks as a big **red dot on the minimap** so you can watch it approach.
- **120 km/h top speed, 4-speed gearbox** — reworked engine curve and low full-throttle drag with a hard 120 km/h limiter in 4th gear (less when damaged). Each gear has its own ceiling and pull: 1st ≈ 41 km/h, 2nd ≈ 72, 3rd ≈ 100, 4th = 120 km/h. **Auto** shifts itself near the redline; **Manual** (Settings, HUD chip, or press `E`/`Q` / mouse wheel / touch +−) lets you shift — starting in too tall a gear "bogs down" until you shift down. Engine sound, the RPM bar and the flashing gear indicator all follow the gearbox, with a shift-clunk sound.
- **Main-menu theme song** — the supplied MP3 (`public/maps/uttara/Tokyo Ronin – Japanese Underground Boom Bap.mp3`, shipped inside the project) loops **automatically** in the main menu through a same-document `<audio>` element, with just a Music ON/OFF toggle (also in Settings). Browsers block audible autoplay, so it starts muted and unmutes on your first tap anywhere in the menu. It pauses when you start driving and resumes if you return to the menu.
- **Car damage (toggleable)** — Settings → Car damage On/Off. When on, hard crashes accumulate damage: hood smoke/steam over 25%, power and top-speed loss, steering shake, nose-dip; shown on the HUD damage bar. Refuel/repair at a pump, or press R to reset.
- **City** — instanced roads (red main roads wider than black branch roads), footpaths and lane markings that stop cleanly at junctions (no bars across crossings), 850 road-frontage buildings oriented along their street with generated facades and colourful shop awnings, trees, street lights, a mosque with minaret and a water tower. Fully instanced rendering for the 45–60 FPS target on integrated graphics; Low quality mode for ~30 FPS.
- **HUD** — analogue-style speedometer (with digital readout), gear indicator (N/R/1/2/3/4) with shift-up flash, RPM bar FPS counter, camera-mode chip, pause/reset buttons, and a live **minimap** showing the real road network, buildings, traffic, your position/heading, nearby road name and zoom controls.
- **Menus** — main menu (Start Driving, Vehicle Selection with 8 colours, Map Selection, Settings, Credits), pause menu, and settings for graphics quality/shadows, render distance (fog), traffic density, car damage on/off, volume and camera sensitivity.
- **Sound** — synthesized engine (RPM follows the selected gear, so pitch drops at each shift), gearbox clunk, horn and city ambience with a volume control. No audio files needed.
- **Session stats** — HUD shows trip odometer and session top speed under the fuel gauge.
- **Credit** — “Made by **MDHH GROUP**” (mdhh-group.netlify.app) in the main menu footer, pause menu and Credits tab.

## 🌉 New map: overbridge + ramps + toll plaza (v1.11–v1.22)

The world now follows the new **`road_network-2.png`**:

- **🔴 Red roads = main roads** — drawn a bit wider than the black branch roads (primary avenues ~14 m, secondary main ~12 m).
- **⚫ Black roads = shakha (branch) roads** — tertiary/sector roads ~10 m / 8.5 m.
- **🟡 Yellow = overbridge** — an elevated deck **6 m above the ground**, with edge beams, guard rails and concrete pillars. Red/black roads pass **underneath** it (there is a separate level — you can drive under the bridge while traffic crosses on top).
- **🟢 Green = overbridge ramps** — the entry/exit ramps up and down to the deck.
- **🛂 Toll plaza** — when you finish climbing a ramp onto the deck, or finish descending back to the ground, a toll barrier stops you for **3 seconds** (blue “TOLL PLAZA” countdown box above the speedometer) before you continue.
- **Railings that actually hold you** — concrete parapets with steel top/mid rails and posts run along both sides of the deck and ramps, plus an end wall across dead-end deck termini, and deck junction caps fill the wedge gaps where ribbons meet. The railing is solid in physics too: hit it and the car scrapes along (scrubbing speed, hard hits add damage) instead of falling off the bridge. Roads passing underneath are unaffected.
- **Smooth ramps** — degenerate 1–3 m snap-artifact edges that joined a deck node straight down to a ground node (a near-vertical wall of road the car used to jerk over) are removed, and ramp heights are neighbour-smoothed with the anchors fixed. The steepest ramp grade is now ≈14% all the way up, with matching car pitch and a gentle gravity pull while climbing/descending.
- **Toll gates (v1.13)** — every ramp end now has a full toll-plaza gate: overhead gantry with a green “TOLL PLAZA” sign readable from both directions, a booth on its island, and a red/white striped barrier arm with a signal light — placed in the **middle of each green ramp line** (half-way up the climb, ≈3 m elevation), one toll per ramp. The arm drops as you roll in, the light stays red through the 3-second wait, then the arm rises and the light turns green. The painted map was also re-scanned end-to-end: deck↔ramp cross-welds join the yellow deck to the green ramps exactly where the paint changes colour (the north ramp previously floated unconnected at ground level), degenerate skeleton loops inside junction blobs are dropped, unlinked floating fragments are pruned, and railing corners are now mitered fans — the parapet runs continuous around bends/junctions with no scattered gaps, posts are evenly spaced (≥2.4 m, plus a corner post at each miter). Road ribbons now extend all the way to their junction nodes (no gaps at junction mouths), short deck↔ground shortcut edges in the ramp graph are dropped where the real ramp path exists, and dangling deck tips are stitched across paint gaps — the full deck is one connected piece (256/256 deck nodes reachable). The whole ramp/toll system was verified with a headless physics simulation (all 4 ramps up/down at 12 & 22 m/s, lane-edge toll stops, under-bridge driving): toll gates sit on the main climb line at the ramp midpoint and the car now brakes to a precise stop AT the gate from any speed/lane position; ground-height sampling is level-tiered (near-level edges always win, otherwise the car keeps its current level) so cars under the bridge can never snap up onto the deck, and vertical follow is slew-limited so junction edge-switches can't lurch the car.
- The minimap colours the deck **yellow** and the ramps **green** so you can spot the overbridge at a glance. Traffic also uses the deck/ramps (it stays on its level at crossings).
- **Pixel rebuild + roundabouts + full-map view (v1.17)** — the ground network is now traced **straight from the PNG paint** (the old digitized centre-lines are retired): a combined red+black skeleton (scikit-image) is colour-voted per segment, junction-cluster endpoints are welded to shared vertices, severed ends are bridged across paint gaps, and a coverage-completion pass traces any paint still missing a ribbon — final audit vs the PNG: **96.7% of red, 96.4% of black, 95.1% of yellow and 89% of green paint pixels covered** (the rest is stroke-width fringe), with 0 unreachable road edges. This fixed a thinning bug that silently erased thick-pen roads (parts of the red mains, the NE triple highway strips and chunks of deck/ramps). The two painted **roundabouts** (centre road, north & south) are in-game as drivable rings with empty islands. Ramp/deck joins use directional proximity welds (a ramp tip joins the deck vertex ahead of it, not the underpass road below), and a loader fix keeps short internal ramp/deck segments whose ends snap to the same anchor instead of dropping them. Steepest ramp grade is now 3.2%; headless sim: all 9 tolls stop the car at the gate (3.1–3.5 m from any speed), max vertical lurch 0.051 m/frame, under-bridge driving perfectly level. **Clicking the minimap now opens the full map** (drag to pan, scroll to zoom, Esc/✕ to close).
- **Centre lines + more fuel pumps (v1.18)** — white centre-line dashes now run down the middle of **every** road (blue avenues and black branch/sector roads alike — ~12,600 dashes), kept out of junction boxes but flowing through plain bends; sidewalks now also continue through bends instead of stopping at every vertex. Fuel stations grew from 9 to **26** (blue **F** dots on both the minimap and the full map), so most drives to a pump are well under a kilometre.
- **Tow to the road-nearest pump (v1.19)** — the tow truck now chooses its destination pump by **road distance** (Dijkstra over the ground network from your nearest junction) instead of straight-line distance, and routes there on ground roads only via shortest-path routing. All 26 pumps sit on one connected ground component, so a tow destination is always reachable; station access points are precomputed on the serving road, and the tow cruise is a little quicker (10.5 m/s).
- **New paint: underpasses, wider overbridge, gear-paced tow (v1.20)** — the updated `road_network-2.png` paints black branch roads **under** the central overbridge (new underpass crossings now wired through the ground network, 3015 features). The overbridge is wider (deck 12→**15 m**, ramps 10→**12 m** — paint coverage now yellow 99.3%, green 92.7%, red 96.7%, black 96.4%, roundabout islands still empty). Ramp/deck joins weld by **projection-split** (the ramp tip splits the deck segment at its closest point) instead of sideways stub segments, and parapets now stop short at every merge mouth — railings stay at the road sides while climbing, never across the lane. The tow truck drives gear-paced by road class (branch 2nd, main 3rd, ramp ~18 m/s, deck 4th) with pure-pursuit steering; headless sim: all 9 ramps UP/DOWN at 12+22 m/s pass, tolls stop 3.1–3.4 m, under-deck driving perfectly level.
- **Left-hand traffic polish, police patrols, smoother ramps (v1.21)** — traffic lane offsets now blend smoothly across junctions instead of teleporting sideways (no wrong-side darting at crossings; you drive on the left, oncoming traffic passes on your right). **6 police patrol cars** join the traffic — white sedans with blue POLICE livery and a strobing red/blue light bar (blue dots on the minimap, collidable like traffic) — cruising the whole network; when you crash hard or get stranded (dry tank / wrecked), the nearest patrol responds, parks beside you with beacons flashing to "note the problem", then resumes patrol. Ramp/deck climbs are smoother: road height is sampled at **both axles** and integrated in ≥90 Hz substeps (vertical jolt at ramp joints roughly halved in sim: 0.075→0.042 m/frame), at any frame rate.
- **Setback plots, cars-only bridge, ramp-foot openings, NE airport (v1.22)** — every building/shop plot now sits **≥2 m clear behind the ground-road ribbons** (footprint-perimeter measured; plots that cannot fit are relocated along the street or dropped — 831 of 850 kept, min clearance 2.16 m) and **no building stands on the overbridge** (0 deck/ramp overlaps). **Only cars use the bridge** — buses, CNGs, rickshaws and motorcycles never climb (spawn, recycling and every junction choice enforce it; your sedan and the tow truck are unaffected). Railings now start only after a ramp has risen ~2 m, so the first stretch of every climb is open at the sides. The **three long straight roads in the NE become an airport demo** modelled on Hazrat Shahjalal International Airport Terminal 3: middle strip = runway 14L/32R (~1 km with thresholds and centreline), taxiways, apron, glass-fronted terminal with pitched roof slabs and signage, jet bridges, two parked Biman-style airliners, control tower, fuel farm and landside parking — drive the airport road to reach it.

Re-generate `roads.geojson` from the PNG anytime with:

```bash
pip install pillow numpy scikit-image
python3 scripts/classify-road-network.py
```

## 🗺️ Map data: built from the supplied `road_network.png`

The game loads its world from **`public/maps/uttara/roads.geojson`** and **`buildings.geojson`** — no runtime dependency on any external API. The loader (`src/maps/loadNetwork.ts`) projects lon/lat to local metres, builds the junction graph, classifies roads (primary avenues → 14 m wide, secondary → 12 m incl. the red main roads, tertiary → 10 m, sector roads → 8.5 m), snaps junctions together, and adds the elevated overbridge/ramps traced from the yellow/green pixels of `road_network-2.png` (ramp heights are interpolated 0 m ↔ 6 m between the ground and deck anchors). Connectivity is preserved so traffic can route everywhere (98% of nodes reachable from spawn, including 249/255 deck nodes).

The bundled GeoJSON was generated by **`scripts/digitize-road-network.py`** from the user-supplied **`public/maps/uttara/road_network.png`**: threshold → skeleton thinning → junction tracing → simplification. The result reproduces the image's layout faithfully — the Uttara sector grids (west/south-west), the central **Jashimuddin Avenue** corridor, the southern **Sonargaon Janapath** curve, and the sparser eastern roads. An overlay render of the digitized network was visually compared against the original PNG.

Measured results:

- 5,463 road paths → 5,894 segments, 5,113 junction nodes
- 99.8 % of nodes reachable from the spawn point (one 8-node detached fragment)
- Player spawns **on Jashimuddin Avenue** (0.04 m from the centreline)
- 850 buildings placed on road-frontage plots, oriented along their street, verified clear of road edges (corner clearance check in the digitizer)
- 26 fuel stations simulated beside roads across the whole map
- Traffic signals placed only at major avenue junctions (≥180 m apart, max 48)

Regenerate anytime (requires `pillow` + `numpy`):

```bash
python3 scripts/digitize-road-network.py   # PNG -> roads.geojson + buildings.geojson
```

Exact OpenStreetMap geometry can still be produced on a machine with internet access to the Overpass API:

```bash
npm run extract:uttara     # scripts/extract-uttara.mjs -> overwrites both GeoJSON files
```

(the build sandbox cannot reach `overpass-api.de`, so the PNG-digitized network above is the shipped map). Map attribution: **© OpenStreetMap contributors, ODbL 1.0** when OSM data is used; shown in-game on menus and the corner credit.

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
scripts/                digitize-road-network.py (PNG -> GeoJSON), extract-uttara.mjs (Overpass)
public/maps/uttara/     road_network.png (source), roads.geojson, buildings.geojson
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
- PNG digitization — overlay render compared against `road_network.png`; graph validation: 5,113 nodes / 5,894 segments, 99.8 % of nodes reachable from spawn, spawn 0.04 m from Jashimuddin Avenue centreline, sampled buildings all clear of road centrelines ✅.
- Junction fix — sidewalks and centre dashes inset by the widest road at each node, so nothing light-coloured crosses a junction ✅.
- Fuel-station placement simulated in Python against the shipped GeoJSON: 9 stations, all clear of buildings, nearest 193 m from spawn ✅.
- Vehicle redesigns (sedan front/interior textures, bus, motorcycle) compile and serve in the production build ✅.
- Tow rescue on empty tank **or 100% damage (wrecked)**: engine dies in both cases; HUD tow box + minimap blinking red truck dot ✅.
- Tow rescue timing: dispatch repositions a far-away truck to ~255 m of road distance and matches cruise speed to the remainder (approach + hitch budgeted inside the ~20 s promise), with a live ETA shown on the HUD ✅.
- Speed/gearbox model simulated numerically: Auto shifts at ≈39 → 2nd, ≈67 → 3rd, ≈93 → 4th km/h, 0–100 km/h in ≈4.1 s, tops out at the 120 km/h limiter; starting a Manual run in 4th gear bogs down (0–40 km/h in ≈2.2 s vs ≈0.9 s in 1st) until shifted down ✅.
- A headless browser was not available in the build sandbox, so in-browser drive testing is via the live preview; known minor items: traffic cones use Rapier dynamics but the player car's own collision is the custom AABB system (stable, no tunnelling at supported speeds).

## Known limitations / roadmap

- Bundled map is digitized from the supplied `road_network.png` (line thickness from the raster decides road class; one-way flags are not present in the raster, so all digitized roads are two-way). Run `npm run extract:uttara` with internet for exact OSM geometry including one-way flags.
- Additional cities (Gulshan/Banani, Mirpur) are stubbed in Map Selection for Phase 2.
- GLB vehicle models can be dropped into `public/models/`; the current sedan/traffic are procedural low-poly models (zero download asset weight).
