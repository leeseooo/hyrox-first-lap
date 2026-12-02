// Fixed-camera screenshots of the hall from the running dev server (dev build exposes window.__three).
// Usage: node art/p4-hall/shots.mjs [tag] [baseUrl]
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const tag = process.argv[2] ?? 'c1';
const baseUrl = process.argv[3] ?? 'http://localhost:5191/?art=v2';
const out = new URL(`./ingame/${tag}/`, import.meta.url);
await mkdir(out, { recursive: true });
const executablePath =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
// name, eye [x,y,z], look-at [x,y,z], fov
const VIEWS = [
  ['lane_ski', [-28, 1.68, 24], [-28, 1.2, -10], 72],
  ['lane_ski_down', [-28, 4.5, 25], [-28, 0, 6], 72],
  ['lane_wall', [20, 1.68, 24], [20, 1.4, -10], 72],
  ['aisle_west', [-10, 1.68, 24], [-44, 3.5, 24], 72],
  ['sign_close', [-24, 3.5, 6], [-28, 5.0, -12], 55],
  ['truss_up', [-12, 1.68, 18], [-12, 6.6, -6], 72],
  ['finish', [40, 1.68, -4], [40, 2.2, -24], 72],
  ['back_wall', [0, 1.68, 20], [0, 3.6, -34], 72],
  ['overview', [0, 28, 60], [0, 0, -4], 50, true],
  ['corner', [-48, 5, 30], [0, 2, -10], 60, true],
  ['lane_lit', [-28, 3, 24], [-28, 0, 2], 60, true],
];
const browser = await chromium.launch({ executablePath });
for (const [device, viewport, scale] of [
  ['desktop', { width: 1440, height: 900 }, 1],
  ['mobile', { width: 390, height: 844 }, 2],
]) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: scale });
  page.on(
    'console',
    (m) =>
      ['error', 'warning'].includes(m.type()) && console.log('console', m.text().slice(0, 160)),
  );
  page.on('requestfailed', (r) => console.log('failed', r.url()));
  page.on('response', (r) => r.status() >= 400 && console.log('http', r.status(), r.url()));
  await page.addInitScript(() => localStorage.setItem('first-lap-language', 'ko'));
  await page.goto(baseUrl);
  await page.waitForFunction(() => window.__three && window.hyrox?.getState);
  await page.locator('#experience').scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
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
        window.hyrox.selectPhase?.(window.hyrox.getState().phase);
      },
      { eye, at, fov, lit },
    );
    await page.waitForTimeout(500);
    const info = await page.evaluate(() => {
      const r = window.__three.renderer.info;
      return { calls: r.render.calls, tris: r.render.triangles };
    });
    await page
      .locator('canvas')
      .first()
      .screenshot({ path: new URL(`${device}_${name}.png`, out).pathname });
    if (device === 'desktop') console.log(name, JSON.stringify(info));
  }
  // The real game camera at several phases: triangle and draw call load.
  await page.evaluate(() => {
    window.__view = null;
    window.__three.scene.fog = window.__fog;
    window.__amb.visible = false;
  });
  for (const p of [0, 1, 2, 4, 7, 10, 14, 15]) {
    await page.evaluate((n) => {
      window.hyrox.selectPhase(n);
      window.__three.dirty = true;
    }, p);
    await page.waitForTimeout(500);
    const info = await page.evaluate(() => {
      const r = window.__three.renderer.info;
      return { calls: r.render.calls, tris: r.render.triangles };
    });
    await page
      .locator('canvas')
      .first()
      .screenshot({ path: new URL(`${device}_game${p}.png`, out).pathname });
    if (device === 'desktop') console.log('game', p, JSON.stringify(info));
  }
  await page.close();
}
await browser.close();
