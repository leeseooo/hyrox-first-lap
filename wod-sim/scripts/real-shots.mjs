// 실제 동네 렌더러 점검: 개발 서버를 띄우고 장면 6곳의 쿼터뷰 스크린샷을 찍는다.
// 사용: node wod-sim/scripts/real-shots.mjs [출력폴더] [장면,장면...]
// NOKIT=1 이면 외부 모델 묶음 없이(코드로 만든 소품) 찍는다. 호출 위치는 워크트리 루트(vite 루트). 호출 수와 프레임 시간도 출력한다(좌표는 출력하지 않는다).
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import process from 'node:process';
import { chromium } from 'playwright-core';

const OUT =
  process.argv[2] ||
  '/private/tmp/claude-501/-Users-zero-orca-spoon-games/d040c41b-8654-4a36-ac8b-2c0fafb627c1/scratchpad/frame/real';
const ONLY = process.argv[3]?.split(',');
const PORT = Number(process.env.PORT ?? 5197);
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
mkdirSync(OUT, { recursive: true });

const vite = spawn('npx', ['vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  stdio: ['ignore', 'pipe', 'pipe'],
});
let up = false;
vite.stdout.on('data', (d) => {
  if (String(d).includes('Local')) up = true;
});
for (let i = 0; i < 100 && !up; i++) await new Promise((r) => setTimeout(r, 200));
if (!up) {
  vite.kill();
  console.error('vite 가 뜨지 않았다');
  process.exit(1);
}

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--use-gl=angle', '--ignore-gpu-blocklist'],
});
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  if (process.env.NOKIT) await page.addInitScript(() => (window.__noKit = true));
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning')
      errors.push(`${m.type()}: ${m.text().slice(0, 300)}`);
  });
  await page.goto(`http://127.0.0.1:${PORT}/wod-sim/scripts/real-view.html`);
  await page.waitForFunction(() => window.__realReady, null, { timeout: 120000 });
  const meta = await page.evaluate(() => ({
    source: window.__real.source,
    scenes: window.__real.scenes,
    counts: window.__real.counts,
    info: window.__real.info(),
  }));
  console.log('데이터', meta.source, JSON.stringify(meta.counts));
  console.log('빌드', JSON.stringify(meta.info.town), 'buildMs', meta.info.buildMs);
  if (process.env.VIEW)
    await page.evaluate((v) => window.__real.setView(JSON.parse(v)), process.env.VIEW);
  if (process.env.OFF)
    await page.evaluate((v) => window.__real.layers(v.split(',')), process.env.OFF);
  const SUFFIX = process.env.SUFFIX ?? '';
  for (const name of meta.scenes) {
    if (ONLY && !ONLY.includes(name)) continue;
    await page.evaluate((n) => window.__real.goto(n), name);
    const info = await page.evaluate(() => window.__real.step(40));
    await page.screenshot({ path: `${OUT}/${name}${SUFFIX}.png` });
    console.log(name, 'calls', info.calls, 'tris', info.triangles, 'textures', info.textures);
  }
  if (!ONLY) {
    await page.evaluate(() => window.__real.goto('alley'));
    await page.evaluate(() => window.__real.step(20));
    const b = await page.evaluate(() => window.__real.bench(120));
    console.log(
      '프레임',
      JSON.stringify({
        mean: b.mean,
        p95: b.p95,
        max: b.max,
        calls: b.info.calls,
        tris: b.info.triangles,
      }),
    );
  }
} finally {
  await browser.close();
  vite.kill();
  if (errors.length) console.log('오류/경고', [...new Set(errors)].slice(0, 12).join('\n'));
}
