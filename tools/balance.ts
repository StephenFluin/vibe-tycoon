// Headless playthrough used to tune pacing. Run with: npm run balance
import {
  BASE_WALK_SPEED,
  IMPLANTS,
  MANUAL_FACTOR,
  MODELS,
  STAGES,
  STATIONS,
  Stage,
  StationId,
  UPGRADES,
} from '../src/app/game/content';
import { Game } from '../src/app/game/game';
import { fmt, fmtTime } from '../src/app/game/format';

type Style = 'active' | 'casual' | 'idle';

function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

const pos = Object.fromEntries(STATIONS.map((s) => [s.id, s])) as Record<
  StationId,
  { x: number; z: number }
>;
const dist = (a: StationId, b: StationId) => Math.hypot(pos[a].x - pos[b].x, pos[a].z - pos[b].z);
const PROD = { code: 'coder', test: 'tester', ship: 'drone' } as const;

function play(style: Style, seed: number, verbose: boolean) {
  const g = new Game(seeded(seed));
  const STEP = 0.25;
  let at: StationId = 'code';
  let walking = 0;
  let nextShop = 0;
  let nextThink = 0;
  let nextMinute = 60;
  let tapDebt = 0;
  const log: string[] = [];
  const tapsPerSec = style === 'active' ? 4 : style === 'casual' ? 1.5 : 0;
  // how often the player looks at the shop / reconsiders where to stand
  const shopEvery = style === 'idle' ? 12 : style === 'casual' ? 4 : 1.5;
  const thinkEvery = style === 'idle' ? 30 : style === 'casual' ? 8 : 3;

  const goTo = (s: StationId) => {
    if (s === at) return;
    walking = dist(at, s) / (BASE_WALK_SPEED * g.walkMult);
    at = s;
  };

  const chooseStation = (): StationId => {
    if (style !== 'idle' && g.incident) return g.incident.stage;
    if (style !== 'idle' && g.training !== null) return 'lab';
    const botCap = (s: Stage) => g.counts[PROD[s]] * g.perBot(PROD[s]);
    const handsMatter = STAGES.some((s) => botCap(s) < g.manualRate * MANUAL_FACTOR[s] * 1.5);
    if (!handsMatter) {
      // park at the slowest bot stage
      let worst: Stage = 'code';
      for (const s of STAGES) if (botCap(s) < botCap(worst)) worst = s;
      return worst;
    }
    // hands-on loop: drain whatever has piled up downstream, otherwise write more code
    const shipBacklog = g.builds / (g.manualRate * MANUAL_FACTOR.ship);
    const testBacklog = g.code / (g.manualRate * MANUAL_FACTOR.test);
    if (at === 'ship' && shipBacklog > 0.2) return 'ship';
    if (at === 'test' && testBacklog > 0.2) return 'test';
    if (shipBacklog > 2) return 'ship';
    if (testBacklog > 5) return 'test';
    return 'code';
  };

  const shop = () => {
    for (let guard = 0; guard < 200; guard++) {
      let bought = false;
      const ups = UPGRADES.filter((u) => g.upgradeVisible(u) && u.cost <= g.cash).sort(
        (a, b) => a.cost - b.cost,
      );
      if (ups.length) bought = g.buyUpgrade(ups[0].id);
      if (!bought && g.nextModel && g.training === null && g.nextModel.cost <= g.cash) {
        bought = g.buyModel();
        if (bought) log.push(`${fmtTime(g.time)} start training ${g.nextModel!.name}`);
      }
      if (!bought) {
        for (const t of IMPLANTS) {
          const lvl = g.nextImplant(t.id);
          // idle players do not bother with legs/eyes
          if (style === 'idle' && (t.id === 'legs' || t.id === 'eyes')) continue;
          if (lvl && lvl.cost <= g.cash) bought = g.buyImplant(t.id) || bought;
        }
      }
      if (!bought) {
        // bots: feed the slowest unlocked stage; racks when they are the better deal
        const stages = STAGES.filter((s) => g.producerUnlocked(PROD[s]));
        if (stages.length) {
          let worst = stages[0];
          for (const s of stages) {
            if (
              g.counts[PROD[s]] * g.perBot(PROD[s]) <
              g.counts[PROD[worst]] * g.perBot(PROD[worst])
            )
              worst = s;
          }
          const botCost = g.producerCost(PROD[worst]);
          const total = g.counts.coder + g.counts.tester + g.counts.drone;
          const rackCost = g.producerCost('rack');
          const rackGain = (g.rackMult - 1) / Math.max(1, g.counts.rack) / g.rackMult || 0.04;
          const botGain = 1 / Math.max(1, g.counts[PROD[worst]]) / 3;
          if (g.producerUnlocked('rack') && total >= 6 && rackGain / rackCost > botGain / botCost) {
            if (rackCost <= g.cash) bought = g.buyProducer('rack');
          } else if (botCost <= g.cash) {
            bought = g.buyProducer(PROD[worst]);
          }
        }
      }
      if (!bought) break;
    }
  };

  while (!g.won && g.time < 3 * 3600) {
    if (g.time >= nextThink && walking <= 0) {
      goTo(chooseStation());
      nextThink = g.time + (g.time > 240 ? thinkEvery : 0.5);
    }
    if (walking > 0) {
      walking -= STEP;
      g.station = null;
    } else {
      g.station = at;
      // people mash hard early, then settle down
      const taps = g.time < 600 ? tapsPerSec : tapsPerSec * 0.4;
      tapDebt += taps * STEP;
      for (; tapDebt >= 1; tapDebt--) g.tap();
    }
    if (g.vc && style !== 'idle' && g.vc.ttl < 18) g.collectVc();
    g.tick(STEP);
    for (const e of g.events) {
      if (e.kind === 'tier') log.push(`${fmtTime(g.time)} TIER ${e.tier} ${MODELS[e.tier].name}`);
    }
    g.events.length = 0;
    if (g.time >= nextShop) {
      shop();
      nextShop = g.time + shopEvery;
    }
    if (verbose && g.time >= nextMinute) {
      nextMinute += 60;
      log.push(
        `${fmtTime(g.time).padStart(6)}  $${fmt(g.cash).padStart(8)}  +$${fmt(g.income).padStart(8)}/s  ` +
          `${fmt(g.appsPerMin).padStart(8)} apps/min  tier ${g.tier}  bots ${g.counts.coder}/${g.counts.tester}/${g.counts.drone} racks ${g.counts.rack}  ` +
          `ups ${g.owned.size}/${UPGRADES.length} hands ${fmt(g.manualRate)}`,
      );
    }
  }
  if (verbose) console.log(log.join('\n'));
  return { time: g.time, won: g.won, apm: g.appsPerMin, apps: g.apps };
}

const verboseStyle = (process.argv[2] as Style) || 'active';
play(verboseStyle, 1, true);
console.log('');
for (const style of ['active', 'casual', 'idle'] as Style[]) {
  const runs = [1, 2, 3].map((s) => play(style, s, false));
  console.log(
    style.padEnd(7),
    runs.map((r) => `${r.won ? fmtTime(r.time) : 'DNF'} (${fmt(r.apm)} apps/min)`).join('   '),
  );
}
