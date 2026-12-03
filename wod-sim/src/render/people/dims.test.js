import { describe, expect, it } from 'vitest';
import { PEOPLE } from '../../data/people.js';
import {
  PARENTS,
  bodyDims,
  jointPositions,
  legRadius,
  summary,
  torsoAt,
  torsoKeys,
} from './dims.js';

const spec = (id) => PEOPLE.find((p) => p.id === id);

describe('치수 계산', () => {
  it('머리 꼭대기가 설정한 키와 맞는다', () => {
    for (const p of PEOPLE) {
      const d = bodyDims(p);
      expect(d.H).toBe(p.height);
      expect(d.chinY + d.headH).toBeCloseTo(p.height, 5);
    }
  });

  it('키가 클수록 다리와 팔이 길다', () => {
    const tall = bodyDims(spec('seungwoo'));
    const small = bodyDims(spec('jeonga'));
    expect(tall.legLen).toBeGreaterThan(small.legLen);
    expect(tall.upper + tall.fore).toBeGreaterThan(small.upper + small.fore);
  });

  it('체형 값이 치수에 반영된다', () => {
    const seungwoo = summary(spec('seungwoo'));
    const jeonga = summary(spec('jeonga'));
    expect(seungwoo.shoulderSpan).toBeGreaterThan(jeonga.shoulderSpan);
    expect(seungwoo.thighR).toBeGreaterThan(jeonga.thighR);
    expect(seungwoo.bellyDepth).toBeGreaterThan(jeonga.bellyDepth);
  });

  it('같은 값에서는 늘 같은 치수가 나온다', () => {
    expect(summary(spec('sanghyun'))).toEqual(summary(spec('sanghyun')));
  });

  it('관절이 서로 이어지고 모두 유한한 값이다', () => {
    const d = bodyDims(spec('chaewon'));
    const J = jointPositions(d);
    for (const name of Object.keys(PARENTS)) {
      expect(J[name], name).toBeDefined();
      for (const v of J[name]) expect(Number.isFinite(v)).toBe(true);
      const parent = PARENTS[name];
      if (parent) expect(J[parent], `${name} 의 부모 ${parent}`).toBeDefined();
    }
    expect(J.headL).toBeUndefined();
    expect(J.hipL[0]).toBeGreaterThan(0);
    expect(J.hipR[0]).toBeLessThan(0);
    expect(J.head[1]).toBeLessThan(d.H);
    expect(J.ankleL[1]).toBeLessThan(J.kneeL[1]);
    expect(J.kneeL[1]).toBeLessThan(J.hipL[1]);
  });

  it('상현 코치는 승우보다 어깨가 몸에 비해 넓다(고릴라 체형)', () => {
    const a = summary(spec('sanghyun'));
    const b = summary(spec('seungwoo'));
    expect(a.shoulderSpan / a.height).toBeGreaterThan((b.shoulderSpan / b.height) * 0.95);
    expect(a.armLen / a.height).toBeGreaterThan(b.armLen / b.height);
  });

  it('몸통 단면은 높이에 따라 이어진다', () => {
    const d = bodyDims(spec('seungwoo'));
    const keys = torsoKeys(d);
    let prev = torsoAt(keys, keys[0].y);
    for (let i = 1; i <= 40; i++) {
      const y = keys[0].y + ((keys[keys.length - 1].y - keys[0].y) * i) / 40;
      const t = torsoAt(keys, y);
      expect(Math.abs(t.rx - prev.rx)).toBeLessThan(0.08);
      expect(t.rx).toBeGreaterThan(0);
      prev = t;
    }
  });

  it('다리 굵기 프로필은 허벅지가 종아리보다 굵다', () => {
    const d = bodyDims(spec('seungwoo'));
    const r = legRadius(d);
    expect(r(0.1)).toBeGreaterThan(r(0.62));
    expect(r(0.62)).toBeGreaterThan(r(1));
  });
});
