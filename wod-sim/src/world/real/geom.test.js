import { describe, expect, it } from 'vitest';
import {
  Grid,
  clipPolylineToRect,
  closestOnPolyline,
  convexOverlap,
  hashString,
  mulberry32,
  pointInPolygon,
  polygonsOverlap,
  polylineLength,
  rectAt,
  segIntersect,
  signedArea,
} from './geom.js';

const square = (x, z, s) => [
  [x, z],
  [x + s, z],
  [x + s, z + s],
  [x, z + s],
];

describe('geom', () => {
  it('mulberry32 는 같은 씨앗이면 같은 수열', () => {
    const a = mulberry32(7);
    const b = mulberry32(7);
    const xs = [a(), a(), a()];
    expect(xs).toEqual([b(), b(), b()]);
    for (const v of xs) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    expect(mulberry32(8)()).not.toBe(xs[0]);
  });

  it('hashString 은 안정적이고 서로 다르다', () => {
    expect(hashString('b-1')).toBe(hashString('b-1'));
    expect(hashString('b-1')).not.toBe(hashString('b-2'));
  });

  it('signedArea 는 (x,z) 에서 한쪽 방향이 양수', () => {
    expect(signedArea(square(0, 0, 10))).toBeCloseTo(100, 6);
    expect(signedArea([...square(0, 0, 10)].reverse())).toBeCloseTo(-100, 6);
  });

  it('pointInPolygon', () => {
    const sq = square(0, 0, 10);
    expect(pointInPolygon([5, 5], sq)).toBe(true);
    expect(pointInPolygon([15, 5], sq)).toBe(false);
  });

  it('closestOnPolyline 은 가장 가까운 점과 거리', () => {
    const line = [
      [0, 0],
      [10, 0],
      [10, 10],
    ];
    const c = closestOnPolyline([5, 3], line);
    expect(c.d).toBeCloseTo(3, 6);
    expect(c.q[0]).toBeCloseTo(5, 6);
    expect(c.q[1]).toBeCloseTo(0, 6);
  });

  it('segIntersect', () => {
    expect(segIntersect([0, 0], [10, 10], [0, 10], [10, 0])).toBeTruthy();
    expect(segIntersect([0, 0], [1, 0], [0, 5], [1, 5])).toBeFalsy();
  });

  it('겹침: 닿지 않으면 false, 겹치면 true, margin 은 간격', () => {
    const a = square(0, 0, 10);
    expect(convexOverlap(a, square(5, 5, 10), 0)).toBe(true);
    expect(convexOverlap(a, square(20, 0, 10), 0)).toBe(false);
    expect(convexOverlap(a, square(11, 0, 10), 0)).toBe(false);
    expect(convexOverlap(a, square(11, 0, 10), 2)).toBe(true);
    expect(polygonsOverlap(a, square(5, 5, 10), 0)).toBe(true);
    expect(polygonsOverlap(a, square(30, 30, 10), 0)).toBe(false);
  });

  it('rectAt 은 폭과 깊이 그대로의 사각형', () => {
    const r = rectAt(0, 0, 8, 10, 0);
    expect(Math.abs(signedArea(r))).toBeCloseTo(80, 6);
    const turned = rectAt(0, 0, 8, 10, Math.PI / 2);
    expect(Math.abs(signedArea(turned))).toBeCloseTo(80, 6);
  });

  it('polylineLength', () => {
    expect(
      polylineLength([
        [0, 0],
        [3, 4],
        [3, 14],
      ]),
    ).toBeCloseTo(15, 6);
  });

  it('clipPolylineToRect 는 박스 밖을 잘라 낸다', () => {
    const rect = { minX: -10, maxX: 10, minZ: -10, maxZ: 10 };
    const pieces = clipPolylineToRect(
      [
        [-30, 0],
        [30, 0],
      ],
      rect,
    );
    expect(pieces).toHaveLength(1);
    expect(pieces[0][0][0]).toBeCloseTo(-10, 6);
    expect(pieces[0].at(-1)[0]).toBeCloseTo(10, 6);
    expect(
      clipPolylineToRect(
        [
          [-30, 20],
          [30, 20],
        ],
        rect,
      ),
    ).toEqual([]);
  });

  it('Grid 는 박스에 걸리는 것만 돌려준다', () => {
    const g = new Grid(20);
    const a = { id: 'a' };
    const b = { id: 'b' };
    g.add(a, { minX: 0, maxX: 5, minZ: 0, maxZ: 5 });
    g.add(b, { minX: 100, maxX: 105, minZ: 100, maxZ: 105 });
    const hit = g.query({ minX: -1, maxX: 6, minZ: -1, maxZ: 6 });
    expect(hit).toContain(a);
    expect(hit).not.toContain(b);
  });
});
