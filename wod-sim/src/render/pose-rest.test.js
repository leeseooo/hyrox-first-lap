import { describe, expect, it } from 'vitest';
import { REST_FADE_P, REST_Y_TABLE, restDrop } from './pose.js';

describe('바 놓는 높이 보정(restDrop)', () => {
  it('45 lb 원판(표 기준)은 보정이 없다', () => {
    for (const p of [0, 0.2, 0.5, 1]) expect(restDrop(REST_Y_TABLE, p)).toBe(0);
  });

  it('작은 원판은 바닥에서 가장 많이 내리고 0.4 부터 0', () => {
    const restY = 0.115;
    expect(restDrop(restY, 0)).toBeCloseTo(REST_Y_TABLE - restY, 6);
    expect(restDrop(restY, REST_FADE_P)).toBeCloseTo(0, 6);
    expect(restDrop(restY, 0.9)).toBe(0);
  });

  it('올라가는 동안 줄기만 한다', () => {
    let prev = Infinity;
    for (let i = 0; i <= 40; i += 1) {
      const d = restDrop(0.025, (i / 40) * REST_FADE_P);
      expect(d).toBeLessThanOrEqual(prev + 1e-12);
      prev = d;
    }
  });

  it('더 큰 원판이나 숫자가 아닌 값은 0', () => {
    expect(restDrop(0.3, 0)).toBe(0);
    expect(restDrop(undefined, 0)).toBe(0);
    expect(restDrop(NaN, 0)).toBe(0);
  });
});
