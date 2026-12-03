// 개발 서버에 떠 있는 wod-sim 에서 WOD 를 시작하고 프레임 간격을 잰다.
// 사용: node wod-sim/scripts/fps.mjs [url] [초=8]
// 기준: 평균 55 fps 이상, 최악 1% 프레임 40 ms 이하이면 통과(종료 코드 0), 아니면 1.
// 헤드리스 소프트웨어 렌더라 실기기보다 느리다. 통과하면 실기기도 충분하다는 뜻이고, 실패는 실기기에서 다시 본다.
import process from 'node:process';
import { chromium } from 'playwright-core';
import { skipCreator } from './skip-creator.mjs';

const url = process.argv[2] ?? 'http://127.0.0.1:5197/wod-sim/index.html';
const seconds = Number(process.argv[3] ?? 8);
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--use-gl=angle'],
});
let failed = false;
for (const [name, viewport] of [
  ['PC 1280x720', { width: 1280, height: 720 }],
  ['폰 세로 390x844', { width: 390, height: 844 }],
]) {
  const page = await browser.newPage({ viewport });
  await skipCreator(page);
  await page.goto(url);
  await page.waitForFunction(
    () => document.getElementById('start-cta')?.textContent !== '불러오는 중...',
  );
  await page.keyboard.press('Space'); // WOD 시작
  const gaps = await page.evaluate(
    (sec) =>
      new Promise((resolve) => {
        const out = [];
        let prev = performance.now();
        const t0 = prev;
        const tick = (now) => {
          out.push(now - prev);
          prev = now;
          if (now - t0 < sec * 1000) requestAnimationFrame(tick);
          else resolve(out.slice(5)); // 시작 직후 몇 프레임은 버린다
        };
        requestAnimationFrame(tick);
      }),
    seconds,
  );
  const sorted = [...gaps].sort((a, b) => a - b);
  const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
  const fps = 1000 / avg;
  const p99 = sorted[Math.floor(sorted.length * 0.99)];
  const ok = fps >= 55 && p99 <= 40;
  if (!ok) failed = true;
  console.log(
    `${ok ? '통과' : '실패'} ${name}: 평균 ${fps.toFixed(1)} fps, 최악 1% ${p99.toFixed(1)} ms`,
  );
  await page.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
