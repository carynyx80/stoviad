// Renders the brand-kit PNGs from src/*.html with Playwright (Chromium).
//   node render.cjs            re-render every PNG
//   node render.cjs launch     re-render only the named sources (banner, launch, comeback, lockup, profile)
const { chromium } = require('playwright');
const { pathToFileURL } = require('node:url');
const { join } = require('node:path');

const here = __dirname;
const jobs = {
  'stoxhome-about-16x9': [['stoxhome/stoxhome-about-1600x900.png', 1600, 900, 1], ['stoxhome/stoxhome-about-3200x1800.png', 1600, 900, 2]],
  'stoxhome-about-5x2': [['stoxhome/stoxhome-about-1500x600.png', 1500, 600, 1], ['stoxhome/stoxhome-about-3000x1200.png', 1500, 600, 2]],
  'stoxhome-tech-banner-5x2': [['stoxhome/stoxhome-tech-banner-1500x600.png', 1500, 600, 1], ['stoxhome/stoxhome-tech-banner-3000x1200.png', 1500, 600, 2]],
  'stoxhome-tech-banner-16x9': [['stoxhome/stoxhome-tech-banner-1600x900.png', 1600, 900, 1], ['stoxhome/stoxhome-tech-banner-3200x1800.png', 1600, 900, 2]],
  'stoxhome-tech': [['stoxhome/stoxhome-tech-post-1600x900.png', 1600, 900, 1], ['stoxhome/stoxhome-tech-post-3200x1800.png', 1600, 900, 2]],
  'stoxhome-launch': [['stoxhome/stoxhome-launch-post-1600x900.png', 1600, 900, 1], ['stoxhome/stoxhome-launch-post-3200x1800.png', 1600, 900, 2]],
  'stoxhome-banner-5x2': [['stoxhome/stoxhome-banner-5x2in-1500x600.png', 1500, 600, 1], ['stoxhome/stoxhome-banner-5x2in-3000x1200.png', 1500, 600, 2]],
  'stoxhome-banner': [['stoxhome/stoxhome-x-header-1500x500.png', 1500, 500, 1], ['stoxhome/stoxhome-x-header-3000x1000.png', 1500, 500, 2]],
  banner: [['stovia-x-banner-1500x500.png', 1500, 500, 1], ['stovia-x-banner-3000x1000.png', 1500, 500, 2]],
  launch: [['stovia-launch-1600x900.png', 1600, 900, 1], ['stovia-launch-3200x1800.png', 1600, 900, 2]],
  comeback: [['stovia-comeback-1600x900.png', 1600, 900, 1], ['stovia-comeback-3200x1800.png', 1600, 900, 2]],
  lockup: [['stovia-logo-lockup.png', 1200, 400, 2]],
  profile: [['stovia-profile-400.png', 400, 400, 1], ['stovia-profile-800.png', 400, 400, 2]],
};
async function main() {
const only = process.argv.slice(2);
const browser = await chromium.launch();
try {
  for (const [src, outs] of Object.entries(jobs)) {
    if (only.length && !only.includes(src)) continue;
    for (const [file, width, height, scale] of outs) {
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
      await page.goto(pathToFileURL(join(here, 'src', `${src}.html`)).href, { waitUntil: 'networkidle' });
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: join(here, file), clip: { x: 0, y: 0, width, height } });
      await page.close();
      console.log(`${file}  ${width * scale}x${height * scale}`);
    }
  }
} finally {
  await browser.close();
}
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
