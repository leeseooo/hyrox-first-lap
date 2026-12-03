// 봇 비교: 후보 A, B 에서 봇 넷이 12분을 돌아 낸 점수 표를 찍는다(시드 고정, 코어만).
// 사용: node wod-sim/scripts/bot-compare.mjs
import process from 'node:process';
import { compare, BOT_KINDS, SEEDS } from '../src/sim/bots.js';

const NAMES = {
  pace: 'pace  (페이스 봇)',
  spam: 'spam  (스팸 봇)',
  rush: 'rush  (쉬지 않는 봇)',
  early: 'early (잠금 문턱 봇)',
};

const result = compare();
const pad = (v, n) => String(v).padStart(n);

console.log(`시드 ${SEEDS.join(', ')} 평균(최소 ~ 최대)\n`);
console.log(
  ['봇'.padEnd(22), ' 조작', '  평균', '  최소', '  최대', '  노렙', ' W바닥(초)'].join(' '),
);
for (const kind of BOT_KINDS) {
  for (const mode of ['A', 'B']) {
    const r = result[mode][kind];
    console.log(
      [
        NAMES[kind].padEnd(22),
        pad(mode, 5),
        pad(r.mean.toFixed(1), 6),
        pad(r.min, 6),
        pad(r.max, 6),
        pad(r.noReps.toFixed(1), 6),
        pad(r.depletedSec.toFixed(0), 9),
      ].join(' '),
    );
  }
}

for (const mode of ['A', 'B']) {
  const bp = result[mode].spam.byPeriod;
  const cells = Object.entries(bp).map(([p, v]) => `${p}걸음 ${v.toFixed(1)}`);
  console.log(`스팸 박자별 평균 ${mode}: ${cells.join(', ')}`);
}

console.log('\n스팸 봇이 페이스 봇보다 얼마나 낮은가');
let ok = true;
for (const mode of ['A', 'B']) {
  const pace = result[mode].pace.mean;
  const spam = result[mode].spam.mean;
  const gap = pace > 0 ? (1 - spam / pace) * 100 : 0;
  if (gap < 10) ok = false;
  console.log(
    `  ${mode}: 페이스 ${pace.toFixed(1)} 대 스팸 ${spam.toFixed(1)}  (스팸이 ${gap.toFixed(0)}% 낮음)`,
  );
}
console.log(ok ? '기준(10% 이상 낮음) 통과' : '기준(10% 이상 낮음) 미달');
process.exit(ok ? 0 : 1);
