// 바벨 원판 점검: 개발 서버를 띄우고 원판 구성별 스크린샷을 찍는다.
// 사용: node wod-sim/scripts/plates-shots.mjs [출력폴더] [접미사]   (호출 위치는 워크트리 루트)
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import process from 'node:process';
import { chromium } from 'playwright-core';

const OUT =
  process.argv[2] ||
  '/private/tmp/claude-501/-Users-zero-orca-spoon-games/d040c41b-8654-4a36-ac8b-2c0fafb627c1/scratchpad/plates';
const SUF = process.argv[3] ?? '';
const PORT = Number(process.env.PORT ?? 5197);
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
mkdirSync(OUT, { recursive: true });

let vite = null;
const alive = await fetch(`http://127.0.0.1:${PORT}/wod-sim/scripts/plates-view.html`)
  .then((r) => r.ok)
  .catch(() => false);
if (!alive) {
  vite = spawn('npx', ['vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let up = false;
  vite.stdout.on('data', (d) => {
    if (String(d).includes('Local')) up = true;
  });
  for (let i = 0; i < 100 && !up; i++) await new Promise((r) => setTimeout(r, 200));
}

const SETS = {
  none: [],
  one45: ['p45'],
  p135: ['p45', 'p45'].slice(0, 1).concat(['p45']), // 135 lb 총: 봉 45 + 45*2
  p225: ['p45', 'p45', 'p45'].slice(0, 2),
  mix: ['p45', 'p35', 'p25', 'p15', 'p10', 'p5', 'p2_5'],
  small: ['p5', 'p2_5', 'p5', 'p2_5'],
  full: Array(14).fill('p25').slice(0, 18),
  blues: ['p45', 'p5'],
  greens: ['p25', 'p2_5'],
};
// 총 135 lb = 봉 45 + 한쪽 45, 225 lb = 한쪽 90 = 45 + 45
SETS.p135 = ['p45'];
SETS.p225 = ['p45', 'p45'];

const VIEWS = {
  // 게임 시점(박스 장면 고정 카메라와 같다)은 따로 frame 으로 찍는다
  frame: null,
  side: { pos: [0.85, 0.2, 2.4], look: [0.85, 0.12, 0], fov: 30 }, // 옆에서 오른쪽 끝
  close: { pos: [2.0, 0.55, 1.5], look: [0.85, 0.1, 0], fov: 28 }, // 바깥 3/4
  top: { pos: [0.85, 1.9, 0.5], look: [0.85, 0.1, 0], fov: 28 },
  inner: { pos: [0.2, 0.45, 0.9], look: [0.72, 0.1, 0], fov: 30 }, // 안쪽 칼라와 첫 원판 사이
  end: { pos: [3.0, 0.3, 0.45], look: [0.9, 0.14, 0], fov: 22 }, // 끝에서 정면(숫자 읽기)
};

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
  await page.goto(`http://127.0.0.1:${PORT}/wod-sim/scripts/plates-view.html`);
  await page.waitForFunction(() => window.__platesReady, null, { timeout: 120000 });
  await page.evaluate(() => window.__plates.resize(1280, 720));
  const only = process.env.ONLY?.split(',');
  const views = process.env.VIEWS?.split(',') ?? ['close', 'side'];
  for (const [name, list] of Object.entries(SETS)) {
    if (only && !only.includes(name)) continue;
    for (const v of views) {
      const info = await page.evaluate(
        ([list, v, vv, ath]) => {
          const p = window.__plates;
          p.lift(ath === null ? null : Number(ath));
          p.setState(list);
          if (v === 'frame') {
            p.frame(); // 게임 카메라와 같은 구도
          } else p.cam(vv.pos, vv.look, vv.fov);
          return p.render();
        },
        [list, v, VIEWS[v], process.env.ATH ?? null],
      );
      const file = `${OUT}/${name}_${v}${process.env.ATH ? `_a${process.env.ATH}` : ''}${SUF}.png`;
      await page.screenshot({ path: file });
      console.log(name, v, JSON.stringify(info));
    }
  }
} finally {
  await browser.close();
  vite?.kill();
}
if (errors.length) console.log('콘솔', [...new Set(errors)].slice(0, 8));
