// 박스 안 NPC 장면 스크린샷(개발 서버가 떠 있어야 한다). 박스 안쪽만 찍는다.
// 사용: node wod-sim/scripts/npc-shots.mjs <출력 폴더> [url]
//   찍는 것: 입구 전경, 승우와 정아(일하는 쪽과 쉬는 쪽), 상현, 접수대(채원과 캐슈), 말 걸기 안내와 대화창(운동 전과 후), 걷기 건너뛰기 단추(단추만 잘라 찍는다)
import fs from 'node:fs';
import process from 'node:process';
import { chromium } from 'playwright-core';
import { skipCreator } from './skip-creator.mjs';

const [outDir, url = 'http://127.0.0.1:5197/wod-sim/index.html'] = process.argv.slice(2);
if (!outDir) {
  console.error('사용: node wod-sim/scripts/npc-shots.mjs <출력 폴더> [url]');
  process.exit(2);
}
fs.mkdirSync(outDir, { recursive: true });

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--use-gl=angle'],
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error' && !m.text().includes('Failed to load resource'))
    errors.push(`console.error: ${m.text()}`);
});

const hook = (fn, ...args) => page.evaluate(([name, a]) => window.__wodSim[name](...a), [fn, args]);
const shot = async (name) => {
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${outDir}/${name}.png` });
  console.log('shot', name);
};

await skipCreator(page);

await page.goto(url);
await page.waitForFunction(() => window.__wodSim, null, { timeout: 15000 });
await page.waitForTimeout(1500);
await hook('setManual', true);
await hook('goto', 'box', 'entry');
await hook('npcAdvance', 0.5);
await shot('01-entry');

// 승우(일하는 쪽 0~15 초) 가까이
await hook('teleport', 2.0, 1.0);
await hook('walk', {}, 1.5);
await hook('npcAdvance', 1.2);
await shot('02-duo-work');
await hook('npcAdvance', 14.5); // 자리 바꾸기 시작
await shot('03-duo-swap');
await hook('npcAdvance', 6);
await shot('04-duo-after');

// 접수대
await hook('teleport', 1.9, -1.6);
await hook('walk', {}, 1.5);
await shot('07-counter');
await hook('teleport', 1.35, -2.0);
await hook('walk', {}, 1.5);
await shot('08-counter-near');

// 말 걸기
await hook('teleport', 1.35, -2.0);
await hook('walk', {}, 1.5);
console.log('before', JSON.stringify((await hook('npcAdvance', 0.05)).talk));
console.log('open1', JSON.stringify((await hook('interact')).talk));
await shot('09-talk-chaewon');
console.log('open2', JSON.stringify((await hook('interact')).talk));
await shot('10-talk-chaewon-2');

// 상현(첫 멈춤 자리 근처)
await hook('goto', 'box', 'entry');
await hook('teleport', -0.8, 2.2);
await hook('walk', {}, 1.5);
await hook('npcAdvance', 0.1);
await shot('11-coach');

// 운동 후: 운동 장면에 들어갔다 나오면 박스 안 NPC 대사가 운동 후 묶음이 된다
await hook('goto', 'box', 'entry');
await hook('goto', 'gym');
await hook('leaveGym');
await hook('teleport', 1.35, -2.0);
await hook('walk', {}, 1.5);
await hook('npcAdvance', 0.05);
console.log('after1', JSON.stringify((await hook('interact')).talk));
await shot('12-talk-chaewon-after');
await hook('goto', 'box', 'entry');
await hook('npcAdvance', 0.05); // 멀어지면 대화가 닫힌다
await hook('teleport', 0.1, -2.1);
await hook('walk', {}, 1.5);
await hook('npcAdvance', 0.05);
console.log('dog', JSON.stringify((await hook('interact')).talk));
await shot('13-talk-cashew-after');

// 걷기 건너뛰기: 동네는 실제 지도라 화면 전체를 찍지 않고 단추만 잘라 찍는다
await hook('goto', 'town', 'home-door');
console.log('origin0', await hook('skipOrigin'));
await page.waitForTimeout(300);
const btn = page.locator('#w-skip');
console.log('skip visible', await btn.isVisible(), (await btn.textContent()).trim());
console.log('hint', await page.locator('#w-hint').textContent());
const box = await btn.boundingBox();
if (box) {
  await page.screenshot({
    path: `${outDir}/14-skip-button.png`,
    clip: { x: box.x - 6, y: box.y - 6, width: box.width + 12, height: box.height + 12 },
  });
}
await page.keyboard.press('KeyT');
await page.waitForTimeout(700);
console.log('after T', JSON.stringify(await hook('npcAdvance', 0)), await hook('skipOrigin'));

console.log(JSON.stringify(await hook('npcs')));
if (errors.length) console.log(errors.join('\n'));
await browser.close();
