// Composes the store art from art.html + the key-art renders shots.js produced.
// usage: node art.js <shotsDir> <outDir>
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');

const SHOTS = path.resolve(process.argv[2]);
const OUT = path.resolve(process.argv[3]);
const PAGE = 'file://' + path.resolve(__dirname, 'art.html');
const src = (dev, name) => 'file://' + path.join(SHOTS, dev, name);

// [output path, width, height, kind, background render, transparent?]
const ART = [
  // Steam store (sizes from the Steamworks "Store graphical assets" page)
  ['steam/header_capsule_920x430.png', 920, 430, 'landscape', src('wide', '01-art_loft.png')],
  ['steam/small_capsule_462x174.png', 462, 174, 'small', src('wide', '01-art_loft.png')],
  ['steam/main_capsule_1232x706.png', 1232, 706, 'landscape', src('wide', '01-art_loft.png')],
  ['steam/vertical_capsule_748x896.png', 748, 896, 'portrait', src('tall', '01-art_loft.png')],
  ['steam/hero_capsule_3840x1240.png', 3840, 1240, 'hero', src('hero', '02-art_tower.png')],
  ['steam/library_capsule_600x900.png', 600, 900, 'portrait', src('tall', '02-art_tower.png')],
  ['steam/library_header_920x430.png', 920, 430, 'landscape', src('wide', '02-art_tower.png')],
  ['steam/library_logo_1280x720.png', 1280, 720, 'logo', null, true],
  ['steam/page_background_1438x810.png', 1438, 810, 'background', src('wide', '03-art_credits.png')],
  ['steam/community_icon_184x184.png', 184, 184, 'icon', null],
  ['steam/client_icon_256.png', 256, 256, 'icon', null],
  // iOS
  ['ios/app_icon_1024x1024.png', 1024, 1024, 'icon', null],
  // Android
  ['android/icon_512x512.png', 512, 512, 'icon', null],
  ['android/feature_graphic_1024x500.png', 1024, 500, 'feature', src('wide', '01-art_loft.png')],
  // the web build
  ['web/icon_512.png', 512, 512, 'icon', null],
  ['web/icon_192.png', 192, 192, 'icon', null],
  ['web/apple_touch_icon_180.png', 180, 180, 'icon', null],
  ['web/favicon_48.png', 48, 48, 'icon', null],
  ['web/favicon_32.png', 32, 32, 'icon', null],
  ['web/favicon_16.png', 16, 16, 'icon', null],
  // a social / press image
  ['press/key_art_1920x1080.png', 1920, 1080, 'landscape', src('wide', '01-art_loft.png')],
];

(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--font-render-hinting=none', '--allow-file-access-from-files'] });
  for (const [file, w, h, kind, bg, transparent] of ART) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await page.goto(`${PAGE}?kind=${kind}${bg ? '&bg=1' : ''}`);
    await page.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 15000 }).catch(() => {});
    // the render goes in as a data URI: file:// backgrounds are unreliable from a file:// page
    if (bg) {
      const data = 'data:image/png;base64,' + fs.readFileSync(bg.replace('file://', '')).toString('base64');
      await page.evaluate((d) => { for (const el of document.querySelectorAll('.bg')) el.style.backgroundImage = `url(${d})`; }, data);
      await page.waitForTimeout(600);
    }
    await page.waitForTimeout(300);
    const out = path.join(OUT, file);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    await page.screenshot({ path: out, omitBackground: !!transparent });
    console.log(file);
    await ctx.close();
  }
  await browser.close();
})();
