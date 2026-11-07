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
  VENUES,
  WIFI,
  BELTS,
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
  let dwell = 0;
  let nextShop = 0;
  let nextThink = 0;
  let nextMinute = 60;
  let tapDebt = 0;
  let judgeDebt = 0;
  const log: string[] = [];
  const tapsPerSec = style === 'active' ? 4 : style === 'casual' ? 1.5 : 0;
  // how often the player looks at the shop / reconsiders where to stand
  const shopEvery = style === 'idle' ? 12 : style === 'casual' ? 4 : 1.5;
  const thinkEvery = style === 'idle' ? 30 : style === 'casual' ? 8 : 3;
  // a real person dawdles and misjudges; the idle player also wanders off between trips
  const slack = style === 'idle' ? 3 : style === 'casual' ? 0.8 : 0.2;

  const goTo = (s: StationId) => {
    if (s === at) return;
    walking = dist(at, s) / (BASE_WALK_SPEED * g.walkMult) + slack;
    at = s;
    dwell = 0;
  };

  const botCap = (s: Stage) => g.counts[PROD[s]] * g.perBot(PROD[s]);
  const worstBotStage = () => {
    let worst: Stage = 'code';
    for (const s of STAGES) if (botCap(s) < botCap(worst)) worst = s;
    return worst;
  };

  /** Before the network upgrades: haul laptops around the loop CODE → TEST → SHIP. */
  const courier = (): StationId => {
    const free = g.laptopCap - g.laptopLoad;
    const full = free < g.laptopCap * 0.05;
    if (at === 'code') {
      if (g.wifiUnlimited) return g.counts.coder > 0 || dwell > 6 ? 'test' : 'code';
      // fill up by hand for a few seconds, but do not stand here all day
      if (full || (g.laptop.code > 0 && dwell > 6)) return 'test';
      return 'code';
    }
    if (at === 'test') {
      const handTesting = g.counts.tester === 0 && g.inbox > 0.01;
      if (handTesting && !full) return 'test';
      if (g.laptop.builds > 0) return 'ship';
      if (g.beltUnlimited) return g.wifiUnlimited ? 'test' : 'code';
      // nothing tested yet: give the gremlins a moment, otherwise go get more code
      if (g.counts.tester > 0 && g.inbox > 0 && dwell < 2.5) return 'test';
      return g.wifiUnlimited ? (dwell < 4 ? 'test' : 'ship') : 'code';
    }
    if (at === 'ship') {
      if (g.counts.drone === 0 && g.dock > 0.01) return 'ship';
      if (g.wifiUnlimited) return g.counts.coder > 0 ? 'test' : 'code';
      return 'code';
    }
    return 'code';
  };

  const chooseStation = (): StationId => {
    if (style !== 'idle' && g.incident) return g.incident.stage;
    if (style !== 'idle' && g.training !== null) return 'lab';
    if (!g.wifiUnlimited || !g.beltUnlimited) return at === 'lab' ? 'code' : courier();
    const handsMatter = STAGES.some((s) => botCap(s) < g.manualRate * MANUAL_FACTOR[s] * 1.5);
    if (!handsMatter) return worstBotStage();
    // hands-on loop: drain whatever has piled up downstream, otherwise write more code
    const shipBacklog = g.dock / (g.manualRate * MANUAL_FACTOR.ship);
    const testBacklog = g.inbox / (g.manualRate * MANUAL_FACTOR.test);
    if (at === 'ship' && shipBacklog > 0.2) return 'ship';
    if (at === 'test' && testBacklog > 0.2) return 'test';
    if (shipBacklog > 2) return 'ship';
    if (testBacklog > 5) return 'test';
    return 'code';
  };

  const shop = () => {
    for (let guard = 0; guard < 200; guard++) {
      let bought = false;
      // anyone staring at a mountain of code they cannot carry buys the bigger laptop first
      const swamped = g.desk + g.outbox > g.laptopCap * 2 && !(g.wifiUnlimited && g.beltUnlimited);
      if (swamped && g.nextLaptop && g.nextLaptop.cost <= g.cash) bought = g.buyLaptop();
      if (bought) continue;
      const ups = UPGRADES.filter((u) => g.upgradeVisible(u) && u.cost <= g.cash).sort(
        (a, b) => a.cost - b.cost,
      );
      if (ups.length) bought = g.buyUpgrade(ups[0].id);
      if (!bought && g.nextModel && g.training === null && g.nextModel.cost <= g.cash) {
        bought = g.buyModel();
        if (bought) log.push(`${fmtTime(g.time)} start training ${g.nextModel!.name}`);
      }
      // the network: upgrade whichever link is jammed, or whichever is cheap
      if (!bought && g.nextWifi && g.nextWifi.cost <= g.cash) {
        const jammed = g.wifiTier === 0 ? g.desk > g.laptopCap : g.wifiJam;
        if (jammed || g.nextWifi.cost < g.cash * 0.15) bought = g.buyWifi();
      }
      if (!bought && g.nextBelt && g.nextBelt.cost <= g.cash) {
        const jammed = g.beltTier === 0 ? g.outbox > g.laptopCap : g.beltJam;
        if (jammed || g.nextBelt.cost < g.cash * 0.15) bought = g.buyBelt();
      }
      // a new laptop is only worth it while things still have to be carried
      if (
        !bought &&
        g.nextLaptop &&
        g.nextLaptop.cost <= g.cash &&
        !(g.wifiUnlimited && g.beltUnlimited)
      ) {
        bought = g.buyLaptop();
      }
      if (!bought && g.nextVenue && g.nextVenue.cost <= g.cash) {
        // move when it is cheap, or when the place is getting cramped
        const cramped = STAGES.some((s) => g.counts[PROD[s]] >= g.cap(PROD[s]) - 2);
        if (cramped || g.nextVenue.cost < g.cash * 0.3) {
          bought = g.buyVenue();
          if (bought) log.push(`${fmtTime(g.time)} MOVED to ${VENUES[g.venue].name}`);
        }
      }
      if (!bought) {
        for (const t of IMPLANTS) {
          const lvl = g.nextImplant(t.id);
          // idle players do not bother with eyes
          if (style === 'idle' && t.id === 'eyes') continue;
          if (lvl && lvl.cost <= g.cash) bought = g.buyImplant(t.id) || bought;
        }
      }
      if (!bought) {
        // bots: feed the slowest unlocked stage that still has room; racks when they are the better deal
        const stages = STAGES.filter(
          (s) => g.producerUnlocked(PROD[s]) && g.counts[PROD[s]] < g.cap(PROD[s]),
        );
        const rackRoom = g.producerUnlocked('rack') && g.counts.rack < g.cap('rack');
        const rackCost = g.producerCost('rack');
        if (stages.length) {
          let worst = stages[0];
          for (const s of stages) if (botCap(s) < botCap(worst)) worst = s;
          const botCost = g.producerCost(PROD[worst]);
          const total = g.counts.coder + g.counts.tester + g.counts.drone;
          const rackGain = (g.rackMult - 1) / Math.max(1, g.counts.rack) / g.rackMult || 0.04;
          const botGain = 1 / Math.max(1, g.counts[PROD[worst]]) / 3;
          if (rackRoom && total >= 6 && rackGain / rackCost > botGain / botCost) {
            if (rackCost <= g.cash) bought = g.buyProducer('rack');
          } else if (botCost <= g.cash) {
            bought = g.buyProducer(PROD[worst]);
          }
        } else if (rackRoom && rackCost <= g.cash) {
          bought = g.buyProducer('rack');
        }
      }
      if (!bought) break;
    }
  };

  while (!g.won && g.time < 3 * 3600) {
    const hauling = !g.wifiUnlimited || !g.beltUnlimited;
    // only reconsider after actually standing somewhere for a tick (so laptops get unloaded)
    if (g.time >= nextThink && walking <= 0 && dwell > 0) {
      goTo(chooseStation());
      nextThink = g.time + (hauling || g.time < 240 ? 0.5 : thinkEvery);
    }
    if (walking > 0) {
      walking -= STEP;
      g.station = null;
    } else {
      g.station = at;
      dwell += STEP;
      // people mash hard early, then settle down
      const taps = g.time < 600 ? tapsPerSec : tapsPerSec * 0.4;
      tapDebt += taps * STEP;
      for (; tapDebt >= 1; tapDebt--) g.tap();
    }
    if (g.vc && style !== 'idle' && g.vc.ttl < 18) g.collectVc();
    // at TRAIN, judge the model's answers: quick and mostly right when active
    if (g.card && walking <= 0 && style !== 'idle') {
      judgeDebt += STEP / (style === 'active' ? 1.1 : 1.8);
      if (judgeDebt >= 1) {
        judgeDebt -= 1;
        const right = Math.random() < (style === 'active' ? 0.92 : 0.85);
        g.judge(right ? g.card.truth : !g.card.truth);
      }
    }
    g.tick(STEP);
    for (const e of g.events) {
      if (e.kind === 'tier') log.push(`${fmtTime(g.time)} TIER ${e.tier} ${MODELS[e.tier].name}`);
    }
    g.events.length = 0;
    if (g.time >= nextShop) {
      const had = [g.wifiTier, g.beltTier];
      shop();
      if (g.wifiTier !== had[0]) log.push(`${fmtTime(g.time)} WIFI ${WIFI[g.wifiTier].name}`);
      if (g.beltTier !== had[1]) log.push(`${fmtTime(g.time)} BELT ${BELTS[g.beltTier].name}`);
      nextShop = g.time + shopEvery;
    }
    if (verbose && g.time >= nextMinute) {
      nextMinute += 60;
      log.push(
        `${fmtTime(g.time).padStart(6)}  $${fmt(g.cash).padStart(8)}  +$${fmt(g.income).padStart(8)}/s  ` +
          `${fmt(g.appsPerMin).padStart(8)} apps/min  tier ${g.tier} hq ${g.venue} lap ${g.laptopTier}  ` +
          `bots ${g.counts.coder}/${g.counts.tester}/${g.counts.drone} racks ${g.counts.rack}  ` +
          `ups ${g.owned.size}/${UPGRADES.length} piles ${fmt(g.desk)}/${fmt(g.inbox)}/${fmt(g.outbox)}/${fmt(g.dock)}`,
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
