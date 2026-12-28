# Vibe Tycoon

A first-person 3D incremental game about living through the AI era, built with Angular and
three.js.

You start in your mom's garage, typing code onto a hand-me-down laptop and physically carrying it
from the **CODE** desk to the **TEST** bench to the **SHIP** pad. Then you buy bigger laptops, hire
bots, install Wi-Fi so nobody has to carry anything, train smarter models, bolt cybernetic implants
onto your own body, and move from the garage to a C-grade office, a B-grade loft, an A-grade campus
and finally the penthouse of your own skyscraper, shipping millions of apps per minute. A fresh
playthrough takes about 30 minutes.

## Playing

```bash
npm start
```

Open http://localhost:4200.

- **Click the world** to grab the mouse and look around, **WASD** to walk, **Esc** frees the cursor
- **Tab** opens and closes the shop (it also lets go of the mouse while it is open)
- **1-4** or clicking a station auto-walks you there (1 BUILD, 2 TEST, 3 TRAIN, 4 SHIP); away from a station, **Space** jumps
- **Space** to work harder at whatever station you are standing at
- **Controller** (and Steam Deck): left stick walks, right stick looks, **A** works or jumps, the bumpers or d-pad walk to the next station (or judge an answer), **X** walks to what you are looking at, **Y** shop, **Start** settings, **Select** trophies; in menus the stick or d-pad moves, **A** picks, **B** closes
- **VR headset** (Meta Quest's browser, or any WebXR headset): a **🥽 VR** button appears in the top bar, on the title card and in Settings when the browser has a headset to offer. Left stick walks toward where you look, right stick turns in steps (and scrolls the shop, and judges an answer), point and pull a trigger to walk to a station or press a button, **A**/**X** works or jumps, **B**/**Y** opens the shop, and holding both grips leaves VR
- Standing at a station loads and unloads your laptop automatically
- Stand next to your slowest bots to boost them once you have a brain implant
- Run to incidents to fix them, bump into wandering investors, drink the coffee, boop the cat

On a touch screen: your left thumb walks (a stick appears where it lands), your right thumb looks
around, and tapping the floor or a station walks you there. **MASH** sits under your right thumb.

Everything you ship piles up outside as real objects: loose apps get boxed into crates of 1K,
containers of 1M and monoliths of 1B. Progress saves to `localStorage` automatically.

## Code map

| Path                                     | What it is                                                                                |
| ---------------------------------------- | ----------------------------------------------------------------------------------------- |
| `src/app/game/content.ts`                | All tunable data: bots, laptops, venues, upgrades, models, implants, achievements, jokes  |
| `src/app/game/game.ts`                   | The economy, with no rendering in it                                                      |
| `src/app/game/world.ts`                  | The three.js scene, the player and the frame loop                                         |
| `src/app/game/controls.ts`               | All input: keyboard, mouse-look, and the touch stick, look and tap                        |
| `src/app/game/vr.ts`                     | The game in a headset (WebXR): controllers, and the status board and shop drawn in-world  |
| `src/app/game/collision.ts`, `nav.ts`    | What is solid (`solid(thing)` where it is built), and auto-walk's way round it            |
| `src/app/game/venues.ts`                 | The five HQ buildings and the city outside                                                |
| `src/app/game/fx.ts`                     | The graphics switches in Settings: noise and normal maps, sky, reflections, screen passes |
| `src/app/game/piles.ts`                  | Physical piles of work at stations, and the app mountain                                  |
| `src/app/game/viewmodel.ts`, `laptop.ts` | Your hands and the laptop you carry                                                       |
| `src/app/game/player.ts`, `props.ts`     | The body-cam rig (and its implants), stations, bots, clutter                              |
| `src/app/app.ts`                         | The HUD and shop                                                                          |
| `src/app/platform/`                      | The only code that knows which shell it runs in: one file each for web, Electron…         |
| `platforms/`                             | The shells themselves: Tauri (desktop), Android, iOS, and Electron as a fallback          |
| `tools/balance.ts`                       | Headless playthroughs for tuning the pacing                                               |

## Balancing

```bash
npm run balance
```

Plays the game headless with three kinds of simulated player (active, casual, idle) and prints how
long each takes to finish. The active bot shops faster than a person, so aim for it to land around
27 minutes for a ~30 minute human playthrough.

## Building

The game is a static web app; every other version is that app inside a thin shell.

| To get                  | Run                     | On                    |
| ----------------------- | ----------------------- | --------------------- |
| The website             | `npm run deploy`        | anything              |
| Linux AppImage / `.deb` | `npm run build:linux`   | Linux                 |
| macOS `.dmg`            | `npm run build:mac`     | a Mac                 |
| Windows installer       | `npm run build:windows` | Windows               |
| Android `.apk` / `.aab` | `npm run build:android` | anything with the SDK |
| iOS app                 | `npm run build:ios`     | a Mac with Xcode      |

Or push a `v*` tag and GitHub builds all of them; download the results from the run. Builds land
in `release/`. **[docs/BUILDING.md](docs/BUILDING.md)** covers the details, including what it takes
for a Mac build to open on someone else's Mac.

## Store assets

`store/` holds the key art, icons and screenshots for Steam, the App Store and Google Play, named with
their sizes. They are rendered from the game itself by the scripts described in `store/README.md`, so
they can be regenerated after visual changes.
