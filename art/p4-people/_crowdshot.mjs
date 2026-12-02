// One-off: a close crowd shot at the finish. node art/p4-people/_crowdshot.mjs <tag>
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';
const tag = process.argv[2] ?? 'crowd';
const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
});
const page = await browser.newPage({ viewport: { width: 1200, height: 700 } });
await page.addInitScript(() => localStorage.setItem('first-lap-language', 'ko'));
await page.goto('http://localhost:5192/?art=v2');
await page.waitForFunction(() => window.hyrox?.getState && window.__three);
await page.locator('#experience').scrollIntoViewIfNeeded();
await page.evaluate(() => window.hyrox.setDivision('men-single'));
await page.evaluate(() => window.hyrox.selectPhase(14));
await page.keyboard.down('Space');
await page
  .waitForFunction(() => window.hyrox.getState().kind === 'complete', null, { timeout: 120000 })
  .catch(() => {});
await page.keyboard.up('Space');
const dir = new URL(`./ingame/${tag}/`, import.meta.url);
await mkdir(dir, { recursive: true });
const shots = {
  a: [34, 1.7, -9, -62, -4],
  b: [37, 1.5, -12, -75, -2],
  c: [30, 3.2, -14, -80, -12],
};
for (const [name, [x, y, z, yaw, pitch]] of Object.entries(shots)) {
  await page.evaluate(
    ([x, y, z, yaw, pitch]) => {
      const t = window.__three,
        r = t.renderer;
      if (!r.__orig) {
        r.__orig = r.render.bind(r);
      }
      r.render = (s, c) => {
        c.position.set(x, y, z);
        c.rotation.set((pitch * Math.PI) / 180, (yaw * Math.PI) / 180, 0);
        c.fov = 60;
        c.updateProjectionMatrix();
        r.__orig(s, c);
      };
      t.dirty = true;
    },
    [x, y, z, yaw, pitch],
  );
  await page.waitForTimeout(900);
  await page.locator('.arena').screenshot({ path: new URL(`${name}.png`, dir).pathname });
}
await browser.close();
