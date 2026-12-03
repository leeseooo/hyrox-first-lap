// 4단계 프로토타입 화면 점검: 시작 대기, 후보 A 플레이, 후보 B 플레이, 결과 화면을 찍는다.
// 사용: node wod-sim/scripts/proto-shot.mjs <url> <출력 폴더>
// 봇이 대신 눌러 주는 개발 훅(botAdvance)으로 한 판의 중간과 끝을 만든다. 키보드 쪽(Space, Tab, R)은 실제 키 입력으로 시험한다.
import process from 'node:process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { skipCreator } from './skip-creator.mjs';

const [url, dir] = process.argv.slice(2);
if (!url || !dir) {
  console.error('사용: node wod-sim/scripts/proto-shot.mjs <url> <출력 폴더>');
  process.exit(2);
}
mkdirSync(dir, { recursive: true });

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--use-gl=angle'],
});
const errors = [];
const outs = [];

async function open(viewport = { width: 1280, height: 720 }) {
  const page = await browser.newPage({ viewport });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.text().includes('Failed to load resource')) return;
    if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
    if (m.type() === 'warning' && m.text().includes('[wod-sim]')) errors.push(`warn: ${m.text()}`);
  });
  await skipCreator(page);
  await page.goto(url);
  await page.waitForFunction(() => window.__wodSim, null, { timeout: 15000 });
  await page.waitForTimeout(1500); // GLB 로드 대기
  return page;
}

async function shot(page, name) {
  const path = join(dir, name);
  await page.screenshot({ path });
  outs.push(path);
}

const ev = (page, fn, arg) => page.evaluate(fn, arg);

// 1) 시작 대기
let page = await open();
await shot(page, '1-start.png');

// 키 입력 시험: Tab 으로 후보 B, 다시 Tab 으로 A, Space 로 시작
await page.keyboard.press('Tab');
console.log('Tab 뒤', (await ev(page, () => window.__wodSim.wodState())).mode);
await page.keyboard.press('Tab');
await page.keyboard.down('Space');
await page.waitForTimeout(150);
await page.keyboard.up('Space');
console.log('Space 뒤', (await ev(page, () => window.__wodSim.wodState())).phase);
await page.close();

// 2) 후보 A 플레이 중간
page = await open();
await ev(page, () => window.__wodSim.setManual(true));
await ev(page, () => window.__wodSim.start());
await ev(page, () => window.__wodSim.botAdvance('pace', 75));
await shot(page, '2-play-A.png');
console.log('A', JSON.stringify(await ev(page, () => window.__wodSim.wodState())));
await page.close();

// 3) 후보 B 플레이 중간(막대가 반쯤 찬 순간)
page = await open();
await ev(page, () => window.__wodSim.setManual(true));
await ev(page, () => window.__wodSim.setMode('B'));
await ev(page, () => window.__wodSim.start());
await ev(page, () => window.__wodSim.botAdvance('pace', 12));
for (let i = 0; i < 200; i += 1) {
  const s = await ev(page, () => window.__wodSim.wodState());
  if (s.rhythm.state === 'bar' && s.rhythm.fill > 0.5 && s.rhythm.fill < 0.7 && s.ex === 'burpee')
    break;
  await ev(page, () => window.__wodSim.botAdvance('pace', 0.1));
}
await shot(page, '3-play-B.png');
console.log('B', JSON.stringify(await ev(page, () => window.__wodSim.wodState())));
// 막대가 잠긴 순간도 한 장(스페이스를 연타하는 봇)
await ev(page, () => window.__wodSim.restart());
await ev(page, () => window.__wodSim.start());
await ev(page, () => window.__wodSim.botAdvance('spam', 1.2));
await shot(page, '3b-play-B-spam-locked.png');
await page.close();

// 4) 결과 화면(후보 B 12분 전체)
page = await open();
await ev(page, () => window.__wodSim.setManual(true));
await ev(page, () => window.__wodSim.setMode('B'));
await ev(page, () => window.__wodSim.start());
await ev(page, () => window.__wodSim.botAdvance('pace', 730));
await shot(page, '4-result.png');
console.log('결과', JSON.stringify(await ev(page, () => window.__wodSim.wodState())));
// R 로 다시 시작
await page.keyboard.press('KeyR');
console.log('R 뒤', (await ev(page, () => window.__wodSim.wodState())).phase);
await page.close();

await browser.close();
console.log(outs.join('\n'));
if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
