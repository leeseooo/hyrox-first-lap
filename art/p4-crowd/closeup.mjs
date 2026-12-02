// Crowd close-ups at fixed animation times: node art/p4-crowd/closeup.mjs <tag> [cheer 0..1]
// Output: art/p4-crowd/ingame/<tag>/close_<t>.png (gitignored)
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const tag = process.argv[2] ?? 'k1';
const cheer = Number(process.argv[3] ?? 1);
const base = process.argv[4] ?? 'http://localhost:5175/?art=v2';
const out = new URL(`./ingame/${tag}/`, import.meta.url);
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
});
const page = await browser.newPage({ viewport: { width: 1200, height: 700 } });
page.on(
  'console',
  (m) => ['error', 'warning'].includes(m.type()) && console.log('console', m.text().slice(0, 200)),
);
page.on('pageerror', (e) => console.log('pageerror', String(e).slice(0, 200)));
await page.goto(base);
await page.waitForFunction(() => window.__three && window.hyrox?.getState);
await page.locator('#experience').scrollIntoViewIfNeeded();
await page.waitForTimeout(2500);
await page.evaluate((c) => {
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
      window.__crowd.cheer = c;
      window.__crowd.update(camera, c > 0.6);
      window.__boards?.update?.(camera);
    }
    original(scene, camera);
  };
  const style = document.createElement('style');
  style.textContent = '.arena > *:not(canvas) { display: none !important; }';
  document.head.append(style);
}, cheer);
const VIEW = JSON.parse(process.env.VIEW ?? '{"eye":[36.5,1.9,-15],"at":[45,2.2,-19],"fov":55}');
for (const time of [0.0, 0.4, 0.8, 1.2]) {
  await page.evaluate(
    ([v, t]) => {
      window.__view = v;
      window.__crowd.freeze = t;
      window.__three.dirty = true;
      window.hyrox.selectPhase?.(window.hyrox.getState().phase);
    },
    [VIEW, time],
  );
  await page.waitForTimeout(500);
  await page
    .locator('canvas')
    .first()
    .screenshot({ path: new URL(`close_${time}.png`, out).pathname });
}
await browser.close();
