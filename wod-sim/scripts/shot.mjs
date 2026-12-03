// 개발 서버에 떠 있는 wod-sim 을 Chrome 으로 열어 훅으로 조종하고 스크린샷을 찍는다.
// 사용: node wod-sim/scripts/shot.mjs <url> <out.png> [명령...]
//   명령: advance:<초>  press:<0|1>  load:<0..1>  wait:<ms>
//         progress:<0..1>(코어를 거치지 않고 포즈만)  cam:<x,y,z,목표x,목표y,목표z>
// 예: node wod-sim/scripts/shot.mjs http://127.0.0.1:5191/wod-sim/index.html /tmp/a.png press:1 advance:0.6
import process from 'node:process';
import { chromium } from 'playwright-core';
import { skipCreator } from './skip-creator.mjs';

const [url, out, ...cmds] = process.argv.slice(2);
if (!url || !out) {
  console.error('사용: node wod-sim/scripts/shot.mjs <url> <out.png> [명령...]');
  process.exit(2);
}

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--use-gl=angle'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('response', (r) => {
  if (r.status() >= 400 && !r.url().endsWith('/favicon.ico'))
    errors.push(`http ${r.status()}: ${r.url()}`);
});
page.on('console', (m) => {
  if (m.text().includes('Failed to load resource')) return; // 주소는 위 response 가 알려 준다
  if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
  // 모델 로드 실패는 경고로 나오지만 장면이 비는 큰 문제라 오류로 센다
  if (m.type() === 'warning' && m.text().includes('[wod-sim]')) errors.push(`warn: ${m.text()}`);
});

await skipCreator(page);

await page.goto(url);
await page.waitForFunction(() => window.__wodSim, null, { timeout: 15000 });
await page.waitForTimeout(1500); // GLB 로드 대기
await page.evaluate(() => window.__wodSim.setManual(true));

for (const c of cmds) {
  const [name, ...rest] = c.split(':');
  const arg = rest.join(':'); // patch 의 JSON 에 콜론이 있어서 첫 콜론에서만 나눈다
  if (name === 'ex') await page.evaluate((v) => window.__wodSim.setExercise(v), arg);
  else if (name === 'patch')
    await page.evaluate((v) => window.__wodSim.patchState(v), JSON.parse(arg));
  else if (name === 'advance') await page.evaluate((s) => window.__wodSim.advance(s), Number(arg));
  else if (name === 'press') await page.evaluate((v) => window.__wodSim.press(v), arg === '1');
  else if (name === 'load') await page.evaluate((v) => window.__wodSim.setLoad(v), Number(arg));
  else if (name === 'progress')
    await page.evaluate((v) => window.__wodSim.setProgress(v), Number(arg));
  else if (name === 'cam')
    await page.evaluate((v) => window.__wodSim.setCamera(...v), arg.split(',').map(Number));
  else if (name === 'normal')
    await page.evaluate((v) => window.__wodSim.setNormalScale(v), Number(arg));
  else if (name === 'wait') await page.waitForTimeout(Number(arg));
  else console.warn(`모르는 명령: ${c}`);
}

console.log(JSON.stringify(await page.evaluate(() => window.__wodSim.state())));
if (process.env.PROBE)
  console.log(JSON.stringify(await page.evaluate(() => window.__wodSim.probe())));
await page.screenshot({ path: out });
await browser.close();
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
