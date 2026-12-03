// 박스 NPC(사람 다섯과 강아지) 점검: 개발 서버를 띄우고 스크린샷을 찍는다.
//   line  6명 나란히 서 있기
//   face-<id>  한 명씩 얼굴 가까이
//   walk-<id>  걷는 몇 프레임(옆모습)
//   dog-<anim> 강아지 서기, 걷기, 앉기
// 사용: node wod-sim/scripts/people-shots.mjs [출력폴더]   (워크트리 루트에서)
// 삼각형 수, 드로우콜 수, 키(m)도 출력한다. 이미 개발 서버가 PORT 에 떠 있으면 그것을 쓴다.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import process from 'node:process';
import { chromium } from 'playwright-core';

const OUT =
  process.argv[2] ||
  '/private/tmp/claude-501/-Users-zero-orca-spoon-games/d040c41b-8654-4a36-ac8b-2c0fafb627c1/scratchpad/people/shots';
const PORT = Number(process.env.PORT ?? 5197);
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const URL_BASE = `http://127.0.0.1:${PORT}`;
mkdirSync(OUT, { recursive: true });

async function serverUp() {
  try {
    const r = await fetch(`${URL_BASE}/wod-sim/scripts/people-view.html`);
    return r.ok;
  } catch {
    return false;
  }
}

let vite = null;
if (!(await serverUp())) {
  vite = spawn('npx', ['vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (let i = 0; i < 100 && !(await serverUp()); i++) await new Promise((r) => setTimeout(r, 200));
  if (!(await serverUp())) {
    vite.kill();
    console.error('vite 가 뜨지 않았다');
    process.exit(1);
  }
}

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--use-gl=angle', '--ignore-gpu-blocklist'],
});
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 700 } });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning')
      errors.push(`${m.type()}: ${m.text().slice(0, 300)}`);
  });
  await page.goto(`${URL_BASE}/wod-sim/scripts/people-view.html`);
  await page.waitForFunction(() => window.__peopleReady, null, { timeout: 120000 });

  const ids = await page.evaluate(() => window.__people.mods.data.ALL_NPCS.map((n) => n.id));
  const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });

  // 6명 나란히
  const line = await page.evaluate(() => {
    const P = window.__people;
    P.resize(1400, 700);
    P.spawn(P.mods.data.ALL_NPCS, 0.95);
    P.light(1.2);
    P.setPose({ anim: 'idle' });
    P.cam([0, 1.05, 5.3], [0, 0.88, 0], 33);
    const info = P.step(30, 1 / 30);
    return {
      info,
      list: P.state.people.map((p) => ({
        id: p.spec.id,
        tris: p.triangles,
        height: p.spec.height ?? p.spec.size,
      })),
    };
  });
  await shot('line');
  console.log('줄 서기 드로우콜', line.info.calls, '화면 삼각형', line.info.tris);
  for (const p of line.list) console.log(' ', p.id, '삼각형', p.tris, '키/어깨높이', p.height);

  // 한 명씩 얼굴
  for (const id of ids) {
    await page.evaluate((id) => {
      const P = window.__people;
      P.resize(700, 600);
      const spec = P.mods.data.getNpc(id);
      P.spawn([spec], 1);
      P.setPose({ anim: 'idle' });
      const b = P.state.people[0];
      const h = b.rig.joints.head;
      const dog = spec.kind === 'dog';
      const near = dog ? 0.75 : 0.95;
      P.cam(
        [0.12, h[1] + (dog ? 0.1 : 0.04), h[2] + near],
        [0, h[1] + (dog ? 0.04 : 0.02), h[2]],
        dog ? 28 : 21,
      );
      P.step(25, 1 / 30);
    }, id);
    await shot(`face-${id}`);
  }

  // 걷기 프레임: 옆에서 한 걸음 주기를 네 장
  for (const id of ids) {
    const frames = await page.evaluate((id) => {
      const P = window.__people;
      P.resize(900, 600);
      const spec = P.mods.data.getNpc(id);
      P.spawn([spec], 1);
      const dog = spec.kind === 'dog';
      const speed = dog ? 0.8 : 1.3;
      const pose = { anim: 'walk', speed };
      P.setPose(pose);
      const size = spec.height ?? spec.size * 1.4;
      P.cam([size * 2.0, size * 0.5, size * 0.2], [0, size * 0.5, 0], 30);
      P.step(15, 1 / 30);
      return { speed };
    }, id);
    void frames;
    for (let k = 0; k < 4; k++) {
      await page.evaluate(() => window.__people.step(4, 1 / 30));
      await shot(`walk-${id}-${k}`);
    }
  }

  // 강아지 자세
  for (const anim of ['idle', 'walk', 'sit']) {
    await page.evaluate((anim) => {
      const P = window.__people;
      P.resize(800, 600);
      P.spawn([P.mods.data.DOG], 1);
      P.setPose({ anim, speed: 0.8 });
      P.cam([0.9, 0.45, 0.9], [0, 0.27, 0.03], 32);
      P.step(40, 1 / 30);
    }, anim);
    await shot(`dog-${anim}`);
  }
  console.log('저장 위치', OUT);
} finally {
  await browser.close();
  if (vite) vite.kill();
  if (errors.length) console.log('오류/경고', [...new Set(errors)].slice(0, 12).join('\n'));
}
