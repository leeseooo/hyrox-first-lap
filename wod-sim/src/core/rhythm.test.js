import { describe, expect, it } from 'vitest';
import { createDeadlift, stepDeadlift } from './deadlift.js';
import { createBurpee, stepBurpee } from './burpee.js';
import { createRowing, stepRowing } from './rowing.js';
import { createRhythm, judgePress, readyUnit, shapeLimits, stepRhythm, TUNE } from './rhythm.js';
import { createStamina, limits } from './stamina.js';

const DT = 1 / 60;
const FRESH = limits(createStamina());

// 막대 위치가 pressAt 이 되면 스페이스를 한 번 누르고 tapSteps 걸음 뒤에 뗀다. 코어까지 이어서 돌린다.
function drive(ex, { pressAt, sec = 6, lim = FRESH, tapSteps = 4 }) {
  const c =
    ex === 'deadlift'
      ? createDeadlift({ loadRel: 0.5 })
      : ex === 'burpee'
        ? createBurpee()
        : createRowing({ targetM: 200 });
  const r = createRhythm();
  const log = [];
  const kinds = [];
  let tap = 0;
  let pressed = false;
  for (let i = 0; i < Math.round(sec / DT); i += 1) {
    let raw = false;
    if (tap > 0) {
      tap -= 1;
      raw = true;
    } else if (r.state === 'bar' && !pressed && r.fill >= pressAt) {
      raw = true;
      tap = tapSteps - 1;
      pressed = true;
    }
    const out = stepRhythm(r, ex, c, raw, lim, DT);
    log.push(...out.events);
    if (out.events.includes('beat')) kinds.push({ ...r.last });
    if (ex === 'deadlift') stepDeadlift(c, { pull: out.signal, limits: out.limits }, DT);
    else if (ex === 'burpee') stepBurpee(c, { press: out.signal, limits: out.limits }, DT);
    else stepRowing(c, { pull: out.signal, limits: out.limits }, DT);
    if (out.events.includes('beat') === false && r.state === 'bar' && r.fill < 0.05)
      pressed = false;
  }
  return { c, r, log, kinds };
}

describe('rhythm: 판정', () => {
  const ws = TUNE.windowCenter - TUNE.windowHalf;
  const we = TUNE.windowCenter + TUNE.windowHalf;

  it('좋은 구간 안은 perfect 이고 배율이 perfectMul 이다', () => {
    const j = judgePress(TUNE.windowCenter, ws, we);
    expect(j.kind).toBe('perfect');
    expect(j.q).toBe(TUNE.perfectMul);
  });

  it('구간 앞 끝(earlyLock)과 뒤 끝(가득 참)에서는 qMin 이다', () => {
    expect(judgePress(TUNE.earlyLock, ws, we).q).toBeCloseTo(TUNE.qMin, 6);
    expect(judgePress(1, ws, we).q).toBeCloseTo(TUNE.qMin, 6);
    expect(judgePress(TUNE.earlyLock, ws, we).kind).toBe('early');
    expect(judgePress(1, ws, we).kind).toBe('late');
  });

  it('구간에서 멀수록 배율이 낮다', () => {
    expect(judgePress(0.5, ws, we).q).toBeGreaterThan(judgePress(0.35, ws, we).q);
    expect(judgePress(0.9, ws, we).q).toBeGreaterThan(judgePress(0.99, ws, we).q);
  });

  it('shapeLimits 는 속도를 q 배, 최소 시간을 1/q 배로 한다', () => {
    const out = shapeLimits(FRESH, 'lift', 0.8);
    expect(out.speedMul).toBeCloseTo(FRESH.speedMul * 0.8, 6);
    expect(out.minTimeMul).toBeCloseTo(FRESH.minTimeMul / 0.8, 6);
    expect(shapeLimits(FRESH, 'stroke', 0.5).force.lower).toBeCloseTo(FRESH.force.lower * 0.5, 6);
    expect(shapeLimits(FRESH, 'lift', 0.5).force).toBe(FRESH.force);
  });
});

describe('rhythm: 막대', () => {
  it('시작할 수 있는 상태가 되면 막대가 차고, 가득 차도록 안 누르면 miss 로 다시 시작한다', () => {
    const c = createDeadlift({ loadRel: 0.5 });
    const r = createRhythm();
    const events = [];
    let prev = 0;
    let wrapped = false;
    for (let i = 0; i < 4 * 60; i += 1) {
      events.push(...stepRhythm(r, 'deadlift', c, false, FRESH, DT).events);
      if (r.fill < prev) wrapped = true;
      prev = r.fill;
    }
    expect(r.unit).toBe('lift');
    expect(events).toContain('miss');
    expect(wrapped).toBe(true);
  });

  it('힘이 줄면(speedMul) 막대가 느리게 차고, 지치면(windowMul) 좋은 구간이 좁아진다', () => {
    const c = createDeadlift({ loadRel: 0.5 });
    const a = createRhythm();
    stepRhythm(a, 'deadlift', c, false, FRESH, DT);
    const tired = { ...FRESH, speedMul: 0.5, windowMul: 0.5 };
    const b = createRhythm();
    stepRhythm(b, 'deadlift', c, false, tired, DT);
    expect(b.rate).toBeCloseTo(a.rate * 0.5, 6);
    expect(b.winEnd - b.winStart).toBeCloseTo((a.winEnd - a.winStart) * 0.5, 6);
  });

  it('구간 안에서 누르면 perfect 로 시작하고 코어에 pull 을 대신 눌러 준다', () => {
    const { c, log, kinds } = drive('deadlift', { pressAt: TUNE.windowCenter });
    expect(log).toContain('beat');
    expect(kinds[0].kind).toBe('perfect');
    expect(c.reps).toBeGreaterThanOrEqual(1);
    expect(c.noReps).toBe(0);
  });

  it('막대 앞쪽(earlyLock 앞)에서 누르면 잠기고 동작이 시작되지 않는다', () => {
    const c = createDeadlift({ loadRel: 0.5 });
    const r = createRhythm();
    stepRhythm(r, 'deadlift', c, false, FRESH, DT);
    const out = stepRhythm(r, 'deadlift', c, true, FRESH, DT);
    expect(out.events).toContain('locked');
    expect(out.signal).toBe(false);
    expect(r.state).toBe('locked');
  });

  it('잠긴 동안 또 누르면 시간이 늘지만 상한을 넘지 않는다', () => {
    const c = createDeadlift({ loadRel: 0.5 });
    const r = createRhythm();
    stepRhythm(r, 'deadlift', c, false, FRESH, DT);
    stepRhythm(r, 'deadlift', c, true, FRESH, DT);
    const first = r.lock;
    for (let i = 0; i < 40; i += 1) {
      stepRhythm(r, 'deadlift', c, false, FRESH, DT);
      stepRhythm(r, 'deadlift', c, true, FRESH, DT);
    }
    expect(first).toBeLessThanOrEqual(TUNE.lockSec);
    expect(r.lock).toBeLessThanOrEqual(TUNE.lockMaxSec);
    expect(r.lock).toBeGreaterThan(first - 0.1);
    expect(r.streak).toBe(0);
  });

  it('잠금은 시간이 지나면 풀리고 막대가 다시 시작한다', () => {
    const c = createDeadlift({ loadRel: 0.5 });
    const r = createRhythm();
    stepRhythm(r, 'deadlift', c, false, FRESH, DT);
    stepRhythm(r, 'deadlift', c, true, FRESH, DT);
    for (let i = 0; i < Math.ceil((TUNE.lockSec + 0.2) / DT); i += 1) {
      stepRhythm(r, 'deadlift', c, false, FRESH, DT);
    }
    expect(r.state).not.toBe('locked');
  });

  it('약한 타이밍(q < weakBelow)은 데드리프트에서 noRep 이 난다', () => {
    const { c, kinds } = drive('deadlift', { pressAt: TUNE.earlyLock + 0.01, sec: 4 });
    expect(kinds[0].kind).toBe('early');
    expect(kinds[0].weak).toBe(true);
    expect(c.noReps).toBeGreaterThanOrEqual(1);
    expect(c.reps).toBe(0);
  });

  it('버피는 두 박(내리기, 점프)으로 한 번이 된다', () => {
    const { c, log } = drive('burpee', { pressAt: TUNE.windowCenter, sec: 8 });
    expect(log.filter((e) => e === 'beat').length).toBeGreaterThanOrEqual(2);
    expect(c.reps).toBeGreaterThanOrEqual(1);
  });

  it('로잉은 한 박에 스트로크 하나가 나간다', () => {
    const { c } = drive('rowing', { pressAt: TUNE.windowCenter, sec: 5 });
    expect(c.strokes).toBeGreaterThanOrEqual(1);
    expect(c.distance).toBeGreaterThan(0);
  });

  it('readyUnit 은 코어가 받을 수 있는 상태에서만 단위를 낸다', () => {
    expect(readyUnit('deadlift', createDeadlift({ loadRel: 0.5 }))).toBe('lift');
    expect(readyUnit('burpee', createBurpee())).toBe('down');
    expect(readyUnit('rowing', createRowing({ targetM: 200 }))).toBe('stroke');
    expect(readyUnit('burpee', { ...createBurpee(), phase: 'chest' })).toBeNull();
  });
});
