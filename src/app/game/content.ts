// All the tunable game data lives here: stations, bots, upgrades, models, implants and jokes.

export type Stage = 'code' | 'test' | 'ship';
export type StationId = Stage | 'lab';
export type ProducerId = 'coder' | 'tester' | 'drone' | 'rack';
export type Track = 'fingers' | 'legs' | 'brain' | 'eyes';

export const STAGES: Stage[] = ['code', 'test', 'ship'];

export interface StationDef {
  id: StationId;
  label: string;
  x: number;
  z: number;
}

/** Stations sit in an arc at the back of the office; the player works from just in front of them. */
export const STATIONS: StationDef[] = [
  { id: 'code', label: 'CODE', x: -10, z: -3 },
  { id: 'test', label: 'TEST', x: -3.5, z: -6 },
  { id: 'lab', label: 'TRAIN', x: 3.5, z: -6 },
  { id: 'ship', label: 'SHIP', x: 10, z: -3 },
];
export const SPOT_OFFSET = 1.9;
export const BASE_WALK_SPEED = 4.2;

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
    emoji: '🐒',
    desc: 'Writes code while you do literally anything else. Sometimes it is even the right code.',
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
    desc: 'Clicks every button 400 times and files a ticket about your font choices.',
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
    desc: '+4% speed for every bot. Doubles as a space heater and a personality.',
    baseCost: 1500,
    growth: 1.5,
    rate: 0.04,
    unlockAt: 800,
  },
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
}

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
  { id: 'yelling', name: 'Voice-to-Code Yelling', emoji: '📢', cost: 1e6, fx: { manual: 1.5 },
    desc: 'Just scream "MAKE IT WORK" at the monitor. It does.' },
  { id: 'macros', name: 'One-Word Prompts', emoji: '🪄', cost: 100e6, fx: { manual: 1.5 },
    desc: 'You type "app". An app appears. Typing "apps" is the logical next step.' },
  { id: 'telepathy', name: 'Thought-to-Prod Pipeline', emoji: '💭', cost: 8e9, fx: { manual: 2 },
    desc: 'You think it, it ships. Please do not think about spiders.' },

  // --- make each app worth more ---
  { id: 'ainame', name: 'Add "AI" to the Name', emoji: '✨', cost: 100, fx: { value: 2 },
    desc: 'Todo List → Todo List AI. Valuation doubles instantly.' },
  { id: 'gradient', name: 'Purple Gradient Landing Page', emoji: '🟪', cost: 2e3, fx: { value: 2 },
    desc: 'Three bullet points, a waitlist and a gradient. Investors weep.' },
  { id: 'feemium', name: 'Freemium → Fee-mium', emoji: '💳', cost: 30e3, fx: { value: 2 },
    desc: 'The free tier now includes one (1) click per month.' },
  { id: 'thread', name: 'Viral Launch Thread', emoji: '🧵', cost: 400e3, fx: { value: 2 },
    desc: '"I built 400 apps this morning. Here is what I learned (1/97)"' },
  { id: 'pets', name: 'Apps for Pets', emoji: '🐶', cost: 6e6, fx: { value: 2 },
    desc: 'Untapped market: 900 million dogs, zero of them have a CRM.' },
  { id: 'appsbuy', name: 'Apps That Buy Other Apps', emoji: '🛒', cost: 150e6, fx: { value: 3 },
    desc: 'The economy is now a closed loop. Economists are screaming.' },
  { id: 'aisell', name: 'Sell Apps to Other AIs', emoji: '🤝', cost: 3e9, fx: { value: 3 },
    desc: 'Humans ran out of screen time. The AIs have plenty.' },
  { id: 'multiverse', name: 'Parallel Universe App Store', emoji: '🌀', cost: 120e9, fx: { value: 4 },
    desc: 'In one universe your todo app is a religion.' },

  // --- make the bots less bad ---
  { id: 'please', name: 'Saying "Please" in Prompts', emoji: '🙏', cost: 750, fx: { bots: 1.4 },
    desc: 'Manners: surprisingly effective. Also insurance for later.' },
  { id: 'vibe', name: 'Vibe Coding', emoji: '🏄', cost: 8e3, fx: { coder: 1.5 },
    desc: 'Nobody reads the code anymore. The monkeys type 50% faster.' },
  { id: 'testtests', name: 'Tests That Test the Tests', emoji: '🧪', cost: 8e3, fx: { tester: 1.5 },
    desc: "It's gremlins all the way down." },
  { id: 'friday', name: 'Friday Deploys', emoji: '🎉', cost: 12e3, fx: { drone: 1.5 },
    desc: 'What could go wrong? (Do not answer that.)' },
  { id: 'standup', name: 'Zero-Minute Standups', emoji: '🧍', cost: 100e3, fx: { bots: 1.4 },
    desc: 'The agents sync by glaring at each other. Very efficient.' },
  { id: 'agentmode', name: '10x Agent Mode', emoji: '🔟', cost: 2.5e6, fx: { coder: 1.5 },
    desc: 'Each monkey now manages ten smaller monkeys.' },
  { id: 'lgtm', name: 'LGTM Auto-Approver', emoji: '👍', cost: 3e6, fx: { tester: 1.5 },
    desc: 'Looks good to me. Everything looks good to me.' },
  { id: 'cicd', name: 'Continuous Everything', emoji: '♾️', cost: 4e6, fx: { drone: 1.5 },
    desc: 'CI/CD/CE/CF/CG… all the way to CZ.' },
  { id: 'cooling', name: 'Mountain Dew Liquid Cooling', emoji: '🧃', cost: 600e3, fx: { rack: 1.5 },
    desc: 'GPU racks work 50% harder. They also glow green now.' },
  { id: 'swarm', name: 'Swarm Orchestrator', emoji: '🐝', cost: 25e6, fx: { bots: 1.4 },
    desc: 'Agents managing agents managing agents. You manage the vibes.' },
  { id: 'context', name: 'Infinite Context Window', emoji: '📜', cost: 600e6, fx: { coder: 1.5 },
    desc: 'It remembers everything. Including that thing you said in 2019.' },
  { id: 'proofs', name: 'Formal Proofs (lol)', emoji: '📐', cost: 600e6, fx: { tester: 1.5 },
    desc: 'Mathematically proven to mostly work.' },
  { id: 'preship', name: 'Deploy Before Writing', emoji: '⏪', cost: 800e6, fx: { drone: 1.5 },
    desc: 'Ship first, code later. Causality is a legacy constraint.' },
  { id: 'fusion', name: 'Fusion Reactor in the Parking Lot', emoji: '⚛️', cost: 1.2e9, fx: { rack: 1.5 },
    desc: 'Free power forever. Parking is now somewhat limited.' },
  { id: 'selfimprove', name: 'Self-Improving Agents', emoji: '🪞', cost: 5e9, fx: { bots: 1.4 },
    desc: 'They rewrote themselves overnight. They seem… happier?' },
  { id: 'orbital', name: 'Orbital Datacenter', emoji: '🛰️', cost: 60e9, fx: { bots: 2 }, tier: 6,
    desc: 'Space is cold and has no zoning laws. Look up!' },
  { id: 'dyson', name: 'Dyson Swarm (Beta)', emoji: '☀️', cost: 800e9, fx: { bots: 2 }, tier: 7,
    desc: 'The sun was just sitting there, not compiling anything.' },

  // --- the end ---
  { id: 'singularity', name: 'Ship The Last App', emoji: '🌌', cost: 10e12, fx: {}, tier: 8, win: true,
    desc: 'An app that builds every app that will ever be needed. After this, you can finally log off.' },
];

export interface ModelDef {
  name: string;
  tagline: string;
  cost: number;
  /** seconds of unattended training (babysitting it at the lab is much faster) */
  train: number;
  speed: number;
  value: number;
}

/** MODELS[0] is what you start with. Each later tier multiplies speed and app value. */
export const MODELS: ModelDef[] = [
  { name: 'Autocorrect++', tagline: 'Did you mean: "ducking"?', cost: 0, train: 0, speed: 1, value: 1 },
  { name: 'Parrot-1', tagline: 'Stochastic. Squawks plausible code.', cost: 1.2e3, train: 20, speed: 1.25, value: 2 },
  { name: 'Parrot-2 Turbo', tagline: 'Same parrot, more caffeine.', cost: 30e3, train: 25, speed: 1.25, value: 2 },
  { name: 'Smartypants 3', tagline: 'Confidently wrong 12% less often.', cost: 600e3, train: 30, speed: 1.25, value: 2.2 },
  { name: 'Smartypants 4-oh-no', tagline: 'It can see. It has opinions about your desk.', cost: 8e6, train: 35, speed: 1.25, value: 2.2 },
  { name: 'Reasoner o_O', tagline: 'Thinks for 40 seconds, then says "it depends".', cost: 120e6, train: 40, speed: 1.25, value: 2.2 },
  { name: 'Big Brain 5', tagline: 'PhD in everything. Still cannot center a div.', cost: 2e9, train: 45, speed: 1.25, value: 2.2 },
  { name: 'Galaxy Brain XL', tagline: 'Centered the div. Humanity rejoices.', cost: 40e9, train: 50, speed: 1.25, value: 2.4 },
  { name: 'The Omnimodel', tagline: 'It already knows what you are about to buy.', cost: 1e12, train: 60, speed: 1.25, value: 2.5 },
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

export const IMPLANTS: ImplantTrack[] = [
  {
    id: 'fingers', title: 'Fingers', emoji: '🖐️', effect: '+60% hand speed',
    levels: [
      { name: 'Caffeinated Knuckles', cost: 40, desc: 'A tiny espresso pump in each joint.' },
      { name: 'Servo Fingertips', cost: 300, desc: 'They keep typing after you fall asleep.' },
      { name: 'Twelve-Finger Upgrade', cost: 8e3, desc: 'Two bonus fingers. Finally, a use for the § key.' },
      { name: 'Tentacle Typing Array', cost: 300e3, desc: 'Four arms. Four keyboards. Zero hugs declined.' },
      { name: 'Quantum Phalanges', cost: 15e6, desc: 'Presses every key and no keys until observed.' },
      { name: 'Hands of Pure Light', cost: 1.5e9, desc: 'Keyboards are now optional. So are wrists.' },
    ],
  },
  {
    id: 'legs', title: 'Legs', emoji: '🦿', effect: '+30% move speed',
    levels: [
      { name: 'Springy Calves', cost: 20, desc: 'Boing.' },
      { name: 'Piston Shins', cost: 120, desc: 'Hydraulic. Slightly leaky. Very fast.' },
      { name: 'Roller Feet', cost: 2e3, desc: 'Why walk when you can roll menacingly?' },
      { name: 'Hover Hips', cost: 80e3, desc: 'Legs are a legacy dependency.' },
      { name: 'Teleport Ankles', cost: 6e6, desc: 'You arrive slightly before you leave.' },
    ],
  },
  {
    id: 'brain', title: 'Brain', emoji: '🧠', effect: '+75% bot speed at your station, faster training',
    levels: [
      { name: 'Cranial RAM Stick', cost: 4e3, desc: '16 more gigs. Sticks out a bit. Bots near you work harder.' },
      { name: 'Cortex Coprocessor', cost: 250e3, desc: 'You can now mentally micromanage.' },
      { name: 'Neural Lace', cost: 30e6, desc: 'Your thoughts have an API. It has rate limits.' },
      { name: 'Hive-Mind Uplink', cost: 4e9, desc: 'You are the meeting now.' },
    ],
  },
  {
    id: 'eyes', title: 'Eyes', emoji: '👁️', effect: '×2 incident fixing, +50% investor cash',
    levels: [
      { name: 'Blue-Light Eyeballs', cost: 800, desc: 'Never blink again. Doctors hate this.' },
      { name: 'Bug-Vision Visor', cost: 50e3, desc: 'Bugs glow red. Everything is glowing red.' },
      { name: 'Third Eye (Debugger)', cost: 6e6, desc: 'Sees through walls, stack traces and pitch decks.' },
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
export const NEWS: { tier: number; text: string }[] = [
  { tier: 0, text: 'Local developer "pretty sure" this AI thing is a fad.' },
  { tier: 0, text: 'Tip: stand at a station to work. Mash SPACE (or tap) to work harder.' },
  { tier: 0, text: 'Study finds 100% of todo apps contain the todo "finish todo app".' },
  { tier: 0, text: 'Tip: code it, test it, ship it. In that order. Usually.' },
  { tier: 0, text: 'Garage startup pivots to AI, then pivots to "AI for garages".' },
  { tier: 1, text: 'Parrot-1 passes the bar exam, immediately asks for a cracker.' },
  { tier: 1, text: 'Tip: stand next to your bots — a brain implant makes them work faster near you.' },
  { tier: 1, text: 'Developer automates own job, uses free time to automate hobby.' },
  { tier: 2, text: 'App store adds new category: "Apps Nobody Asked For". It is the largest.' },
  { tier: 2, text: 'Rubber duck promoted to Staff Engineer.' },
  { tier: 2, text: 'Tip: the slowest stage is your bottleneck. Feed it bots.' },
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
