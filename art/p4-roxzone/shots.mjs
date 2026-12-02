// Screenshots of the Roxzone and finish from the running dev server (dev build exposes window.__three).
// Usage: node art/p4-roxzone/shots.mjs <tag> [baseUrl] [fixed|game|all]
// fixed: static cameras over the assets. game: the real camera at enter, exit, finish and celebrate.
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const tag = process.argv[2] ?? 'c1';
const baseUrl = process.argv[3] ?? 'http://localhost:5174/?art=v2';
const which = process.argv[4] ?? 'all';
const out = new URL(`./ingame/${tag}/`, import.meta.url);
await mkdir(out, { recursive: true });
const executablePath =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
// name, eye, look-at, fov, lit (bright ambient, no fog)
const VIEWS = [
  ['gate_in', [-28, 1.68, 29], [-28, 2.2, 20], 72],
  ['gate_in_lit', [-23, 3.2, 31], [-28, 1.4, 20], 55, true],
  ['gate_out', [-31, 1.68, 21], [-44, 2.0, 21], 72],
  ['gate_out_lit', [-33, 3.5, 30], [-40, 1.5, 21], 55, true],
  ['supply', [-30, 1.68, 28], [-36, 1.0, 21], 60],
  ['finish_front', [40, 1.68, -3], [40, 3.0, -20], 72],
  ['finish_lit', [34, 4.5, -8], [40, 2.4, -20], 55, true],
  ['finish_back', [40, 1.68, -26], [40, 3.0, -17], 72],
  ['finish_side', [30, 1.8, -20], [40, 2.4, -20], 60, true],
  ['barrier_close', [38.5, 1.4, -12], [43.5, 0.8, -17], 60],
  ['supply_close', [-24, 1.6, 29], [-24, 0.9, 24.6], 60],
  ['gate_in_close', [-28, 1.68, 27], [-28, 2.4, 23.2], 70],
  ['finish_wide', [40, 14, 8], [40, 0, -22], 55, true],
];
const browser = await chromium.launch({ executablePath });
const page = await browser.newPage({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
});
page.on(
  'console',
  (m) => ['error', 'warning'].includes(m.type()) && console.log('console', m.text().slice(0, 200)),
);
page.on('requestfailed', (r) => console.log('failed', r.url()));
page.on('response', (r) => r.status() >= 400 && console.log('http', r.status(), r.url()));
await page.addInitScript(() => localStorage.setItem('first-lap-language', 'ko'));
await page.goto(baseUrl);
await page.waitForFunction(() => window.__three && window.hyrox?.getState);
await page.locator('#experience').scrollIntoViewIfNeeded();
await page.waitForTimeout(2000);
const stats = () =>
  page.evaluate(() => {
    const r = window.__three.renderer.info.render;
    return { calls: r.calls, tris: r.triangles };
  });
const shot = (name) =>
  page.locator('.arena').screenshot({ path: new URL(`${name}.png`, out).pathname });
const log = [];

if (which !== 'game') {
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
      }
      original(scene, camera);
    };
    window.__fog = t.scene.fog;
    window.__amb = new (t.scene.children.find((c) => c.isHemisphereLight).constructor)(
      '#ffffff',
      '#808080',
      2.2,
    );
    window.__amb.visible = false;
    t.scene.add(window.__amb);
    const style = document.createElement('style');
    style.textContent = '.arena > *:not(canvas) { display: none !important; }';
    document.head.append(style);
  });
  for (const [name, eye, at, fov, lit] of VIEWS) {
    await page.evaluate(
      (v) => {
        window.__view = v;
        window.__three.scene.fog = v.lit ? null : window.__fog;
        window.__amb.visible = Boolean(v.lit);
        window.__three.dirty = true;
      },
      { eye, at, fov, lit },
    );
    await page.waitForTimeout(500);
    const s = await stats();
    log.push(['fixed', name, s]);
    await shot(`fixed_${name}`);
  }
  await page.evaluate(() => {
    window.__view = null;
    window.__three.scene.fog = window.__fog;
    window.__amb.visible = false;
    document.querySelector('style:last-of-type')?.remove();
  });
}

if (which !== 'fixed') {
  // Holds Space until the segment reaches each progress target, then captures.
  const sequence = async (label, targets) => {
    for (const target of targets) {
      if (target > 0) {
        await page.keyboard.down('Space');
        await page
          .waitForFunction((t) => window.hyrox.getState().progress >= t, target, { timeout: 90000 })
          .catch(() => {});
        await page.keyboard.up('Space');
      }
      await page.waitForTimeout(150);
      const s = await stats();
      const st = await page.evaluate(() => window.hyrox.getState());
      log.push([label, target, st.kind, +st.progress.toFixed(2), s]);
      await shot(`game_${label}_${String(Math.round(target * 100)).padStart(3, '0')}`);
    }
  };
  // Phase 0 run is skipped into the first Roxzone entry (lane 0), then #skip into the workout.
  await page.evaluate(() => window.hyrox.selectPhase(0));
  await page.evaluate(() => window.hyrox.skipRun());
  await sequence('enter', [0, 0.35, 0.7, 0.92]);
  await page.evaluate(() => document.getElementById('skip').click());
  await page.evaluate(() => document.getElementById('skip').click());
  await sequence('exit', [0, 0.3, 0.55, 0.85]);
  // Finish: jump to the last workout, skip it, then walk the finish straight.
  await page.evaluate(() => window.hyrox.selectPhase(15));
  await page.evaluate(() => document.getElementById('skip').click());
  await sequence('finish', [0, 0.35, 0.65, 0.9]);
  await page.evaluate(() => document.getElementById('skip').click());
  await page.waitForTimeout(500);
  await sequence('celebrate', [0, 0.4, 0.8]);
}
for (const l of log) console.log(JSON.stringify(l));
await browser.close();
