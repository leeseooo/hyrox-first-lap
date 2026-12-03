import { describe, expect, it } from 'vitest';
import { PEOPLE } from '../../data/people.js';
import { bodyDims } from './dims.js';
import { PoseBuf, blendBufs, solveLegs, stepHalf, walkRate } from './poses.js';

const d = bodyDims(PEOPLE[0]);

// 풀이로 나온 각도에서 발목 위치(앞쪽 z, 높이 y)를 되짚는다
function footOf(res, side) {
  const { a, k } = res[side];
  return {
    z: d.thigh * Math.sin(a) + d.shin * Math.sin(a - k),
    y: d.thigh * Math.cos(a) + d.shin * Math.cos(a - k),
  };
}

describe('다리 풀이', () => {
  it('두 발이 선 자세 높이에 있으면 골반은 거의 내려가지 않는다', () => {
    const buf = new PoseBuf();
    const res = solveLegs(buf, d, { L: { z: 0, h: 0 }, R: { z: 0, h: 0 } });
    expect(res.dy).toBeLessThanOrEqual(0);
    expect(res.dy).toBeGreaterThan(-0.02);
  });

  it('발이 닿아야 할 자리에 정확히 닿는다', () => {
    const buf = new PoseBuf();
    const feet = { L: { z: 0.25, h: 0 }, R: { z: -0.2, h: 0.05 } };
    const res = solveLegs(buf, d, feet);
    for (const side of ['L', 'R']) {
      const f = footOf(res, side);
      expect(f.z).toBeCloseTo(feet[side].z, 4);
      expect(f.y).toBeCloseTo(d.thigh + d.shin + res.dy - feet[side].h, 4);
    }
  });

  it('골반을 고정(스쿼트)해도 발 위치가 맞는다', () => {
    const buf = new PoseBuf();
    const res = solveLegs(
      buf,
      d,
      { L: { z: 0.05, h: 0 }, R: { z: 0.05, h: 0 } },
      { hipDrop: -0.3 },
    );
    expect(res.dy).toBe(-0.3);
    const f = footOf(res, 'L');
    expect(f.y).toBeCloseTo(d.thigh + d.shin - 0.3, 3);
    // 골반이 내려가면 무릎이 접힌다
    expect(res.L.k).toBeGreaterThan(0.5);
  });

  it('쭉 뻗은 다리는 길이를 넘지 않는다', () => {
    const buf = new PoseBuf();
    const res = solveLegs(buf, d, { L: { z: 2, h: 0 }, R: { z: 0, h: 0 } });
    const f = footOf(res, 'L');
    expect(Math.hypot(f.z, f.y)).toBeLessThanOrEqual(d.thigh + d.shin);
  });
});

describe('걸음', () => {
  it('걸음 속도 0 이면 위상이 돌지 않는다', () => {
    expect(walkRate(0, d, {})).toBe(0);
  });

  it('걸음 위상 속도는 이동 속도에 비례한다(발 미끄러짐 방지)', () => {
    expect(walkRate(2, d, {})).toBeCloseTo(2 * walkRate(1, d, {}), 8);
    // 한 주기 동안 가는 거리는 보폭 두 번에 서 있는 비율을 나눈 값이다
    const cycleDist = (1 / walkRate(1, d, {})) * 1;
    expect(cycleDist).toBeCloseTo((2 * stepHalf(d, {})) / 0.58, 6);
  });

  it('보폭 배율이 크면 같은 속도에서 더 천천히 돈다', () => {
    expect(walkRate(1.3, d, { step: 1.2 })).toBeLessThan(walkRate(1.3, d, { step: 1 }));
  });
});

describe('PoseBuf', () => {
  it('회전과 이동을 더하고 크기는 덮어쓴다', () => {
    const b = new PoseBuf();
    b.r('head', 0.1, 0, 0).r('head', 0.2, 0, 0.1).p('pelvis', 0, 0.1, 0).s('mouth', 1, 0.5, 1);
    expect(b.rot.get('head')).toEqual([expect.closeTo(0.3), 0, 0.1]);
    expect(b.pos.get('pelvis')).toEqual([0, 0.1, 0]);
    expect(b.scl.get('mouth')).toEqual([1, 0.5, 1]);
  });

  it('섞을 때 한쪽에 없는 값은 기본값으로 본다', () => {
    const a = new PoseBuf().r('head', 1, 0, 0).s('eyes', 1, 0, 1);
    const b = new PoseBuf();
    const out = blendBufs(a, b, 0.5, new PoseBuf());
    expect(out.rot.get('head')[0]).toBeCloseTo(0.5);
    expect(out.scl.get('eyes')[1]).toBeCloseTo(0.5);
  });
});
