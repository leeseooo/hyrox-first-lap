import { describe, expect, it } from 'vitest';
import {
  addFatigue,
  createStamina,
  fatigueLevel,
  limits,
  PARTS,
  restStep,
  spend,
  TUNE,
} from './stamina.js';

const DT = 1 / 60;

function spendFor(st, power, sec) {
  const steps = Math.round(sec / DT);
  let last = 0;
  for (let i = 0; i < steps; i += 1) last = spend(st, power, DT);
  return last;
}

describe('stamina: 전신 저장량 W', () => {
  it('CP 보다 세게 쓰면 W 가 줄고 약하게 쓰면 찬다', () => {
    const st = createStamina();
    spendFor(st, TUNE.cp + 100, 10);
    expect(st.W).toBeCloseTo(TUNE.wMax - 1000, 0);
    const low = st.W;
    spendFor(st, TUNE.cp - 100, 10);
    expect(st.W).toBeGreaterThan(low);
    expect(st.W).toBeLessThanOrEqual(TUNE.wMax);
  });

  it('W 가 바닥나면 출력이 CP 의 depletedFrac 배로 떨어진다', () => {
    const st = createStamina();
    let delivered = 0;
    for (let i = 0; i < 60 * 600 && !st.depleted; i += 1) {
      delivered = spend(st, 600, DT);
    }
    expect(st.depleted).toBe(true);
    expect(st.W).toBe(0);
    expect(delivered).toBeGreaterThan(TUNE.cp);
    // 그 뒤로는 600 을 요구해도 바닥 상한만 나온다. CP 보다 낮다
    const cap = TUNE.cp * TUNE.depletedFrac;
    expect(cap).toBeLessThan(TUNE.cp);
    expect(spend(st, 600, DT)).toBe(cap);
    expect(limits(st).powerCap).toBe(cap);
  });

  it('바닥난 채로 버티면 W 는 쉬는 것보다 느리게 찬다', () => {
    const slow = createStamina();
    slow.W = 0;
    slow.depleted = true;
    const rest = createStamina();
    rest.W = 0;
    rest.depleted = true;
    spendFor(slow, 600, 5);
    for (let i = 0; i < 60 * 5; i += 1) restStep(rest, DT);
    expect(slow.W).toBeGreaterThan(0);
    expect(slow.W).toBeLessThan(rest.W);
  });

  it('쉬면 W 가 다시 차고, 어느 정도 차야 다시 힘을 쓴다', () => {
    const st = createStamina();
    st.W = 0;
    st.depleted = true;
    restStep(st, DT);
    expect(st.depleted).toBe(true);
    for (let i = 0; i < 60 * 60; i += 1) restStep(st, DT);
    expect(st.depleted).toBe(false);
    expect(st.W).toBeGreaterThan(TUNE.unlockFrac * TUNE.wMax);
    expect(limits(st).powerCap).toBe(Infinity);
  });

  it('dt 를 잘게 나눠도 W 가 거의 같다', () => {
    const a = createStamina();
    const b = createStamina();
    for (let i = 0; i < 600; i += 1) spend(a, 400, DT);
    for (let i = 0; i < 1200; i += 1) spend(b, 400, DT / 2);
    expect(Math.abs(a.W - b.W)).toBeLessThan(1);
  });
});

describe('stamina: 부위 피로', () => {
  it('반복마다 피로가 쌓이고 1 을 넘지 않는다', () => {
    const st = createStamina();
    addFatigue(st, 'deadlift', 0.8);
    expect(st.fatigue.back).toBeGreaterThan(st.fatigue.shoulder);
    for (let i = 0; i < 500; i += 1) addFatigue(st, 'deadlift', 1);
    for (const p of PARTS) expect(st.fatigue[p]).toBeLessThanOrEqual(1);
  });

  it('무거울수록 같은 반복에 더 쌓인다', () => {
    const a = createStamina();
    const b = createStamina();
    addFatigue(a, 'deadlift', 0.3);
    addFatigue(b, 'deadlift', 0.9);
    expect(b.fatigue.back).toBeGreaterThan(a.fatigue.back);
  });

  it('쉬면 피로가 줄고 0 아래로 내려가지 않는다', () => {
    const st = createStamina();
    addFatigue(st, 'burpee', 1);
    const before = st.fatigue.lower;
    for (let i = 0; i < 60 * 10; i += 1) restStep(st, DT);
    expect(st.fatigue.lower).toBeLessThan(before);
    for (let i = 0; i < 60 * 600; i += 1) restStep(st, DT);
    expect(st.fatigue.lower).toBe(0);
  });

  it('피로가 쌓이면 최소 시간은 늘고 판정 창과 속도와 힘은 줄어든다', () => {
    const st = createStamina();
    const fresh = limits(st);
    expect(fresh.minTimeMul).toBe(1);
    expect(fresh.windowMul).toBe(1);
    expect(fresh.speedMul).toBe(1);
    for (let i = 0; i < 40; i += 1) addFatigue(st, 'deadlift', 1);
    const tired = limits(st);
    expect(fatigueLevel(st)).toBeGreaterThan(0.5);
    expect(tired.minTimeMul).toBeGreaterThan(fresh.minTimeMul);
    expect(tired.windowMul).toBeLessThan(fresh.windowMul);
    expect(tired.speedMul).toBeLessThan(fresh.speedMul);
    expect(tired.force.back).toBeLessThan(fresh.force.back);
  });

  it('W 가 줄어도 배율이 나빠진다', () => {
    const st = createStamina();
    st.W = TUNE.wMax * 0.2;
    const l = limits(st);
    expect(l.minTimeMul).toBeGreaterThan(1);
    expect(l.windowMul).toBeLessThan(1);
  });

  it('판정 창 배율은 바닥 아래로 내려가지 않는다', () => {
    const st = createStamina();
    for (const p of PARTS) st.fatigue[p] = 1;
    st.W = 0;
    expect(limits(st).windowMul).toBeGreaterThanOrEqual(TUNE.windowMin);
  });

  it('알 수 없는 운동은 던진다', () => {
    expect(() => addFatigue(createStamina(), 'nope', 1)).toThrow();
  });
});
