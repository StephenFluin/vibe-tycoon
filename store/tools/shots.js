// Store screenshots + key-art source renders, straight out of the running game.
// usage: node shots.js <outDir> [only=steam,iphone,...]
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');

const OUT = process.argv[2];
const ONLY = (process.argv[3] || '').split(',').filter(Boolean);
const SCENES_ONLY = (process.argv[4] || '').split(',').filter(Boolean);
const URL = 'http://localhost:4210';
const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--font-render-hinting=none'];

// css px × dpr = the pixel size each store wants
const DEVICES = {
  steam: { w: 1920, h: 1080, dpr: 1, hud: true },
  iphone: { w: 430, h: 932, dpr: 3, hud: true }, // 1290×2796 (6.7")
  ipad: { w: 1024, h: 1366, dpr: 2, hud: true }, // 2048×2732 (12.9")
  android: { w: 360, h: 800, dpr: 3, hud: true }, // 1080×2400
  android_tablet: { w: 800, h: 1280, dpr: 2, hud: true }, // 1600×2560
  // key-art sources: no HUD, rendered at twice the final capsule size
  hero: { w: 1920, h: 620, dpr: 2, hud: false },
  wide: { w: 1232, h: 706, dpr: 2, hud: false },
  tall: { w: 748, h: 896, dpr: 2, hud: false },
  square: { w: 1024, h: 1024, dpr: 1, hud: false },
};

// what the camera looks at; yaw convention copied from the game (atan2(-(dx), -(dz)))
const look = ([px, pz], [tx, tz], pitch = -0.08) => `(() => { const w = window.vibe.world; w.pos.set(${px}, 0, ${pz}); w.yaw = Math.atan2(-(${tx} - ${px}), -(${tz} - ${pz})); w.pitch = ${pitch}; w.target = null; })()`;
const venue = (v) => `(() => { const g = window.vibe.game; g.venue = ${v}; window.vibe.world.setVenue(${v}); })()`;
const counts = (c, t, d) => `(() => { const g = window.vibe.game; g.counts.coder = ${c}; g.counts.tester = ${t}; g.counts.drone = ${d}; })()`;
const piles = (desk, inbox, outbox, dock) => `(() => { const g = window.vibe.game; g.desk = ${desk}; g.inbox = ${inbox}; g.outbox = ${outbox}; g.dock = ${dock}; })()`;

// each scene: steps run in order; strings are evaluated in the page, functions get (page)
const SCENES = {
  // 01: day one in the garage, a few apps on the desk
  garage: {
    stores: ['steam', 'iphone', 'ipad', 'android', 'android_tablet'],
    steps: [`window.vibe.game.cash = 40`, piles(9, 0, 0, 0), `window.vibe.game.laptop.builds = 6`, look([-5.5, 3.5], [-10, -3], -0.12), 1500],
  },
  // 02: the C-grade office with the first monkeys and gremlins
  office: {
    stores: ['steam', 'iphone', 'ipad', 'android', 'android_tablet'],
    steps: [venue(1), `window.vibe.game.cash = 18000; window.vibe.game.lifetime = 90000`, counts(6, 3, 1), piles(420, 60, 35, 12), `window.vibe.game.wifiTier = 2`, 2500, look([1, 6.5], [-4, -5], -0.06), 1200],
  },
  // 03: the loft, shop open
  loft_shop: {
    stores: ['steam', 'ipad', 'android_tablet'],
    steps: [venue(2), `window.vibe.game.cash = 2.4e6; window.vibe.game.lifetime = 9e6; window.vibe.game.tier = 3`, counts(12, 6, 3), piles(2600, 300, 180, 90), `window.vibe.game.wifiTier = 4; window.vibe.game.beltTier = 3`, 2500, look([3, 6], [10, -3], -0.04), 800, async (page) => { await page.keyboard.press('Tab'); await page.waitForTimeout(900); }],
    after: async (page) => { await page.keyboard.press('Escape'); await page.waitForTimeout(500); },
  },
  // 04: the campus, looking out at the app mountain
  campus: {
    stores: ['steam', 'iphone', 'ipad', 'android', 'android_tablet'],
    steps: [venue(3), `window.vibe.game.cash = 4e8; window.vibe.game.lifetime = 6e9; window.vibe.game.stats.shipped = 6e9; window.vibe.game.tier = 5`, counts(28, 14, 8), piles(50000, 9000, 6000, 3000), `window.vibe.game.wifiTier = 6; window.vibe.game.beltTier = 6`, 3500, look([13.5, -2], [40, -2.5], -0.02), 1200],
  },
  // 05: the tower at night, full cyborg
  tower: {
    stores: ['steam', 'iphone', 'ipad', 'android', 'android_tablet'],
    steps: [venue(4), `window.vibe.game.cash = 9e12; window.vibe.game.lifetime = 3e14; window.vibe.game.stats.shipped = 3e14; window.vibe.game.tier = 7; window.vibe.game.cheat('cyborg')`, counts(60, 30, 20), piles(9e6, 2e6, 1e6, 5e5), `window.vibe.game.wifiTier = 9; window.vibe.game.beltTier = 9`, 3500, look([-1, 7], [3.5, -6], -0.03), 1200],
  },
  // 06: judging the model at TRAIN
  train: {
    stores: ['steam', 'iphone', 'ipad', 'android'],
    steps: [venue(2), `window.vibe.game.cash = 5e6; window.vibe.game.tier = 4`, counts(10, 5, 3), piles(1800, 200, 100, 40), 2500, look([3.5, -3.4], [3.5, -6], -0.1), `(() => { const g = window.vibe.game; g.station = 'lab'; g.dealCard(); })()`, 800],
    after: async (page) => { await page.evaluate(() => { window.vibe.game.card = null; window.vibe.game.station = null; }); },
  },
  // 07: trophies
  trophies: {
    stores: ['steam', 'ipad', 'android_tablet'],
    steps: [venue(2), `(() => { const g = window.vibe.game; ['first-app','first-bot','coffee','kick','bulb','streak','wifi','belt','moving','millionaire'].forEach((id) => g.achieved.add(id)); for (const a of (g.achievements || [])) {} })()`, 500, async (page) => { await page.keyboard.press('KeyT'); await page.waitForTimeout(700); }],
    after: async (page) => { await page.keyboard.press('Escape'); await page.waitForTimeout(400); },
  },
  // 08: the credits by the waterfall
  credits: {
    stores: ['steam', 'iphone', 'ipad', 'android', 'android_tablet'],
    steps: [venue(4), `(() => { const g = window.vibe.game; g.cash = 1e15; g.tier = 8; g.lifetime = 1e15; g.counts.coder = 25; g.counts.tester = 12; g.counts.drone = 8; g.stats.investors = 1; g.buyUpgrade('singularity'); })()`, 9000],
    after: async (page) => { await skip(page); },
  },

  // ---- key-art sources (no HUD) ----
  art_loft: {
    stores: ['hero', 'wide', 'tall', 'square'],
    steps: [venue(2), `window.vibe.game.cash = 2e6; window.vibe.game.lifetime = 9e6; window.vibe.game.tier = 3`, counts(14, 7, 4), piles(3000, 400, 200, 100), `window.vibe.game.wifiTier = 4; window.vibe.game.beltTier = 3`, 2500, look([-1.5, 7.2], [-6.5, -4.5], -0.04), 1200],
  },
  art_tower: {
    stores: ['hero', 'wide', 'tall', 'square'],
    steps: [venue(4), `window.vibe.game.cash = 9e12; window.vibe.game.lifetime = 3e14; window.vibe.game.stats.shipped = 3e14; window.vibe.game.tier = 7`, counts(60, 30, 20), piles(9e6, 2e6, 1e6, 5e5), `window.vibe.game.wifiTier = 9; window.vibe.game.beltTier = 9`, 3000, look([0, 7.5], [0, -6], -0.02), 1200],
  },
  art_credits: {
    stores: ['hero', 'wide', 'tall', 'square'],
    steps: [venue(4), `(() => { const g = window.vibe.game; g.cash = 1e15; g.tier = 8; g.lifetime = 1e15; g.counts.coder = 25; g.counts.tester = 12; g.counts.drone = 8; g.buyUpgrade('singularity'); })()`, 8000],
    after: async (page) => { await skip(page); },
  },
};

// the skip button is hidden for the screenshots, so un-hide it to leave the credits
const skip = async (page) => { await page.evaluate(() => document.querySelector('.skip')?.click()); await page.waitForTimeout(600); await page.evaluate(() => document.querySelector('.sheet.finale .go')?.click()); await page.waitForTimeout(300); };

// the curtain is the moving-day fade; at phone resolutions software GL never gets past it in time
const HIDE_HINTS = `.hint, .toasts, .floaters, .credits .skip, .curtain { display: none !important; }`;
// key art: the game's own credits mode hides the HUD (adding the class by hand sticks until Angular flips it)
const HIDE_HUD = `.hint, .credits, .overlay .vision, .overlay .crosshair, .bodyframe { display: none !important; }`;

(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ARGS });
  const perf = {};
  for (const [dev, spec] of Object.entries(DEVICES)) {
    if (ONLY.length && !ONLY.includes(dev)) continue;
    // numbering follows the full list for the device, so a partial re-shoot keeps its file names
    const scenes = Object.entries(SCENES).filter(([, s]) => s.stores.includes(dev)).map((e, i) => [...e, i + 1]).filter(([name]) => !SCENES_ONLY.length || SCENES_ONLY.includes(name));
    if (!scenes.length) continue;
    const ctx = await browser.newContext({ viewport: { width: spec.w, height: spec.h }, deviceScaleFactor: spec.dpr, isMobile: spec.w < 900, hasTouch: spec.w < 900 });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(URL);
    await page.waitForTimeout(1200);
    await page.click('.go');
    await page.waitForTimeout(800);
    await page.addStyleTag({ content: spec.hud ? HIDE_HINTS : HIDE_HINTS + HIDE_HUD });
    if (!spec.hud) await page.evaluate(() => document.querySelector('.app')?.classList.add('cinematic'));
    for (const [name, scene, n] of scenes) {
      for (const step of scene.steps) {
        if (typeof step === 'number') await page.waitForTimeout(step);
        else if (typeof step === 'function') await step(page);
        else await page.evaluate(step);
      }
      // software GL crawls at phone resolutions: settle the animations without rendering, then take one frame
      await page.evaluate(() => { const w = window.vibe.world; for (let i = 0; i < 120; i++) w.update(1 / 30); }).catch(() => {});
      const dir = path.join(OUT, dev);
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `${String(n).padStart(2, '0')}-${name}.png`);
      await page.screenshot({ path: file, timeout: 240000 });
      if (dev === 'steam') perf[name] = await page.evaluate(() => ({ ...window.vibe.world.perf, objects: window.vibe.world.scene.children.length }));
      console.log(dev, file.split('/').pop(), spec.w * spec.dpr + 'x' + spec.h * spec.dpr);
      if (scene.after) await scene.after(page);
    }
    if (errors.length) console.log('  errors:', errors.slice(0, 3).join(' | '));
    await ctx.close();
  }
  fs.writeFileSync(path.join(OUT, 'perf.json'), JSON.stringify(perf, null, 2));
  console.log('perf (software GL, so fps is a floor):', perf);
  await browser.close();
})();
