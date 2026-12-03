// 조작 후보 C 봇 비교: 정확한 봇부터 연타 봇까지 12분 WOD 의 점수와 데드리프트 렙, 기술 점수를 찍는다(시드 고정, 코어만).
// 기준: 연타(mash)와 무작위(random)가 정확한 봇의 데드리프트 렙의 절반 이하여야 한다.
// 사용: node wod-sim/scripts/cmd-compare.mjs
import process from 'node:process';
import { compareCmd, practiceCmd, CMD_BOT_KINDS } from '../src/sim/cmd-bots.js';

const r = compareCmd();
const pad = (v, n) => String(v).padStart(n);
console.log('12분 WOD, 시드 1~5 평균 (후보 C: 데드리프트만 커맨드, 버피 로잉은 B 막대)\n');
console.log(['봇'.padEnd(8), '  점수', ' 데드리프트', '  노렙', ' 기술점수'].join(' '));
for (const kind of CMD_BOT_KINDS) {
  const x = r[kind];
  console.log(
    [
      kind.padEnd(8),
      pad(x.points.toFixed(1), 6),
      pad(x.deadlift.toFixed(1), 10),
      pad(x.noReps.toFixed(1), 6),
      pad(x.form === null ? '-' : x.form.toFixed(0), 8),
    ].join(' '),
  );
}

console.log('\n연습 2분 데드리프트 렙(체력 없음)');
for (const kind of CMD_BOT_KINDS) {
  const p = practiceCmd({ bot: kind, seed: 1, sec: 120 });
  console.log(`  ${kind.padEnd(8)} ${pad(p.reps, 3)}렙, 기술점수 ${p.form ?? '-'}`);
}

const exact = r.exact.deadlift;
const ok = r.mash.deadlift <= exact * 0.5 && r.random.deadlift <= exact * 0.5;
console.log(
  `\n연타 ${r.mash.deadlift.toFixed(1)}렙, 무작위 ${r.random.deadlift.toFixed(1)}렙, 정확 ${exact.toFixed(1)}렙`,
);
console.log(ok ? '기준(연타와 무작위는 정확의 절반 이하) 통과' : '기준 미달');
process.exit(ok ? 0 : 1);
