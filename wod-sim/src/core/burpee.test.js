import { describe, expect, it } from 'vitest';
import { createBurpee, PHASES, stepBurpee, TUNE } from './burpee.js';
import { addFatigue, createStamina, limits, spend } from './stamina.js';

const DT = 1 / 60;

// 규칙대로 치는 봇: 내려갈 때 누르고, 가슴이 닿으면 떼고, 발을 당기면 다시 눌러 점프한다
function botPress(s) {
  switch (s.phase) {
    case 'stand':
    case 'squat':
    case 'plank':
      return true;
    case 'chest':
      return s.progress < 1;
    case 'tuck':
      return s.progress >= 1;
    case 'jump':
      return !s.landing;
    default:
      return false;
  }
}

// 봇으로 sec 초 돌린다. 사건과 단계 진입 시각을 모아 돌려준다
function runBot(s, sec, extra = {}) {
  const log = { events: [], enters: [], t: 0 };
  const steps = Math.round(sec / DT);
  for (let i = 0; i < steps; i += 1) {
    const ev = stepBurpee(s, { press: botPress(s), ...extra }, DT);
    log.t += DT;
    for (const e of ev) log.events.push(e);
    if (s.enteredPhase) log.enters.push({ phase: s.enteredPhase, t: log.t });
  }
  return log;
}

describe('burpee', () => {
  it('한 판이 advance 만으로 단계를 차례로 돌아 1회로 끝난다', () => {
    const s = createBurpee();
    const log = runBot(s, 4);
    const order = log.enters.map((e) => e.phase).slice(0, 7);
    expect(order).toEqual(['squat', 'plank', 'chest', 'push', 'tuck', 'jump', 'stand']);
    expect(s.reps).toBeGreaterThanOrEqual(1);
    expect(s.noReps).toBe(0);
    expect(log.events.filter((e) => e === 'rep').length).toBe(s.reps);
    for (const p of PHASES) expect(typeof p).toBe('string');
  });

  it('같은 입력이면 같은 상태다(결정적)', () => {
    const a = createBurpee();
    const b = createBurpee();
    for (let i = 0; i < 1200; i += 1) {
      const input = { press: (i * 7) % 90 < 55, fatigue: i / 1200 };
      stepBurpee(a, input, DT);
      stepBurpee(b, input, DT);
    }
    expect(a).toEqual(b);
  });

  it('가슴이 바닥에 닿기 전에 떼면 noRep 이고 점프 없이 선다', () => {
    const s = createBurpee();
    const events = [];
    const phases = [];
    for (let i = 0; i < 60 * 6; i += 1) {
      // chest 에서 progress 가 0.5 를 넘으면 뗀다
      const press =
        s.phase === 'chest' ? s.progress < 0.5 : s.phase === 'tuck' ? true : botPress(s);
      events.push(...stepBurpee(s, { press }, DT));
      if (s.enteredPhase) phases.push(s.enteredPhase);
      if (s.phase === 'stand' && phases.includes('stand')) break;
    }
    expect(events.filter((e) => e === 'noRep')).toHaveLength(1);
    expect(events).not.toContain('rep');
    expect(s.reps).toBe(0);
    expect(s.noReps).toBe(1);
    expect(phases).not.toContain('jump');
    // 쪼그린 자세에서 바로 서지 않고 일어서는 단계를 거친다
    expect(phases.indexOf('rise')).toBeGreaterThan(-1);
    expect(phases.indexOf('rise')).toBeLessThan(phases.lastIndexOf('stand'));
    expect(s.chestDepth).toBeGreaterThan(0.4);
    expect(s.chestDepth).toBeLessThan(1);
  });

  it('점프가 덜 된 채 떼면 noRep 이다', () => {
    const s = createBurpee();
    const events = [];
    for (let i = 0; i < 60 * 6; i += 1) {
      const press = s.phase === 'jump' && !s.landing ? s.progress < 0.5 : botPress(s);
      events.push(...stepBurpee(s, { press }, DT));
      if (s.noReps > 0 && s.phase === 'stand') break;
    }
    expect(events.filter((e) => e === 'noRep')).toHaveLength(1);
    expect(events).not.toContain('rep');
    expect(s.reps).toBe(0);
  });

  it('noRep 뒤에 다시 규칙대로 치면 rep 로 센다', () => {
    const s = createBurpee();
    // 첫 반복은 가슴을 못 닿게, 그 뒤는 봇
    let first = true;
    for (let i = 0; i < 60 * 10; i += 1) {
      let press = botPress(s);
      if (first && s.phase === 'chest') press = s.progress < 0.3;
      if (s.noReps > 0) first = false;
      stepBurpee(s, { press }, DT);
    }
    expect(s.noReps).toBe(1);
    expect(s.reps).toBeGreaterThanOrEqual(2);
  });

  it('피로가 쌓이면 단계 최소 시간이 늘어난다', () => {
    const rep = (fatigue) => {
      const s = createBurpee();
      const log = runBot(s, 8, { fatigue });
      const first = log.enters.find((e) => e.phase === 'squat').t;
      const stand = log.enters.find((e) => e.phase === 'stand').t;
      return stand - first;
    };
    expect(rep(0.8)).toBeGreaterThan(rep(0) * 1.3);
  });

  it('체력 객체의 limits 로도 느려진다', () => {
    const st = createStamina();
    for (let i = 0; i < 30; i += 1) addFatigue(st, 'burpee', 1);
    const lim = limits(st);
    const time = (l) => {
      const s = createBurpee();
      const log = runBot(s, 8, { limits: l });
      return log.enters.find((e) => e.phase === 'stand').t;
    };
    expect(time(lim)).toBeGreaterThan(time(limits(createStamina())));
  });

  it('최고 속도로 쳐도 단계 최소 시간보다 빨라지지 않는다', () => {
    const s = createBurpee();
    const log = runBot(s, 10);
    const at = (p, n = 0) => log.enters.filter((e) => e.phase === p)[n].t;
    const eps = DT * 1.5;
    expect(at('plank') - at('squat')).toBeGreaterThanOrEqual(TUNE.squatSec - eps);
    expect(at('chest') - at('plank')).toBeGreaterThanOrEqual(TUNE.plankSec - eps);
    expect(at('push') - at('chest')).toBeGreaterThanOrEqual(TUNE.chestSec * 0.9 - eps);
    expect(at('tuck') - at('push')).toBeGreaterThanOrEqual(TUNE.pushSec - eps);
    expect(at('jump') - at('tuck')).toBeGreaterThanOrEqual(TUNE.tuckSec - eps);
  });

  it('미리 눌러 두어도 단계 최소 시간은 그대로다', () => {
    const s = createBurpee();
    const enters = [];
    let t = 0;
    for (let i = 0; i < 60 * 6; i += 1) {
      // 일어서는 동안(push, tuck)에도 계속 눌러 둔다
      const press = s.phase === 'push' || s.phase === 'tuck' ? true : botPress(s);
      stepBurpee(s, { press }, DT);
      t += DT;
      if (s.enteredPhase) enters.push({ phase: s.enteredPhase, t });
    }
    const at = (p) => enters.find((e) => e.phase === p).t;
    expect(at('tuck') - at('push')).toBeGreaterThanOrEqual(TUNE.pushSec - DT * 1.5);
    expect(at('jump') - at('tuck')).toBeGreaterThanOrEqual(TUNE.tuckSec - DT * 1.5);
    expect(s.reps).toBeGreaterThanOrEqual(1);
  });

  it('연타하면 반복이 늘지 않는다', () => {
    const bot = createBurpee();
    runBot(bot, 30);
    const mash = createBurpee();
    for (let i = 0; i < 60 * 30; i += 1) stepBurpee(mash, { press: i % 2 === 0 }, DT);
    expect(mash.reps).toBe(0);
    expect(bot.reps).toBeGreaterThan(5);
    // 띄엄띄엄 연타(0.1초 간격)도 봇보다 낫지 않다
    const tap = createBurpee();
    for (let i = 0; i < 60 * 30; i += 1) stepBurpee(tap, { press: i % 12 < 6 }, DT);
    expect(tap.reps).toBeLessThanOrEqual(bot.reps);
  });

  it('누르고만 있으면 가슴을 낮춘 채 멈춘다(반복이 늘지 않는다)', () => {
    const s = createBurpee();
    for (let i = 0; i < 60 * 20; i += 1) stepBurpee(s, { press: true }, DT);
    expect(s.reps).toBe(0);
    expect(s.phase).toBe('chest');
    expect(s.progress).toBe(1);
  });

  it('점프 뒤 계속 누르고 있으면 다음 반복이 시작되지 않는다', () => {
    const s = createBurpee();
    // 규칙대로 점프해서 1회를 센 뒤 계속 누른다
    for (let i = 0; i < 60 * 6 && s.reps < 1; i += 1) {
      stepBurpee(s, { press: botPress(s) }, DT);
    }
    expect(s.reps).toBe(1);
    for (let i = 0; i < 60 * 3; i += 1) stepBurpee(s, { press: true }, DT);
    expect(s.reps).toBe(1);
    expect(s.phase).toBe('stand');
  });

  it('지칠수록 판정 창이 좁아져 더 깊이 내려가야 닿은 것으로 센다', () => {
    // 잘게 나눈 걸음으로 정확한 깊이(0.97)에서 뗀다
    const noRepsAt = (windowMul) => {
      const s = createBurpee();
      const lim = { windowMul, minTimeMul: 1, powerCap: Infinity };
      for (let i = 0; i < 4000 && s.phase !== 'push'; i += 1) {
        const press = s.phase === 'chest' ? s.progress < 0.97 : botPress(s);
        stepBurpee(s, { press, limits: lim }, 0.001);
      }
      return s.noReps;
    };
    expect(noRepsAt(1)).toBe(0); // 필요 깊이 0.96
    expect(noRepsAt(0.4)).toBe(1); // 필요 깊이 0.984
  });

  it('W 가 바닥나면 같은 규칙으로 쳐도 훨씬 느리다', () => {
    const st = createStamina();
    st.W = 0;
    st.depleted = true;
    const slow = createBurpee();
    const fast = createBurpee();
    let tSlow = 0;
    let tFast = 0;
    for (let i = 0; i < 60 * 30; i += 1) {
      if (slow.reps < 1) {
        stepBurpee(slow, { press: botPress(slow), limits: limits(st) }, DT);
        tSlow += DT;
      }
      if (fast.reps < 1) {
        stepBurpee(fast, { press: botPress(fast), limits: limits(createStamina()) }, DT);
        tFast += DT;
      }
    }
    expect(tSlow).toBeGreaterThan(tFast * 1.5);
    // 낼 수 있는 출력은 CP 를 넘지 않는다
    expect(slow.power).toBeLessThanOrEqual(limits(st).powerCap);
  });

  it('체력과 이어 돌려도 W 가 바닥나면 출력이 CP 로 잘린다', () => {
    const st = createStamina();
    const s = createBurpee();
    let capped = false;
    for (let i = 0; i < 60 * 600 && !capped; i += 1) {
      const ev = stepBurpee(s, { press: botPress(s), limits: limits(st) }, DT);
      spend(st, s.power, DT);
      if (ev.includes('rep')) addFatigue(st, 'burpee', 0.5);
      if (st.depleted) capped = true;
    }
    expect(capped).toBe(true);
    expect(s.reps).toBeGreaterThan(10);
  });

  it('progress 는 항상 0 과 1 사이이고 NaN 이 없다', () => {
    const s = createBurpee();
    for (let i = 0; i < 4000; i += 1) {
      stepBurpee(s, { press: (i * 7) % 13 < 8, fatigue: (i % 100) / 100 }, DT);
      expect(Number.isFinite(s.progress)).toBe(true);
      expect(s.progress).toBeGreaterThanOrEqual(0);
      expect(s.progress).toBeLessThanOrEqual(1);
    }
  });
});
