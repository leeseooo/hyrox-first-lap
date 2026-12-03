// 캐릭터 만들기 점검: 처음 실행(저장값 없음)에서 화면이 뜨는지, 키로 조작되는지, 게임 키가 새지 않는지,
// 끝내면 프로필이 저장되는지 확인하고 스크린샷을 남긴다(데스크톱 1280x720, 폰 390x844).
// 사용: node wod-sim/scripts/creator-shots.mjs [출력폴더]   (워크트리 루트에서, 개발 서버가 PORT 에 떠 있어야 한다)
import { mkdirSync } from 'node:fs';
import process from 'node:process';
import { chromium } from 'playwright-core';

const OUT = process.argv[2] || '/tmp/wod-sim-creator';
const PORT = Number(process.env.PORT ?? 5197);
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const url = `http://127.0.0.1:${PORT}/wod-sim/index.html`;
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--use-gl=angle', '--ignore-gpu-blocklist'],
});
const errors = [];
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${extra}`);
  if (!ok) errors.push(name);
};
try {
  for (const [tag, viewport] of [
    ['pc', { width: 1280, height: 720 }],
    ['phone', { width: 390, height: 844 }],
  ]) {
    const page = await browser.newPage({ viewport, hasTouch: tag === 'phone' });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 200)}`);
    });
    await page.goto(url);
    await page.waitForFunction(() => window.__wodSim, null, { timeout: 120000 });
    await page.waitForTimeout(800);
    check(
      `${tag}: 처음이면 만들기가 뜬다`,
      await page.evaluate(() => window.__wodSim.creatorOpen()),
    );
    await page.screenshot({ path: `${OUT}/${tag}-1-first.png` });

    // 게임 키가 새지 않는다: 월드 걷기 방향키를 눌러도 위치가 안 변한다(아래 칸 이동에 쓰일 뿐)
    const p0 = await page.evaluate(() => JSON.stringify(window.__wodSim.world?.() ?? null));
    // 키보드: 아래로 한 칸(성별) 좌우로 여자, 아래로(머리 모양) 우로 둘, 아래로(머리 색) 우로 셋, 아래로(피부) 우로 셋
    const press = async (k, n = 1) => {
      for (let i = 0; i < n; i++) await page.keyboard.press(k);
    };
    await press('ArrowRight', 2); // 이름
    await press('ArrowDown');
    await press('ArrowRight'); // 성별 여
    await page.waitForTimeout(500);
    await press('ArrowDown');
    await press('ArrowRight', 4); // 머리 모양 ponytail
    await press('ArrowDown');
    await press('ArrowRight', 3); // 머리 색
    await press('ArrowDown');
    await press('ArrowRight', 3); // 피부
    await page.waitForTimeout(600);
    await press('KeyE');
    await press('Space');
    await press('KeyR');
    const dbg = await page.evaluate(() => window.__wodSim.profile());
    check(`${tag}: 키 입력 중 프로필은 아직 저장 전`, dbg.created === false);
    await page.screenshot({ path: `${OUT}/${tag}-2-female.png` });
    const p1 = await page.evaluate(() => JSON.stringify(window.__wodSim.world?.() ?? null));
    check(`${tag}: 게임 키(E, Space, R)가 새지 않는다`, p0 === p1);

    // 남자로 되돌려 머리가 바뀌는지(성별 전환 반복)
    await press('ArrowUp', 3);
    await press('ArrowLeft');
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/${tag}-3-male.png` });
    await press('ArrowRight'); // 다시 여자

    await press('Enter');
    await page.waitForTimeout(300);
    const prof = await page.evaluate(() => window.__wodSim.profile());
    check(
      `${tag}: Enter 로 끝나고 프로필이 저장된다`,
      prof.created === true && prof.sex === 'female',
      JSON.stringify(prof),
    );
    check(`${tag}: 화면이 닫힌다`, !(await page.evaluate(() => window.__wodSim.creatorOpen())));
    check(`${tag}: 이름은 목록에서`, prof.name === 'Randy', prof.name);
    await page.screenshot({ path: `${OUT}/${tag}-4-after.png` });

    // 새로 고쳐도 다시 뜨지 않는다
    await page.reload();
    await page.waitForFunction(() => window.__wodSim, null, { timeout: 120000 });
    check(`${tag}: 다시 열면 안 뜬다`, !(await page.evaluate(() => window.__wodSim.creatorOpen())));
    check(
      `${tag}: 저장값이 남아 있다`,
      (await page.evaluate(() => window.__wodSim.profile())).hair.style === 'ponytail',
    );

    // 다시 열기(훅): 취소(Esc)는 값을 안 바꾼다. 마우스 클릭도 된다
    await page.evaluate(() => window.__wodSim.openCreator());
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/${tag}-5-reopen.png` });
    const sw = page.locator('.cr-row[data-row="skin"] .cr-swatch').nth(0);
    await sw.click();
    await page.locator('.cr-row[data-row="name"] .cr-arrow[data-d="1"]').click();
    await page.keyboard.press('Escape');
    check(
      `${tag}: Esc 로 닫으면 저장 안 한다`,
      (await page.evaluate(() => window.__wodSim.profile())).name === 'Randy',
    );
    await page.evaluate(() => window.__wodSim.openCreator());
    await page.locator('.cr-row[data-row="skin"] .cr-swatch').nth(5).click();
    await page.locator('.cr-go').click();
    const prof2 = await page.evaluate(() => window.__wodSim.profile());
    check(`${tag}: 마우스로 고르고 저장`, prof2.skin === 0x5e3a26, prof2.skin.toString(16));
    await page.close();
  }
} finally {
  await browser.close();
}
if (errors.length) {
  console.log([...new Set(errors)].join('\n'));
  process.exitCode = 1;
}
console.log('done');
