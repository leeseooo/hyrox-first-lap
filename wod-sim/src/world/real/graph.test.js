import { describe, expect, it } from 'vitest';
import { findWalkPath, snapJunctions } from './graph.js';

const road = (id, name, cls, pts, extra = {}) => ({
  id,
  name,
  cls,
  width: 6,
  lanes: 2,
  oneway: false,
  sidewalk: 'none',
  bridge: false,
  tunnel: false,
  pts,
  ...extra,
});

// 가짜 격자: 가로 두 줄(z=0, z=100), 세로 한 줄(x=0)이 둘을 잇는다
const grid = () => [
  road('r1', '가로1', 'residential', [
    [-100, 0],
    [0, 0],
    [100, 0],
  ]),
  road('r2', '가로2', 'residential', [
    [-100, 100],
    [0, 100],
    [100, 100],
  ]),
  road('r3', '세로', 'residential', [
    [0, 0],
    [0, 50],
    [0, 100],
  ]),
];

describe('findWalkPath', () => {
  it('두 길을 이어 최단 경로를 찾는다', () => {
    const found = findWalkPath(grid(), [-100, 0], [100, 100]);
    expect(found.ok).toBe(true);
    // 가로1 100 + 세로 100 + 가로2 100 = 300
    expect(found.cost).toBeGreaterThanOrEqual(300);
    expect(found.cost).toBeLessThan(330);
    expect(found.segs.length).toBeGreaterThan(2);
  });

  it('끝점이 길 중간이어도 길을 쪼개 붙는다', () => {
    const found = findWalkPath(grid(), [-30, 3], [60, 97]);
    expect(found.ok).toBe(true);
    expect(found.segs[0].a[0]).toBeCloseTo(-30, 0);
  });

  it('끊긴 길이면 실패와 까닭을 돌려준다', () => {
    const roads = grid().filter((r) => r.id !== 'r3');
    const found = findWalkPath(roads, [-100, 0], [100, 100]);
    expect(found.ok).toBe(false);
    expect(found.reason).toMatch(/이어지지 않는다/);
  });

  it('진출입 램프(link)와 차 전용 길(trunk)은 걷지 않는다', () => {
    const roads = grid().map((r) => (r.id === 'r3' ? { ...r, link: true } : r));
    expect(findWalkPath(roads, [-100, 0], [100, 100]).ok).toBe(false);
    const trunkOnly = grid().map((r) => (r.id === 'r3' ? { ...r, cls: 'trunk' } : r));
    expect(findWalkPath(trunkOnly, [-100, 0], [100, 100]).ok).toBe(false);
  });

  it('큰 길을 건너는 곳엔 가중이 붙어 작은 길 우회를 고른다', () => {
    // 같은 길이의 두 갈래: 하나는 큰 길(secondary) 교차로를 지난다
    const roads = [
      road('a1', '출발', 'residential', [
        [0, 0],
        [50, 0],
      ]),
      road('a2', '나가는', 'residential', [
        [50, 0],
        [100, 0],
      ]),
      road('big', '큰길', 'secondary', [
        [50, -60],
        [50, 0],
        [50, 60],
      ]),
      road('b1', '우회1', 'residential', [
        [0, 0],
        [0, 20],
        [50, 20],
        [100, 20],
        [100, 0],
      ]),
    ];
    const found = findWalkPath(roads, [0, 0], [100, 0]);
    expect(found.ok).toBe(true);
    expect(found.cost).toBeGreaterThan(100);
  });
});

describe('snapJunctions', () => {
  it('점을 공유하지 않은 T 자 이음을 잇는다', () => {
    const roads = [
      road('h', '가로', 'residential', [
        [-50, 0],
        [50, 0],
      ]),
      road('v', '세로', 'residential', [
        [0, 1],
        [0, 60],
      ]),
    ];
    expect(snapJunctions(roads, 2)).toBe(1);
    expect(findWalkPath(roads, [-50, 0], [0, 60]).ok).toBe(true);
  });
});
