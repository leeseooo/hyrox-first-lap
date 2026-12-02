// Captures for the look pass (p6-look): station views from the game camera and fixed close views.
// Usage: node art/p6-look/shots.mjs <tag> [baseUrl] [stations|fixed|all]
// Output: art/p6-look/ingame/<tag>/*.png (gitignored)
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const tag = process.argv[2] ?? 'before';
const baseUrl = process.argv[3] ?? 'http://localhost:5202/';
const which = process.argv[4] ?? 'all';
const out = new URL(`./ingame/${tag}/`, import.meta.url);
await mkdir(out, { recursive: true });
const executablePath =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
// Fixed views: name, eye, look-at, fov
const VIEWS = JSON.parse(process.env.VIEWS ?? 'null') ?? [
  ['supply_8m', [-30, 1.68, 21], [-36, 1.0, 24.6], 72],
  ['supply_10m', [-26, 1.68, 21], [-36, 1.0, 24.6], 72],
  ['supply_exit_8m', [-44, 1.68, 23.4], [-36, 1.0, 24.6], 72],
];
const browser = await chromium.launch({ executablePath });
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
});
page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 200)));
await page.addInitScript(() => localStorage.setItem('first-lap-language', 'ko'));
await page.goto(baseUrl);
await page.waitForFunction(() => window.__three && window.hyrox?.getState);
await page.locator('#experience').scrollIntoViewIfNeeded();
await page.waitForTimeout(6000);
const stats = () =>
  page.evaluate(() => {
    const r = window.__three.renderer.info.render;
    return { calls: r.calls, tris: r.triangles };
  });
const shot = (name) =>
  page.locator('.arena').screenshot({ path: new URL(`${name}.png`, out).pathname });
const hide = () =>
  page.evaluate(() => {
    const style = document.createElement('style');
    style.textContent = '.arena > *:not(canvas) { display: none !important; }';
    document.head.append(style);
  });
await hide();
const log = [];
if (which !== 'fixed') {
  for (const phase of [1, 3, 5, 7, 9, 11, 13, 15]) {
    await page.evaluate((p) => window.hyrox.selectPhase(p), phase);
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(1800);
    await shot(`p${phase}`);
    log.push({ name: `p${phase}`, ...(await stats()) });
    if (process.env.HOLD) {
      // keep the push key down for a while, so the athlete is working with the kit in hand
      await page.keyboard.down('Space');
      await page.waitForTimeout(Number(process.env.HOLD));
      await shot(`h${phase}`);
      log.push({ name: `h${phase}`, ...(await stats()) });
      await page.keyboard.up('Space');
    }
    if (process.env.ZOOM) {
      // same eye and heading as the game camera, narrower lens: a close look at the equipment
      await page.evaluate((fov) => {
        const t = window.__three,
          c = t.camera,
          d = c.getWorldDirection(new c.position.constructor());
        window.__zoom = { fov, eye: c.position.toArray(), at: c.position.clone().add(d).toArray() };
      }, Number(process.env.ZOOM));
      await page.evaluate(() => {
        if (!window.__zoomHook) {
          const t = window.__three,
            original = t.renderer.render.bind(t.renderer);
          t.renderer.render = (scene, camera) => {
            const z = window.__zoomOn && window.__zoom;
            if (z) {
              const f = camera.fov;
              camera.fov = z.fov;
              camera.updateProjectionMatrix();
              original(scene, camera);
              camera.fov = f;
              camera.updateProjectionMatrix();
              return;
            }
            original(scene, camera);
          };
          window.__zoomHook = true;
        }
        window.__zoomOn = true;
        window.__three.dirty = true;
      });
      await page.waitForTimeout(500);
      await shot(`z${phase}`);
      await page.evaluate(() => (window.__zoomOn = false));
    }
  }
}
if (which !== 'stations') {
  await page.evaluate(() => {
    const t = window.__three;
    const original = t.renderer.render.bind(t.renderer);
    t.renderer.render = (scene, camera) => {
      const v = window.__view;
      if (v) {
        camera.position.set(...v.eye);
        camera.lookAt(...v.at);
        camera.rotation.z = 0;
        camera.fov = v.fov;
        camera.updateProjectionMatrix();
        window.__crowd?.update(camera, false);
      }
      original(scene, camera);
    };
  });
  for (const [name, eye, at, fov] of VIEWS) {
    await page.evaluate(
      (v) => {
        window.__view = v;
        window.__three.dirty = true;
      },
      { eye, at, fov },
    );
    await page.waitForTimeout(700);
    await shot(name);
    log.push({ name, ...(await stats()) });
  }
}
console.log(JSON.stringify(log));
await browser.close();
