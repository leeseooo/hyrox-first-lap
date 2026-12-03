import { describe, expect, it } from 'vitest';
import {
  earClip,
  ensureCw,
  frames,
  insetPolygon,
  nearestOnPolyline,
  orientedRect,
  pointInPolygon,
  polylineLength,
  segIntersect,
  signedArea,
} from './geom.js';

const sq = [
  [0, 0],
  [4, 0],
  [4, 4],
  [0, 4],
];

describe('geom', () => {
  it('넓이 부호와 방향 통일', () => {
    expect(signedArea(sq)).toBeCloseTo(16);
    expect(signedArea(ensureCw(sq.slice().reverse()))).toBeGreaterThan(0);
  });
  it('안쪽 점 판정과 가장 가까운 점', () => {
    expect(pointInPolygon(2, 2, sq)).toBe(true);
    expect(pointInPolygon(5, 2, sq)).toBe(false);
    const n = nearestOnPolyline(2, 3, [
      [0, 0],
      [10, 0],
    ]);
    expect(n.d).toBeCloseTo(3);
    expect(n.s).toBeCloseTo(2);
    expect(
      polylineLength([
        [0, 0],
        [3, 4],
      ]),
    ).toBe(5);
  });
  it('선분 교차', () => {
    const h = segIntersect([0, 0], [4, 0], [2, -1], [2, 1]);
    expect(h.t).toBeCloseTo(0.5);
    expect(segIntersect([0, 0], [1, 0], [2, -1], [2, 1])).toBeNull();
  });
  it('프레임의 왼쪽은 (dz, -dx)', () => {
    const f = frames([
      [0, 0],
      [10, 0],
    ]);
    expect(f[0].nx).toBeCloseTo(0);
    expect(f[0].nz).toBeCloseTo(-1);
    expect(f[1].s).toBeCloseTo(10);
  });
  it('바깥으로 민 다각형이 더 크다', () => {
    const out = insetPolygon(ensureCw(sq), 1);
    expect(signedArea(out)).toBeCloseTo(36);
    expect(signedArea(insetPolygon(ensureCw(sq), -1))).toBeCloseTo(4);
  });
  it('귀 자르기는 오목 다각형 넓이를 보존한다', () => {
    const L = [
      [0, 0],
      [6, 0],
      [6, 2],
      [2, 2],
      [2, 6],
      [0, 6],
    ];
    const tris = earClip(L);
    expect(tris.length).toBe(4);
    let sum = 0;
    for (const t of tris) sum += Math.abs(signedArea(t.map((i) => L[i])));
    expect(sum).toBeCloseTo(signedArea(L));
    // 뒤집힌 순서도 같다
    const R = L.slice().reverse();
    let s2 = 0;
    for (const t of earClip(R)) s2 += Math.abs(signedArea(t.map((i) => R[i])));
    expect(s2).toBeCloseTo(signedArea(L));
  });
  it('가장 작은 회전 사각형', () => {
    const r = orientedRect([
      [0, 0],
      [10, 0],
      [10, 3],
      [0, 3],
    ]);
    expect(r.w).toBeCloseTo(10);
    expect(r.d).toBeCloseTo(3);
    expect(Math.abs(r.ux)).toBeCloseTo(1);
  });
});
