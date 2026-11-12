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
- **1-4** or clicking a station auto-walks you there
- **Space** to work harder at whatever station you are standing at
- Standing at a station loads and unloads your laptop automatically
- Stand next to your slowest bots to boost them once you have a brain implant
- Run to incidents to fix them, bump into wandering investors, drink the coffee, boop the cat

Everything you ship piles up outside as real objects: loose apps get boxed into crates of 1K,
containers of 1M and monoliths of 1B. Progress saves to `localStorage` automatically.

## Code map

| Path                                     | What it is                                                                               |
| ---------------------------------------- | ---------------------------------------------------------------------------------------- |
| `src/app/game/content.ts`                | All tunable data: bots, laptops, venues, upgrades, models, implants, achievements, jokes |
| `src/app/game/game.ts`                   | The economy, with no rendering in it                                                     |
| `src/app/game/world.ts`                  | The three.js scene, first-person controls and frame loop                                 |
| `src/app/game/venues.ts`                 | The five HQ buildings and the city outside                                               |
| `src/app/game/piles.ts`                  | Physical piles of work at stations, and the app mountain                                 |
| `src/app/game/viewmodel.ts`, `laptop.ts` | Your hands and the laptop you carry                                                      |
| `src/app/game/player.ts`, `props.ts`     | The body-cam rig (and its implants), stations, bots, clutter                             |
| `src/app/app.ts`                         | The HUD and shop                                                                         |
| `tools/balance.ts`                       | Headless playthroughs for tuning the pacing                                              |

## Balancing

```bash
npm run balance
```

Plays the game headless with three kinds of simulated player (active, casual, idle) and prints how
long each takes to finish. The active bot shops faster than a person, so aim for it to land around
27 minutes for a ~30 minute human playthrough.

## Versioning

`package.json` holds `MAJOR.MINOR.0`. Every build (`npm start`, `npm run build`, the `dist:*` scripts)
runs `tools/stamp.js` first, which sets the patch to the build's local start time, `YYYYMMDDHHmm`, e.g.
`32.1.202611072132`, and writes it to the generated `src/app/version.ts` (shown in Settings, baked into
the Electron and Tauri bundles). Bump major/minor by hand; the patch takes care of itself.

## Desktop builds

The game is a static site; `desktop/main.js` is a minimal Electron shell around `dist/`.

- `npm run desktop` — build and open it in a window.
- `npm run dist:mac` / `dist:win` / `dist:linux` — installers in `release/` (unsigned). Linux
  gets an AppImage and a `.deb`; Electron is the Linux shell of choice, see below.

A real `.dmg` needs macOS tooling: on Linux `dist:mac` produces the `.zip`s of the app but the DMG
step fails. Push a `v*` tag and `.github/workflows/desktop.yml` builds the DMG, Windows installer and
AppImage on GitHub's runners instead. The builds are not code-signed, so on macOS the first launch is
right-click → Open (and for an app packaged on Linux, `xattr -cr "Vibe Tycoon.app"` first).

## Store assets

`store/` holds the key art, icons and screenshots for Steam, the App Store and Google Play, named with
their sizes. They are rendered from the game itself by the scripts described in `store/README.md`, so
they can be regenerated after visual changes.

### Tauri shell

`src-tauri/` is the same window built with Tauri 2 (OS webview, ~10 MB instead of ~130 MB).
`npm run desktop:tauri` runs it against the dev server; `npm run dist:tauri` builds installers and
copies them into `release/` (the same git-ignored folder the Electron builds use; Rust's own build
tree stays in `src-tauri/target/`, also ignored). On a Mac the DMG is built without Tauri's
Finder-scripted window layout, because that step can hang with the disk image left open; run with
`DMG_LAYOUT=1` to get the arranged window back. Linux needs the Tauri prerequisites first:

```bash
sudo apt install libwebkit2gtk-4.1-dev librsvg2-dev libayatana-appindicator3-dev patchelf
```

Tauri cannot cross-compile either, so macOS and Windows builds come from the `tauri` job in the
desktop workflow (or from a Mac / Windows machine running `npm run dist:tauri`). On Linux the Tauri
shell runs on WebKitGTK, which has no pointer lock and renders the game slowly, so Linux ships the
Electron AppImage and `.deb` from `npm run dist:linux` instead.

## Web

`npm run deploy` builds the game and publishes it to Firebase Hosting at https://vibe-tycoon.web.app (project `vibe-tycoon`; `firebase login` once first).
