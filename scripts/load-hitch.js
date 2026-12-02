// Finds the frames that hitch while the lazy files (roxzone, crowd, boards) arrive, and says what the
// time went to: shader compile, texture upload, buffer upload, or the render call itself.
//
// Usage: node scripts/load-hitch.js [url] [--cpu=4] [--limit=24] [--seconds=10] [--json=path]
//   url   dev server with ?art=v2 (the dev build exposes window.__three). Default http://localhost:5176/?art=v2
//   cpu   CDP CPU throttle rate while loading (default 1; use 4 to make a small hitch visible)
//   limit a frame longer than this many ms counts as a hitch (default 24)
//   --walk  after loading, visit all 16 phases for 1.5 s each (first view of every prop)
//   from  ignore frames earlier than this many ms after page start (boot, default 500)
//
// The GL calls are wrapped from inside the page, so nothing in the game changes. Times are CPU time
// spent in the call on the main thread; a GPU-side stall does not show up there.
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const opt = (name, fallback) =>
  args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const url = args.find((a) => !a.startsWith('--')) ?? 'http://localhost:5176/?art=v2';
const cpu = Number(opt('cpu', 1));
const limit = Number(opt('limit', 24));
const seconds = Number(opt('seconds', 10));
const from = Number(opt('from', 500));
const jsonOut = opt('json', null);
const walk = args.includes('--walk');
const device = opt('device', 'desktop');
const executablePath =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const instrument = () => {
  const bucket = { compile: 0, link: 0, params: 0, texture: 0, buffer: 0, other: 0 };
  const log = { frames: [], t0: performance.now() };
  window.__hitch = log;
  const wrap = (proto, name, key) => {
    const original = proto?.[name];
    if (!original) return;
    proto[name] = function (...a) {
      const start = performance.now();
      const result = original.apply(this, a);
      bucket[key] += performance.now() - start;
      return result;
    };
  };
  for (const proto of [WebGLRenderingContext.prototype, window.WebGL2RenderingContext?.prototype]) {
    wrap(proto, 'compileShader', 'compile');
    wrap(proto, 'linkProgram', 'link');
    wrap(proto, 'getProgramParameter', 'params');
    wrap(proto, 'getShaderParameter', 'params');
    for (const n of ['texImage2D', 'texSubImage2D', 'texStorage2D', 'generateMipmap'])
      wrap(proto, n, 'texture');
    for (const n of ['bufferData', 'bufferSubData']) wrap(proto, n, 'buffer');
  }
  let last = performance.now();
  const tick = (now) => {
    const entry = {
      at: Math.round(now - log.t0),
      ms: +(now - last).toFixed(1),
      ...Object.fromEntries(Object.entries(bucket).map(([k, v]) => [k, +v.toFixed(1)])),
    };
    log.frames.push(entry);
    for (const k of Object.keys(bucket)) bucket[k] = 0;
    last = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

const browser = await chromium.launch({ executablePath });
const page = await browser.newPage(
  device === 'mobile'
    ? {
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
        locale: 'ko-KR',
      }
    : { viewport: { width: 1440, height: 900 }, locale: 'ko-KR' },
);
const cdp = await page.context().newCDPSession(page);
await page.addInitScript(instrument);
await page.addInitScript(() => localStorage.setItem('first-lap-language', 'ko'));
await page.goto(url);
await page.waitForFunction(() => window.hyrox?.getState);
await page.locator('#experience').scrollIntoViewIfNeeded();
if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
await page.waitForTimeout(seconds * 1000);
if (walk) {
  // visit every phase once, so the first view of each prop and station shows up as a frame
  for (let p = 0; p < 16; p++) {
    await page.evaluate((n) => window.hyrox.selectPhase(n), p);
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.down('Space');
    await page.waitForTimeout(1500);
    await page.keyboard.up('Space');
  }
}
const data = await page.evaluate(() => ({
  frames: window.__hitch.frames,
  files: performance
    .getEntriesByType('resource')
    .filter((e) => /\/models\/(crowd|boards|roxzone|people)\//.test(e.name))
    .map((e) => ({
      file: new URL(e.name).pathname,
      done: Math.round(e.responseEnd - window.__hitch.t0),
    })),
}));
const hitches = data.frames.filter((f) => f.ms > limit && f.at > from);
console.log(`device ${device}, cpu x${cpu}, ${data.frames.length} frames, hitch limit ${limit} ms`);
console.log('files arrived (ms after page start):', JSON.stringify(data.files));
console.log('at(ms)  frame  compile  link  params  texture  buffer');
for (const f of hitches)
  console.log(
    `${String(f.at).padStart(6)} ${String(f.ms).padStart(6)} ${String(f.compile).padStart(8)} ${String(f.link).padStart(5)} ${String(f.params).padStart(7)} ${String(f.texture).padStart(8)} ${String(f.buffer).padStart(7)}`,
  );
const worst = data.frames.filter((f) => f.at > from).reduce((m, f) => Math.max(m, f.ms), 0);
console.log(`hitches ${hitches.length}, worst frame ${worst} ms`);
if (jsonOut)
  await writeFile(jsonOut, JSON.stringify({ url, cpu, limit, device, ...data }, null, 2));
await browser.close();
