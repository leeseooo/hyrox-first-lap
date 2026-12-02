// Measures the download of a running build against the asset budget (docs/art-bible.md, section 7):
// every network response is recorded, split into "first play" and "lazy" by URL and by the moment
// the game became playable, and summed as raw bytes and as an estimated transfer size.
//
// Usage: node scripts/net-budget.js [url] [--settle=ms] [--doubles] [--json=path]
//   url        build to open (default http://localhost:5177/?art=v2, i.e. `vite preview`)
//   --settle   how long to keep listening after the game is playable, so lazy files arrive (default 9000)
//   --doubles  switch to mixed doubles after loading, which makes the partner's body download too
//   --json     also write the full table to this file
//
// "Estimated transfer": `vite preview` sends everything uncompressed, so text files (html, css, js,
// json, svg) are counted as their gzip size and binaries (glb, jpg, png) as raw bytes. The edge may
// also compress GLB or use brotli; that is not measured here.
import { writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const flag = (name) => args.find((a) => a.startsWith(`--${name}`));
const url = args.find((a) => !a.startsWith('--')) ?? 'http://localhost:5177/?art=v2';
const settle = Number(flag('settle')?.split('=')[1] ?? 9000);
const doubles = Boolean(flag('doubles'));
const jsonOut = flag('json')?.split('=')[1];
const executablePath =
  process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const MB = 1024 * 1024;
const TEXT = /\.(html|css|js|json|svg|mjs)$|^\/$/;
// Files the renderer fetches on purpose after the scene is up (see crowd.js, boards.js, roxzone.js,
// people.js); everything else is part of the first play.
const LAZY = [
  /\/models\/crowd\//,
  /\/models\/boards\//,
  /\/models\/roxzone\//,
  /\/models\/people\//,
];

const browser = await chromium.launch({ executablePath });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'ko-KR' });
const cdp = await page.context().newCDPSession(page);
await cdp.send('Network.enable');
await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });

const origin = new URL(url).origin;
const requests = new Map();
cdp.on('Network.requestWillBeSent', (e) => {
  requests.set(e.requestId, { url: e.request.url, start: e.timestamp, raw: 0, wire: 0 });
});
cdp.on('Network.responseReceived', (e) => {
  const r = requests.get(e.requestId);
  if (r) Object.assign(r, { status: e.response.status, type: e.response.mimeType });
});
cdp.on('Network.dataReceived', (e) => {
  const r = requests.get(e.requestId);
  if (r) r.raw += e.dataLength;
});
const bodies = [];
cdp.on('Network.loadingFinished', (e) => {
  const r = requests.get(e.requestId);
  if (!r) return;
  r.wire = e.encodedDataLength;
  r.end = e.timestamp;
  if (r.url.startsWith(origin)) {
    bodies.push(
      cdp
        .send('Network.getResponseBody', { requestId: e.requestId })
        .then(({ body, base64Encoded }) => {
          r.body = base64Encoded ? Buffer.from(body, 'base64') : Buffer.from(body);
        })
        .catch(() => {}),
    );
  }
});

const t0 = Date.now();
let playableAt = null;
await page.addInitScript(() => localStorage.setItem('first-lap-language', 'ko'));
// Same-origin only: analytics and fonts from other hosts are not part of the asset budget.
await page.route(/^https?:\/\/(?!localhost)/, (route) => route.abort());
await page.goto(url);
await page.waitForFunction(() => window.hyrox?.getState);
playableAt = Date.now() - t0;
if (doubles) await page.evaluate(() => window.hyrox.setDivision('mixed-doubles'));
await page.locator('#experience').scrollIntoViewIfNeeded();
if (doubles) await page.evaluate(() => window.hyrox.selectPhase(3));
await page.waitForTimeout(settle);
await Promise.all(bodies);

const rows = [...requests.values()]
  .filter((r) => r.url.startsWith(origin) && r.status === 200)
  .map((r) => {
    const path = new URL(r.url).pathname;
    const isText = TEXT.test(path) || /^text\/|javascript|json|svg/.test(r.type ?? '');
    const gz = isText && r.body ? gzipSync(r.body).length : null;
    const lazy = LAZY.some((re) => re.test(path));
    return {
      path,
      kind: lazy ? 'lazy' : 'first',
      raw: r.raw || r.body?.length || 0,
      wire: r.wire,
      transfer: gz ?? (r.raw || r.body?.length || 0),
      startMs: Math.round((r.start - [...requests.values()][0].start) * 1000),
    };
  })
  .sort((a, b) => a.startMs - b.startMs);

const sum = (list, key) => list.reduce((s, r) => s + r[key], 0);
const fmt = (n) => `${(n / 1024).toFixed(1).padStart(8)} KB`;
console.log(`URL ${url}${doubles ? ' (doubles)' : ''}; hyrox ready after ${playableAt} ms`);
console.log('start ms  kind   raw          transfer     file');
for (const r of rows)
  console.log(
    `${String(r.startMs).padStart(7)}  ${r.kind.padEnd(5)} ${fmt(r.raw)} ${fmt(r.transfer)}  ${r.path}`,
  );
const out = {};
for (const kind of ['first', 'lazy']) {
  const list = rows.filter((r) => r.kind === kind);
  out[kind] = { files: list.length, raw: sum(list, 'raw'), transfer: sum(list, 'transfer') };
}
console.log('');
for (const [kind, v] of Object.entries(out))
  console.log(
    `${kind.padEnd(5)} ${v.files} files  raw ${(v.raw / MB).toFixed(3)} MB  transfer ${(v.transfer / MB).toFixed(3)} MB`,
  );
const total = {
  raw: out.first.raw + out.lazy.raw,
  transfer: out.first.transfer + out.lazy.transfer,
};
console.log(
  `total raw ${(total.raw / MB).toFixed(3)} MB  transfer ${(total.transfer / MB).toFixed(3)} MB  (first play limit 4 MB)`,
);
if (jsonOut) await writeFile(jsonOut, JSON.stringify({ url, doubles, out, total, rows }, null, 2));
await browser.close();
