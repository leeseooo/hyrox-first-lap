// Measures the boot and the first play: every frame from navigation start, split into phases
// (boot, idle, first play, segment walk), with the GL time per frame and the long animation frames
// the browser reports (which script took the time).
//
// Usage: node scripts/boot-profile.js [url] [--cpu=1] [--play=20] [--idle=4000] [--walk] [--limit=33] [--json=path]
//   url    dev server or `vite preview` build (default http://localhost:5203/)
//   cpu    CDP CPU throttle rate from the start of the page load (default 1)
//   play   seconds to hold Space after the boot settles (default 20)
//   idle   ms to wait after the boot before holding Space (default 4000; 0 is a player who starts at once)
//   walk   afterwards visit all 16 phases, 1.5 s each (first view of each prop and station)
//   limit  frames longer than this many ms are listed (default 33)
// Frame time is requestAnimationFrame to requestAnimationFrame, so a long task shows as one long frame.
import { writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const opt = (name, fallback) =>
  args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const url = args.find((a) => !a.startsWith('--')) ?? 'http://localhost:5203/';
const cpu = Number(opt('cpu', 1));
const play = Number(opt('play', 20));
const idle = Number(opt('idle', 4000));
const limit = Number(opt('limit', 33));
const jsonOut = opt('json', null);
const walk = args.includes('--walk');
const executablePath =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const instrument = () => {
  const bucket = { compile: 0, link: 0, params: 0, texture: 0, buffer: 0 };
  const log = { frames: [], loaf: [], marks: [], t0: 0 };
  window.__hitch = log;
  window.__mark = (name) => log.marks.push({ name, at: Math.round(performance.now()) });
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
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries())
        log.loaf.push({
          at: Math.round(e.startTime),
          ms: Math.round(e.duration),
          block: Math.round(e.blockingDuration),
          scripts: e.scripts.map((s) => ({
            fn: s.sourceFunctionName || s.invoker,
            src: (s.sourceURL || '').split('/').slice(-2).join('/').split('?')[0],
            ms: Math.round(s.duration),
          })),
        });
    }).observe({ type: 'long-animation-frame', buffered: true });
  } catch {}
  let last = performance.now();
  const tick = (now) => {
    log.frames.push({
      at: Math.round(now),
      ms: +(now - last).toFixed(1),
      ...Object.fromEntries(Object.entries(bucket).map(([k, v]) => [k, +v.toFixed(1)])),
    });
    for (const k of Object.keys(bucket)) bucket[k] = 0;
    last = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
};

const browser = await chromium.launch({ executablePath });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' });
const cdp = await page.context().newCDPSession(page);
await cdp.send('Network.enable');
await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
await page.addInitScript(instrument);
await page.addInitScript(() => localStorage.setItem('first-lap-language', 'ko'));
if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
await page.goto(url);
await page.waitForFunction(() => window.hyrox?.getState, null, { timeout: 60000 });
const ready = await page.evaluate(() => Math.round(performance.now()));
await page.waitForTimeout(idle);
const idleEnd = await page.evaluate(() => Math.round(performance.now()));
await page.locator('#experience').scrollIntoViewIfNeeded();
await page.evaluate(() => document.activeElement?.blur());
const playStart = await page.evaluate(() => Math.round(performance.now()));
await page.keyboard.down('Space');
await page.waitForTimeout(play * 1000);
await page.keyboard.up('Space');
const playEnd = await page.evaluate(() => Math.round(performance.now()));
if (walk) {
  for (let p = 0; p < 16; p++) {
    await page.evaluate((n) => window.hyrox.selectPhase(n), p);
    await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.down('Space');
    await page.waitForTimeout(1500);
    await page.keyboard.up('Space');
  }
}
const walkEnd = await page.evaluate(() => Math.round(performance.now()));
const data = await page.evaluate(() => ({
  frames: window.__hitch.frames,
  loaf: window.__hitch.loaf,
  files: performance
    .getEntriesByType('resource')
    .filter((e) => /\.(glb|webp|png)$/.test(e.name))
    .map((e) => ({ file: new URL(e.name).pathname, done: Math.round(e.responseEnd) })),
}));
const phases = [
  ['boot (load to ready)', 0, ready],
  [`idle after ready (${idle} ms)`, ready, idleEnd],
  ['first play', playStart, playEnd],
  ...(walk ? [['walk 16 phases', playEnd, walkEnd]] : []),
];
const stat = (from, to) => {
  const frames = data.frames.filter((f) => f.at > from && f.at <= to);
  const ms = frames.map((f) => f.ms);
  return {
    n: frames.length,
    worst: Math.max(0, ...ms),
    over50: ms.filter((m) => m > 50).length,
    over100: ms.filter((m) => m > 100).length,
    over33: ms.filter((m) => m > 33).length,
  };
};
console.log(`cpu x${cpu}, ready at ${ready} ms, play ${play} s`);
console.log('phase                    frames  worst  >33  >50  >100');
const rows = phases.map(([name, from, to]) => ({ name, ...stat(from, to) }));
for (const r of rows)
  console.log(
    `${r.name.padEnd(24)} ${String(r.n).padStart(6)} ${String(r.worst).padStart(6)} ${String(r.over33).padStart(4)} ${String(r.over50).padStart(4)} ${String(r.over100).padStart(5)}`,
  );
console.log(`\nframes over ${limit} ms (at, ms, gl compile/link/params/texture/buffer):`);
for (const f of data.frames.filter((f) => f.ms > limit))
  console.log(
    `${String(f.at).padStart(6)} ${String(f.ms).padStart(6)}  ${f.compile} ${f.link} ${f.params} ${f.texture} ${f.buffer}`,
  );
console.log(`\nlong animation frames over ${limit} ms:`);
for (const l of data.loaf.filter((l) => l.ms > limit))
  console.log(
    `${String(l.at).padStart(6)} ${String(l.ms).padStart(5)}  ` +
      l.scripts
        .filter((s) => s.ms >= 5)
        .map((s) => `${s.fn || '?'}@${s.src}:${s.ms}`)
        .join(' | '),
  );
console.log(
  '\nfile arrival (ms):',
  JSON.stringify(data.files.map((f) => [f.file.split('/').pop(), f.done])),
);
if (jsonOut)
  await writeFile(
    jsonOut,
    JSON.stringify({ url, cpu, play, ready, playStart, playEnd, rows, ...data }, null, 2),
  );
await browser.close();
