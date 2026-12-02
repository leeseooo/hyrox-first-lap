// First-person captures along the run and travel routes, from the running dev server.
// The camera is placed from participantPose, so the picture is exactly what the player sees.
// Usage: node art/p6-path/shots.mjs <tag> [baseUrl]
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const tag = process.argv[2] ?? 'after';
const baseUrl = process.argv[3] ?? 'http://localhost:5192/?art=v2';
const out = new URL(`./${tag}/`, import.meta.url);
await mkdir(out, { recursive: true });
const executablePath =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
// name, kind, station index, progress
const VIEWS = [
  ['run_south_bench', 'run', 0, 0.064],
  ['run_east_chute', 'run', 0, 0.44],
  ['run_corner_fence', 'run', 0, 0.5],
  ['run_stand', 'run', 0, 0.53],
  ['enter_s5_bench', 'enter', 4, 0.3],
  ['handoff_s3_post', 'handoff', 2, 0.88],
];
const browser = await chromium.launch({ executablePath });
for (const [device, viewport, scale] of [
  ['desktop', { width: 1440, height: 900 }, 1],
  ['mobile', { width: 390, height: 844 }, 2],
]) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: scale });
  await page.addInitScript(() => localStorage.setItem('first-lap-language', 'ko'));
  await page.goto(baseUrl);
  await page.waitForFunction(() => window.__three && window.hyrox?.getState);
  await page.locator('#experience').scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
  await page.evaluate(() => {
    const t = window.__three,
      original = t.renderer.render.bind(t.renderer);
    t.renderer.render = (scene, camera) => {
      const v = window.__view;
      if (v) {
        camera.position.set(...v.eye);
        camera.lookAt(...v.at);
        camera.rotation.z = 0;
      }
      original(scene, camera);
    };
    const style = document.createElement('style');
    style.textContent = '.arena > *:not(canvas) { display: none !important; }';
    document.head.append(style);
  });
  for (const [name, kind, i, progress] of VIEWS) {
    const view = await page.evaluate(
      async ({ kind, i, progress }) => {
        const pose = await import('/src/race/pose.js'),
          base = { reduced: false, route: null, profile: { targetHeight: 3 } },
          at = (phase, p, phaseTime, mode = phase % 2 ? 'workout' : 'run') =>
            pose.participantPose({ ...base, phase, mode, progress: p, phaseTime });
        let p;
        if (kind === 'run') p = at(i * 2, progress, progress * 100, 'run');
        else {
          const phase = i * 2 + 1,
            from = kind === 'enter' ? at(i * 2, 1, 0, 'run') : at(phase, 0.5, 40),
            to =
              kind === 'enter'
                ? at(phase, 0, 0)
                : pose.watchPose({ ...base, mode: 'partner', phase, progress: 0.5, phaseTime: 0 }),
            route = pose.makeRoute(from, to, pose.travelKnots(kind, from.eye, to.eye, i));
          p = pose.participantPose({
            ...base,
            route,
            mode: kind,
            phase,
            progress,
            phaseTime: progress * 20,
          });
        }
        const [x, y, z] = p.eye,
          cp = Math.cos(p.pitch);
        const v = {
          eye: p.eye,
          at: [
            x - Math.sin(p.yaw) * cp * 5,
            y + Math.sin(p.pitch) * 5,
            z - Math.cos(p.yaw) * cp * 5,
          ],
        };
        window.__view = v;
        window.__three.dirty = true;
        return v;
      },
      { kind, i, progress },
    );
    await page.waitForTimeout(500);
    await page
      .locator('canvas')
      .first()
      .screenshot({ path: new URL(`${device}_${name}.png`, out).pathname });
    console.log(device, name, view.eye.map((n) => n.toFixed(1)).join(' '));
  }
  await page.close();
}
await browser.close();
