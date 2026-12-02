// In-game captures of the people renderer: node art/p4-people/ingame.mjs <tag> <division> <phases> <targets> [devices]
// e.g. node art/p4-people/ingame.mjs c1 mixed-doubles 1,3,5 0,0.5 desktop,mobile
// Needs `npx vite --port 5192`. Writes art/p4-people/ingame/<tag>/<device>/<division>-pPP-NN.png (not committed).
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const [
  tag = 'x',
  division = 'mixed-doubles',
  phaseArg = '1',
  targetArg = '0',
  deviceArg = 'desktop',
] = process.argv.slice(2);
const phases = phaseArg.split(',').map(Number),
  targets = targetArg.split(',').map((v) => (Number.isNaN(Number(v)) ? v : Number(v))),
  base = 'http://localhost:5192/?art=v2',
  DEVICES = {
    desktop: { viewport: { width: 1440, height: 900 }, scale: 1 },
    mobile: { viewport: { width: 390, height: 844 }, scale: 2 },
  };
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
});
for (const device of deviceArg.split(',')) {
  const { viewport, scale } = DEVICES[device],
    dir = new URL(`./ingame/${tag}/${device}/`, import.meta.url);
  await mkdir(dir, { recursive: true });
  const page = await browser.newPage({ viewport, deviceScaleFactor: scale, locale: 'ko-KR' });
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 160)));
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 160)));
  await page.addInitScript(() => localStorage.setItem('first-lap-language', 'ko'));
  await page.goto(base);
  await page.waitForFunction(() => window.hyrox?.getState && window.__three);
  await page.locator('#experience').scrollIntoViewIfNeeded();
  await page.evaluate((d) => window.hyrox.setDivision(d), division);
  for (const p of phases) {
    await page.evaluate((n) => window.hyrox.selectPhase(n), p);
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(900);
    for (const target of targets) {
      if (typeof target === 'string') {
        // 'partner:1.5' holds Space until the mode is reached, then waits that many seconds
        const [kind, wait = '1'] = target.split(':');
        await page.keyboard.down('Space');
        await page
          .waitForFunction((k) => window.hyrox.getState().kind === k, kind, { timeout: 90000 })
          .catch(() => {});
        await page.waitForTimeout(Number(wait) * 1000);
        await page.keyboard.up('Space');
      } else if (target > 0) {
        await page.keyboard.down('Space');
        await page
          .waitForFunction((t) => window.hyrox.getState().progress >= t, target, { timeout: 60000 })
          .catch(() => {});
        await page.keyboard.up('Space');
      }
      const name = `${division}-p${String(p).padStart(2, '0')}-${typeof target === 'string' ? target.replace(':', '_') : String(Math.round(target * 100)).padStart(2, '0')}.png`;
      await page.locator('.arena').screenshot({ path: new URL(name, dir).pathname });
      const info = await page.evaluate(() => {
        const r = window.__three.renderer.info.render;
        return { calls: r.calls, tris: r.triangles, mode: window.hyrox.getState().kind };
      });
      console.log(device, name, JSON.stringify(info));
    }
  }
  if (errors.length) console.log('ERRORS', [...new Set(errors)].slice(0, 6));
  await page.close();
}
await browser.close();
