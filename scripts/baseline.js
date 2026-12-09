// Captures the art baseline of a running build: every phase at four progress points on desktop
// and mobile, plus frame time and draw calls per phase. Used to compare before and after the
// 3D asset renewal (see docs/3d-asset-renewal-plan.md).
// Usage: node scripts/baseline.js [baseUrl] [tag]   (default: http://localhost:5173 v1)
// Output: art/baseline/<tag>/<device>/pPP-NN.png and art/baseline/<tag>/report.json
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const baseUrl = process.argv[2] ?? 'http://localhost:5173';
const tag = process.argv[3] ?? 'v1';
const only = process.env.PHASES?.split(',').map(Number);
const outDir = new URL(`../art/baseline/${tag}/`, import.meta.url);
const executablePath =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const TARGETS = [0, 0.25, 0.5, 0.75];
const DEVICES = {
  desktop: { viewport: { width: 1440, height: 900 }, scale: 1 },
  mobile: { viewport: { width: 390, height: 844 }, scale: 2 },
};

const browser = await chromium.launch({ executablePath });
const report = { tag, baseUrl, date: new Date().toISOString(), gpu: null, devices: {} };

// Counts draw calls and frame times from inside the page, without touching the game code.
const instrument = () => {
  window.__perf = { frames: [], draws: 0 };
  for (const name of [
    'drawElements',
    'drawArrays',
    'drawElementsInstanced',
    'drawArraysInstanced',
  ]) {
    for (const proto of [
      WebGLRenderingContext.prototype,
      window.WebGL2RenderingContext?.prototype,
    ]) {
      const original = proto?.[name];
      if (!original) continue;
      proto[name] = function (...args) {
        window.__perf.draws++;
        return original.apply(this, args);
      };
    }
  }
  let last = performance.now();
  const tick = (now) => {
    window.__perf.frames.push({ ms: now - last, draws: window.__perf.draws });
    window.__perf.draws = 0;
    last = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

const stats = (list) => {
  const sorted = [...list].sort((a, b) => a - b);
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
  const mean = sorted.reduce((a, b) => a + b, 0) / (sorted.length || 1);
  return { mean: +mean.toFixed(2), p95: +at(0.95).toFixed(2), max: +at(1).toFixed(2) };
};

for (const [device, { viewport, scale }] of Object.entries(DEVICES)) {
  const dir = new URL(`${device}/`, outDir);
  await mkdir(dir, { recursive: true });
  const page = await browser.newPage({ viewport, deviceScaleFactor: scale, locale: 'ko-KR' });
  await page.addInitScript(instrument);
  await page.addInitScript(() => localStorage.setItem('first-lap-language', 'ko'));
  await page.goto(new URL('/race', baseUrl).href);
  await page.waitForFunction(() => window.hyrox?.getState);
  report.gpu ??= await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown';
  });
  await page.locator('#experience').scrollIntoViewIfNeeded();
  const phases = [];
  for (let p = 0; p < 16; p++) {
    if (only && !only.includes(p)) continue;
    await page.evaluate((n) => window.hyrox.selectPhase(n), p);
    await page.evaluate(() => document.activeElement?.blur());
    await page.waitForTimeout(400);
    await page.evaluate(() => (window.__perf.frames.length = 0));
    const shots = [];
    for (const target of TARGETS) {
      if (target > 0) {
        await page.keyboard.down('Space');
        await page
          .waitForFunction((t) => window.hyrox.getState().progress >= t, target, { timeout: 90000 })
          .catch(() => {});
      }
      const name = `p${String(p).padStart(2, '0')}-${String(Math.round(target * 100)).padStart(2, '0')}.png`;
      // Only the 3D view, so the UI around it does not get in the way of comparing the art.
      await page.locator('.arena').screenshot({ path: new URL(name, dir).pathname });
      const state = await page.evaluate(() => window.hyrox.getState());
      shots.push({
        file: name,
        target,
        progress: +state.progress.toFixed(3),
        station: state.station,
      });
    }
    await page.keyboard.up('Space');
    const frames = await page.evaluate(() => window.__perf.frames.slice(5));
    phases.push({
      phase: p,
      station: shots[0].station,
      frameMs: stats(frames.map((f) => f.ms)),
      draws: stats(frames.map((f) => f.draws)),
      frames: frames.length,
      shots,
    });
    console.log(
      device,
      p,
      shots[0].station,
      JSON.stringify(phases.at(-1).frameMs),
      `draws ${phases.at(-1).draws.max}`,
    );
  }
  report.devices[device] = { viewport, scale, phases };
  await page.close();
}

await writeFile(new URL('report.json', outDir), JSON.stringify(report, null, 2));
await browser.close();
console.log(`Saved baseline to ${outDir.pathname}`);
