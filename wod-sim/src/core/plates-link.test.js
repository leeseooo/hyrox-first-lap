import { describe, expect, it } from 'vitest';
import { LOAD_REL_MAX_LB, LOAD_REL_MIN_LB, barRestHeightM, loadRelOfTotal } from './plates-link.js';
import { createBarbell } from './plates.js';

describe('총 무게를 loadRel 로', () => {
  it('끝값과 가운데', () => {
    expect(loadRelOfTotal(LOAD_REL_MIN_LB)).toBe(0);
    expect(loadRelOfTotal(LOAD_REL_MAX_LB)).toBe(1);
    expect(loadRelOfTotal(135)).toBeCloseTo(0.5, 6);
  });

  it('범위 밖은 끝값으로 자른다', () => {
    expect(loadRelOfTotal(0)).toBe(0);
    expect(loadRelOfTotal(500)).toBe(1);
  });

  it('무게가 늘면 줄어들지 않는다', () => {
    let prev = -1;
    for (let lb = 0; lb <= 300; lb += 5) {
      const v = loadRelOfTotal(lb);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });

  it('숫자가 아니거나 범위가 거꾸로면 0', () => {
    for (const bad of [NaN, Infinity, '135', null, undefined]) expect(loadRelOfTotal(bad)).toBe(0);
    expect(loadRelOfTotal(135, { minLb: 100, maxLb: 100 })).toBe(0);
  });

  it('범위를 바꿔 넘길 수 있다', () => {
    expect(loadRelOfTotal(150, { minLb: 100, maxLb: 200 })).toBeCloseTo(0.5, 6);
  });
});

describe('바가 바닥에 놓인 높이', () => {
  it('45 lb 원판은 반지름 0.225 m', () => {
    expect(barRestHeightM(createBarbell({ barId: 'bar45', plates: ['p45'] }))).toBeCloseTo(
      0.225,
      6,
    );
  });

  it('가장 큰 원판이 정한다', () => {
    expect(barRestHeightM(createBarbell({ barId: 'bar45', plates: ['p25', 'p10'] }))).toBeCloseTo(
      0.17,
      6,
    );
    expect(barRestHeightM(createBarbell({ barId: 'bar45', plates: ['p10', 'p45'] }))).toBeCloseTo(
      0.225,
      6,
    );
  });

  it('원판이 없으면 슬리브 반지름', () => {
    expect(barRestHeightM(createBarbell({ barId: 'bar45', plates: [] }))).toBeCloseTo(0.025, 6);
  });

  it('상태가 없어도 던지지 않는다', () => {
    expect(barRestHeightM(undefined)).toBeCloseTo(0.025, 6);
  });
});
