// 동네 소품 묶음(나무, 길가 소품) 점검: 나무 줄을 세워 가까이, 중간, 멀리 단계 모습을 찍는다.
// 사용: PORT=5203 node wod-sim/scripts/town-kit-shots.mjs <출력폴더> [nokit]
// 호출 위치는 워크트리 루트(vite 루트). 시험용 가짜 동네에 나무를 더 심어 찍는다(좌표는 출력하지 않는다).
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import process from 'node:process';
import { chromium } from 'playwright-core';

const OUT = process.argv[2];
const NOKIT = process.argv[3] === 'nokit';
const PORT = Number(process.env.PORT ?? 5203);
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
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning')
      errors.push(`${m.type()}: ${m.text().slice(0, 300)}`);
  });
  // 공원 쪽 빈 풀밭(x -120..-20, z 60..120)에 두 줄로 심는다
  await page.addInitScript(
    ({ nokit }) => {
      if (nokit) window.__noKit = true;
      const t = [];
      for (let i = 0; i < 26; i++) {
        t.push([-130 + i * 4.6, 70, 6 + (i % 4)]);
        t.push([-128 + i * 4.6, 84, 5.5 + (i % 3)]);
      }
      window.__extraTrees = t;
    },
    { nokit: NOKIT },
  );
  await page.goto(`http://127.0.0.1:${PORT}/wod-sim/scripts/real-view.html`);
  await page.waitForFunction(() => window.__realReady, null, { timeout: 120000 });
  const shots = [
    ['near', -122, 62, 22],
    ['mid', -122, 40, 24],
    ['far', -122, -20, 30],
    ['row', -76, 62, 26],
  ];
  for (const [name, x, z, dist] of shots) {
    await page.evaluate(
      ([px, pz, d]) => {
        window.__real.setPlayer(px, pz);
        window.__real.setView({ dist: d, yaw: 0.5 });
      },
      [x, z, dist],
    );
    const info = await page.evaluate(() => window.__real.step(40));
    await page.screenshot({ path: `${OUT}/${name}.png` });
    console.log(name, 'calls', info.calls, 'tris', info.triangles);
  }
  const b = await page.evaluate(() => {
    window.__real.setPlayer(-122, 62);
    window.__real.step(20);
    return window.__real.bench(120);
  });
  console.log(
    '프레임',
    JSON.stringify({ mean: b.mean, p95: b.p95, calls: b.info.calls, tris: b.info.triangles }),
  );
} finally {
  await browser.close();
  vite.kill();
}
if (errors.length) console.log('콘솔', errors.slice(0, 8).join('\n'));
