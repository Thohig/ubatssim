# Ubåtssim

**English** · [Svenska](README.sv.md)

A realistic submarine simulator in 3D that runs in the browser, on desktop and mobile. You command a 60 m diesel-electric submarine in a shared sea, among freighters, ferries, fishing boats and whales. The game is peaceful: no weapons, no missions, no score. The realism is in the simulation, and the graphics are deliberately simple.

**Play it:** https://thohig.github.io/ubatssim/

![The submarine on the surface](docs/images/surface.png)

> The game is in English, or in Swedish when your browser is set to Swedish; ☰ → Settings → Language changes it. The screenshots here show the Swedish interface.

## What makes it different

- **Real physics.** Six degrees of freedom after Fossen's equations for underwater vehicles, integrated with RK4 at 100 Hz, and deterministic. Buoyancy from 80 hull slices against the local wave surface, ballast and trim tanks as data, compressed air after Boyle's law, a hull that is squeezed by depth, density layers in the water, currents, waves, a battery, diesels that need air, flooding, grounding and collisions.
- **A crew that sails the boat.** You give speed, course and depth; the officer of the watch decides how: planes, rudder, ballast, trim, braking, going astern. A line on the screen says what the crew is doing and why. In expert mode you take over any system yourself, down to the valves.
- **One shared sea.** Up to four submarines in the same world, with bots when it is quiet. You hear the others on sonar and can run into them.
- **Sonar that follows the sonar equation.** Source levels, spreading, absorption, the layers, noise, and the terrain's shadow. Passive contacts with bearing and classification, an active ping, and a radar on its own mast.
- **Five sea areas** with their own terrain, water and current: the Swedish west coast, the Baltic, a fjord, the deep Atlantic and the Norwegian shelf edge with a canyon, seamounts and wrecks. What you see is what you can run aground on.
- **Manoeuvring courses** in every area, there for everyone: through the sound, over the fjord's sill, up the canyon, astern through four gates, hovering below the layer, lying still over a wreck, passing under the depot ship's keel, a slalom between buoys and a rendezvous for two boats. Enter the first gate and the clock starts; the others at sea are told when you finish.
- **Shared screen.** Two players at one big screen, each steering with a phone as the control desk.
- **Inside the boat.** Walk through the whole boat, from the fore room to the motor room and down the hatch to the pump room, each with its own sound, past the control room's live screens, with the hull as it is or in glass with the sea outside, or open the boat in a cutaway, or turn it all to glass, and watch the water move in the tanks.
- **No assets to speak of.** The sound and the music are synthesised, the terrain is generated, and the five model files (the boat, the ships, the surroundings and the rooms) are under 400 kB together.

| | |
|---|---|
| ![The control room](docs/images/control-room.png) | ![The plot table](docs/images/plot-table.png) |
| ![The cutaway](docs/images/cutaway.png) | ![The start page](docs/images/start.png) |

## How to play

Press **Till sjöss**. Your boat starts on the surface with the crew in charge.

- **Speed:** the engine telegraph at the bottom, or Shift + ↑ / ↓.
- **Course:** the compass band, or ← / → (10° at a time).
- **Depth:** Yta, Periskop or Djup and the depth scale, or ↑ / ↓ (5 m at a time). The scale's arrow shows the depth in 45 s. A tap on the chart (K) orders the course there. D dives, S surfaces.

| Key | Does |
|---|---|
| V | Next view: outside, the bridge, the periscope, the control room |
| C | The cutaway (Z: from the side, from above, or the boat in glass) |
| P / N / Y | Periscope, snorkel and radar mast up or down |
| K / H | The chart / the sonar |
| A | One ping with the active sonar |
| X | Radar on or off |
| G | Diesels on or off (they need air: on the surface or with the snorkel up) |
| Space | Hold this course and depth |
| Shift + S | Emergency blow |
| Z in the control room | The hull in glass, or as usual |
| ↑ / ↓ in the control room | Walk where you look; ← / → go to the next station, through every room; tap the hatch to climb down |
| M | Sound on or off |
| Esc | Close what is open, then the menu |

Drag to turn the camera, and pinch or scroll to zoom. On a phone the same controls are on the screen, and the game can be added to the home screen. Held upright the phone shows three boxes (Depth, Course, Speed) over a tab bar (Steer, Chart, Sonar, Views): tap a box to open its control, the depth scale, the compass or the telegraph, and tap it again to fold it away.

Things worth trying: dive to periscope depth and raise the periscope; go deep and listen below the layer; stop and hover on the compensating tank; snorkel at night to charge the battery; find the wrecks on the shelf edge with the active sonar.

The full manual is in Swedish: [README.sv.md](README.sv.md).

## The boat

A generic modern diesel-electric submarine: 60 m long, 6.2 m beam, about 1,530 t submerged, about 19 knots submerged and 11 on the surface at 2.9 MW. Crush depth is 300 m, and the crew will not take her below 250 m unless you turn the safety net off.

The model is described with equations, sources and simplifications in [docs/physics.md](docs/physics.md). Every parameter is in `src/sim/config/`, in SI units, with its source.

## Development

TypeScript, Vite, Three.js and Vitest. Node.js 22 or later.

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5173/ubatssim/. The game goes through the world's server, so start it too:

```bash
npm run server
```

```bash
npm test
```

| Command | Does |
|---|---|
| `npm test` | The quick tests (about 30 s) |
| `npm run test:all` | All tests, also the long ones that simulate minutes of game time |
| `npm run test:e2e` | Builds and runs the Playwright tests in Chromium |
| `npm run lint` | ESLint, which also keeps the layers apart |
| `npm run build` | Type check and build to `dist/` |
| `npm run bench` | The physics' time per step |

The code is in layers that ESLint keeps apart:

| Folder | Holds |
|---|---|
| `src/sim/` | The physics, with no dependencies on anything else. Deterministic: no random numbers, no wall clock. |
| `src/control/` | Orders, the autopilot, the crew, the sonar, the shared world. |
| `src/render/` | Three.js. Reads the simulation and never writes to it. |
| `src/audio/` | Web Audio, all synthesised. |
| `src/ui/`, `src/game/` | The interface and the game's flow. |
| `src/net/`, `server/` | The protocol and the world's server (Node). |

Identifiers and comments are in English. The game's texts are written in Swedish where they arise and have their English in `src/i18n/en/`; the documentation in `docs/` is in Swedish. The models are built in Blender with the scripts in `assets/blender/`.

A push to `main` runs lint, all tests, the build and the end-to-end tests, and publishes to GitHub Pages when everything has passed.

## License

[MIT](LICENSE).
