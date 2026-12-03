import { describe, expect, it } from 'vitest';
import { createClock, splitDt, tickClock } from './clock.js';
import { createDeadlift, stepDeadlift, TUNE } from './deadlift.js';

const DT = 1 / 60;

// pull 을 sec 초 동안 주고, 사건을 모아 돌려준다
function run(s, sec, input) {
  const events = [];
  const steps = Math.round(sec / DT);
  for (let i = 0; i < steps; i += 1) events.push(...stepDeadlift(s, input, DT));
  return events;
}

describe('clock', () => {
  it('조각의 합은 dt 와 같고 조각은 maxStep 이하다', () => {
    for (const dt of [0.001, 1 / 60, 0.0333, 0.5, 3.7, 12.345]) {
      const parts = splitDt(dt);
      const sum = parts.reduce((a, b) => a + b, 0);
      expect(Math.abs(sum - dt)).toBeLessThan(1e-12);
      for (const p of parts) expect(p).toBeLessThanOrEqual(1 / 60 + 1e-12);
    }
  });

  it('dt 가 0 이하면 조각이 없다', () => {
    expect(splitDt(0)).toEqual([]);
    expect(splitDt(-1)).toEqual([]);
  });

  it('시간 제한에서 멈춘다', () => {
    const c = createClock(720);
    tickClock(c, 700);
    expect(c.done).toBe(false);
    tickClock(c, 30);
    expect(c.t).toBe(720);
    expect(c.done).toBe(true);
    tickClock(c, 5);
    expect(c.t).toBe(720);
  });
});

describe('deadlift', () => {
  it('끝까지 당기고 버티면 1회로 센다', () => {
    const s = createDeadlift({ loadRel: 0.3 });
    const ev = run(s, 3, { pull: true });
    expect(ev).toContain('lift');
    expect(ev.filter((e) => e === 'rep')).toHaveLength(1);
    expect(s.reps).toBe(1);
  });

  it('락아웃에서 일찍 놓으면 No Rep 이다', () => {
    const s = createDeadlift({ loadRel: 0.3 });
    // 락아웃 구간에 막 들어간 순간까지만 당긴다
    while (s.phase !== 'lockout') stepDeadlift(s, { pull: true }, DT);
    const ev = stepDeadlift(s, { pull: false }, DT);
    expect(ev).toEqual(['noRep']);
    expect(s.reps).toBe(0);
    expect(s.noReps).toBe(1);
  });

  it('락아웃 직전에서 놓으면 No Rep 없이 그냥 내려간다', () => {
    const s = createDeadlift({ loadRel: 0.3 });
    run(s, 0.4, { pull: true });
    expect(s.progress).toBeGreaterThan(0);
    expect(s.progress).toBeLessThan(TUNE.lockAt);
    const ev = run(s, 2, { pull: false });
    expect(ev).not.toContain('noRep');
    expect(s.progress).toBe(0);
    expect(s.phase).toBe('ready');
  });

  it('1회 뒤에는 놓았다가 다시 당겨야 다음 반복이 시작된다(연타 방지)', () => {
    const s = createDeadlift({ loadRel: 0.3 });
    run(s, 3, { pull: true });
    expect(s.reps).toBe(1);
    run(s, 3, { pull: true }); // 계속 누르고만 있다
    expect(s.reps).toBe(1);
    run(s, 0.1, { pull: false });
    run(s, 3, { pull: true });
    expect(s.reps).toBe(2);
  });

  it('무거울수록 오르는 데 오래 걸린다', () => {
    const time = (loadRel) => {
      const s = createDeadlift({ loadRel });
      let t = 0;
      while (s.phase !== 'lockout' && t < 20) {
        stepDeadlift(s, { pull: true }, DT);
        t += DT;
      }
      return t;
    };
    const light = time(0.1);
    const heavy = time(1);
    expect(heavy).toBeGreaterThan(light * 1.3);
  });

  it('지치면 느려진다', () => {
    const time = (fatigue) => {
      const s = createDeadlift({ loadRel: 0.5 });
      let t = 0;
      while (s.phase !== 'lockout' && t < 20) {
        stepDeadlift(s, { pull: true, fatigue }, DT);
        t += DT;
      }
      return t;
    };
    expect(time(1)).toBeGreaterThan(time(0));
  });

  it('같은 입력이면 같은 상태다(결정적)', () => {
    const a = createDeadlift({ loadRel: 0.6 });
    const b = createDeadlift({ loadRel: 0.6 });
    for (let i = 0; i < 600; i += 1) {
      const input = { pull: i % 150 < 100, fatigue: i / 600 };
      stepDeadlift(a, input, DT);
      stepDeadlift(b, input, DT);
    }
    expect(a).toEqual(b);
  });

  it('progress 는 항상 0 과 1 사이이고 NaN 이 없다', () => {
    const s = createDeadlift({ loadRel: 1 });
    for (let i = 0; i < 2000; i += 1) {
      stepDeadlift(s, { pull: (i * 7) % 13 < 8, fatigue: 1 }, DT);
      expect(Number.isFinite(s.progress)).toBe(true);
      expect(s.progress).toBeGreaterThanOrEqual(0);
      expect(s.progress).toBeLessThanOrEqual(1);
    }
  });
});
