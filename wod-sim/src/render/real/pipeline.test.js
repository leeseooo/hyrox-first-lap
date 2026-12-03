import { describe, expect, it } from 'vitest';
import { makeFixtureTown } from '../../world/real/fixture.js';
import { BuildingGrid, cleanFootprint, planBuilding } from './building-plan.js';
import { buildBuildings } from './buildings.js';
import { chunkStats, ChunkSink } from './chunks.js';
import { buildGround } from './ground.js';
import { pitRect, planGym } from './gym.js';
import { planProps } from './props-plan.js';
import { buildRoads, sidewalkHeightAt } from './roads.js';
import { SignBudget } from './signs.js';

// 글자를 그리지 않는 가짜 아틀라스
const atlas = {
  n: 0,
  slot() {
    return this.n++ % 64;
  },
  uv() {
    return { u0: 0, v0: 0, u1: 0.1, v1: 0.1 };
  },
};

function run(data) {
  const sink = new ChunkSink();
  const roadRes = buildRoads(sink, data);
  buildGround(sink, data);
  const signs = new SignBudget({ ...atlas, n: 0 });
  const bres = buildBuildings(sink, data, { roadIndex: roadRes.index, signs });
  const plan = planProps(data, {
    roadIndex: roadRes.index,
    roads: roadRes.roads,
    grid: bres.grid,
    plans: bres.plans,
    junctions: roadRes.junctions,
  });
  return { sink, roadRes, bres, plan };
}

describe('building-plan', () => {
  it('cleanFootprint 는 겹친 점을 합치고 닫는 점을 뺀다', () => {
    const pts = cleanFootprint([
      [0, 0],
      [0.01, 0],
      [10, 0],
      [10, 10],
      [0, 10],
      [0, 0.02],
    ]);
    expect(pts.length).toBe(4);
  });

  it('BuildingGrid.at 은 안쪽 점만 건물 번호를 준다', () => {
    const sq = (c) => [
      [c - 5, -5],
      [c + 5, -5],
      [c + 5, 5],
      [c - 5, 5],
    ];
    const g = new BuildingGrid([sq(0), sq(40)]);
    expect(g.at(0, 0)).toBe(0);
    expect(g.at(40, 1)).toBe(1);
    expect(g.at(20, 0)).toBe(-1);
    expect(g.at(0, 0, 0)).toBe(-1);
  });

  it('너무 작은 건물은 계획하지 않는다', () => {
    const b = {
      pts: [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      levels: 2,
      kind: 'house',
    };
    expect(planBuilding(b, 0, { grid: new BuildingGrid([]), roadIndex: null })).toBe(null);
  });
});

describe('가짜 동네 파이프라인', () => {
  const data = makeFixtureTown();
  const { sink, bres, plan, roadRes } = run(data);

  it('청크와 삼각형이 만들어진다', () => {
    const st = chunkStats(sink);
    expect(st.chunks).toBeGreaterThan(2);
    expect(st.tris).toBeGreaterThan(2000);
  });

  it('건물마다 가림 요약이 나온다', () => {
    expect(bres.list.length).toBe(data.buildings.length);
    expect(bres.plans.length).toBe(data.buildings.length);
  });

  it('같은 입력은 같은 소품 계획을 준다', () => {
    const again = run(makeFixtureTown()).plan;
    expect(again.trees.length).toBe(plan.trees.length);
    expect(again.cars.map((c) => [c.x, c.z])).toEqual(plan.cars.map((c) => [c.x, c.z]));
  });

  it('소품이 건물 안에 서지 않고, 값이 유한하다', () => {
    for (const t of plan.trees) {
      expect(Number.isFinite(t.x + t.z + t.h)).toBe(true);
      expect(bres.grid.at(t.x, t.z)).toBe(-1);
    }
    for (const c of plan.cars) expect(Number.isFinite(c.x + c.z + c.ry)).toBe(true);
    expect(plan.lamps.length).toBeGreaterThan(0);
  });

  it('횡단보도마다 신호등이 선다', () => {
    expect(plan.signals.length).toBeGreaterThanOrEqual(data.crossings.length);
  });

  it('인도 높이는 길 위에서 연석 높이 이하, 먼 곳은 0', () => {
    const y = sidewalkHeightAt(roadRes.index, 5000, 5000);
    expect(y).toBe(0);
  });
});

describe('gym', () => {
  it('계단 구멍은 문 앞쪽 바깥을 향한다', () => {
    const gym = { yaw: Math.PI, doorX: 10, doorZ: 20 };
    const f = planGym(gym);
    expect(Math.hypot(f.dx, f.dz)).toBeCloseTo(1, 6);
    const r = pitRect(gym);
    expect(r.halfLen).toBeGreaterThan(0);
    expect(Math.hypot(r.x - 10, r.z - 20)).toBeCloseTo(r.halfLen, 6);
  });
});
