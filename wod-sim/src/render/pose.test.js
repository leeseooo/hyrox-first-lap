import { describe, expect, it } from 'vitest';
import { DEADLIFT_KEYS, sampleKeys } from '../data/poses/deadlift.js';
import { strainOf } from './pose.js';

describe('데드리프트 포즈 표', () => {
  it('처음과 끝은 표의 값 그대로다', () => {
    const first = DEADLIFT_KEYS[0];
    const last = DEADLIFT_KEYS[DEADLIFT_KEYS.length - 1];
    expect(sampleKeys(DEADLIFT_KEYS, 0).barY).toBeCloseTo(first.barY, 6);
    expect(sampleKeys(DEADLIFT_KEYS, 1).barY).toBeCloseTo(last.barY, 6);
    expect(sampleKeys(DEADLIFT_KEYS, 1).lean).toBeCloseTo(last.lean, 6);
  });

  it('바는 바닥에서 락아웃까지 거꾸로 가지 않는다', () => {
    let prev = -Infinity;
    for (let i = 0; i <= 100; i += 1) {
      const y = sampleKeys(DEADLIFT_KEYS, i / 100).barY;
      expect(y).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = y;
    }
  });

  it('바닥에서는 바 중심이 플레이트 반지름(0.225m)에 있다', () => {
    expect(sampleKeys(DEADLIFT_KEYS, 0).barY).toBeCloseTo(0.225, 3);
  });

  it('락아웃에서 상체는 거의 곧게 선다(±5도)', () => {
    expect(Math.abs(sampleKeys(DEADLIFT_KEYS, 1).lean)).toBeLessThanOrEqual(5);
  });

  it('범위 밖 progress 는 끝값으로 고정한다', () => {
    expect(sampleKeys(DEADLIFT_KEYS, -1).barY).toBeCloseTo(sampleKeys(DEADLIFT_KEYS, 0).barY, 6);
    expect(sampleKeys(DEADLIFT_KEYS, 2).barY).toBeCloseTo(sampleKeys(DEADLIFT_KEYS, 1).barY, 6);
  });
});

describe('strainOf', () => {
  it('락아웃과 바닥에서는 힘든 정도가 거의 없다', () => {
    expect(strainOf(1, 1)).toBeLessThan(0.1);
    expect(strainOf(0, 1)).toBeLessThan(0.05);
  });

  it('무거울수록 더 힘들다', () => {
    expect(strainOf(0.4, 1)).toBeGreaterThan(strainOf(0.4, 0.6));
    expect(strainOf(0.4, 0.6)).toBeGreaterThan(strainOf(0.4, 0.2));
  });

  it('0 에서 1 사이다', () => {
    for (let i = 0; i <= 20; i += 1) {
      const s = strainOf(i / 20, 1);
      expect(s).toBeGreaterThanOrEqual(0);
      expect(s).toBeLessThanOrEqual(1);
    }
  });
});
