import { describe, expect, it } from 'vitest';
import { makeRig } from '../rig-fixture.js';
import {
  LEGS,
  SLEEVES,
  ZONE,
  anatomyOf,
  buildClothes,
  cutKey,
  garmentFields,
  normalizeCut,
  paintClothes,
} from './garments.js';
import { tube } from './tube-fixture.js';

// 키 1.8 m 쯤의 사람 치수(묶는 자세, m)
const AT = {
  pelvis: [0, 0.95, 0],
  calf_l: [0.1, 0.5, 0],
  calf_r: [-0.1, 0.5, 0],
  foot_l: [0.1, 0.08, 0],
  foot_r: [-0.1, 0.08, 0.02],
  upperarm_l: [0.2, 1.4, 0],
  lowerarm_l: [0.45, 1.4, 0],
  hand_l: [0.7, 1.4, 0],
  neck_01: [0, 1.5, 0.01],
};

describe('anatomyOf', () => {
  it('뼈 위치에서 옷 치수를 뽑는다(좌우는 평균과 절댓값)', () => {
    const A = anatomyOf(AT);
    expect(A.hipY).toBe(0.95);
    expect(A.kneeY).toBeCloseTo(0.5, 6);
    expect(A.ankleY).toBeCloseTo(0.08, 6);
    expect(A.ankleZ).toBeCloseTo(0.01, 6);
    expect(A.shoulderX).toBeCloseTo(0.2, 6);
    expect(A.wristX).toBeCloseTo(0.7, 6);
    expect(A.neckY).toBe(1.5);
    expect(A.neckZ).toBe(0.01);
  });

  it('진짜 뼈대 표(rig-fixture)로도 순서가 맞다: 엉덩이 > 무릎 > 발목', () => {
    const { at } = makeRig();
    const pos = {};
    for (const n of Object.keys(AT)) pos[n] = at(n).toArray();
    const A = anatomyOf(pos);
    expect(A.hipY).toBeGreaterThan(A.kneeY);
    expect(A.kneeY).toBeGreaterThan(A.ankleY);
    expect(A.neckY).toBeGreaterThan(A.hipY);
  });
});

describe('normalizeCut, cutKey', () => {
  it('모르는 값은 반팔, 반바지로 되돌린다', () => {
    expect(normalizeCut()).toEqual({ sleeve: 'short', legs: 'short' });
    expect(normalizeCut({ sleeve: 'x', legs: 3 })).toEqual({ sleeve: 'short', legs: 'short' });
  });

  it('모양이 같으면 키가 같고 다르면 다르다', () => {
    const keys = new Set();
    for (const sleeve of SLEEVES) for (const legs of LEGS) keys.add(cutKey({ sleeve, legs }));
    expect(keys.size).toBe(SLEEVES.length * LEGS.length);
    expect(cutKey()).toBe(cutKey({ sleeve: 'short', legs: 'short' }));
  });
});

describe('garmentFields', () => {
  it('긴 소매는 소매 끝이 더 멀고 긴 바지는 밑단이 더 낮다', () => {
    const A = anatomyOf(AT);
    const s = garmentFields(A, { sleeve: 'short', legs: 'short' });
    const l = garmentFields(A, { sleeve: 'long', legs: 'long' });
    // 손목 근처 x 에서 짧은 소매는 밖, 긴 소매는 안
    expect(s.top(0.6, 1.4, 0)).toBeLessThan(0);
    expect(l.top(0.6, 1.4, 0)).toBeGreaterThan(0);
    expect(l.legHemY).toBeLessThan(s.legHemY);
  });

  it('상의 밑단은 하의 허리보다 아래라 허리를 덮는다', () => {
    const F = garmentFields(anatomyOf(AT));
    expect(F.hemY).toBeLessThan(F.waistY);
  });
});

describe('buildClothes', () => {
  const A = anatomyOf(AT);
  const body = tube({ seg: 16, rows: 90, r: 0.15, height: 1.8 });
  const clothes = buildClothes(body, A);
  const ys = Array.from(
    { length: clothes.position.length / 3 },
    (_, i) => clothes.position[i * 3 + 1],
  );
  const count = (z) => clothes.zone.filter((v) => v === z).length;

  it('여섯 색 칸이 모두 있고 꼭짓점마다 칸이 하나다', () => {
    expect(clothes.zone.length).toBe(ys.length);
    for (const z of Object.values(ZONE)) expect(count(z), `zone ${z}`).toBeGreaterThan(0);
    for (const v of clothes.zone) expect(v).toBeLessThanOrEqual(ZONE.SOLE);
  });

  it('색인이 범위를 벗어나지 않고 삼각형이 있다', () => {
    expect(clothes.index.length).toBeGreaterThan(0);
    expect(clothes.index.length % 3).toBe(0);
    for (const i of clothes.index) expect(i).toBeLessThan(ys.length);
  });

  it('신발은 바닥 아래로 내려가지 않는다', () => {
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(-1e-6);
  });

  it('윗옷은 하의 허리 위쪽, 하의는 허리 아래쪽에 있다', () => {
    const F = garmentFields(A);
    const of = (z) => ys.filter((_, i) => clothes.zone[i] === z);
    expect(Math.min(...of(ZONE.TOP_TRIM))).toBeGreaterThanOrEqual(F.hemY - 1e-6);
    expect(Math.max(...of(ZONE.BOTTOM))).toBeLessThanOrEqual(F.waistY + 1e-6);
    expect(Math.max(...of(ZONE.SHOE))).toBeLessThanOrEqual(A.ankleY + 0.06 + 0.02);
  });

  it('윗옷과 하의는 몸보다 바깥으로 부풀어 있다(신발은 다듬느라 조금 줄 수 있어 뺀다)', () => {
    let min = Infinity;
    for (let i = 0; i < ys.length; i++) {
      if (clothes.zone[i] === ZONE.SHOE || clothes.zone[i] === ZONE.SOLE) continue;
      min = Math.min(min, Math.hypot(clothes.position[i * 3], clothes.position[i * 3 + 2]));
    }
    expect(min).toBeGreaterThanOrEqual(0.15 - 1e-4);
  });

  it('뼈 가중치는 합이 1 이다', () => {
    for (let v = 0; v < ys.length; v++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += clothes.skinWeight[v * 4 + k];
      expect(sum).toBeCloseTo(1, 4);
    }
  });

  it('긴 소매와 긴 바지는 삼각형이 더 많다', () => {
    const long = buildClothes(body, A, { sleeve: 'long', legs: 'long' });
    expect(long.index.length).toBeGreaterThan(clothes.index.length);
  });
});

describe('paintClothes', () => {
  const palette = {
    [ZONE.TOP]: [1, 0, 0],
    [ZONE.BOTTOM]: [0, 1, 0],
    [ZONE.SOLE]: [0, 0, 1],
  };

  it('칸마다 팔레트 색을 칠한다', () => {
    const out = paintClothes(Uint8Array.from([ZONE.TOP, ZONE.BOTTOM, ZONE.SOLE]), palette);
    expect(Array.from(out)).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  });

  it('팔레트에 없는 칸은 윗옷 색으로 칠한다', () => {
    const out = paintClothes(Uint8Array.from([ZONE.SHOE]), palette);
    expect(Array.from(out)).toEqual([1, 0, 0]);
  });
});
