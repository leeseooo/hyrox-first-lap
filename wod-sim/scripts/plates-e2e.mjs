// 바벨 원판 패널을 Chrome 으로 실제로 눌러 본다(개발 서버가 떠 있어야 한다).
// 사용: node wod-sim/scripts/plates-e2e.mjs [url]   기본 http://127.0.0.1:5173/wod-sim/index.html
// 마우스, 터치, 키보드로 끼우고 빼고, 새로고침 뒤에도 남는지, 와드 중에 잠기고 결과 화면에 무게가 나오는지 본다.
import assert from 'node:assert/strict';
import process from 'node:process';
import { chromium } from 'playwright-core';
import { skipCreator } from './skip-creator.mjs';

const url = process.argv[2] ?? 'http://127.0.0.1:5173/wod-sim/index.html';
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--use-gl=angle'],
});

const errors = [];
let step = '';
const fail = (e) => {
  console.error(`실패(${step}):`, e.message);
  process.exitCode = 1;
};

async function open(viewport, opts = {}) {
  const ctx = await browser.newContext({ viewport, ...opts });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('Failed to load resource'))
      errors.push(`console.error: ${m.text()}`);
  });
  return { ctx, page };
}

async function enterGym(page) {
  await skipCreator(page);
  await page.goto(url);
  await page.waitForFunction(() => window.__wodSim, null, { timeout: 15000 });
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.__wodSim.goto('gym'));
  await page.waitForSelector('#plates:not([hidden])', { timeout: 5000 });
}

const bar = (page) => page.evaluate(() => window.__wodSim.barbell());
const totalText = (page) => page.locator('.pl-total').textContent();

try {
  // ---- PC: 마우스와 키보드 ----
  const pc = await open({ width: 1280, height: 720 });
  const page = pc.page;
  await enterGym(page);

  step = '기본 135 lb';
  assert.deepEqual(await bar(page), { barId: 'bar45', plates: ['p45'] });
  assert.match(await totalText(page), /135 lb/);
  assert.equal(await page.locator('.pl-plate').count(), 7);
  assert.equal(await page.locator('#hud').getAttribute('data-plates'), 'on');

  step = '마우스로 10 lb 끼우기';
  await page.click('.pl-plate[data-plate="p10"]');
  assert.deepEqual((await bar(page)).plates, ['p45', 'p10']);
  assert.match(await totalText(page), /155 lb/);

  step = '그림 눌러 빼기';
  await page.click('.pl-slab[data-remove="1"]');
  assert.deepEqual((await bar(page)).plates, ['p45']);

  step = '목표 225 lb';
  await page.click('.pl-chip[data-target="225"]');
  assert.match(await totalText(page), /225 lb/);

  step = '봉 35 lb';
  await page.click('.pl-chip[data-bar="bar35"]');
  assert.equal((await bar(page)).barId, 'bar35');
  assert.match(await totalText(page), /215 lb/);
  await page.click('.pl-chip[data-bar="bar45"]');

  step = '키보드(Enter, 방향키, Backspace, 5, Delete)';
  await page.keyboard.press('Delete');
  assert.deepEqual((await bar(page)).plates, []);
  await page.keyboard.press('ArrowRight'); // 앞서 마우스로 끼운 10 lb 칸에서 한 칸 옆(5 lb)
  await page.keyboard.press('Enter');
  assert.deepEqual((await bar(page)).plates, ['p5']);
  await page.keyboard.press('Backspace');
  assert.deepEqual((await bar(page)).plates, []);
  await page.keyboard.press('Digit5');
  assert.match(await totalText(page), /135 lb/);
  await page.keyboard.press('KeyB');
  assert.equal((await bar(page)).barId, 'bar35');
  await page.keyboard.press('KeyB');

  step = '끼우는 순서와 상관없이 무거운 것이 안쪽';
  await page.keyboard.press('Delete');
  await page.click('.pl-plate[data-plate="p10"]');
  await page.click('.pl-plate[data-plate="p45"]');
  assert.deepEqual((await bar(page)).plates, ['p45', 'p10']);
  assert.doesNotMatch(await page.locator('.pl-note').textContent(), /큰 원판은 안쪽/);

  step = '슬리브가 차면 단추가 꺼진다';
  for (let i = 0; i < 60; i += 1)
    await page.evaluate(() => document.querySelector('.pl-plate[data-plate="p2_5"]').click());
  assert.equal(await page.locator('.pl-plate:not(:disabled)').count(), 0);
  assert.match(await page.locator('.pl-note').textContent(), /꽉 찼어요/);

  step = '새로고침 뒤에도 남는다';
  const saved = await bar(page);
  await page.reload();
  await page.waitForFunction(() => window.__wodSim, null, { timeout: 15000 });
  await page.waitForTimeout(800);
  assert.deepEqual(await bar(page), saved);

  step = '와드 중에는 잠기고 무게가 보인다';
  await page.evaluate(() => window.__wodSim.goto('gym'));
  await page.waitForSelector('#plates:not([hidden])');
  await page.evaluate(() => window.__wodSim.setBarbell('bar45', ['p45', 'p35']));
  await page.keyboard.press('Space');
  await page.waitForTimeout(400);
  assert.equal(await page.locator('#plates').isHidden(), true);
  assert.equal(await page.locator('#hud').getAttribute('data-plates'), 'off');
  assert.equal((await page.locator('#ex-weight').textContent()).trim(), '바벨 205 lb');
  await page.keyboard.press('Digit4'); // 와드 중 목표 키는 아무것도 안 바꾼다
  assert.deepEqual((await bar(page)).plates, ['p45', 'p35']);

  step = '결과 화면 무게와 다시 시작';
  await page.evaluate(() => window.__wodSim.advance(800));
  await page.waitForTimeout(300);
  assert.match(await page.locator('#res-weight').textContent(), /205 lb \(93\.0 kg\)/);
  await page.keyboard.press('KeyR');
  await page.waitForSelector('#plates:not([hidden])', { timeout: 3000 });
  assert.deepEqual((await bar(page)).plates, ['p45', 'p35']);
  await pc.ctx.close();

  // ---- 폰 세로: 터치, 겹침 없음 ----
  step = '폰 세로 터치와 접기';
  const ph = await open({ width: 390, height: 844 }, { hasTouch: true, isMobile: true });
  await enterGym(ph.page);
  await ph.page.tap('.pl-plate[data-plate="p25"]');
  assert.deepEqual((await bar(ph.page)).plates, ['p45', 'p25']);
  const box = await ph.page.locator('#plates').boundingBox();
  assert.ok(
    box.y + box.height <= 844 && box.x >= 0 && box.x + box.width <= 390,
    '패널이 화면 안에 있어야 한다',
  );
  const side = await ph.page.locator('nav#side').boundingBox();
  assert.ok(side.y + side.height <= box.y + 1, '연습 패널이 원판 패널과 겹치지 않아야 한다');
  await ph.page.tap('.pl-fold');
  assert.equal(await ph.page.locator('.pl-body').isHidden(), true);
  await ph.page.tap('.pl-fold');
  assert.equal(await ph.page.locator('.pl-body').isVisible(), true);
  await ph.ctx.close();

  // ---- 폰 가로: 패널과 연습 패널이 겹치지 않는다 ----
  step = '폰 가로 배치';
  const ls = await open({ width: 844, height: 390 }, { hasTouch: true, isMobile: true });
  await enterGym(ls.page);
  const lp = await ls.page.locator('#plates').boundingBox();
  const lside = await ls.page.locator('nav#side').boundingBox();
  assert.ok(lp.x + lp.width <= lside.x, '두 패널이 가로로 겹치지 않아야 한다');
  assert.ok(lp.y >= 0 && lp.y + lp.height <= 390, '패널이 화면 안에 있어야 한다');
  await ls.ctx.close();

  step = '오류 없음';
  assert.deepEqual(errors, []);
  console.log('plates-e2e 통과');
} catch (e) {
  fail(e);
} finally {
  await browser.close();
}
