// Fixed-camera screenshots plus triangle and draw-call counts from the running dev server (DEV build
// exposes window.__three). Usage: node art/p4-crowd/shots.mjs [tag] [baseUrl] [devices]
// Output: art/p4-crowd/ingame/<tag>/<device>_<view>.png (gitignored) and a console table.
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const tag = process.argv[2] ?? 'c1';
const baseUrl = process.argv[3] ?? 'http://localhost:5175/?art=v2';
const only = (process.argv[4] ?? 'desktop,mobile').split(',');
const out = new URL(`./ingame/${tag}/`, import.meta.url);
await mkdir(out, { recursive: true });
const executablePath =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
// name, eye [x,y,z], look-at [x,y,z], fov, lit (bright overview light, no fog)
const VIEWS = [
  ['finish_run', [40, 1.68, -2], [40, 2.0, -24], 72],
  ['finish_close', [40, 1.68, -12], [46, 1.6, -20], 70],
  ['finish_left', [40, 1.68, -12], [34, 1.6, -20], 70],
  ['stand_front', [34, 2.2, -9], [47, 1.8, -19], 60],
  ['stand_overview', [24, 9, 0], [42, 0.5, -20], 55, true],
  ['led_back', [28, 1.68, -6], [40, 3.8, -34], 70],
  ['ad_boards', [34, 1.4, -6], [37.2, 1.0, -26], 45],
  ['burpee_start', [-4, 1.68, 17.5], [-4, 0.4, 0], 72],
  ['burpee_down', [-4, 1.0, 13], [-4, 0.0, 0], 72],
  ['burpee_mat_top', [-4, 7, 12], [-4, 0, 3], 55, true],
  ['hall_overview', [0, 28, 60], [0, 0, -4], 50, true],
];
const PHASES = (process.env.PHASES ?? '0,1,2,7,10,14,15').split(',').map(Number);
const browser = await chromium.launch({ executablePath });
for (const [device, viewport, scale] of [
  ['desktop', { width: 1440, height: 900 }, 1],
  ['mobile', { width: 390, height: 844 }, 2],
].filter(([d]) => only.includes(d))) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: scale });
  page.on(
    'console',
    (m) =>
      ['error', 'warning'].includes(m.type()) && console.log('console', m.text().slice(0, 200)),
  );
  page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 200)));
  page.on('requestfailed', (r) => console.log('failed', r.url()));
  page.on('response', (r) => r.status() >= 400 && console.log('http', r.status(), r.url()));
  await page.addInitScript(() => localStorage.setItem('first-lap-language', 'ko'));
  await page.goto(baseUrl);
  await page.waitForFunction(() => window.__three && window.hyrox?.getState);
  await page.locator('#experience').scrollIntoViewIfNeeded();
  await page.waitForTimeout(2500);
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
        // the game culled its crowd against the real camera; do it again for this view
        window.__crowd?.update(camera, window.__crowd.cheer > 0.6);
        window.__boards?.update?.(camera);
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
  const measure = () =>
    page.evaluate(() => {
      const r = window.__three.renderer.info;
      return { calls: r.render.calls, tris: r.render.triangles };
    });
  for (const [name, eye, at, fov, lit] of VIEWS) {
    await page.evaluate(
      (v) => {
        window.__view = v;
        window.__three.scene.fog = v.lit ? null : window.__fog;
        window.__amb.visible = Boolean(v.lit);
        window.__three.dirty = true;
        window.hyrox.selectPhase?.(window.hyrox.getState().phase);
      },
      { eye, at, fov, lit },
    );
    await page.waitForTimeout(600);
    const info = await measure();
    await page
      .locator('canvas')
      .first()
      .screenshot({ path: new URL(`${device}_${name}.png`, out).pathname });
    if (device === 'desktop') console.log(name.padEnd(16), JSON.stringify(info));
  }
  await page.evaluate(() => {
    window.__view = null;
    window.__three.scene.fog = window.__fog;
    window.__amb.visible = false;
  });
  for (const p of PHASES) {
    await page.evaluate((n) => {
      window.hyrox.selectPhase(n);
      window.__three.dirty = true;
    }, p);
    await page.waitForTimeout(600);
    const info = await measure();
    await page
      .locator('canvas')
      .first()
      .screenshot({ path: new URL(`${device}_game${p}.png`, out).pathname });
    if (device === 'desktop') console.log('game', String(p).padEnd(11), JSON.stringify(info));
  }
  await page.close();
}
await browser.close();
