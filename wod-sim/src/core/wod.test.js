import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  createWod,
  currentCore,
  progressOf,
  resetWod,
  ROUND_POINTS,
  setWodMode,
  startPractice,
  startWod,
  stepWod,
  timeLeftText,
  TUNE,
  wodScore,
} from './wod.js';
import { TUNE as STAMINA } from './stamina.js';
import { createBot, DT, simulate } from '../sim/bots.js';

// 봇을 붙여 조건이 될 때까지 돌린다
function runUntil(w, bot, done, maxSec = 800) {
  for (let i = 0; i < Math.round(maxSec / DT); i += 1) {
    if (done(w)) return true;
    stepWod(w, bot.think(w), DT);
  }
  return done(w);
}

describe('wod: 순서와 전환', () => {
  it('데드리프트, 버피, 로잉 순서로 돌고 다음 라운드가 데드리프트로 이어진다', () => {
    const w = createWod({ mode: 'A' });
    startWod(w);
    const bot = createBot('rush', { seed: 1, mode: 'A' });
    expect(runUntil(w, bot, (x) => x.round >= 1)).toBe(true);
    const switches = w.log.filter((e) => e.type === 'switch').map((e) => `${e.from}>${e.to}`);
    expect(switches.slice(0, 3)).toEqual(['deadlift>burpee', 'burpee>rowing', 'rowing>deadlift']);
    expect(w.reps.deadlift).toBe(TUNE.target.deadlift);
    expect(w.reps.burpee).toBe(TUNE.target.burpee);
    expect(w.rowMeters).toBeGreaterThanOrEqual(TUNE.target.rowing);
  });

  it('운동이 끝나면 transitionSec 동안 이동하고 그동안 입력은 막힌다', () => {
    const w = createWod({ mode: 'A' });
    startWod(w);
    const bot = createBot('rush', { seed: 1, mode: 'A' });
    expect(runUntil(w, bot, (x) => !!x.trans)).toBe(true);
    expect(w.ex).toBe('deadlift');
    expect(w.trans.next).toBe('burpee');
    expect(w.trans.left).toBeCloseTo(TUNE.transitionSec, 6);
    const t0 = w.clock.t;
    let steps = 0;
    while (w.trans) {
      stepWod(w, true, DT); // 누르고 있어도 이동 중에는 새 동작이 시작되지 않는다
      steps += 1;
    }
    expect(w.ex).toBe('burpee');
    expect(w.clock.t - t0).toBeCloseTo(TUNE.transitionSec, 1);
    expect(steps).toBeGreaterThan(40);
    expect(w.burpee.reps).toBe(0);
  });

  it('프로그레스 표시는 지금 운동의 횟수와 목표를 낸다', () => {
    const w = createWod();
    expect(progressOf(w)).toEqual({ label: 'DEADLIFT', done: 0, target: 10, unit: '' });
    w.ex = 'rowing';
    expect(progressOf(w)).toMatchObject({ label: 'ROW', target: 200, unit: 'm' });
  });
});

describe('wod: 시계와 끝', () => {
  it('시작 전에는 시계가 가지 않는다', () => {
    const w = createWod();
    for (let i = 0; i < 120; i += 1) stepWod(w, true, DT);
    expect(w.clock.t).toBe(0);
    expect(w.phase).toBe('ready');
    expect(w.points).toBe(0);
  });

  it('12분이 지나면 끝나고 end 사건이 한 번 남으며 그 뒤는 아무 일도 없다', () => {
    const r = simulate({ bot: 'pace', mode: 'A', seed: 1 });
    expect(r.t).toBe(720);
    const w = createWod();
    startWod(w);
    const bot = createBot('pace', { seed: 1, mode: 'A' });
    runUntil(w, bot, (x) => x.phase === 'done', 800);
    expect(w.phase).toBe('done');
    expect(w.log.filter((e) => e.type === 'end')).toHaveLength(1);
    const pts = w.points;
    expect(stepWod(w, true, DT)).toEqual([]);
    expect(w.points).toBe(pts);
    expect(timeLeftText(w)).toBe('00:00');
  });

  it('남은 시간 글자는 mm:ss 다', () => {
    const w = createWod();
    expect(timeLeftText(w)).toBe('12:00');
    w.clock.t = 61.2;
    expect(timeLeftText(w)).toBe('10:58');
  });
});

describe('wod: 점수', () => {
  it('점수는 데드리프트 횟수 + 버피 횟수 + 로잉 점수의 합이고 noRep 은 들어가지 않는다', () => {
    for (const mode of ['A', 'B']) {
      const r = simulate({ bot: 'pace', mode, seed: 2 });
      const rowPts = Math.floor(r.reps.rowM / TUNE.rowMetersPerPoint);
      expect(r.points).toBeGreaterThanOrEqual(r.reps.deadlift + r.reps.burpee + rowPts - 1);
      expect(r.points).toBeLessThanOrEqual(r.reps.deadlift + r.reps.burpee + rowPts + 1);
    }
  });

  it('noRep 은 세지만 점수는 오르지 않는다', () => {
    const w = createWod({ mode: 'B' });
    startWod(w);
    const bot = createBot('early', { seed: 1, mode: 'B' });
    runUntil(w, bot, (x) => x.noRepCount >= 3, 300);
    expect(w.noRepCount).toBeGreaterThanOrEqual(3);
    // 점수에는 성공한 횟수만 들어간다(실패 시도 noRep 은 세기만 한다)
    expect(w.points).toBe(
      w.reps.deadlift + w.reps.burpee + w.rowPts + Math.floor(w.rowMeters / TUNE.rowMetersPerPoint),
    );
  });

  it('라운드 + 모은 점수 표기를 쓴다', () => {
    const w = createWod();
    w.round = 3;
    w.roundPoints = 14;
    expect(wodScore(w).text).toBe('3 + 14');
    expect(ROUND_POINTS).toBe(40);
  });

  it('로잉은 rowMetersPerPoint(m)마다 1점이다', () => {
    expect(TUNE.target.rowing / TUNE.rowMetersPerPoint).toBe(20);
  });
});

describe('wod: 체력 연결', () => {
  it('운동하면 W 가 줄고 코어가 쓴 출력이 spend 로 간다', () => {
    const w = createWod();
    startWod(w);
    const bot = createBot('rush', { seed: 1, mode: 'A' });
    runUntil(w, bot, (x) => x.clock.t >= 10);
    expect(w.st.W).toBeLessThan(STAMINA.wMax);
    expect(w.lim).not.toBeNull();
    expect(Math.max(...Object.values(w.st.fatigue))).toBeGreaterThan(0);
  });

  it('W 가 바닥나면 코어의 출력이 바닥 상한으로 막힌다(limits.powerCap 이 코어까지 간다)', () => {
    const w = createWod();
    startWod(w);
    w.st.W = 0;
    w.st.depleted = true;
    for (let i = 0; i < 90; i += 1) stepWod(w, true, DT);
    const cap = STAMINA.cp * STAMINA.depletedFrac;
    expect(w.lim.powerCap).toBe(cap);
    expect(w.dl.power).toBeLessThanOrEqual(cap);
  });

  it('쉬는 걸음(출력이 restPower 이하)에는 W 가 찬다', () => {
    const w = createWod();
    startWod(w);
    w.st.W = STAMINA.wMax * 0.5;
    for (let i = 0; i < 60 * 5; i += 1) stepWod(w, false, DT);
    expect(w.st.W).toBeGreaterThan(STAMINA.wMax * 0.5);
  });
});

describe('wod: 조작 후보와 자유 모드', () => {
  it('후보 바꾸기는 잘못된 값을 거절하고 판 도중 바꾼 횟수를 센다', () => {
    const w = createWod();
    expect(() => setWodMode(w, 'Z')).toThrow();
    setWodMode(w, 'C');
    expect(w.mode).toBe('C');
    setWodMode(w, 'B');
    expect(w.modeSwitches).toBe(0);
    startWod(w);
    setWodMode(w, 'A');
    expect(w.modeSwitches).toBe(1);
    setWodMode(w, 'A');
    expect(w.modeSwitches).toBe(1);
  });

  it('resetWod 는 점수와 시계를 비우고 후보는 그대로 둔다', () => {
    const w = createWod({ mode: 'B' });
    startWod(w);
    const bot = createBot('rush', { seed: 1, mode: 'B' });
    runUntil(w, bot, (x) => x.clock.t >= 30);
    resetWod(w);
    expect(w.mode).toBe('B');
    expect(w.phase).toBe('ready');
    expect(w.clock.t).toBe(0);
    expect(w.points).toBe(0);
    expect(w.ex).toBe('deadlift');
  });

  it('자유 모드는 시작 전에도 코어가 돌고 점수와 체력은 쓰지 않는다', () => {
    const w = createWod();
    w.free = true;
    for (let i = 0; i < 90; i += 1) stepWod(w, true, DT);
    expect(w.clock.t).toBeGreaterThan(1);
    expect(currentCore(w).progress).toBeGreaterThan(0);
    expect(w.points).toBe(0);
    expect(w.st.W).toBe(STAMINA.wMax);
  });

  it('연습은 운동을 바로 고르고 점수와 체력 없이 돈다', () => {
    const w = createWod();
    expect(startPractice(w, 'burpee')).toBe(true);
    expect(w.practice).toBe(true);
    expect(w.ex).toBe('burpee');
    expect(w.phase).toBe('ready');
    for (let i = 0; i < 90; i += 1) stepWod(w, true, DT);
    expect(currentCore(w).phase).not.toBe('stand');
    expect(w.points).toBe(0);
    expect(w.st.W).toBe(STAMINA.wMax);
    expect(() => startPractice(w, 'swim')).toThrow();
  });

  it('연습으로 운동을 오가면 그 운동을 처음부터 시작한다', () => {
    const w = createWod();
    startPractice(w, 'deadlift');
    for (let i = 0; i < 120; i += 1) stepWod(w, true, DT);
    expect(w.dl.progress).toBeGreaterThan(0);
    startPractice(w, 'rowing');
    startPractice(w, 'deadlift');
    expect(w.dl.progress).toBe(0);
    expect(w.clock.t).toBe(0);
  });

  it('WOD 도중에는 연습으로 못 바꾸고, 끝난 판에서는 처음 상태로 돌린 뒤 연습한다', () => {
    const w = createWod({ mode: 'B' });
    startWod(w);
    expect(startPractice(w, 'burpee')).toBe(false);
    expect(w.ex).toBe('deadlift');
    expect(w.practice).toBe(false);
    w.phase = 'done';
    w.points = 12;
    expect(startPractice(w, 'rowing')).toBe(true);
    expect(w.phase).toBe('ready');
    expect(w.points).toBe(0);
    expect(w.mode).toBe('B');
    expect(w.ex).toBe('rowing');
  });

  it('연습 중 R(resetWod)은 연습을 끝내고 시작 대기로 돌아간다', () => {
    const w = createWod();
    startPractice(w, 'burpee');
    resetWod(w);
    expect(w.practice).toBe(false);
    expect(w.phase).toBe('ready');
    expect(stepWod(w, true, DT)).toEqual([]);
    expect(w.clock.t).toBe(0);
  });

  it('연습에서도 후보 B 리듬 막대가 돈다', () => {
    const w = createWod({ mode: 'B' });
    startPractice(w, 'deadlift');
    for (let i = 0; i < 60; i += 1) stepWod(w, false, DT);
    expect(w.rhythm.state).toBe('bar');
    expect(w.rhythm.fill).toBeGreaterThan(0);
  });

  it('같은 시드와 같은 봇이면 결과가 같다(결정적)', () => {
    const a = simulate({ bot: 'pace', mode: 'B', seed: 3 });
    const b = simulate({ bot: 'pace', mode: 'B', seed: 3 });
    expect(a.points).toBe(b.points);
    expect(a.reps).toEqual(b.reps);
  });
});

describe('코어는 벽시계와 Math.random 을 쓰지 않는다', () => {
  it.each(['wod.js', 'rhythm.js', 'deadlift.js', 'burpee.js', 'rowing.js', 'stamina.js'])(
    '%s',
    (name) => {
      // 설명 주석에는 이 이름들이 나올 수 있어 코드 줄만 본다
      const src = readFileSync(new URL(`./${name}`, import.meta.url), 'utf8').replace(
        /\/\/.*$/gm,
        '',
      );
      expect(src).not.toMatch(/Date\.now|performance\.now|Math\.random/);
    },
  );
});

describe('wod: 렙 외침', () => {
  it('렙을 셀 때마다 call 이 새로 생긴다', () => {
    const w = createWod({ mode: 'A' });
    startPractice(w, 'deadlift');
    expect(w.call).toBeNull();
    const bot = createBot('rush', { seed: 1, mode: 'A' });
    let last = 0;
    const seen = [];
    for (let i = 0; i < 60 * 120 && seen.length < 3; i += 1) {
      stepWod(w, bot.think(w), DT);
      if (w.call && w.call.id !== last) {
        last = w.call.id;
        seen.push(w.call);
      }
    }
    expect(seen.map((c) => c.n)).toEqual([1, 2, 3]);
    expect(seen[0]).toMatchObject({ kind: 'rep', ex: 'deadlift', target: 10 });
  });
});
