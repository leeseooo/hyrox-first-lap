// 선수 모델(새 player 와 옛 athlete.glb) 비교 스크린샷: 같은 포즈를 옛것과 새것으로 찍어 나란히 붙인다.
// 사용: node wod-sim/scripts/player-shots.mjs [출력폴더] [이름 걸러내기(정규식)]   (워크트리 루트에서)
// 이미 개발 서버가 PORT(기본 5197)에 떠 있으면 그것을 쓴다.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import process from 'node:process';
import { chromium } from 'playwright-core';

const OUT =
  process.argv[2] ||
  '/private/tmp/claude-501/-Users-zero-orca-spoon-games/d040c41b-8654-4a36-ac8b-2c0fafb627c1/scratchpad/u3a';
const ONLY = process.argv[3] ? new RegExp(process.argv[3]) : null;
const PORT = Number(process.env.PORT ?? 5197);
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BASE = `http://127.0.0.1:${PORT}`;
mkdirSync(OUT, { recursive: true });

// [이름, 운동, 포즈 값, 카메라 위치, 보는 점, fov]
const SHOTS = [
  ['stand-front', 'stand', {}, [0, 1.0, 4.6], [0, 0.92, 0]],
  ['stand-side', 'stand', {}, [4.6, 1.0, 0], [0, 0.92, 0]],
  ['stand-back', 'stand', {}, [0, 1.0, -4.6], [0, 0.92, 0]],
  ['stand-close', 'stand', {}, [0.8, 1.5, 2.4], [0, 1.4, 0], 28],
  ['walk-a', 'walk', { speed: 2.8, phase: 0.1 }, [4.6, 1.0, 0], [0, 0.92, 0]],
  ['walk-b', 'walk', { speed: 2.8, phase: 0.35 }, [4.6, 1.0, 0], [0, 0.92, 0]],
  ['run', 'walk', { speed: 3.6, phase: 0.2 }, [4.6, 1.0, 0], [0, 0.92, 0]],
  ['dl-0', 'deadlift', { progress: 0 }, [4.2, 0.9, 0.8], [0, 0.6, 0]],
  ['dl-3', 'deadlift', { progress: 0.3 }, [4.2, 0.9, 0.8], [0, 0.6, 0]],
  ['dl-6', 'deadlift', { progress: 0.6 }, [4.2, 0.9, 0.8], [0, 0.7, 0]],
  ['dl-10', 'deadlift', { progress: 1 }, [4.2, 0.9, 0.8], [0, 0.7, 0]],
  ['dl-3-front', 'deadlift', { progress: 0.3 }, [1.6, 1.0, 3.6], [0, 0.6, 0]],
  ['dl-6-hands', 'deadlift', { progress: 0.6 }, [1.4, 0.9, 1.9], [0, 0.7, 0.1], 28],
  ['bp-squat', 'burpee', { phase: 'squat', progress: 1 }, [4.4, 0.9, 0.4], [0, 0.5, 0]],
  ['bp-plank', 'burpee', { phase: 'plank', progress: 1 }, [4.4, 0.9, 0.4], [0, 0.5, 0.3]],
  ['bp-hand', 'burpee', { phase: 'plank', progress: 1 }, [1.2, 0.5, 1.0], [0.26, 0.05, 0.32], 22],
  [
    'bp-hand-top',
    'burpee',
    { phase: 'plank', progress: 1 },
    [0.6, 1.1, 0.6],
    [0.26, 0.03, 0.32],
    22,
  ],
  ['f-stand-front', 'stand', {}, [0, 1.0, 4.6], [0, 0.92, 0]],
  ['f-stand-side', 'stand', {}, [4.6, 1.0, 0], [0, 0.92, 0]],
  ['f-dl-3', 'deadlift', { progress: 0.3 }, [4.2, 0.9, 0.8], [0, 0.6, 0]],
  ['f-dl-3-front', 'deadlift', { progress: 0.3 }, [1.6, 1.0, 3.6], [0, 0.6, 0]],
  ['f-bp-plank', 'burpee', { phase: 'plank', progress: 1 }, [4.4, 0.9, 0.4], [0, 0.5, 0.3]],
  ['f-row-mid', 'rowing', { pos: 0.5 }, [4.2, 0.9, 0.5], [0, 0.6, 0.6]],
  ['bp-chest', 'burpee', { phase: 'chest', progress: 1 }, [4.4, 0.9, 0.4], [0, 0.4, 0.3]],
  ['bp-tuck', 'burpee', { phase: 'tuck', progress: 1 }, [4.4, 0.9, 0.4], [0, 0.5, 0.2]],
  ['bp-jump', 'burpee', { phase: 'jump', progress: 0.5 }, [4.4, 0.9, 0.4], [0, 0.9, 0]],
  ['row-catch', 'rowing', { pos: 0 }, [4.2, 0.9, 0.5], [0, 0.6, 0.6]],
  ['row-mid', 'rowing', { pos: 0.5 }, [4.2, 0.9, 0.5], [0, 0.6, 0.6]],
  ['row-fin', 'rowing', { pos: 0.95 }, [4.2, 0.9, 0.5], [0, 0.6, 0.6]],
];

// 이름 앞머리가 같은 look 으로 새 선수를 입힌다(f-: 여자 체형과 다른 색)
const LOOKS = {
  f: {
    sex: 'female',
    skin: 0xe8b894,
    hair: { style: 'ponytail', color: 0x4a2c1a },
    top: { color: 0xd04a5c, accent: 0xf2f0ea },
    bottom: { color: 0x2d3f6e, accent: 0x9fb4e6 },
    shoes: { color: 0xf2f0ea },
  },
};

async function serverUp() {
  try {
    return (await fetch(`${BASE}/wod-sim/scripts/player-view.html`)).ok;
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
}

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ['--use-gl=angle', '--ignore-gpu-blocklist'],
});
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 640 } });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`error: ${m.text().slice(0, 300)}`);
  });
  await page.goto(`${BASE}/wod-sim/scripts/player-view.html`);
  await page.waitForFunction(() => window.__playerReady, null, { timeout: 120000 });
  console.log('stats', await page.evaluate(() => window.__player.stats()));
  await page.evaluate(() => window.__player.resize(640, 640));

  const pair = await browser.newPage({ viewport: { width: 1280, height: 640 } });
  for (const [name, ex, p, pos, look, fov] of SHOTS) {
    if (ONLY && !ONLY.test(name)) continue;
    const files = {};
    for (const which of ['old', 'new']) {
      await page.evaluate(
        ([which, ex, p, pos, look, fov, lk]) => {
          const P = window.__player;
          P.look(lk ?? {});
          P.pose(which, ex, p);
          P.cam(pos, look, fov);
          P.render();
        },
        [which, ex, p, pos, look, fov ?? 30, LOOKS[name.split('-')[0]] ?? null],
      );
      files[which] = `${OUT}/${name}-${which}.png`;
      await page.screenshot({ path: files[which] });
    }
    const img = (f) => `data:image/png;base64,${readFileSync(f).toString('base64')}`;
    await pair.setContent(
      `<body style="margin:0;background:#000;display:flex"><img src="${img(files.old)}" width=640><img src="${img(files.new)}" width=640></body>`,
    );
    await pair.screenshot({ path: `${OUT}/${name}.png` });
  }
} finally {
  await browser.close();
  vite?.kill();
}
if (errors.length) console.log([...new Set(errors)].join('\n'));
console.log('done');
