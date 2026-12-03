// 원판 자동 정렬과 무게 목표 세 선택지를 Chrome 으로 실제로 눌러 본다(개발 서버가 떠 있어야 한다).
// 사용: node wod-sim/scripts/plates-goals-e2e.mjs [url] [스크린샷 폴더]
// 박스 안 장면만 찍는다(동네 지도 화면은 찍지 않는다).
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import process from 'node:process';
import { chromium } from 'playwright-core';
import { skipCreator } from './skip-creator.mjs';

const url = process.argv[2] ?? 'http://127.0.0.1:5197/wod-sim/index.html';
const OUT = process.argv[3] ?? '/tmp/wod-sim-goals';
mkdirSync(OUT, { recursive: true });
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--use-gl=angle'],
});

const errors = [];
let step = '';
const bar = (page) => page.evaluate(() => window.__wodSim.barbell());
const totalText = (page) => page.locator('.pl-total').textContent();
const chips = (page) => page.locator('.pl-goalchip').allTextContents();

async function open(viewport) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('Failed to load resource'))
      errors.push(`console.error: ${m.text()}`);
  });
  await skipCreator(page);
  await page.goto(url);
  await page.waitForFunction(() => window.__wodSim, null, { timeout: 15000 });
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.__wodSim.goto('gym'));
  await page.waitForSelector('#plates:not([hidden])', { timeout: 5000 });
  return { ctx, page };
}

try {
  const { ctx, page } = await open({ width: 1280, height: 720 });

  step = '프로필 기본값';
  assert.deepEqual(await page.evaluate(() => window.__wodSim.profile()), { name: '', sex: 'male' });

  step = '남성 기준 선택지';
  assert.deepEqual(await chips(page), ["Rx'd 225", 'Scaled 155', '추천 190']);
  await page.screenshot({ path: `${OUT}/01_male_default.png` });

  step = "Rx'd 누르면 225 lb";
  await page.click('.pl-goalchip[data-goal="rx"]');
  assert.deepEqual((await bar(page)).plates, ['p45', 'p45']);
  assert.match(await totalText(page), /225 lb/);
  assert.equal(await page.locator('.pl-goalchip[data-goal="rx"]').getAttribute('data-on'), 'true');
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/02_rx_225.png` });

  step = 'Scaled 와 추천';
  await page.click('.pl-goalchip[data-goal="scaled"]');
  assert.match(await totalText(page), /155 lb/);
  assert.deepEqual((await bar(page)).plates, ['p45', 'p10']);
  await page.click('.pl-goalchip[data-goal="recommend"]');
  assert.match(await totalText(page), /190 lb/);
  assert.deepEqual((await bar(page)).plates, ['p45', 'p25', 'p2_5']);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/03_recommend_190.png` });

  step = '무거운 것이 안쪽(손으로 섞어 끼워도)';
  await page.keyboard.press('Delete');
  for (const id of ['p5', 'p25', 'p2_5', 'p45', 'p10'])
    await page.click(`.pl-plate[data-plate="${id}"]`);
  assert.deepEqual((await bar(page)).plates, ['p45', 'p25', 'p10', 'p5', 'p2_5']);
  const order = await page.locator('.pl-slab').evaluateAll((n) => n.map((x) => x.title));
  assert.deepEqual(
    order,
    ['45', '25', '10', '5', '2.5'].map((l) => `${l} lb 원판 빼기`),
  );
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/04_sorted_mixed.png` });
  // 안쪽 원판을 빼고 다시 끼워도 안쪽으로 돌아간다
  await page.click('.pl-slab[data-remove="0"]');
  assert.deepEqual((await bar(page)).plates, ['p25', 'p10', 'p5', 'p2_5']);
  await page.click('.pl-plate[data-plate="p45"]');
  assert.deepEqual((await bar(page)).plates, ['p45', 'p25', 'p10', 'p5', 'p2_5']);

  step = '저장해 둔 뒤섞인 값도 불러올 때 정렬';
  await page.evaluate(() =>
    localStorage.setItem(
      'wod-sim.barbell',
      JSON.stringify({ v: 1, bar: 'bar45', plates: ['p5', 'p45', 'p25'] }),
    ),
  );
  await page.reload();
  await page.waitForFunction(() => window.__wodSim, null, { timeout: 15000 });
  await page.waitForTimeout(800);
  assert.deepEqual((await bar(page)).plates, ['p45', 'p25', 'p5']);

  step = '여성 기준으로 바뀐다';
  await page.evaluate(() => window.__wodSim.goto('gym'));
  await page.waitForSelector('#plates:not([hidden])');
  await page.evaluate(() => window.__wodSim.setProfile({ sex: 'female', name: '시험' }));
  assert.deepEqual(await chips(page), ["Rx'd 155", 'Scaled 105', '추천 130']);
  await page.click('.pl-goalchip[data-goal="rx"]');
  assert.match(await totalText(page), /155 lb/);
  assert.deepEqual((await bar(page)).plates, ['p45', 'p10']);
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}/05_female_rx_155.png` });

  step = '프로필이 새로고침 뒤에도 남는다';
  await page.reload();
  await page.waitForFunction(() => window.__wodSim, null, { timeout: 15000 });
  assert.deepEqual(await page.evaluate(() => window.__wodSim.profile()), {
    name: '시험',
    sex: 'female',
  });

  step = '와드 중에는 선택지가 잠긴다';
  await page.evaluate(() => window.__wodSim.goto('gym'));
  await page.waitForSelector('#plates:not([hidden])');
  await page.keyboard.press('Space');
  await page.waitForTimeout(400);
  assert.equal(await page.locator('#plates').isHidden(), true);
  await ctx.close();

  step = '세로 폰';
  const ph = await open({ width: 390, height: 844 });
  assert.equal(await ph.page.locator('.pl-goalchip').count(), 3);
  await ph.page.waitForTimeout(400);
  await ph.page.screenshot({ path: `${OUT}/06_phone_portrait.png` });
  const box = await ph.page.locator('.pl-goal').boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 390, `goal row overflow ${JSON.stringify(box)}`);
  await ph.ctx.close();
} catch (e) {
  console.error(`실패(${step}):`, e.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
if (errors.length) {
  console.log('콘솔', [...new Set(errors)].slice(0, 8));
  process.exitCode = 1;
}
if (!process.exitCode) console.log('통과');
