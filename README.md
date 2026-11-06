# Vibe Tycoon

A 3D idle / incremental game about living through the AI era, built with Angular and three.js.

You start in a garage walking between stations to **code**, **test** and **ship** apps by hand.
Then you hire bots, train smarter models, bolt cybernetic implants onto your own body, and scale
until you are shipping millions of apps per minute. A fresh playthrough takes about 30 minutes.

## Playing

```bash
npm start
```

Open http://localhost:4200.

- **WASD / arrows / click** to walk, **1-4** to jump to a station
- **Space** (or the MASH button) to work harder at whatever station you are standing at
- Stand next to your slowest bots to boost them once you have a brain implant
- Run to incidents to fix them, bump into wandering investors, drink the coffee, boop the cat

Progress saves to `localStorage` automatically.

## Code map

| Path                                 | What it is                                                              |
| ------------------------------------ | ----------------------------------------------------------------------- |
| `src/app/game/content.ts`            | All tunable data: bots, upgrades, models, implants, achievements, jokes |
| `src/app/game/game.ts`               | The economy, with no rendering in it                                    |
| `src/app/game/world.ts`              | The three.js scene, input and frame loop                                |
| `src/app/game/player.ts`, `props.ts` | The player rig (and its implants), stations, bots, scenery              |
| `src/app/app.ts`                     | The HUD and shop                                                        |
| `tools/balance.ts`                   | Headless playthroughs for tuning the pacing                             |

## Balancing

```bash
npm run balance
```

Plays the game headless with three kinds of simulated player (active, casual, idle) and prints how
long each takes to finish. The active bot plays more efficiently than a person, so aim for it to land
around 26-27 minutes for a ~30 minute human playthrough.
