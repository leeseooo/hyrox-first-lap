// Frame time under a slow CPU or a software GPU (docs/art-bible.md, section 7: 60 fps desktop, 45 fps
// = 22 ms mobile). This is NOT a real device: it only stretches this machine's cost, see
// art/p5-integration/qa.md for what the numbers can and cannot say.
//
// Usage: node scripts/frame-budget.js [url] [--cond=cpu4,cpu6,sw,sw4] [--device=desktop,mobile]
//                                     [--view=sled,wall,finish,hall] [--seconds=6] [--json=path]
//   url    dev server with ?art=v2 (the dev build exposes window.__three, which the fixed hall
//          camera and the triangle count need). Default http://localhost:5176/?art=v2
//   cond   cpu4 / cpu6: CDP Emulation.setCPUThrottlingRate 4 / 6 on the real GPU
//          sw: SwiftShader software rendering, no CPU throttle
//          sw4: SwiftShader plus CPU throttle 4
//   view   sled = phase 3 holding the push key, wall = phase 15 holding the key,
//          finish = the finish celebration, hall = fixed camera over the whole hall
//
// Per view it records the rAF interval (mean, p95, max, and how many frames passed 22 ms), the CPU
// time spent inside renderer.render, draw calls and triangles of the last frame.
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const opt = (name, fallback) =>
  args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const url = args.find((a) => !a.startsWith('--')) ?? 'http://localhost:5176/?art=v2';
const conds = opt('cond', 'cpu4,cpu6,sw,sw4').split(',');
const deviceNames = opt('device', 'desktop,mobile').split(',');
const viewNames = opt('view', 'sled,wall,finish,hall').split(',');
const seconds = Number(opt('seconds', 6));
const jsonOut = opt('json', null);
const executablePath =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const COND = {
  cpu4: { throttle: 4, software: false },
  cpu6: { throttle: 6, software: false },
  sw: { throttle: 1, software: true },
  sw4: { throttle: 4, software: true },
};
const DEVICES = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
  // pointer: coarse must match so the mobile quality tier is the one measured
  mobile: {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
  },
};
const HALL_VIEW = { eye: [0, 28, 60], at: [0, 0, -4], fov: 50 };

const instrument = () => {
  window.__fb = { frames: [], renders: [], on: false };
  let last = performance.now();
  const tick = (now) => {
    if (window.__fb.on) window.__fb.frames.push(now - last);
    // the game only draws when something moves; the fixed hall view has to ask for every frame
    if (window.__view && window.__three) window.__three.dirty = true;
    last = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};
const hookRender = () => {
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
    const start = performance.now();
    original(scene, camera);
    if (window.__fb.on) window.__fb.renders.push(performance.now() - start);
  };
};

const stats = (list, over = 22) => {
  const s = [...list].sort((a, b) => a - b);
  const at = (q) => s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0;
  const mean = s.reduce((a, b) => a + b, 0) / (s.length || 1);
  return {
    n: s.length,
    mean: +mean.toFixed(1),
    p95: +at(0.95).toFixed(1),
    max: +(s.at(-1) ?? 0).toFixed(1),
    over: s.filter((v) => v > over).length,
  };
};

async function measure(page, cdp, throttle) {
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  await page.evaluate(() => {
    window.__fb.frames.length = 0;
    window.__fb.renders.length = 0;
    window.__fb.on = true;
  });
  await page.waitForTimeout(seconds * 1000);
  const out = await page.evaluate(() => {
    window.__fb.on = false;
    const info = window.__three.renderer.info;
    return {
      frames: window.__fb.frames.slice(3),
      renders: window.__fb.renders.slice(3),
      calls: info.render.calls,
      tris: info.render.triangles,
      memory: { ...info.memory },
    };
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  return {
    frame: stats(out.frames),
    render: stats(out.renders),
    calls: out.calls,
    tris: out.tris,
    memory: out.memory,
  };
}

const results = [];
for (const cond of conds) {
  const { throttle, software } = COND[cond];
  const launchArgs = software
    ? [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist',
      ]
    : [];
  const browser = await chromium.launch({ executablePath, args: launchArgs });
  for (const device of deviceNames) {
    const page = await browser.newPage({ ...DEVICES[device], locale: 'ko-KR' });
    const cdp = await page.context().newCDPSession(page);
    await page.addInitScript(instrument);
    await page.addInitScript(() => localStorage.setItem('first-lap-language', 'ko'));
    await page.goto(url);
    await page.waitForFunction(() => window.__three && window.hyrox?.getState, null, {
      timeout: 120000,
    });
    const gpu = await page.evaluate(() => {
      const gl = window.__three.renderer.getContext();
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown';
    });
    await page.locator('#experience').scrollIntoViewIfNeeded();
    await page.evaluate(hookRender);
    // let the lazy files (roxzone, crowd, boards) arrive before measuring, so the load hitch is not in it
    await page.waitForTimeout(software ? 8000 : 4000);
    for (const view of viewNames) {
      await page.evaluate(() => (window.__view = null));
      let result;
      if (view === 'sled' || view === 'wall') {
        await page.evaluate((n) => window.hyrox.selectPhase(n), view === 'sled' ? 3 : 15);
        await page.evaluate(() => document.activeElement?.blur());
        await page.waitForTimeout(1500);
        await page.keyboard.down('Space');
        await page.waitForTimeout(1000);
        result = await measure(page, cdp, throttle);
        await page.keyboard.up('Space');
      } else if (view === 'hall') {
        await page.evaluate((v) => {
          window.hyrox.selectPhase(3);
          window.__view = v;
        }, HALL_VIEW);
        await page.waitForTimeout(1500);
        result = await measure(page, cdp, throttle);
      } else if (view === 'finish') {
        await page.evaluate(() => window.hyrox.selectPhase(15));
        await page.evaluate(() => document.activeElement?.blur());
        await page.keyboard.down('Space');
        const reached = await page
          .waitForFunction(
            () => ['celebrate', 'complete'].includes(window.hyrox.getState().kind),
            null,
            { timeout: 240000, polling: 500 },
          )
          .then(() => true)
          .catch(() => false);
        await page.keyboard.up('Space');
        if (!reached) {
          results.push({ cond, device, view, gpu, error: 'finish not reached' });
          continue;
        }
        await page.waitForTimeout(1500);
        result = await measure(page, cdp, throttle);
      }
      const row = { cond, device, view, gpu, ...result };
      results.push(row);
      console.log(
        `${cond.padEnd(5)} ${device.padEnd(8)} ${view.padEnd(7)} frame mean ${String(row.frame.mean).padStart(6)} p95 ${String(row.frame.p95).padStart(6)} max ${String(row.frame.max).padStart(6)} over22 ${String(row.frame.over).padStart(3)}/${row.frame.n}  render mean ${row.render.mean} max ${row.render.max}  calls ${row.calls} tris ${row.tris}`,
      );
    }
    await page.close();
  }
  await browser.close();
}
if (jsonOut) await writeFile(jsonOut, JSON.stringify({ url, seconds, results }, null, 2));
