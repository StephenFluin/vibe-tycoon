# Vibe Tycoon

A first-person 3D idle / incremental game about living through the AI era, built with Angular and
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
