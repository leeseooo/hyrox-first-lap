// Real-game captures of the lane judges from the running dev server (dev build exposes window.__three).
// Usage: node art/p6-judges/shots.mjs [baseUrl] [stations]   e.g. 7,13,0,4,1,2,5
// Holds Space on a station and saves a frame each time something is said (count, NO REP, distance).
// The PNGs go to art/p6-judges/shots/ and are not committed.
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const baseUrl = process.argv[2] ?? 'http://localhost:5194/?art=v2';
const picks = (process.argv[3] ?? '7,3,6,0,4').split(',').map(Number);
const out = new URL('./shots/', import.meta.url);
await mkdir(out, { recursive: true });
const executablePath =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const NAMES = ['ski', 'push', 'pull', 'burpee', 'row', 'carry', 'lunge', 'wall'];

const browser = await chromium.launch({ executablePath });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' });
page.on('console', (m) => m.type() === 'error' && console.log('console', m.text().slice(0, 200)));
page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 300)));
await page.addInitScript(() => localStorage.setItem('first-lap-language', 'ko'));
await page.goto(baseUrl);
await page.waitForFunction(() => window.__three && window.hyrox?.getState, null, {
  timeout: 120000,
});
await page.locator('#experience').scrollIntoViewIfNeeded();
await page.waitForTimeout(5000);

const said = () =>
  page.evaluate(() => {
    const slots = window.__three.labels.slots,
      list = [];
    for (const [key, slot] of slots)
      if (key.startsWith('judge-') && slot.mesh.visible) list.push(`${key}:${slot.text}`);
    return list;
  });

for (const j of picks) {
  await page.evaluate((n) => window.hyrox.selectPhase(n), j * 2 + 1);
  await page.evaluate(() => document.activeElement?.blur());
  await page.waitForTimeout(1800);
  await page.screenshot({ path: new URL(`${NAMES[j]}_idle.png`, out).pathname });
  await page.keyboard.down('Space');
  const seen = new Set();
  const start = Date.now();
  let shots = 0;
  while (Date.now() - start < 40000 && shots < 16) {
    const now = await said();
    const fresh = now.filter((k) => !seen.has(k));
    if (fresh.length) {
      now.forEach((k) => seen.add(k));
      await page.waitForTimeout(120);
      await page.screenshot({
        path: new URL(
          `${NAMES[j]}_${String(shots).padStart(2, '0')}_${fresh[0].replace(/[^\w]+/g, '-')}.png`,
          out,
        ).pathname,
      });
      shots++;
    } else if (shots === 0 && Date.now() - start > 2500) {
      await page.screenshot({ path: new URL(`${NAMES[j]}_work.png`, out).pathname });
      shots++;
    }
    await page.waitForTimeout(90);
  }
  await page.keyboard.up('Space');
  console.log(NAMES[j], 'saw', [...seen].join(' '));
}
await browser.close();
