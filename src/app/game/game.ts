import { money } from './format';
import {
  ACHIEVEMENTS,
  AURA_PER_BRAIN,
  BELTS,
  CHEATS,
  JUDGE_CARDS,
  JUDGE_SETS,
  JudgeCard,
  TUNE_STEP,
  BULB_BONUS,
  BULB_FIX_SECONDS,
  BULB_LIFE,
  EYE_FIX_MULT,
  EYE_VC_BONUS,
  FINGER_MULT,
  IMPLANTS,
  LAPTOPS,
  LAPTOP_HANDS,
  INCIDENTS,
  LEG_MULT,
  MANUAL_FACTOR,
  MILESTONES,
  MODELS,
  PRODUCERS,
  ProducerId,
  STAGES,
  Stage,
  StationId,
  Track,
  UPGRADES,
  UpgradeDef,
  VENUES,
  WIFI,
  VC_LINES,
} from './content';

export type GameEvent =
  | { kind: 'toast'; text: string; tone?: 'good' | 'bad' | 'big' }
  | { kind: 'incident'; stage: Stage; text: string }
  | { kind: 'fixed'; stage: Stage; reward: number }
  | { kind: 'vc-spawn' }
  | { kind: 'vc'; amount: number; text: string }
  | { kind: 'tier'; tier: number }
  | { kind: 'buy' }
  | { kind: 'achievement'; id: string }
  | { kind: 'venue'; level: number }
  | { kind: 'carry'; what: 'pickup' | 'drop'; amount: number }
  | { kind: 'coffee' }
  | { kind: 'bulb'; minutes: number }
  | { kind: 'judge'; correct: boolean; streak: number }
  | { kind: 'alltrophies' }
  | { kind: 'win' };

const PRODUCER_BY_ID = Object.fromEntries(PRODUCERS.map((p) => [p.id, p])) as Record<
  ProducerId,
  (typeof PRODUCERS)[number]
>;
const STAGE_PRODUCER: Record<Stage, ProducerId> = { code: 'coder', test: 'tester', ship: 'drone' };

const INCIDENT_SLOWDOWN = 0.35;
const INCIDENT_TTL = 30;
const INCIDENT_FIX_SECONDS = 4;
const VC_TTL = 25;
const VC_INCOME_SECONDS = 30;
const TAP_WORK = 0.2;
/** code-units per second from bare, unmodified human hands */
const BASE_HANDS = 2;
const COFFEE_SECONDS = 30;
const COFFEE_RECHARGE = 50;
const COFFEE_HANDS = 2;
const COFFEE_WALK = 1.4;
/** every trophy makes each app worth this much more */
export const TROPHY_VALUE_BONUS = 0.01;

/** Things the player has done; only achievements care about these. */
export interface Stats {
  taps: number;
  investors: number;
  fixed: number;
  ignored: number;
  coffees: number;
  boops: number;
  meters: number;
  babysat: number;
  maxBacklog: number;
  carried: number;
  bulbs: number;
  kicks: number;
  judged: number;
  misjudged: number;
  bestStreak: number;
  hops: number;
  escapes: number;
}
const TAP_BANK_MAX = 1;
/** Fine-tuning compounds without a ceiling in the design; this one only keeps the numbers finite. */
const TUNING_MAX = 1e12;
/** The most time the bots are credited for while nobody is looking (tab hidden, or game closed). */
export const MAX_AWAY_SECONDS = 2 * 3600;

export const SAVE_KEY = 'vibe-tycoon-save-v1';

/**
 * The whole economy, with no rendering in it, so the balance script can play it headless.
 * The pipeline is code → test → ship; each stage has bots plus (maybe) the player's own hands.
 *
 * Work sits in physical piles: `desk` (code written at CODE), `inbox` (code waiting at TEST),
 * `outbox` (tested builds at TEST) and `dock` (builds waiting at SHIP). Wi-Fi and conveyor
 * tiers move a limited number of apps per second between them; anything beyond that only
 * moves when the player carries it on their laptop.
 */
/** the bots that walk in the parade: everything you can hire except GPU racks */
export type BotKind = Exclude<ProducerId, 'rack'>;
export const BOT_KINDS: BotKind[] = ['coder', 'tester', 'drone'];
export type Hired = Record<BotKind, number>;

export class Game {
  cash = 0;
  lifetime = 0;
  desk = 0;
  inbox = 0;
  outbox = 0;
  dock = 0;
  laptop = { code: 0, builds: 0 };
  laptopTier = 0;
  /** index into WIFI / BELTS: how much moves itself */
  wifiTier = 0;
  beltTier = 0;
  venue = 0;
  apps = 0;
  time = 0;
  counts: Record<ProducerId, number> = { coder: 0, tester: 0, drone: 0, rack: 0 };
  /**
   * Every bot you ever bought, by the HQ you bought it in. The bots stay behind on moving day, so
   * `counts` forgets them; this does not, and the credits parade marches exactly this roster.
   */
  hired: Hired[] = VENUES.map(() => ({ coder: 0, tester: 0, drone: 0 }));
  tier = 0;
  /** seconds of progress toward MODELS[tier + 1], when a training run has been paid for */
  training: number | null = null;
  /** the answer currently up for judgement at TRAIN */
  card: { prompt: string; answer: string; truth: boolean } | null = null;
  streak = 0;
  /** bonus from judging this model's answers well: ×(1 + TUNE_STEP) per correct call, compounding; reset on a new model */
  tuning = 0;
  owned = new Set<string>();
  implants: Record<Track, number> = { fingers: 0, legs: 0, brain: 0, eyes: 0 };
  milestones = 0;
  /** set by the ~ console; only the speedrun trophy cares */
  cheated = false;
  won = false;
  /** the parade has been watched (or skipped) once; it is not replayed on load */
  creditsSeen = false;
  wonAt = 0;
  /** play time at which the last trophy landed (0 = not yet) */
  allTrophiesAt = 0;

  incident: { stage: Stage; text: string; fix: number; ttl: number } | null = null;
  vc: { x: number; z: number; ttl: number } | null = null;
  private nextIncident = 150;
  private nextVc = 75;

  /** which station the player is working at right now (set by the world every frame) */
  station: StationId | null = null;
  private tapBank = 0;

  stats: Stats = {
    taps: 0,
    investors: 0,
    fixed: 0,
    ignored: 0,
    coffees: 0,
    boops: 0,
    meters: 0,
    babysat: 0,
    maxBacklog: 0,
    carried: 0,
    bulbs: 0,
    kicks: 0,
    judged: 0,
    misjudged: 0,
    bestStreak: 0,
    hops: 0,
    escapes: 0,
  };
  achieved = new Set<string>();
  /** seconds of caffeine rush left */
  caffeine = 0;
  /** seconds until the coffee machine has brewed another cup */
  coffeeWait = 0;
  /** seconds the C-grade office's fluorescent tube will stay steady; 0 means it is flickering */
  bulbLife = 0;
  /** progress toward swapping the tube while you are up the ladder */
  bulbFix = 0;
  private nextAchievementCheck = 0;

  /** capacity of each stage in units/sec, including the player's hands */
  rates: Record<Stage, number> = { code: 0, test: 0, ship: 0 };
  /** smoothed apps per second actually moving over the Wi-Fi and the conveyor */
  linkFlow = { wifi: 0, belt: 0 };
  /** pickups and drop-offs since the last carry note; the note goes out at most twice a second */
  private carry = { picked: 0, dropped: 0, since: 0 };
  /** smoothed actual throughput of each stage (fast: drives the animations) */
  flow: Record<Stage, number> = { code: 0, test: 0, ship: 0 };
  /** apps shipped per second, averaged over a few seconds so manual bursts do not spike it */
  shipAvg = 0;
  events: GameEvent[] = [];

  private mult = { manual: 1, coder: 1, tester: 1, drone: 1, bots: 1, rack: 1, value: 1 };
  private modelSpeed = 1;
  private modelValue = 1;

  constructor(private rng: () => number = Math.random) {
    this.recalc();
  }

  // ---------------------------------------------------------------- derived numbers

  private recalc() {
    const m = { manual: 1, coder: 1, tester: 1, drone: 1, bots: 1, rack: 1, value: 1 };
    for (const u of UPGRADES) {
      if (!this.owned.has(u.id)) continue;
      for (const k of Object.keys(u.fx) as (keyof typeof m)[]) m[k] *= u.fx[k]!;
    }
    this.mult = m;
    this.modelSpeed = 1;
    this.modelValue = 1;
    for (let i = 1; i <= this.tier; i++) {
      this.modelSpeed *= MODELS[i].speed;
      this.modelValue *= MODELS[i].value;
    }
  }

  /** all code that has been written but not yet tested, wherever it is sitting */
  get code() {
    return this.desk + this.inbox + this.laptop.code;
  }
  /** all tested builds that have not shipped yet */
  get builds() {
    return this.outbox + this.dock + this.laptop.builds;
  }
  get wifiRate() {
    return WIFI[this.wifiTier].rate;
  }
  get beltRate() {
    return BELTS[this.beltTier].rate;
  }
  get wifiUnlimited() {
    return !isFinite(this.wifiRate);
  }
  get beltUnlimited() {
    return !isFinite(this.beltRate);
  }
  /** true while your laptop still has a job: something somewhere only moves when carried */
  get hauling() {
    return !(this.wifiUnlimited && this.beltUnlimited);
  }
  get nextWifi() {
    return WIFI[this.wifiTier + 1] ?? null;
  }
  get nextBelt() {
    return BELTS[this.beltTier + 1] ?? null;
  }
  /** code is arriving at the desk faster than the Wi-Fi can move it */
  get wifiJam() {
    return this.wifiTier > 0 && !this.wifiUnlimited && this.desk > Math.max(8, this.wifiRate * 3);
  }
  get beltJam() {
    return this.beltTier > 0 && !this.beltUnlimited && this.outbox > Math.max(8, this.beltRate * 3);
  }
  get laptopCap() {
    return LAPTOPS[this.laptopTier].cap;
  }
  get laptopLoad() {
    return this.laptop.code + this.laptop.builds;
  }
  get nextLaptop() {
    return LAPTOPS[this.laptopTier + 1] ?? null;
  }
  get nextVenue() {
    return VENUES[this.venue + 1] ?? null;
  }
  /** How many of this producer the current HQ has room for. */
  cap(id: ProducerId): number {
    return id === 'rack' ? VENUES[this.venue].rackCap : VENUES[this.venue].botCap;
  }

  /** fine-tuning from the TRAIN mini-game, as a multiplier on bots and app value */
  get tuningMult() {
    return 1 + this.tuning;
  }

  get appValue() {
    return (
      this.mult.value *
      this.modelValue *
      (1 + TROPHY_VALUE_BONUS * this.achieved.size) *
      this.tuningMult
    );
  }
  get walkMult() {
    return Math.pow(LEG_MULT, this.implants.legs) * (this.caffeine > 0 ? COFFEE_WALK : 1);
  }
  get aura() {
    return 1 + AURA_PER_BRAIN * this.implants.brain;
  }
  get rackMult() {
    return 1 + this.counts.rack * PRODUCER_BY_ID.rack.rate * this.mult.rack;
  }
  /** The player's hand speed in code-units per second (before the per-stage factor). */
  get manualRate() {
    return (
      BASE_HANDS *
      this.mult.manual *
      Math.pow(FINGER_MULT, this.implants.fingers) *
      this.modelSpeed *
      Math.pow(LAPTOP_HANDS, this.laptopTier) *
      (this.caffeine > 0 ? COFFEE_HANDS : 1)
    );
  }
  get appsPerMin() {
    return this.shipAvg * 60;
  }
  get income() {
    return this.shipAvg * this.appValue;
  }
  get model() {
    return MODELS[this.tier];
  }
  get nextModel() {
    return MODELS[this.tier + 1] ?? null;
  }
  get trainingProgress() {
    return this.training === null || !this.nextModel ? 0 : this.training / this.nextModel.train;
  }

  /** Output of one bot of this kind, per second, with every global multiplier applied. */
  perBot(id: ProducerId): number {
    if (id === 'rack') return 0;
    return (
      PRODUCER_BY_ID[id].rate *
      this.mult[id] *
      this.mult.bots *
      this.modelSpeed *
      this.rackMult *
      VENUES[this.venue].botSpeed *
      this.tuningMult *
      (this.venue === 1 && !this.bulbFlickering ? BULB_BONUS : 1)
    );
  }

  /** What the bots of a stage produce per second right now (aura and incidents included). */
  botRate(stage: Stage): number {
    const id = STAGE_PRODUCER[stage];
    let r = this.counts[id] * this.perBot(id);
    if (this.station === stage) r *= this.aura;
    if (this.incident?.stage === stage) r *= INCIDENT_SLOWDOWN;
    return r;
  }

  /**
   * The TRAIN rig is not in the room on day one: it turns up once a better model is nearly within
   * reach, so a new player has three things to learn instead of four.
   */
  get labUnlocked() {
    return this.tier > 0 || this.training !== null || this.lifetime >= MODELS[1].cost * 0.25;
  }

  /**
   * Where the player's legs are needed next, or null when the best thing to do is stay put (or
   * nothing is waiting on them). The world hangs a marker over this station; nobody has to read
   * instructions to find the next step of the loop.
   */
  get nextStop(): Stage | null {
    if (!this.hauling) return null;
    const lap = this.laptop;
    const at = this.station;
    const full = this.laptopLoad >= this.laptopCap * 0.999;
    let go: Stage | null = null;
    if (lap.builds >= 1) {
      // more is still being tested and there is room for it: wait for the rest
      const moreComing = at === 'test' && this.inbox > 0.5 && !full;
      go = this.beltUnlimited || moreComing ? null : 'ship';
    } else if (lap.code >= 1) {
      go = at === 'code' && !full ? null : 'test';
    } else if (this.dock > 0.5 && this.counts.drone === 0) {
      go = 'ship';
    } else if (this.outbox >= 1 && (this.beltTier === 0 || this.beltJam)) {
      go = 'test';
    } else if (this.inbox > 0.5 && this.counts.tester === 0) {
      go = 'test';
    } else if (this.desk >= 1 && (this.wifiTier === 0 || this.wifiJam)) {
      go = 'code';
    } else if (this.counts.coder === 0) {
      go = 'code';
    }
    return go === at ? null : go;
  }

  /** The slowest stage that has any bots; null while you're still doing everything by hand. */
  get bottleneck(): Stage | null {
    if (this.counts.coder + this.counts.tester + this.counts.drone === 0) return null;
    let worst: Stage = 'code';
    for (const s of STAGES) if (this.rates[s] < this.rates[worst]) worst = s;
    return worst;
  }

  // ---------------------------------------------------------------- the tick

  /** Called when the player mashes a key at a station: banks a little burst of extra work. */
  tap(): boolean {
    if (!this.station) return false;
    this.tapBank = Math.min(TAP_BANK_MAX, this.tapBank + TAP_WORK);
    this.stats.taps++;
    return true;
  }

  tick(dt: number, catchingUp = false) {
    // a zero-length tick would divide by zero (and Infinity × 0 is NaN); nothing to do anyway
    if (!(dt > 0)) return;
    // nobody is there to fix an incident or greet an investor while the tab is away: hold them
    if (catchingUp) {
      this.nextIncident = Math.max(this.nextIncident, this.time + dt + 45);
      this.nextVc = Math.max(this.nextVc, this.time + dt + 30);
    }
    this.time += dt;
    this.caffeine = Math.max(0, this.caffeine - dt);
    this.bulbLife = Math.max(0, this.bulbLife - dt);
    this.coffeeWait = Math.max(0, this.coffeeWait - dt);
    // seconds of hands-on work this tick, including banked taps
    const work = this.station ? dt + this.tapBank : 0;
    this.tapBank = 0;

    let hands =
      this.station && STAGES.includes(this.station as Stage) ? (this.station as Stage) : null;
    this.tickBulb(dt, work);
    if (!catchingUp) {
      hands = this.tickIncident(dt, work, hands);
      this.tickVc(dt);
    }
    this.tickTraining(dt, work);

    const manual = (s: Stage) => (hands === s ? this.manualRate * MANUAL_FACTOR[s] : 0);
    const bot = {
      code: this.botRate('code'),
      test: this.botRate('test'),
      ship: this.botRate('ship'),
    };
    for (const s of STAGES) this.rates[s] = bot[s] + manual(s);

    this.moveWork(dt);

    // code: bots pile it on the desk; your own typing goes onto your laptop until it is full
    const botCode = bot.code * dt;
    const myCode = manual('code') * work;
    const onLaptop = this.wifiUnlimited ? 0 : Math.min(myCode, this.laptopCap - this.laptopLoad);
    this.laptop.code += onLaptop;
    this.desk += botCode + myCode - onLaptop;
    const coded = botCode + myCode;

    const tested = Math.min(this.inbox, bot.test * dt + manual('test') * work);
    this.inbox -= tested;
    this.outbox += tested;

    const shipped = Math.min(this.dock, bot.ship * dt + manual('ship') * work);
    this.dock -= shipped;
    this.apps += shipped;
    const earned = shipped * this.appValue;
    this.cash += earned;
    this.lifetime += earned;

    const k = 1 - Math.exp(-dt / 1.5);
    this.flow.code += (coded / dt - this.flow.code) * k;
    this.flow.test += (tested / dt - this.flow.test) * k;
    this.flow.ship += (shipped / dt - this.flow.ship) * k;
    this.shipAvg += (shipped / dt - this.shipAvg) * (1 - Math.exp(-dt / 5));

    const next = MILESTONES[this.milestones];
    if (next && this.appsPerMin >= next.perMin) {
      this.milestones++;
      this.events.push({ kind: 'toast', text: '📈 ' + next.text, tone: 'big' });
    }

    this.stats.maxBacklog = Math.max(this.stats.maxBacklog, this.code);
    if (this.time >= this.nextAchievementCheck) {
      this.nextAchievementCheck = this.time + 0.5;
      this.checkAchievements();
    }
  }

  /**
   * Moves work between piles: over the network if it has been bought, and on and off the
   * player's laptop whenever they are standing at a station.
   */
  private moveWork(dt: number) {
    const lap = this.laptop;
    // the network moves what it can; an unlimited link also syncs whatever is on the laptop
    const overWifi = this.wifiUnlimited ? this.desk : Math.min(this.desk, this.wifiRate * dt);
    this.desk -= overWifi;
    this.inbox += overWifi;
    if (this.wifiUnlimited) {
      this.inbox += lap.code;
      lap.code = 0;
    }
    const overBelt = this.beltUnlimited ? this.outbox : Math.min(this.outbox, this.beltRate * dt);
    this.outbox -= overBelt;
    this.dock += overBelt;
    if (this.beltUnlimited) {
      this.dock += lap.builds;
      lap.builds = 0;
    }
    const k = 1 - Math.exp(-dt / 1.5);
    this.linkFlow.wifi += (overWifi / dt - this.linkFlow.wifi) * k;
    this.linkFlow.belt += (overBelt / dt - this.linkFlow.belt) * k;

    let picked = 0;
    let dropped = 0;
    if (this.station === 'code' && !this.wifiUnlimited) {
      picked = Math.max(0, Math.min(this.desk, this.laptopCap - this.laptopLoad));
      this.desk -= picked;
      lap.code += picked;
    } else if (this.station === 'test') {
      dropped = lap.code;
      this.inbox += lap.code;
      lap.code = 0;
      if (!this.beltUnlimited) {
        picked = Math.max(0, Math.min(this.outbox, this.laptopCap - this.laptopLoad));
        this.outbox -= picked;
        lap.builds += picked;
      }
    } else if (this.station === 'ship') {
      dropped = lap.builds;
      this.dock += lap.builds;
      lap.builds = 0;
    }
    this.stats.carried += dropped;
    // bots can refill the pile as fast as you lift it, so pickups are batched into one note
    const c = this.carry;
    c.picked += picked;
    c.dropped += dropped;
    c.since += dt;
    if (c.since >= 0.5 || c.dropped >= 1) {
      if (c.dropped >= 1) this.events.push({ kind: 'carry', what: 'drop', amount: c.dropped });
      else if (c.picked >= 1) this.events.push({ kind: 'carry', what: 'pickup', amount: c.picked });
      c.picked = c.dropped = c.since = 0;
    }
  }

  /** Returns the stage the player's hands are still free for (fixing an incident uses them up). */
  private tickIncident(dt: number, work: number, hands: Stage | null): Stage | null {
    const inc = this.incident;
    if (inc) {
      inc.ttl -= dt;
      if (hands === inc.stage) {
        inc.fix += (work * Math.pow(EYE_FIX_MULT, this.implants.eyes)) / INCIDENT_FIX_SECONDS;
        hands = null;
      }
      if (inc.fix >= 1) {
        const reward = Math.max(5, this.income * 15);
        this.cash += reward;
        this.lifetime += reward;
        this.incident = null;
        this.stats.fixed++;
        this.events.push({ kind: 'fixed', stage: inc.stage, reward });
      } else if (inc.ttl <= 0) {
        this.incident = null;
        this.stats.ignored++;
        this.events.push({ kind: 'toast', text: '🤷 The incident fixed itself. Probably fine.' });
      }
    } else if (this.time >= this.nextIncident) {
      const candidates = STAGES.filter((s) => this.counts[STAGE_PRODUCER[s]] > 0);
      if (candidates.length) {
        const stage = candidates[Math.floor(this.rng() * candidates.length)];
        const lines = INCIDENTS[stage];
        const text = lines[Math.floor(this.rng() * lines.length)];
        this.incident = { stage, text, fix: 0, ttl: INCIDENT_TTL };
        this.events.push({ kind: 'incident', stage, text });
      }
      this.nextIncident = this.time + 70 + this.rng() * 50;
    }
    return hands;
  }

  /** Up the ladder swapping the tube; it buys a random few minutes of steady light. */
  private tickBulb(_dt: number, work: number) {
    if (this.station !== 'bulb' || !this.bulbFlickering) {
      this.bulbFix = 0;
      return;
    }
    this.bulbFix += work / BULB_FIX_SECONDS;
    if (this.bulbFix < 1) return;
    this.bulbFix = 0;
    this.bulbLife = BULB_LIFE[0] + this.rng() * (BULB_LIFE[1] - BULB_LIFE[0]);
    this.stats.bulbs++;
    this.events.push({ kind: 'bulb', minutes: Math.round(this.bulbLife / 60) });
  }

  private tickVc(dt: number) {
    if (this.vc) {
      this.vc.ttl -= dt;
      if (this.vc.ttl <= 0) this.vc = null;
    } else if (this.time >= this.nextVc && this.apps < 25) {
      // nobody invests in a founder who has not shipped anything; come back in a bit
      this.nextVc = this.time + 20;
    } else if (this.time >= this.nextVc) {
      this.vc = { x: -8 + this.rng() * 16, z: -1 + this.rng() * 6, ttl: VC_TTL };
      this.nextVc = this.time + 80 + this.rng() * 50;
      this.events.push({ kind: 'vc-spawn' });
    }
  }

  /** The world calls this when the player bumps into the wandering investor. */
  collectVc() {
    if (!this.vc) return;
    this.stats.investors++;
    const amount =
      Math.max(20, this.income * VC_INCOME_SECONDS) * (1 + EYE_VC_BONUS * this.implants.eyes);
    this.cash += amount;
    this.lifetime += amount;
    this.vc = null;
    const text = VC_LINES[Math.floor(this.rng() * VC_LINES.length)];
    this.events.push({ kind: 'vc', amount, text });
  }

  private tickTraining(dt: number, _work: number) {
    // a paid run takes the time it takes; nothing you do at the lab hurries it
    const running = this.training !== null && !!this.nextModel;
    // between runs, standing at TRAIN deals answers to judge: that is how a finished model improves
    if (this.station === 'lab' && !running) {
      if (!this.card) this.dealCard();
    } else {
      this.card = null;
    }
    if (!running) return;
    this.training! += dt;
    this.finishTrainingIfDone();
  }

  /** Mostly from the current model's deck, with the odd general question mixed in. */
  private dealCard() {
    const deck = JUDGE_SETS[Math.min(this.tier, JUDGE_SETS.length - 1)];
    const pool = this.rng() < 0.3 ? JUDGE_CARDS : deck;
    const c: JudgeCard = pool[Math.floor(this.rng() * pool.length)];
    const truth = this.rng() < 0.5;
    this.card = { prompt: c.prompt, answer: truth ? c.good : c.bad, truth };
  }

  private finishTrainingIfDone() {
    const next = this.nextModel;
    if (this.training === null || !next || this.training < next.train) return;
    this.training = null;
    this.card = null;
    this.tier++;
    // a new model starts untuned: everything you taught the old one stays with the old one
    this.tuning = 0;
    if (this.station === 'lab') this.stats.babysat++;
    this.recalc();
    this.events.push({ kind: 'tier', tier: this.tier });
  }

  /**
   * Thumbs up or down on the current answer. Right calls fine-tune the current model (more with
   * a brain implant, and a streak bonus); a wrong call undoes two right ones.
   */
  judge(good: boolean): boolean | null {
    if (!this.card) return null;
    const correct = good === this.card.truth;
    if (correct) {
      this.streak++;
      this.stats.judged++;
      this.stats.bestStreak = Math.max(this.stats.bestStreak, this.streak);
      const bonus = this.streak >= 5 ? 1.5 : 1;
      // every right call compounds on the ones before it: the bonus grows exponentially
      this.tuning = Math.min(
        TUNING_MAX,
        (1 + this.tuning) * (1 + TUNE_STEP * bonus * this.aura) - 1,
      );
    } else {
      this.streak = 0;
      this.stats.misjudged++;
      // a wrong call undoes two right ones, so guessing loses ground whatever your implants are
      const undo = Math.pow(1 + TUNE_STEP * this.aura, 2);
      this.tuning = Math.max(0, (1 + this.tuning) / undo - 1);
    }
    this.events.push({ kind: 'judge', correct, streak: this.streak });
    this.dealCard();
    this.finishTrainingIfDone();
    return correct;
  }

  // ---------------------------------------------------------------- silly side things

  /** Only the C-grade office has the haunted light. */
  get bulbFlickering() {
    return this.venue === 1 && this.bulbLife <= 0;
  }

  /** Caffeine still speeds you up after the tolerance trophy; it just stops rattling the camera. */
  get caffeineShakes() {
    return this.caffeine > 0 && !this.achieved.has('tolerance');
  }

  get coffeeReady() {
    return this.coffeeWait <= 0 && this.caffeine <= 0;
  }

  /** The world calls this when the player walks up to a freshly brewed cup. */
  drinkCoffee(): boolean {
    if (!this.coffeeReady) return false;
    this.caffeine = COFFEE_SECONDS;
    this.coffeeWait = COFFEE_SECONDS + COFFEE_RECHARGE;
    this.stats.coffees++;
    this.events.push({ kind: 'coffee' });
    return true;
  }

  /**
   * The ~ console. Returns what happened, or null for an unknown code. `fastforward` is
   * handled by the world, since it needs to run the clock.
   */
  cheat(code: string): string | null {
    const c = code.trim().toLowerCase();
    if (c === 'help') return 'codes: ' + CHEATS.map((x) => x.code).join(', ');
    if (!CHEATS.some((x) => x.code === c)) return null;
    this.cheated = true;
    switch (c) {
      case 'vibecheck':
        this.cash = Math.max(this.cash, 1) * 1000;
        return `cash is now ${money(this.cash)}. Nobody saw anything.`;
      case 'rentcontrol':
      case 'garageband': {
        const to = c === 'garageband' ? 0 : Math.max(0, this.venue - 1);
        if (to === this.venue) return 'you already live in the garage.';
        this.moveIn(to);
        return `downsizing to ${VENUES[to].name}. Bots beyond its capacity are grandfathered in.`;
      }
      case 'movingday':
        if (!this.nextVenue) return 'there is nowhere higher to go.';
        this.moveIn(this.venue + 1);
        return `moving to ${VENUES[this.venue].name}, rent-free.`;
      case 'monkeybusiness':
        for (const id of BOT_KINDS) {
          this.counts[id] += 25;
          this.hired[this.venue][id] += 25;
        }
        return '+25 monkeys, gremlins and drones. HR has questions.';
      case 'bigbrain':
        if (!this.nextModel) return 'it is already as smart as it gets.';
        this.training = null;
        this.tier++;
        this.tuning = 0;
        this.recalc();
        this.events.push({ kind: 'tier', tier: this.tier });
        return `${MODELS[this.tier].name} is online. It skipped the training.`;
      case 'cyborg':
        for (const t of IMPLANTS) this.implants[t.id] = t.levels.length;
        return 'every implant installed. There is not much human left.';
      case 'pizzatime':
        this.caffeine = 600;
        this.coffeeWait = 0;
        return 'ten minutes of caffeine. Your heartbeat is now a hum.';
      case 'lightsout':
        if (this.venue !== 1)
          return 'that only works in the C-grade office, where the bad light is.';
        this.bulbLife = 0;
        return 'the tube is flickering again. Enjoy.';
      case 'fastforward':
        return 'skipping ahead five minutes…';
    }
    return null;
  }

  kickBall() {
    this.stats.kicks++;
  }

  hopped() {
    this.stats.hops++;
  }

  /** The player tried the door. */
  triedToLeave() {
    this.stats.escapes++;
  }

  boopCat() {
    this.stats.boops++;
  }

  walked(meters: number) {
    this.stats.meters += meters;
  }

  private checkAchievements() {
    for (const a of ACHIEVEMENTS) {
      if (this.achieved.has(a.id) || !a.check(this)) continue;
      this.achieved.add(a.id);
      this.events.push({ kind: 'achievement', id: a.id });
    }
    if (!this.allTrophiesAt && this.achieved.size >= ACHIEVEMENTS.length) {
      this.allTrophiesAt = this.time;
      this.events.push({ kind: 'alltrophies' });
    }
  }

  // ---------------------------------------------------------------- shop

  producerUnlocked(id: ProducerId) {
    return this.counts[id] > 0 || this.lifetime >= PRODUCER_BY_ID[id].unlockAt;
  }

  /** Cost of the next `n` units (geometric series). */
  /** Bots cost more in a fancier office (they are also much faster there). Racks do not care. */
  private baseCost(id: ProducerId) {
    return PRODUCER_BY_ID[id].baseCost * (id === 'rack' ? 1 : VENUES[this.venue].botCost);
  }

  producerCost(id: ProducerId, n = 1): number {
    const p = PRODUCER_BY_ID[id];
    const first = this.baseCost(id) * Math.pow(p.growth, this.counts[id]);
    return Math.ceil((first * (Math.pow(p.growth, n) - 1)) / (p.growth - 1));
  }

  maxAffordable(id: ProducerId): number {
    const p = PRODUCER_BY_ID[id];
    const first = this.baseCost(id) * Math.pow(p.growth, this.counts[id]);
    const n = Math.floor(Math.log((this.cash * (p.growth - 1)) / first + 1) / Math.log(p.growth));
    // with the devtools hook cash can be Infinity; a thousand at a time is plenty
    return Math.max(
      0,
      Math.min(Number.isFinite(n) ? n : 1000, 1000, this.cap(id) - this.counts[id]),
    );
  }

  buyProducer(id: ProducerId, n = 1): boolean {
    const cost = this.producerCost(id, n);
    if (!Number.isFinite(n) || !Number.isFinite(cost)) return false;
    if (n < 1 || cost > this.cash || this.counts[id] + n > this.cap(id)) return false;
    this.cash -= cost;
    this.counts[id] += n;
    if (id !== 'rack') this.hired[this.venue][id] += n;
    this.events.push({ kind: 'buy' });
    return true;
  }

  upgradeVisible(u: UpgradeDef) {
    if (this.owned.has(u.id)) return false;
    if ((u.tier ?? 0) > this.tier) return false;
    return this.lifetime >= u.cost * 0.25;
  }

  buyUpgrade(id: string): boolean {
    const u = UPGRADES.find((x) => x.id === id);
    if (!u || this.owned.has(id) || u.cost > this.cash || (u.tier ?? 0) > this.tier) return false;
    this.cash -= u.cost;
    this.owned.add(id);
    this.recalc();
    if (u.win && !this.won) {
      this.won = true;
      this.wonAt = this.time;
      this.events.push({ kind: 'win' });
    } else {
      this.events.push({ kind: 'buy' });
    }
    return true;
  }

  /** Pays for the next model and kicks off its training run. */
  buyModel(): boolean {
    const next = this.nextModel;
    if (!next || this.training !== null || next.cost > this.cash) return false;
    this.cash -= next.cost;
    this.training = 0;
    this.events.push({ kind: 'buy' });
    return true;
  }

  buyWifi(): boolean {
    const next = this.nextWifi;
    if (!next || next.cost > this.cash) return false;
    this.cash -= next.cost;
    this.wifiTier++;
    this.events.push({ kind: 'buy' });
    return true;
  }

  buyBelt(): boolean {
    const next = this.nextBelt;
    if (!next || next.cost > this.cash) return false;
    this.cash -= next.cost;
    this.beltTier++;
    this.events.push({ kind: 'buy' });
    return true;
  }

  buyLaptop(): boolean {
    const next = this.nextLaptop;
    if (!next || next.cost > this.cash) return false;
    this.cash -= next.cost;
    this.laptopTier++;
    this.events.push({ kind: 'buy' });
    return true;
  }

  /** Moving day: a bigger HQ with room for more bots. */
  buyVenue(): boolean {
    const next = this.nextVenue;
    if (!next || next.cost > this.cash) return false;
    this.cash -= next.cost;
    this.moveIn(this.venue + 1);
    return true;
  }

  /**
   * Moving day. The bots and every pile of apps stay behind (the bots are unionised); the ones
   * you hire at the new place are far faster, so starting over is the whole point.
   */
  private moveIn(level: number) {
    this.venue = level;
    this.counts.coder = this.counts.tester = this.counts.drone = 0;
    // the piles stay behind too: nobody is carting half-tested apps across town
    this.desk = this.inbox = this.outbox = this.dock = 0;
    this.laptop.code = this.laptop.builds = 0;
    // whatever was on fire is somebody else's problem now, and the investor has the old address
    this.incident = null;
    this.vc = null;
    this.nextIncident = Math.max(this.nextIncident, this.time + 90);
    // the C-grade office's tube behaves itself just long enough for you to settle in
    if (level === 1) this.bulbLife = 75;
    this.events.push({ kind: 'venue', level });
  }

  nextImplant(track: Track) {
    return IMPLANTS.find((t) => t.id === track)!.levels[this.implants[track]] ?? null;
  }

  buyImplant(track: Track): boolean {
    const lvl = this.nextImplant(track);
    if (!lvl || lvl.cost > this.cash) return false;
    this.cash -= lvl.cost;
    this.implants[track]++;
    this.events.push({ kind: 'buy' });
    return true;
  }

  // ---------------------------------------------------------------- save / load

  serialize(): string {
    return JSON.stringify({
      cash: this.cash,
      lifetime: this.lifetime,
      piles: [this.desk, this.inbox, this.outbox, this.dock, this.laptop.code, this.laptop.builds],
      laptopTier: this.laptopTier,
      wifiTier: this.wifiTier,
      beltTier: this.beltTier,
      venue: this.venue,
      bulbLife: this.bulbLife,
      apps: this.apps,
      time: this.time,
      counts: this.counts,
      hired: this.hired,
      tier: this.tier,
      training: this.training,
      owned: [...this.owned],
      implants: this.implants,
      milestones: this.milestones,
      stats: this.stats,
      achieved: [...this.achieved],
      won: this.won,
      creditsSeen: this.creditsSeen,
      cheated: this.cheated,
      wonAt: this.wonAt,
      allTrophiesAt: this.allTrophiesAt,
      tuning: this.tuning,
      savedAt: Date.now(),
    });
  }

  /** Restores a save; returns the wall-clock ms it was saved at (0 if it was unusable). */
  load(json: string): number {
    try {
      const d = JSON.parse(json);
      if (typeof d.cash !== 'number') return 0;
      // a save from a buggy build could hold NaN; every number gets scrubbed on the way in
      const num = (v: unknown, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
      this.cash = num(d.cash);
      this.lifetime = num(d.lifetime);
      const piles: unknown[] = d.piles ?? [0, d.code, 0, d.builds];
      [this.desk, this.inbox, this.outbox, this.dock, this.laptop.code, this.laptop.builds] = [
        0, 1, 2, 3, 4, 5,
      ].map((i) => Number(piles[i]) || 0);
      const idx = (v: unknown, max: number) => Math.max(0, Math.min(Math.floor(num(v)), max));
      this.laptopTier = idx(d.laptopTier, LAPTOPS.length - 1);
      this.wifiTier = idx(d.wifiTier, WIFI.length - 1);
      this.beltTier = idx(d.beltTier, BELTS.length - 1);
      this.venue = idx(d.venue, VENUES.length - 1);
      this.bulbLife = Math.max(0, num(d.bulbLife));
      this.apps = num(d.apps);
      this.time = num(d.time);
      for (const k of Object.keys(this.counts) as ProducerId[])
        this.counts[k] = Math.max(0, Math.floor(num(d.counts?.[k])));
      // a save from before purchases were recorded: all we know is who is on the floor right now
      this.hired = VENUES.map((_, v) => {
        const from = Array.isArray(d.hired) ? d.hired[v] : v === this.venue ? this.counts : null;
        const bots = (k: BotKind) => Math.max(0, Math.floor(num(from?.[k])));
        return { coder: bots('coder'), tester: bots('tester'), drone: bots('drone') };
      });
      this.tier = idx(d.tier, MODELS.length - 1);
      this.training = d.training === null || d.training === undefined ? null : num(d.training);
      this.owned = new Set(
        Array.isArray(d.owned) ? d.owned.filter((x: unknown) => typeof x === 'string') : [],
      );
      // older saves had one-shot Wi-Fi / conveyor upgrades: honour them as the top tier
      if (this.owned.delete('wifi')) this.wifiTier = WIFI.length - 1;
      if (this.owned.delete('conveyor')) this.beltTier = BELTS.length - 1;
      for (const k of Object.keys(this.implants) as (keyof typeof this.implants)[])
        this.implants[k] = Math.max(0, Math.floor(num(d.implants?.[k])));
      this.milestones = Math.max(0, Math.floor(num(d.milestones)));
      for (const k of Object.keys(this.stats) as (keyof typeof this.stats)[])
        this.stats[k] = Math.max(0, num(d.stats?.[k]));
      this.achieved = new Set(d.achieved ?? []);
      this.won = !!d.won;
      this.cheated = !!d.cheated;
      this.wonAt = num(d.wonAt);
      this.allTrophiesAt = num(d.allTrophiesAt);
      this.creditsSeen = !!d.creditsSeen;
      this.tuning = Math.max(0, Number(d.tuning) || 0);
      this.nextIncident = this.time + 60;
      this.nextVc = this.time + 30;
      this.recalc();
      return d.savedAt ?? 0;
    } catch {
      return 0;
    }
  }
}
