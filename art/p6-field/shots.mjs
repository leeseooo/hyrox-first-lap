// Field screenshots from the running dev server (dev build exposes window.__three).
// Usage: node art/p6-field/shots.mjs [tag] [baseUrl] [names...]
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { buildField, stateAt } from '../../src/race/field.js';

const tag = process.argv[2] ?? 's1';
const baseUrl = process.argv[3] ?? 'http://localhost:5193/?art=v2';
const only = process.argv.slice(4);
const nofield = process.env.NOFIELD === '1';
const probe = process.env.PROBE === '1';
const out = new URL(`./shots/${tag}/`, import.meta.url);
await mkdir(out, { recursive: true });
const executablePath =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
// name, eye, look-at, fov, field time, phase of the player (null = keep)
const VIEWS = [
  ['run_close', [-47, 1.7, 33], [-40, 1.2, 26], 60, 2.5, 0, true],
  ['run_close2', [-30, 1.6, 20], [-34, 1.2, 25], 60, 3.5, 0, true],
  ['run_start', [-50, 1.7, 31], [-30, 1.4, 26], 72, 2.5, 0, true],
  ['run_back', [-46, 1.7, 30], [-20, 1.4, 25], 72, 1.5, 0],
  ['run_side', [0, 1.7, 31], [-8, 1.3, 26], 72, 20, 0],
  ['run_east', [30, 1.7, 29], [44, 1.3, -6], 72, 42, 0],
  ['run_player', null, null, 72, 35, 6],
  ['hall_early', [0, 28, 60], [0, 0, -4], 50, 20, 0, true],
  ['hall_mid', [0, 28, 60], [0, 0, -4], 50, 150, 0, true],
  ['hall_late', [0, 28, 60], [0, 0, -4], 50, 300, 0, true],
  ['st0_front', [-31, 1.7, 21], [-30, 1.2, 8], 72, 20, 1],
  ['st1_front', [-18, 1.7, 22], [-20, 1.2, 8], 72, 50, 3],
  ['st2_front', [-12, 1.7, 22], [-12, 1.2, 8], 72, 77, 5],
  ['st3_front', [-6, 1.7, 21], [-4, 1.2, 8], 72, 145, 7],
  ['st4_front', [2, 1.7, 21], [4, 1.2, 8], 72, 144, 9],
  ['st5_front', [10, 1.7, 21], [12, 1.2, 8], 72, 172, 11],
  ['st6_front', [18, 1.7, 21], [20, 1.2, 8], 72, 185, 13],
  ['st7_front', [30, 1.7, 21], [32, 2.4, 8], 72, 235, 15],
  ['wb_close', [35, 1.7, 19.5], [32, 2, 14.9], 60, 235, 15, true],
  ['lane_close', [-8, 1.5, 11], [-8, 0.8, 6.6], 60, 145, 7, true],
  ['st3_from_front', [-8, 1.7, 2], [-8, 1.2, 14], 72, 145, 7],
  ['st1_side', [-14, 1.5, 15], [-23, 1.0, 11], 66, 50, 3],
  ['st5_side', [20, 1.5, 15], [10, 1.0, 11], 66, 172, 11],
  ['st7_wall', [32, 1.7, 22], [32, 2.6, 11], 66, 235, 15],
  ['st7_oblique', [38, 2.2, 18], [29, 2.0, 10], 66, 235, 15],
  ['finish_pen', [40, 1.7, -4], [40, 1.4, -24], 72, 560, 15],
  ['finish_pen2', [34, 2.4, -10], [41, 1.2, -23], 66, 600, 15],
];
// A camera that sits at an offset from athlete `id` at time `time`, looking at their chest.
const field = buildField(7, 12);
function chase(name, id, time, [dx, dy, dz], fov = 50, lit = true) {
  const [x, , z] = stateAt(field.athletes[id], time).pose.root;
  return [name, [x + dx, dy, z + dz], [x, 1.1, z], fov, time, 0, lit];
}
for (const v of [
  chase('chase_run_a', 4, 40, [3, 1.5, 0]),
  chase('chase_run_b', 4, 40, [0, 1.3, 3]),
  chase('chase_run_c', 5, 40, [-2.5, 1.4, 1.5]),
  chase('chase_run_d', 7, 40.4, [2.5, 1.2, -2]),
  chase('chase_work_a', 2, 40, [2.5, 1.4, 2.5]),
])
  VIEWS.unshift(v);
const browser = await chromium.launch({ executablePath });
for (const [device, viewport, scale] of [['desktop', { width: 1280, height: 800 }, 1]]) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: scale });
  page.on(
    'console',
    (m) =>
      ['error', 'warning'].includes(m.type()) && console.log('console', m.text().slice(0, 200)),
  );
  page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 300)));
  await page.addInitScript(() => localStorage.setItem('first-lap-language', 'ko'));
  if (probe) await page.addInitScript(() => (window.__probe = true));
  await page.goto(baseUrl);
  await page.waitForFunction(() => window.__three && window.hyrox?.getState);
  await page.locator('#experience').scrollIntoViewIfNeeded();
  await page.waitForTimeout(2500);
  await page.evaluate(() => {
    const t = window.__three;
    t.field.reseed(7);
    const original = t.renderer.render.bind(t.renderer);
    t.renderer.render = (scene, camera) => {
      const v = window.__view;
      if (v?.eye) {
        camera.position.set(...v.eye);
        camera.lookAt(...v.at);
        camera.rotation.z = 0;
        camera.fov = v.fov;
        camera.updateProjectionMatrix();
      }
      original(scene, camera);
    };
    // The field culls by the camera it is handed: give it the free camera, and freeze its clock.
    const f = t.field;
    f.tick = () => {};
    const update = f.update.bind(f);
    f.update = (camera, s, profile) => {
      const v = window.__view;
      if (v?.eye) {
        camera.position.set(...v.eye);
        camera.lookAt(...v.at);
        camera.fov = v.fov;
        camera.updateProjectionMatrix();
      }
      if (v) f.time = v.time;
      if (window.__nofield) {
        for (const m of f.pool) m.begin();
        f.labels.begin();
        f.labels.end();
        f.layer.update([], camera);
        f.frame.visible = false;
      } else update(camera, s, profile);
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
  for (const [name, eye, at, fov, time, phase, lit] of VIEWS) {
    if (only.length && !only.includes(name)) continue;
    await page.evaluate(
      (v) => {
        window.__view = v;
        window.__nofield = v.nofield;
        window.__three.scene.fog = v.lit ? null : window.__fog;
        window.__amb.visible = Boolean(v.lit);
        window.hyrox.selectPhase?.(v.phase);
        window.__three.dirty = true;
      },
      { eye, at, fov, time, phase, lit, nofield },
    );
    await page.waitForTimeout(1400);
    await page.evaluate(() => (window.__three.dirty = true));
    await page.waitForTimeout(500);
    const info = await page.evaluate(() => {
      const r = window.__three.renderer.info.render;
      let extra = '';
      if (window.__probe) {
        const rows = [];
        for (const [k, m] of window.__three.field.layer.pools)
          if (m.visible)
            rows.push([k, m.count, Math.round(((m.geometry.index?.count ?? 0) / 3) * m.count)]);
        extra = ' ' + JSON.stringify(rows.sort((a, b) => b[2] - a[2]).slice(0, 6));
      }
      return `${r.triangles} tri ${r.calls} calls${extra}`;
    });
    console.log(name, info);
    await page
      .locator('canvas')
      .first()
      .screenshot({ path: new URL(`${device}_${name}.png`, out).pathname });
  }
  await page.close();
}
await browser.close();
