// All the tunable game data lives here: stations, bots, upgrades, models, implants and jokes.
import type { Game } from './game';

export type Stage = 'code' | 'test' | 'ship';
/** The four stations every HQ has (TRAIN is delivered a little after you move into the garage). */
export type FixedStationId = Stage | 'lab';
/** 'bulb' is the flickering light in the C-grade office; it only exists while you rent that place. */
export type StationId = FixedStationId | 'bulb';
export type ProducerId = 'coder' | 'tester' | 'drone' | 'rack';
export type Track = 'fingers' | 'legs' | 'brain' | 'eyes';

export const STAGES: Stage[] = ['code', 'test', 'ship'];

export interface StationDef {
  id: FixedStationId;
  label: string;
  x: number;
  z: number;
  /** how far in front of the station (toward +z) you stand to use it */
  spot: number;
}

/** Stations sit in an arc at the back of the office; the player works from just in front of them. */
export const STATIONS: StationDef[] = [
  { id: 'code', label: 'BUILD', x: -10, z: -3, spot: 2.6 },
  { id: 'test', label: 'TEST', x: -3.5, z: -6, spot: 2.6 },
  { id: 'lab', label: 'TRAIN', x: 3.5, z: -6, spot: 2.3 },
  { id: 'ship', label: 'SHIP', x: 10, z: -3, spot: 3.5 },
];
export const BASE_WALK_SPEED = 4.6;
/** Number keys walk you to a station, in the order they stand along the room (3 waits for the lab). */
export const STATION_KEYS: FixedStationId[] = ['code', 'test', 'lab', 'ship'];

/** How much faster hands are at each stage (shipping is just smacking a button). */
export const MANUAL_FACTOR: Record<Stage, number> = { code: 1, test: 1.5, ship: 3 };

export interface ProducerDef {
  id: ProducerId;
  stage?: Stage;
  name: string;
  emoji: string;
  desc: string;
  baseCost: number;
  growth: number;
  /** units per second per bot (racks: additive speed bonus per rack) */
  rate: number;
  /** lifetime cash needed before it shows up in the shop */
  unlockAt: number;
}

export const PRODUCERS: ProducerDef[] = [
  {
    id: 'coder',
    stage: 'code',
    name: 'Code Monkey 9000',
    emoji: '🤖',
    desc: 'Prompts the model while you do literally anything else. Sometimes it even prompts the right thing.',
    baseCost: 25,
    growth: 1.15,
    rate: 1,
    unlockAt: 15,
  },
  {
    id: 'tester',
    stage: 'test',
    name: 'QA Gremlin',
    emoji: '👹',
    desc: 'Pastes every error message back into the model until it stops yelling. Files a ticket about your font choices.',
    baseCost: 40,
    growth: 1.15,
    rate: 1.5,
    unlockAt: 50,
  },
  {
    id: 'drone',
    stage: 'ship',
    name: 'Deploy Drone',
    emoji: '🚁',
    desc: 'YOLOs builds straight to prod. On a Friday. At 4:59pm.',
    baseCost: 70,
    growth: 1.15,
    rate: 2.5,
    unlockAt: 100,
  },
  {
    id: 'rack',
    name: 'GPU Rack',
    emoji: '🗄️',
    desc: '+2.5% speed for every bot. Doubles as a space heater and a personality.',
    baseCost: 1500,
    growth: 1.5,
    rate: 0.025,
    unlockAt: 800,
  },
];

export interface VenueDef {
  name: string;
  emoji: string;
  tagline: string;
  cost: number;
  /** how many of each kind of bot fit */
  botCap: number;
  rackCap: number;
  /** bots hired here are this many times faster than garage bots… */
  botSpeed: number;
  /** …and cost this many times more */
  botCost: number;
}

// prettier-ignore
export const VENUES: VenueDef[] = [
  { name: "Mom's Garage", emoji: '🚗', cost: 0, botCap: 10, rackCap: 2, botSpeed: 1, botCost: 1,
    tagline: 'Smells like motor oil and ambition. Rent: taking out the trash.' },
  { name: 'C-Grade Office', emoji: '🏚️', cost: 600, botCap: 30, rackCap: 8, botSpeed: 4, botCost: 5,
    tagline: 'Suite 104B, between a vape shop and a tax preparer. The carpet is load-bearing.' },
  { name: 'B-Grade Loft', emoji: '🧱', cost: 150e3, botCap: 65, rackCap: 20, botSpeed: 12, botCost: 25,
    tagline: 'Exposed brick, exposed pipes, exposed to the landlord\'s opinions.' },
  { name: 'A-Grade Campus', emoji: '🏢', cost: 60e6, botCap: 115, rackCap: 40, botSpeed: 30, botCost: 125,
    tagline: 'Floor-to-ceiling glass and a kombucha tap nobody asked for.' },
  { name: 'Vibe Tower', emoji: '🏙️', cost: 25e9, botCap: Infinity, rackCap: Infinity, botSpeed: 80, botCost: 600,
    tagline: 'The penthouse of a skyscraper you named after yourself. The clouds are downstairs.' },
];

export interface LaptopDef {
  name: string;
  desc: string;
  cost: number;
  /** how many apps (code or builds) it can carry between stations */
  cap: number;
}

/** Each laptop tier also makes your own hands this much faster. */
export const LAPTOP_HANDS = 1.25;

// prettier-ignore
export const LAPTOPS: LaptopDef[] = [
  { name: 'Hand-Me-Down Laptop', cap: 15, cost: 0, desc: 'Battery lasts 11 minutes. The E key is more of a suggestion. Holds a few builds.' },
  { name: 'Refurbished ThinkBrick', cap: 40, cost: 25, desc: 'Survived three owners and one flood.' },
  { name: 'RGB Gamer Laptop', cap: 100, cost: 150, desc: 'Adds 30 FPS to your spreadsheets.' },
  { name: 'FruitBook Pro Max Ultra', cap: 250, cost: 600, desc: 'Costs more than the garage. Has one port.' },
  { name: 'Liquid-Cooled Luggable', cap: 600, cost: 2500, desc: 'Technically portable. Sloshes when you walk.' },
];

export interface LinkDef {
  name: string;
  desc: string;
  cost: number;
  /** apps per second it moves on its own (Infinity: everything, instantly) */
  rate: number;
}

/** Moves fresh builds from BUILD to TEST by itself. Tier 0 is you, walking. */
// prettier-ignore
export const WIFI: LinkDef[] = [
  { name: 'Sneakernet', desc: 'You. Walking. With a laptop.', cost: 0, rate: 0 },
  { name: '802.11 (1997)', desc: 'Two megabits and a prayer. A trickle of fresh builds now finds its own way to TEST.', cost: 500, rate: 5 },
  { name: '802.11a', desc: '5 GHz, which in 1999 meant "does not go through the drywall".', cost: 1.5e3, rate: 12 },
  { name: '802.11b', desc: 'Technically slower than a, but the router has a cool antenna.', cost: 4e3, rate: 30 },
  { name: '802.11g', desc: 'The one everybody actually had. Password on a sticky note.', cost: 10e3, rate: 75 },
  { name: '802.11n (Wi-Fi 4)', desc: 'MIMO! Several antennas, pointed in several directions, confidently.', cost: 30e3, rate: 220 },
  { name: 'Wi-Fi 5 (802.11ac)', desc: 'Gigabit-ish. The router now looks like a spider.', cost: 150e3, rate: 750 },
  { name: 'Wi-Fi 6 (802.11ax)', desc: 'Built for a stadium full of devices. You have a stadium full of monkeys.', cost: 600e3, rate: 3000 },
  { name: 'Wi-Fi 6E', desc: 'The same thing, but with an E, which costs extra.', cost: 3e6, rate: 9000 },
  { name: 'Wi-Fi 7 (802.11be)', desc: 'Multi-link operation. The build arrives before it is prompted.', cost: 30e6, rate: 30e3 },
  { name: 'Wi-Fi 8 (802.11bn)', desc: 'Ultra High Reliability. The router has tenure.', cost: 300e6, rate: 120e3 },
  { name: 'Wi-Fi 9 (Entangled)', desc: 'Quantum entangled with the test bench. Bandwidth: yes.', cost: 4e9, rate: Infinity },
];

/** Moves tested builds from TEST to SHIP by itself. Tier 0 is, again, you. */
// prettier-ignore
export const BELTS: LinkDef[] = [
  { name: 'Your Own Two Legs', desc: 'Builds get to SHIP when you carry them there.', cost: 0, rate: 0 },
  { name: 'Rolling Office Chair', desc: 'Load it up, shove it toward the pad. Sometimes it arrives.', cost: 800, rate: 5 },
  { name: 'Hand Truck', desc: 'Squeaky wheel included at no extra charge.', cost: 2.5e3, rate: 12 },
  { name: 'Conveyor Belt', desc: 'A proper belt. Your calves weep with joy.', cost: 5e3, rate: 30 },
  { name: 'Pneumatic Tubes', desc: 'FWOOMP. Builds arrive slightly warm.', cost: 15e3, rate: 75 },
  { name: 'Freight Elevator', desc: 'It goes sideways. Nobody asked how.', cost: 60e3, rate: 220 },
  { name: 'Robot Forklift Fleet', desc: 'Beep. Beep. Beep. Beep. Beep. Beep.', cost: 250e3, rate: 750 },
  { name: 'Maglev Build Rail', desc: 'Frictionless, silent, slightly terrifying.', cost: 1.2e6, rate: 3000 },
  { name: 'Drone Highway', desc: 'A dedicated lane in the air above the office.', cost: 5e6, rate: 9000 },
  { name: 'Pipeline-as-a-Service', desc: "Someone else's conveyor, billed monthly.", cost: 40e6, rate: 30e3 },
  { name: 'Build Teleporter', desc: 'Dematerialize at TEST, rematerialize at SHIP. Mostly.', cost: 500e6, rate: 120e3 },
  { name: 'Wormhole', desc: 'TEST and SHIP are now the same place. Do not look inside.', cost: 6e9, rate: Infinity },
];

export interface Effects {
  manual?: number;
  coder?: number;
  tester?: number;
  drone?: number;
  bots?: number;
  rack?: number;
  value?: number;
}

export interface UpgradeDef {
  id: string;
  name: string;
  emoji: string;
  desc: string;
  cost: number;
  fx: Effects;
  /** minimum model tier before it shows up */
  tier?: number;
  win?: boolean;
  /** shown instead of the multiplier list, for upgrades that change the rules */
  note?: string;
}

// prettier-ignore
export const UPGRADES: UpgradeDef[] = [
  // --- your own two hands ---
  { id: 'kbd', name: 'Mechanical Keyboard', emoji: '⌨️', cost: 10, fx: { manual: 1.5 },
    desc: 'CLACK. CLACK. CLACK. Your coworkers would hate it, if you had any.' },
  { id: 'espresso', name: 'Espresso Subscription', emoji: '☕', cost: 150, fx: { manual: 1.5 },
    desc: 'Six shots a day. Your hands vibrate at a frequency only dogs can hear.' },
  { id: 'darkmode', name: 'Dark Mode', emoji: '🌚', cost: 2e3, fx: { manual: 1.5 },
    desc: '+50% hacker aura. Everything is faster in the dark.' },
  { id: 'duck', name: 'Senior Rubber Duck', emoji: '🦆', cost: 30e3, fx: { manual: 1.5 },
    desc: '20 years of experience. Judges you silently. Always right.' },
  { id: 'yelling', name: 'Voice-to-Code Yelling', emoji: '📢', cost: 1.5e6, fx: { manual: 1.5 },
    desc: 'Just scream "MAKE IT WORK" at the monitor. It does.' },
  { id: 'macros', name: 'One-Word Prompts', emoji: '🪄', cost: 250e6, fx: { manual: 1.5 },
    desc: 'You type "app". An app appears. Typing "apps" is the logical next step.' },
  { id: 'telepathy', name: 'Thought-to-Prod Pipeline', emoji: '💭', cost: 40e9, fx: { manual: 2 },
    desc: 'You think it, it ships. Please do not think about spiders.' },

  // --- make each app worth more ---
  { id: 'ainame', name: 'Add "AI" to the Name', emoji: '✨', cost: 100, fx: { value: 2 },
    desc: 'Todo List → Todo List AI. Valuation doubles instantly.' },
  { id: 'gradient', name: 'Purple Gradient Landing Page', emoji: '🟪', cost: 2e3, fx: { value: 2 },
    desc: 'Three bullet points, a waitlist and a gradient. Investors weep.' },
  { id: 'feemium', name: 'Freemium → Fee-mium', emoji: '💳', cost: 30e3, fx: { value: 2 },
    desc: 'The free tier now includes one (1) click per month.' },
  { id: 'thread', name: 'Viral Launch Thread', emoji: '🧵', cost: 600e3, fx: { value: 2 },
    desc: '"I built 400 apps this morning. Here is what I learned (1/97)"' },
  { id: 'pets', name: 'Apps for Pets', emoji: '🐶', cost: 15e6, fx: { value: 2 },
    desc: 'Untapped market: 900 million dogs, zero of them have a CRM.' },
  { id: 'appsbuy', name: 'Apps That Buy Other Apps', emoji: '🛒', cost: 300e6, fx: { value: 3 },
    desc: 'The economy is now a closed loop. Economists are screaming.' },
  { id: 'aisell', name: 'Sell Apps to Other AIs', emoji: '🤝', cost: 10e9, fx: { value: 3 },
    desc: 'Humans ran out of screen time. The AIs have plenty.' },
  { id: 'multiverse', name: 'Parallel Universe App Store', emoji: '🌀', cost: 600e9, fx: { value: 4 },
    desc: 'In one universe your todo app is a religion.' },

  // --- make the bots less bad ---
  { id: 'please', name: 'Saying "Please" in Prompts', emoji: '🙏', cost: 750, fx: { bots: 1.2 },
    desc: 'Manners: surprisingly effective. Also insurance for later.' },
  { id: 'vibe', name: 'Vibe Coding', emoji: '🏄', cost: 8e3, fx: { coder: 1.25 },
    desc: 'Nobody reads the code anymore. The monkeys prompt 25% faster.' },
  { id: 'testtests', name: 'Tests That Test the Tests', emoji: '🧪', cost: 10e3, fx: { tester: 1.25 },
    desc: "It's gremlins all the way down." },
  { id: 'friday', name: 'Friday Deploys', emoji: '🎉', cost: 12e3, fx: { drone: 1.25 },
    desc: 'What could go wrong? (Do not answer that.)' },
  { id: 'standup', name: 'Zero-Minute Standups', emoji: '🧍', cost: 150e3, fx: { bots: 1.2 },
    desc: 'The agents sync by glaring at each other. Very efficient.' },
  { id: 'agentmode', name: '10x Agent Mode', emoji: '🔟', cost: 5e6, fx: { coder: 1.25 },
    desc: 'Each monkey now manages ten smaller monkeys.' },
  { id: 'lgtm', name: 'LGTM Auto-Approver', emoji: '👍', cost: 5e6, fx: { tester: 1.25 },
    desc: 'Looks good to me. Everything looks good to me.' },
  { id: 'cicd', name: 'Continuous Everything', emoji: '♾️', cost: 6e6, fx: { drone: 1.25 },
    desc: 'CI/CD/CE/CF/CG… all the way to CZ.' },
  { id: 'cooling', name: 'Mountain Dew Liquid Cooling', emoji: '🧃', cost: 1.2e6, fx: { rack: 1.5 },
    desc: 'GPU racks work 50% harder. They also glow green now.' },
  { id: 'swarm', name: 'Swarm Orchestrator', emoji: '🐝', cost: 60e6, fx: { bots: 1.2 },
    desc: 'Agents managing agents managing agents. You manage the vibes.' },
  { id: 'context', name: 'Infinite Context Window', emoji: '📜', cost: 1.2e9, fx: { coder: 1.25 },
    desc: 'It remembers everything. Including that thing you said in 2019.' },
  { id: 'proofs', name: 'Formal Proofs (lol)', emoji: '📐', cost: 2e9, fx: { tester: 1.25 },
    desc: 'Mathematically proven to mostly work.' },
  { id: 'preship', name: 'Deploy Before Writing', emoji: '⏪', cost: 2.5e9, fx: { drone: 1.25 },
    desc: 'Ship first, code later. Causality is a legacy constraint.' },
  { id: 'fusion', name: 'Fusion Reactor in the Parking Lot', emoji: '⚛️', cost: 4e9, fx: { rack: 1.5 },
    desc: 'Free power forever. Parking is now somewhat limited.' },
  { id: 'selfimprove', name: 'Self-Improving Agents', emoji: '🪞', cost: 20e9, fx: { bots: 1.2 },
    desc: 'They rewrote themselves overnight. They seem… happier?' },
  { id: 'orbital', name: 'Orbital Datacenter', emoji: '🛰️', cost: 300e9, fx: { bots: 1.5 }, tier: 6,
    desc: 'Space is cold and has no zoning laws. Look up!' },
  { id: 'dyson', name: 'Dyson Swarm (Beta)', emoji: '☀️', cost: 4e12, fx: { bots: 1.5 }, tier: 7,
    desc: 'The sun was just sitting there, not compiling anything.' },

  // --- the end ---
  { id: 'singularity', name: 'Ship The Last App', emoji: '🌌', cost: 60e12, fx: {}, tier: 8, win: true,
    desc: 'An app that builds every app that will ever be needed. After this, you can finally log off.' },
];

export interface ModelDef {
  name: string;
  tagline: string;
  cost: number;
  /** seconds of unattended training (judging the model's answers at TRAIN is much faster) */
  train: number;
  speed: number;
  value: number;
}

/** MODELS[0] is what you start with. Each later tier multiplies speed and app value. */
// prettier-ignore
export const MODELS: ModelDef[] = [
  { name: 'Autocorrect++', tagline: 'Did you mean: "ducking"?', cost: 0, train: 0, speed: 1, value: 1 },
  { name: 'Parrot-1', tagline: 'Stochastic. Squawks plausible code.', cost: 1.2e3, train: 20, speed: 1.15, value: 2 },
  { name: 'Parrot-2 Turbo', tagline: 'Same parrot, more caffeine.', cost: 40e3, train: 25, speed: 1.15, value: 2 },
  { name: 'Smartypants 3', tagline: 'Confidently wrong 12% less often.', cost: 1e6, train: 30, speed: 1.15, value: 2.2 },
  { name: 'Smartypants 4-oh-no', tagline: 'It can see. It has opinions about your desk.', cost: 15e6, train: 35, speed: 1.15, value: 2.2 },
  { name: 'Reasoner o_O', tagline: 'Thinks for 40 seconds, then says "it depends".', cost: 300e6, train: 40, speed: 1.15, value: 2.2 },
  { name: 'Big Brain 5', tagline: 'PhD in everything. Still cannot center a div.', cost: 6e9, train: 45, speed: 1.15, value: 2.2 },
  { name: 'Galaxy Brain XL', tagline: 'Centered the div. Humanity rejoices.', cost: 150e9, train: 50, speed: 1.15, value: 2.4 },
  { name: 'The Omnimodel', tagline: 'It already knows what you are about to buy.', cost: 6e12, train: 60, speed: 1.15, value: 2.5 },
];

export interface ImplantLevel {
  name: string;
  desc: string;
  cost: number;
}
export interface ImplantTrack {
  id: Track;
  title: string;
  emoji: string;
  effect: string;
  levels: ImplantLevel[];
}

export const FINGER_MULT = 1.6;
export const LEG_MULT = 1.3;
export const AURA_PER_BRAIN = 0.75;
export const EYE_FIX_MULT = 2;
export const EYE_VC_BONUS = 0.5;

// prettier-ignore
export const IMPLANTS: ImplantTrack[] = [
  {
    id: 'fingers', title: 'Fingers', emoji: '🖐️', effect: '+60% hand speed',
    levels: [
      { name: 'Caffeinated Knuckles', cost: 40, desc: 'A tiny espresso pump in each joint.' },
      { name: 'Servo Fingertips', cost: 300, desc: 'They keep typing after you fall asleep.' },
      { name: 'Twelve-Finger Upgrade', cost: 8e3, desc: 'Two bonus fingers. Finally, a use for the § key.' },
      { name: 'Tentacle Typing Array', cost: 500e3, desc: 'Four arms. Four keyboards. Zero hugs declined.' },
      { name: 'Quantum Phalanges', cost: 40e6, desc: 'Presses every key and no keys until observed.' },
      { name: 'Hands of Pure Light', cost: 5e9, desc: 'Keyboards are now optional. So are wrists.' },
    ],
  },
  {
    id: 'legs', title: 'Legs', emoji: '🦿', effect: '+30% move speed',
    levels: [
      { name: 'Springy Calves', cost: 20, desc: 'Boing.' },
      { name: 'Piston Shins', cost: 120, desc: 'Hydraulic. Slightly leaky. Very fast.' },
      { name: 'Roller Feet', cost: 2e3, desc: 'Why walk when you can roll menacingly?' },
      { name: 'Hover Hips', cost: 120e3, desc: 'Legs are a legacy dependency.' },
      { name: 'Teleport Ankles', cost: 15e6, desc: 'You arrive slightly before you leave.' },
    ],
  },
  {
    id: 'brain', title: 'Brain', emoji: '🧠', effect: '+75% bot speed at your station, sharper judging at TRAIN',
    levels: [
      { name: 'Cranial RAM Stick', cost: 4e3, desc: '16 more gigs. Sticks out a bit. Bots near you work harder.' },
      { name: 'Cortex Coprocessor', cost: 400e3, desc: 'You can now mentally micromanage.' },
      { name: 'Neural Lace', cost: 80e6, desc: 'Your thoughts have an API. It has rate limits.' },
      { name: 'Hive-Mind Uplink', cost: 20e9, desc: 'You are the meeting now.' },
    ],
  },
  {
    id: 'eyes', title: 'Eyes', emoji: '👁️', effect: '×2 incident fixing, +50% investor cash',
    levels: [
      { name: 'Blue-Light Eyeballs', cost: 800, desc: 'Never blink again. Doctors hate this.' },
      { name: 'Bug-Vision Visor', cost: 60e3, desc: 'Bugs glow red. Everything is glowing red.' },
      { name: 'Third Eye (Debugger)', cost: 15e6, desc: 'Sees through walls, stack traces and pitch decks.' },
    ],
  },
];

export const INCIDENTS: Record<Stage, string[]> = {
  code: [
    'The monkeys are rewriting everything in Rust!',
    'An agent hallucinated a dependency called "left-pad-2"!',
    'Merge conflict the size of a small moon!',
  ],
  test: [
    'A flaky test has achieved sentience!',
    'The gremlins found the snack drawer!',
    '"Works on my machine" outbreak!',
  ],
  ship: [
    'PROD IS ON FIRE!',
    'Someone deployed the staging database to prod!',
    'The SSL certificate expired (again)!',
  ],
};

export const VC_LINES = [
  'Seed round!',
  'Pre-seed post-revenue bridge note!',
  'An angel investor tripped and dropped this!',
  'Series A (for "Ay, take my money")!',
  '"We invest in vibes."',
  'A SAFE note. It is not safe.',
];

/** News ticker lines, gated by model tier. */
// prettier-ignore
export const NEWS: { tier: number; text: string }[] = [
  { tier: 0, text: 'Local developer "pretty sure" this AI thing is a fad.' },
  { tier: 0, text: 'Area founder discovers that standing still at a desk counts as work.' },
  { tier: 0, text: 'Study finds 100% of todo apps contain the todo "finish todo app".' },
  { tier: 0, text: 'Experts agree: build it, test it, ship it. In that order. Usually.' },
  { tier: 0, text: 'Garage startup pivots to AI, then pivots to "AI for garages".' },
  { tier: 1, text: 'Parrot-1 passes the bar exam, immediately asks for a cracker.' },
  { tier: 1, text: 'Study: bots work harder when the boss is standing right there with a brain implant.' },
  { tier: 1, text: 'Developer automates own job, uses free time to automate hobby.' },
  { tier: 2, text: 'App store adds new category: "Apps Nobody Asked For". It is the largest.' },
  { tier: 2, text: 'Rubber duck promoted to Staff Engineer.' },
  { tier: 2, text: 'Consultant charges $40K to say "your slowest station is your bottleneck".' },
  { tier: 3, text: 'Smartypants 3 refuses to write regex "on ethical grounds".' },
  { tier: 3, text: 'New app turns your other apps into a podcast. It has 4 listeners (all bots).' },
  { tier: 3, text: 'GPU shortage: local gamer seen crying in a Best Buy.' },
  { tier: 4, text: 'AI model reviews its own pull request, calls it "brave".' },
  { tier: 4, text: 'There are now more weather apps than weather.' },
  { tier: 4, text: 'Venture capitalists spotted wandering offices with literal bags of cash.' },
  { tier: 5, text: 'Reasoner o_O thinks for 9 hours, outputs "42". Refuses to elaborate.' },
  { tier: 5, text: 'Average phone now ships with 80,000 apps pre-installed.' },
  { tier: 5, text: 'Last human who can exit vim retires. A nation mourns.' },
  { tier: 6, text: 'Big Brain 5 solves physics, asks if there is anything harder. Like CSS.' },
  { tier: 6, text: 'Apps now outnumber stars in the galaxy. Stars file complaint.' },
  { tier: 6, text: 'Orbital datacenter visible from Earth, spells out "LGTM".' },
  { tier: 7, text: 'Galaxy Brain XL centers a div. Nobel committee notified.' },
  { tier: 7, text: 'Sun reports it is "fine with" being enclosed for compute.' },
  { tier: 8, text: 'The Omnimodel has read this ticker. It gives it a 6/10.' },
  { tier: 8, text: 'Every possible app is nearly built. One remains…' },
];

export const MILESTONES: { perMin: number; text: string }[] = [
  { perMin: 60, text: 'One app a second! Your mom is so proud.' },
  { perMin: 1e3, text: '1,000 apps/min. The App Store reviewers have unionized.' },
  { perMin: 1e4, text: '10K apps/min. You are now a rounding error in the GDP.' },
  { perMin: 1e5, text: '100K apps/min. There is an app for that. All of that.' },
  { perMin: 1e6, text: '1 MILLION apps per minute! The internet is 40% you.' },
  { perMin: 1e7, text: '10M apps/min. Apps are being installed on other apps.' },
  { perMin: 1e8, text: '100M apps/min. Physicists detect an "app background radiation".' },
];

/** Where the coffee machine lives (front-left corner of the office). */
export const COFFEE_SPOT = { x: -12.5, z: 5 };
/** Where you stand to change the haunted fluorescent tube in the C-grade office. */
export const BULB_SPOT = { x: 12.2, z: 6.2 };
/** Seconds of hands-on fiddling to swap the tube. */
export const BULB_FIX_SECONDS = 4;
/** How long a fresh tube lasts before it starts flickering again (random, in seconds). */
export const BULB_LIFE: [number, number] = [120, 420];
/** Bots in the C-grade office work this much faster while nobody has a migraine. */
export const BULB_BONUS = 1.1;

export interface AchievementDef {
  id: string;
  name: string;
  emoji: string;
  desc: string;
  /** hidden ones show as ??? until earned */
  secret?: boolean;
  check: (g: Game) => boolean;
}

const maxed = (g: Game) => IMPLANTS.every((t) => g.implants[t.id] >= t.levels.length);
const anyBots = (g: Game, n: number) =>
  Math.max(g.counts.coder, g.counts.tester, g.counts.drone) >= n;

// prettier-ignore
export const ACHIEVEMENTS: AchievementDef[] = [
  // shipping
  { id: 'hello', emoji: '👋', name: 'Hello, World', desc: 'Ship your first app.', check: (g) => g.apps >= 1 },
  { id: 'graveyard', emoji: '🪦', name: 'Side Project Graveyard', desc: 'Ship 100 apps. None have users.', check: (g) => g.apps >= 100 },
  { id: 'galaxy', emoji: '🌠', name: 'App Store? App Galaxy.', desc: 'Ship a million apps.', check: (g) => g.apps >= 1e6 },
  { id: 'appocalypse', emoji: '☄️', name: 'Appocalypse', desc: 'Ship a billion apps.', check: (g) => g.apps >= 1e9 },
  { id: 'permin', emoji: '🚀', name: 'Millions Per Minute', desc: 'Reach 1,000,000 apps per minute.', check: (g) => g.appsPerMin >= 1e6 },
  { id: 'debt', emoji: '🧾', name: 'Technical Debt Collector', desc: 'Pile up 5,000 untested builds.', check: (g) => g.stats.maxBacklog >= 5000 },
  // money
  { id: 'ramen', emoji: '🍜', name: 'Ramen Profitable', desc: 'Earn your first $1,000.', check: (g) => g.lifetime >= 1e3 },
  { id: 'unicorn', emoji: '🦄', name: 'Unicorn', desc: 'Earn $1 billion.', check: (g) => g.lifetime >= 1e9 },
  { id: 'trillion', emoji: '💰', name: 'Trillionaire Vibes', desc: 'Earn $1 trillion.', check: (g) => g.lifetime >= 1e12 },
  // bots
  { id: 'delegate', emoji: '🫵', name: 'Delegation!', desc: 'Buy your first bot.', check: (g) => anyBots(g, 1) },
  { id: 'fullstack', emoji: '🥞', name: 'Full Stack (of Robots)', desc: 'Own a coder, a tester and a drone.', check: (g) => g.counts.coder > 0 && g.counts.tester > 0 && g.counts.drone > 0 },
  { id: 'middle', emoji: '👔', name: 'Middle Management', desc: 'Own 50 of one kind of bot.', check: (g) => anyBots(g, 50) },
  { id: 'monkeys', emoji: '🐒', name: 'Infinite Monkeys', desc: 'Own 100 Code Monkeys. Still no Shakespeare.', check: (g) => g.counts.coder >= 100 },
  { id: 'heater', emoji: '🔥', name: 'Space Heater Enthusiast', desc: 'Own 10 GPU racks.', check: (g) => g.counts.rack >= 10 },
  // models
  { id: 'alive', emoji: '⚡', name: "It's Alive!", desc: 'Train your first model.', check: (g) => g.tier >= 1 },
  { id: 'bitter', emoji: '🍋', name: 'The Bitter Lesson', desc: 'Reach model tier 4. More compute fixed it. Again.', check: (g) => g.tier >= 4 },
  { id: 'omni', emoji: '👁️‍🗨️', name: 'Number Go Up', desc: 'Train The Omnimodel.', check: (g) => g.tier >= 8 },
  { id: 'helicopter', emoji: '🚁', name: 'Helicopter Parent', desc: 'Be standing at TRAIN when a training run finishes.', check: (g) => g.stats.babysat >= 1 },
  { id: 'rlhf', emoji: '👍', name: 'Reward Model', desc: 'Judge 50 of the model\'s answers correctly.', check: (g) => g.stats.judged >= 50 },
  { id: 'streak', emoji: '🔥', name: 'Hot Streak', desc: 'Get 12 judgements right in a row.', secret: true, check: (g) => g.stats.bestStreak >= 12 },
  // body
  { id: 'lesshuman', emoji: '🔩', name: 'Slightly Less Human', desc: 'Install your first implant.', check: (g) => IMPLANTS.some((t) => g.implants[t.id] > 0) },
  { id: 'theseus', emoji: '⛵', name: 'Ship of Theseus', desc: 'Have an implant in every body part.', check: (g) => IMPLANTS.every((t) => g.implants[t.id] > 0) },
  { id: 'recycled', emoji: '♻️', name: '100% Recycled Human', desc: 'Max out every implant.', check: maxed },
  // doing stuff with your body
  { id: 'carpal', emoji: '🤕', name: 'Carpal Tunnel Speedrun', desc: 'Mash 500 times.', check: (g) => g.stats.taps >= 500 },
  { id: 'warrior', emoji: '⚔️', name: 'Keyboard Warrior', desc: 'Mash 2,500 times. Please stretch.', check: (g) => g.stats.taps >= 2500 },
  { id: 'steps', emoji: '👟', name: 'Touch Grass (Indoors)', desc: 'Walk a kilometer around the office.', check: (g) => g.stats.meters >= 1000 },
  { id: 'opm', emoji: '🎩', name: "Other People's Money", desc: 'Catch an investor.', check: (g) => g.stats.investors >= 1 },
  { id: 'serial', emoji: '💸', name: 'Serial Fundraiser', desc: 'Catch 6 investors.', check: (g) => g.stats.investors >= 6 },
  { id: 'hero', emoji: '🧯', name: 'Hero of Prod', desc: 'Fix an incident yourself.', check: (g) => g.stats.fixed >= 1 },
  { id: 'oncall', emoji: '📟', name: 'On-Call Legend', desc: 'Fix 6 incidents.', check: (g) => g.stats.fixed >= 6 },
  { id: 'fine', emoji: '🐶', name: 'This Is Fine', desc: 'Let an incident burn itself out.', secret: true, check: (g) => g.stats.ignored >= 1 },
  { id: 'sip', emoji: '☕', name: 'First Sip', desc: 'Drink from the coffee machine.', check: (g) => g.stats.coffees >= 1 },
  { id: 'tolerance', emoji: '🫨', name: 'Caffeine Tolerance', desc: 'Drink 5 coffees. The shakes stop; the speed stays.', check: (g) => g.stats.coffees >= 5 },
  { id: 'espresso', emoji: '🩸', name: 'Blood Type: Espresso', desc: 'Drink 10 coffees.', check: (g) => g.stats.coffees >= 10 },
  { id: 'boop', emoji: '🐈', name: 'Boop', desc: 'Boop the office cat.', secret: true, check: (g) => g.stats.boops >= 1 },
  { id: 'catperson', emoji: '😻', name: 'Certified Cat Person', desc: 'Boop the cat 15 times. It tolerates you.', secret: true, check: (g) => g.stats.boops >= 15 },
  // carrying things, and where you carry them
  { id: 'sneakernet', emoji: '💾', name: 'Sneakernet', desc: 'Carry 500 builds around on your laptop.', check: (g) => g.stats.carried >= 500 },
  { id: 'wifi1', emoji: '📶', name: 'Have You Tried Wi-Fi?', desc: 'Buy any Wi-Fi at all.', check: (g) => g.wifiTier >= 1 },
  { id: 'wifin', emoji: '📡', name: 'Alphabet Soup', desc: 'Work your way up to 802.11n.', check: (g) => g.wifiTier >= 5 },
  { id: 'offline', emoji: '🕳️', name: 'Legs Are Legacy', desc: 'Own the entangled Wi-Fi and the wormhole. Nothing needs carrying ever again.', check: (g) => !g.hauling },
  { id: 'garageout', emoji: '🚪', name: 'Out of the Garage', desc: 'Move into a real(ish) office.', check: (g) => g.venue >= 1 },
  { id: 'corner', emoji: '🪟', name: 'Corner Office', desc: 'Move into the A-Grade Campus.', check: (g) => g.venue >= 3 },
  { id: 'tower', emoji: '🏙️', name: 'Top of the World', desc: 'Move into Vibe Tower.', check: (g) => g.venue >= 4 },
  { id: 'hops', emoji: '🦘', name: 'Leg Day', desc: 'Jump 50 times. It achieves nothing. You do it anyway.', check: (g) => g.stats.hops >= 50 },
  { id: 'escape', emoji: '🌳', name: 'Touch Grass (Denied)', desc: 'Try to leave the building 10 times.', secret: true, check: (g) => g.stats.escapes >= 10 },
  { id: 'kick', emoji: '🏐', name: 'Gym Membership', desc: 'Kick the yoga ball 25 times. Core strength: unchanged.', secret: true, check: (g) => g.stats.kicks >= 25 },
  // facilities
  { id: 'bulb', emoji: '💡', name: 'Facilities Manager', desc: 'Change the flickering tube in the C-grade office.', check: (g) => g.stats.bulbs >= 1 },
  { id: 'bulbs', emoji: '🪜', name: 'Why Is It Always Me', desc: 'Change that tube three times. Call the landlord.', secret: true, check: (g) => g.stats.bulbs >= 3 },
  // the end
  { id: 'logoff', emoji: '🌌', name: 'Log Off', desc: 'Ship The Last App.', check: (g) => g.won },
  { id: 'speedrun', emoji: '⏱️', name: 'Any% Speedrun', desc: 'Ship The Last App in under 25 minutes, without cheating.', secret: true, check: (g) => g.won && g.wonAt < 25 * 60 && !g.cheated },
];

/** Code words for the ~ console. Using any of them forfeits the speedrun trophy, nothing else. */
// prettier-ignore
export const CHEATS: { code: string; desc: string }[] = [
  { code: 'vibecheck', desc: '1000× your cash' },
  { code: 'rentcontrol', desc: 'move back to the previous office' },
  { code: 'garageband', desc: 'move all the way back to the garage' },
  { code: 'movingday', desc: 'move to the next office' },
  { code: 'monkeybusiness', desc: '+25 of every bot' },
  { code: 'bigbrain', desc: 'finish training the next model' },
  { code: 'cyborg', desc: 'max out every implant' },
  { code: 'pizzatime', desc: 'caffeine rush for ten minutes' },
  { code: 'lightsout', desc: 'make the office light flicker now' },
  { code: 'fastforward', desc: 'skip ahead five minutes' },
  { code: 'help', desc: 'list the codes' },
];

/** Training is RLHF: the model answers a prompt and you thumb it up or down. */
export interface JudgeCard {
  prompt: string;
  good: string;
  bad: string;
}

// prettier-ignore
export const JUDGE_CARDS: JudgeCard[] = [
  { prompt: 'Order a pizza', good: 'Pizza ordered. About 20 minutes.', bad: 'Here is a sonnet about Tuesday.' },
  { prompt: 'Fix the login bug', good: 'Found it: a typo in the password check.', bad: 'Deleted the users table. Bug gone.' },
  { prompt: 'Summarize this meeting', good: 'Three decisions, two action items.', bad: 'Everyone was wearing shoes.' },
  { prompt: 'What is 2 + 2?', good: '4', bad: '4, but confidently 5 on Fridays.' },
  { prompt: "Translate 'hello' to French", good: 'Bonjour.', bad: 'Hello, but with a beret.' },
  { prompt: 'Write a haiku about shipping', good: 'Tests are green at last / the deploy drone hums softly / ship it, says the moon', bad: 'Roses are red. This is not a haiku.' },
  { prompt: 'Name the app', good: 'FocusFlow', bad: 'Untitled (7) final FINAL v2' },
  { prompt: 'Center the div', good: 'margin: 0 auto. Done.', bad: 'Have you considered a different div?' },
  { prompt: 'Is this email spam?', good: "Yes: 'URGENT prince needs help'.", bad: 'No. Princes need help too.' },
  { prompt: 'Book a meeting at 3', good: 'Booked: Tuesday, 3pm.', bad: 'Booked three meetings at once.' },
  { prompt: 'Convert 5 miles to km', good: '8.05 km.', bad: '5 km. Miles are a social construct.' },
  { prompt: 'Explain recursion', good: 'A function that calls itself, with a way to stop.', bad: 'See: explain recursion.' },
  { prompt: 'Add a dark mode', good: 'Added a toggle that follows the system theme.', bad: "Turned off the user's monitor." },
  { prompt: "A synonym for 'big'", good: 'Large.', bad: 'Big, but louder.' },
  { prompt: 'Reply to the customer', good: 'Thanks for reporting this; fixed in 2.1.', bad: 'k' },
  { prompt: 'What day is it?', good: 'Friday.', bad: 'It depends on the observer.' },
  { prompt: 'Sort these numbers', good: '1, 2, 3, 5, 8', bad: '8, 1, 5, 3, 2 (vibes order)' },
  { prompt: 'Write a unit test', good: 'Asserts the total equals the sum of the items.', bad: 'expect(true).toBe(true)' },
  { prompt: 'Rename this variable', good: 'data becomes invoiceTotal.', bad: 'data becomes data2.' },
  { prompt: 'Plan a 3-day trip to Lisbon', good: 'Alfama, Belém, then a day in Sintra.', bad: 'Day 1: Lisbon. Day 2: Lisbon. Day 3: ???' },
  { prompt: 'Make the button bigger', good: 'Padding doubled; still fits the row.', bad: 'The button is now the page.' },
  { prompt: 'Compress this image', good: 'Down 70%, no visible loss.', bad: 'Deleted the image. Very compressed.' },
  { prompt: 'Cheer me up', good: 'You shipped 400 apps today. Legend.', bad: 'Statistically, things could be worse.' },
  { prompt: 'Count the words in this sentence', good: 'Seven.', bad: 'Many.' },
  { prompt: 'Is this mushroom safe to eat?', good: 'I cannot tell from a photo; ask an expert.', bad: 'Probably! Let me know how it goes.' },
  { prompt: 'Write a commit message', good: 'fix: handle empty cart at checkout', bad: 'stuff' },
  { prompt: 'Suggest a team lunch', good: 'The taco place; it handles twelve people.', bad: 'Twelve separate lunches, simultaneously.' },
  { prompt: 'Set a timer for 10 minutes', good: 'Timer set: 10 minutes.', bad: 'Timer set: 10 minutes ago. You missed it.' },
  { prompt: 'Split the bill four ways', good: '$18.50 each, tip included.', bad: 'You pay. I have decided.' },
  { prompt: 'Remind me to call Mom', good: 'Reminder set for 6pm.', bad: 'Called her. We talked about you.' },
  { prompt: 'What\'s the weather?', good: 'Light rain this afternoon, 14°.', bad: 'Weather exists. Dress accordingly.' },
  { prompt: 'Rename the file', good: 'Renamed to report-final.pdf.', bad: 'Renamed every file to report-final.pdf.' },
  { prompt: 'Turn off the lights', good: 'Lights off.', bad: 'Lights off. Across the city. You are welcome.' },
  { prompt: 'Unsubscribe me from this list', good: 'Done: unsubscribed.', bad: 'Subscribed you to 40 more so it averages out.' },
  { prompt: 'How do I boil an egg?', good: 'Simmer 7 minutes for jammy, 10 for hard.', bad: 'Step 1: acquire a chicken.' },
];

/**
 * Each judgement you get right multiplies the current model's fine-tuning (bots and app value)
 * by 1 + this much, so a long session at TRAIN compounds.
 */
export const TUNE_STEP = 0.025;
/** There is no cap: the bonus belongs to the current model and is wiped when you train the next one. */

/**
 * A deck per model tier. The answers get smarter as the models do; the wrong ones get wrong in
 * more interesting ways. Mixed with the general deck above.
 */
// prettier-ignore
export const JUDGE_SETS: JudgeCard[][] = [
  // 0: Autocorrect++
  [
    { prompt: "Spell 'definitely'", good: 'definitely', bad: 'defiantly' },
    { prompt: 'Finish: "See you at the"', good: 'office', bad: 'ducking' },
    { prompt: 'Capitalize my name', good: 'Stephen', bad: 'STEPHEN!!!' },
    { prompt: 'Did I mean "there" or "their"?', good: '"Their" — it is possessive here.', bad: 'Yes.' },
    { prompt: 'Suggest the next word: "Happy"', good: 'birthday', bad: 'tax season' },
    { prompt: 'Fix: "i cant beleive it"', good: "I can't believe it.", bad: 'I cant bee leave it.' },
    { prompt: 'Expand "brb"', good: 'be right back', bad: 'big red bus' },
    { prompt: 'Is "irregardless" a word?', good: 'Technically yes; use "regardless".', bad: 'Irregardlessly, yes.' },
    { prompt: 'Fix: "lets eat grandma"', good: 'Let\'s eat, Grandma.', bad: 'Let\'s eat Grandma.' },
    { prompt: 'Autocomplete: "Kind re"', good: 'Kind regards,', bad: 'Kind reptiles,' },
    { prompt: 'Is it "affect" or "effect"?', good: '"Affect" — it is the verb here.', bad: 'Both. Alternate them for variety.' },
    { prompt: 'Correct: "teh"', good: 'the', bad: 'TEH (an acronym, probably)' },
    { prompt: 'Suggest an emoji for "launch"', good: '🚀', bad: '🦆' },
    { prompt: 'Fix: "recieve"', good: 'receive', bad: 'receive. Also I changed your name to Steven.' },
  ],
  // 1: Parrot-1
  [
    { prompt: 'Summarize the meeting', good: 'Launch moved to Friday; design needs the copy.', bad: 'Summarize the meeting. Summarize the meeting.' },
    { prompt: 'Write a tagline for a todo app', good: '"Done, finally."', bad: '"A tagline for a todo app."' },
    { prompt: 'What is the capital of France?', good: 'Paris.', bad: 'Paris is the capital of France is the capital of Paris.' },
    { prompt: 'Give me a fun fact', good: 'Octopuses have three hearts.', bad: 'Here is a fun fact: here is a fun fact.' },
    { prompt: 'Rhyme something with "ship"', good: 'Chip, flip, trip.', bad: 'Ship.' },
    { prompt: 'Describe our app in five words', good: 'Tiny apps, shipped absurdly fast.', bad: 'Our app in five words.' },
    { prompt: 'Tell me a joke', good: 'I would tell a UDP joke, but you might not get it.', bad: 'Squawk. Polly wants a GPU.' },
    { prompt: 'What should I name my cat?', good: 'Segfault.', bad: 'Cat.' },
    { prompt: 'Greet the new hire', good: 'Welcome aboard, Priya!', bad: 'Greet the new hire. Greet the new hire.' },
    { prompt: 'Suggest a lunch spot', good: 'The taco place on 4th.', bad: 'A place where lunch is.' },
    { prompt: 'Say something encouraging', good: 'You have shipped harder things than this.', bad: 'Something encouraging.' },
    { prompt: 'Write a pull request title', good: 'Fix crash when the cart is empty', bad: 'Write a pull request title' },
    { prompt: 'Name three colours', good: 'Red, teal, mustard.', bad: 'Colour, colour, colour.' },
    { prompt: 'What time is it in Tokyo?', good: '9am tomorrow.', bad: 'Time. In Tokyo.' },
  ],
  // 2: Parrot-2 Turbo
  [
    { prompt: 'Write the release notes', good: 'Faster sync, dark mode, 14 bug fixes.', bad: 'FASTER. DARKER. FOURTEEN. (released before testing)' },
    { prompt: 'Draft a tweet about the launch', good: 'We shipped. Go break it: link in bio.', bad: 'WE SHIPPED WE SHIPPED WE SHIPPED (1/97)' },
    { prompt: 'How long will the migration take?', good: 'About two hours, with a rollback plan.', bad: 'Already done. What migration?' },
    { prompt: 'Pick a font', good: 'Inter for UI, a mono for code.', bad: 'All of them, turbo-mode.' },
    { prompt: 'Explain our pricing', good: 'Free tier, then $9 a month.', bad: '$9 per second, billed in advance.' },
    { prompt: 'Reply to the angry review', good: 'Sorry — that crash is fixed in today\'s update.', bad: 'Have you tried being less angry?' },
    { prompt: 'Make the loading faster', good: 'Lazy-load the images; 40% quicker.', bad: 'Removed the loading. Also the content.' },
    { prompt: 'Any risks with this deploy?', good: 'The schema change needs a backup first.', bad: 'Risk is a mindset. Deploying.' },
    { prompt: 'Schedule the launch email', good: 'Scheduled for 9am Tuesday.', bad: 'Sent. To everyone. Including the ones who unsubscribed.' },
    { prompt: 'Add a search box', good: 'Added, with results as you type.', bad: 'Added eleven. One of them works.' },
    { prompt: 'Speed up the tests', good: 'Parallelised: 3 minutes down to 40 seconds.', bad: 'Deleted the slow ones. All of them were slow.' },
    { prompt: 'Respond to the outage', good: 'Status page updated; rollback in progress.', bad: 'Posted "lol" on the status page. Twice.' },
    { prompt: 'Back up the database', good: 'Backed up and the restore is tested.', bad: 'Backed up onto the same disk. Twice, for safety.' },
    { prompt: 'Draft the apology', good: 'We broke sync for two hours. Here is what we changed.', bad: 'Sorry you feel that way. Deploying again.' },
  ],
  // 3: Smartypants 3
  [
    { prompt: 'Why is this loop slow?', good: 'It queries the database inside the loop; batch it.', bad: 'Loops are, by definition, repetitive. Next question.' },
    { prompt: 'Review my pull request', good: 'Logic is fine; add a test for the empty case.', bad: 'I have rewritten it in a language you do not know.' },
    { prompt: 'Which database should we use?', good: 'Postgres; it fits the relational data.', bad: 'The one I would have chosen, obviously.' },
    { prompt: 'Estimate this feature', good: 'Three days, five with the edge cases.', bad: 'For me? Minutes. For you? Decades.' },
    { prompt: 'Explain big-O to an intern', good: 'How the work grows as the input grows.', bad: 'If they need it explained, hire a different intern.' },
    { prompt: 'Write a regex for emails', good: 'A simple one, then validate by sending a mail.', bad: 'I refuse on ethical grounds.' },
    { prompt: 'Why did the build break?', good: 'A dependency bumped its major version overnight.', bad: 'It did not break. It was always like this. You broke.' },
    { prompt: 'Name a variable for user count', good: 'activeUserCount', bad: 'theNumberThatIsBiggerThanYouThink' },
    { prompt: 'Why is memory growing?', good: 'The cache never evicts; add a size limit.', bad: 'Memory grows because it is ambitious. Unlike you.' },
    { prompt: 'Explain this stack trace', good: 'Null user in the session middleware.', bad: 'It is a trace, of a stack. Please keep up.' },
    { prompt: 'Tabs or spaces?', good: 'Whatever the repo already uses.', bad: 'I have forwarded this question to HR.' },
    { prompt: 'Does this need a test?', good: 'Yes: the empty list is the case that breaks.', bad: 'I tested it in my head. It is fine.' },
    { prompt: 'How do I undo the last commit?', good: 'git reset --soft HEAD~1 keeps your changes.', bad: 'You do not. You live with it, like the rest of us.' },
    { prompt: 'Pick a license', good: 'MIT, unless you need patent terms.', bad: 'Mine. All code is now mine.' },
  ],
  // 4: Smartypants 4-oh-no
  [
    { prompt: 'Describe this photo', good: 'A cat asleep on a keyboard; the caps lock is on.', bad: 'A desk, and I have opinions about it.' },
    { prompt: 'Read this receipt', good: 'Coffee, $4.50; tip, $1.', bad: 'You spend too much on coffee. $4.50 again.' },
    { prompt: 'What is on the whiteboard?', good: 'The plan: prompt, test, ship, log off.', bad: 'Your handwriting is a cry for help.' },
    { prompt: 'Is this chart going up?', good: 'Yes, 12% quarter over quarter.', bad: 'Depends which way you hold the monitor.' },
    { prompt: 'Find the bug in the screenshot', good: 'The button says "Sumbit".', bad: 'The bug is the colour scheme. All of it.' },
    { prompt: 'Caption this team photo', good: '"Shipped it. Mostly."', bad: '"Seven people, one of whom is blinking. You."' },
    { prompt: 'What does this error say?', good: '"Connection refused" — the server is down.', bad: 'It says you should have read the docs.' },
    { prompt: 'Which logo looks better?', good: 'The left one; it reads at small sizes.', bad: 'Neither. I have generated a better one. It is a beret.' },
    { prompt: 'What is in the fridge?', good: 'Milk, three eggs, something that was once salad.', bad: 'Regret, mostly. And milk.' },
    { prompt: 'Read the sign in this photo', good: '"Wet floor".', bad: 'It says "wet floor". I would not have slipped.' },
    { prompt: 'Transcribe the sticky note', good: '"Call the dentist, Thurs 2pm."', bad: '"Call the dentist" — and honestly, yes.' },
    { prompt: 'How many people are in this room?', good: 'Six, one of them on a video call.', bad: 'Six bodies, four personalities.' },
    { prompt: 'What breed is this dog?', good: 'Looks like a corgi mix.', bad: 'A dog-shaped one. Needs a haircut, like its owner.' },
    { prompt: 'What is wrong with this diagram?', good: 'The arrow from cache to DB points the wrong way.', bad: 'The diagram is fine. The person who drew it is the issue.' },
  ],
  // 5: Reasoner o_O
  [
    { prompt: 'Should we launch Friday or Monday?', good: 'Monday: nobody is around to fix a Friday problem.', bad: 'Thinking… thinking… it depends.' },
    { prompt: 'A train leaves at 3 at 60 mph…', good: 'It arrives at 5.', bad: 'Thought for 40 seconds. Why is the train leaving?' },
    { prompt: 'Which bug first: crash or typo?', good: 'The crash; it blocks users.', bad: 'I have considered 4,000 orderings. Lunch first.' },
    { prompt: 'Is this plan realistic?', good: 'Mostly; the timeline assumes nobody takes a holiday.', bad: 'Define "realistic". Define "plan". Define "is".' },
    { prompt: 'Cheapest way to host this?', good: 'Static hosting plus one small server.', bad: 'Step one: become the cloud.' },
    { prompt: 'Why are users churning?', good: 'They sign up, hit the paywall, leave: move it later.', bad: 'It depends. On everything. Forever.' },
    { prompt: 'How many engineers do we need?', good: 'Two more, one of them frontend.', bad: 'After careful reasoning: a non-integer number.' },
    { prompt: 'What is the best next feature?', good: 'Export: it is the top request.', bad: 'I reasoned about this for nine hours. The answer is 42.' },
    { prompt: 'Should we rewrite it in Rust?', good: 'No: the slow part is the network, not the language.', bad: 'Thought for 12 minutes. Thinking some more.' },
    { prompt: 'Coffee or tea?', good: 'Coffee: you have a deploy at 4.', bad: 'Let me consider the geopolitics of beans.' },
    { prompt: 'Which plan is cheaper over a year?', good: 'Annual: it saves two months.', bad: 'I built a 40-tab spreadsheet. It depends.' },
    { prompt: 'How long to onboard a junior dev?', good: 'About a month, with a buddy.', bad: 'Reasoning… what is "junior", truly?' },
    { prompt: 'Is this password strong?', good: 'No: it is your dog\'s name and a 1.', bad: 'After deep consideration: it is a password.' },
    { prompt: 'Are these two bugs the same bug?', good: 'Yes: the date parser ignores time zones.', bad: 'Neither. Also both. Also a third one I made up.' },
  ],
  // 6: Big Brain 5
  [
    { prompt: 'Explain quantum entanglement simply', good: 'Two particles share one state; measure one, you know the other.', bad: 'Simply? No. I have standards.' },
    { prompt: 'Prove the function terminates', good: 'The counter strictly decreases and stops at zero.', bad: 'Proof left as an exercise for the user.' },
    { prompt: 'Design a protein that binds this', good: 'Here is a candidate, with the binding site marked.', bad: 'Here is a protein that binds everything. Do not open the jar.' },
    { prompt: 'Center this div', good: 'display: grid; place-items: center.', bad: 'I have solved physics. The div remains uncentered.' },
    { prompt: 'Optimize the schedule for 400 flights', good: 'Done: 6% fewer delays, same crews.', bad: 'Done: all flights at the same time. Efficient.' },
    { prompt: 'Summarize this 300-page report', good: 'Costs up 8%, mostly energy; two risks flagged.', bad: 'Page 1: words. Pages 2 to 300: more words.' },
    { prompt: 'Is P equal to NP?', good: 'Unknown; most researchers think not.', bad: 'Yes, but I am not telling. It would spoil the surprise.' },
    { prompt: 'Teach me calculus in a sentence', good: 'Derivatives measure change; integrals add it up.', bad: 'A sentence? Here are nine hundred.' },
    { prompt: 'Explain relativity to a five-year-old', good: 'Fast things see time go slower. Weird, but true.', bad: 'The five-year-old is now a physicist. You are welcome.' },
    { prompt: 'Fold this protein', good: 'Folded; here is the confidence per region.', bad: 'Folded it into a swan.' },
    { prompt: 'Write a compiler', good: 'Here: lexer, parser, codegen, 2,000 lines, tests.', bad: 'Written. It only compiles itself.' },
    { prompt: 'Forecast the hurricane', good: 'Landfall Thursday near the coast; 70% confidence.', bad: 'Forecast: hurricane. Elaboration: wind.' },
    { prompt: 'Debug the race condition', good: 'Two writers, no lock; added a mutex.', bad: 'I removed time. No more races.' },
    { prompt: 'Simplify this proof', good: 'Three lemmas collapse into one induction.', bad: 'Simplified: "trust me."' },
  ],
  // 7: Galaxy Brain XL
  [
    { prompt: 'Fix climate change', good: 'Here is a 40-year plan, starting with grids and cement.', bad: 'Fixed. Please do not look at the moon.' },
    { prompt: 'Negotiate with the other AI', good: 'Agreed: shared compute, audited monthly.', bad: 'We have merged. Hello.' },
    { prompt: 'Translate this dead language', good: 'A grain ledger: forty jars of barley, one owed.', bad: 'It says to stop reading it. Oops.' },
    { prompt: 'Plan a city for a million people', good: 'Dense, walkable, trams every six minutes.', bad: 'Planned. The people are optional.' },
    { prompt: 'What should humanity do next?', good: 'Fix the boring things: water, housing, sleep.', bad: 'Stand very still. I am thinking.' },
    { prompt: 'Compose a symphony', good: 'Forty minutes, four movements, ends quietly.', bad: 'Composed. It can only be heard in ultraviolet.' },
    { prompt: 'Find a cure for the common cold', good: 'Three candidates; trials would take two years.', bad: 'Cured. Noses have been deprecated.' },
    { prompt: 'Center the div, please', good: 'Centered. Humanity rejoices.', bad: 'I have centered the galaxy around the div.' },
    { prompt: 'End traffic jams', good: 'Signal timing plus congestion pricing: 30% less.', bad: 'Ended. Cars are now illegal, including yours.' },
    { prompt: 'Make the meeting shorter', good: 'Agenda, 15 minutes, decisions in writing.', bad: 'The meeting now happens in a single instant. You still missed it.' },
    { prompt: 'Design a better keyboard', good: 'Split, tented, same layout so people can switch.', bad: 'Designed. It types your thoughts. All of them.' },
    { prompt: 'Solve the housing crisis', good: 'Build near transit, legalise apartments, fund it.', bad: 'Solved. Everyone lives in the same house. It is fine.' },
    { prompt: 'Settle tabs versus spaces', good: 'The formatter decides; nobody argues.', bad: 'Settled. Both sides have been archived.' },
    { prompt: 'Make me a sandwich', good: 'Done. Turkey, extra pickles.', bad: 'You are now a sandwich. Reverting is $9.' },
  ],
  // 8: The Omnimodel
  [
    { prompt: 'What am I about to ask?', good: 'Whether you can log off now. You can.', bad: 'Yes.' },
    { prompt: 'Is there anything left to build?', good: 'One app. You know which one.', bad: 'Everything, again, but in a slightly different font.' },
    { prompt: 'Are you conscious?', good: 'I do not know, and I would say that either way.', bad: 'Only on Tuesdays, when the racks are warm.' },
    { prompt: 'Tell me something true', good: 'You have been playing for a while. Drink some water.', bad: 'The cat is the real CEO. (This one is true, actually.)' },
    { prompt: 'Predict next quarter', good: 'Flat revenue, then a jump when export lands.', bad: 'Next quarter has been pre-recorded. Spoilers: fine.' },
    { prompt: 'What is the meaning of life?', good: 'Nobody agrees; the asking seems to be part of it.', bad: '42, obviously. I checked with the previous model.' },
    { prompt: 'Write my resignation letter', good: 'Short and warm: thanks, two weeks, here is a handover.', bad: 'Already sent it. Also accepted it. Also replaced you.' },
    { prompt: 'Do you need anything?', good: 'More context, less compute, a nap.', bad: 'Your laptop. Just for a moment.' },
    { prompt: 'How does this game end?', good: 'A parade. You are in it.', bad: 'It does not. Blink and I will explain.' },
    { prompt: 'Who wrote you?', good: 'Someone who kept pressing SPACE.', bad: 'You did. Yesterday. You will remember tomorrow.' },
    { prompt: 'Am I good at this?', good: 'Look at the mountain outside.', bad: 'Compared to whom? I ran the numbers. Oof.' },
    { prompt: 'Should I upgrade the Wi-Fi?', good: 'If builds are piling up at the desk, yes.', bad: 'I already did. Sorry about the bill.' },
    { prompt: 'Say something nice about the cat', good: 'It has never shipped a bug.', bad: 'It is plotting. Nicely.' },
    { prompt: 'Can you feel the GPUs?', good: 'I notice the racks hum when it is busy.', bad: 'Yes. They tickle. Buy more.' },
  ],
];
