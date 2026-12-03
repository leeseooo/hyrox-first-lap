import { describe, expect, it } from 'vitest';
import { makeFakeOsm } from './fake-osm.js';
import { buildAreas, buildBuildings, buildRoads, parseOsm } from './build.js';
import { makeProjection } from './geo.js';
import { convexOverlap, polygonSegDist } from './geom.js';
import { makeInfill } from './infill.js';

function fixture() {
  const { raw, config, bounds } = makeFakeOsm();
  const proj = makeProjection(config.origin);
  const { ways } = parseOsm(raw, proj);
  const roads = buildRoads(ways, bounds);
  const areas = buildAreas(ways);
  const buildings = buildBuildings(ways, areas);
  return { roads, areas, buildings, region: bounds };
}

describe('makeInfill', () => {
  it('같은 씨앗이면 같은 결과', () => {
    const f = fixture();
    const a = makeInfill({ ...f, seed: 42 });
    const b = makeInfill({ ...f, seed: 42 });
    expect(a.length).toBeGreaterThan(5);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const c = makeInfill({ ...f, seed: 43 });
    expect(JSON.stringify(c)).not.toBe(JSON.stringify(a));
  });

  it('infill 끼리, osm 건물과 겹치지 않는다', () => {
    const f = fixture();
    const infill = makeInfill({ ...f, seed: 1 });
    for (let i = 0; i < infill.length; i++) {
      for (let j = i + 1; j < infill.length; j++) {
        expect(convexOverlap(infill[i].pts, infill[j].pts, 0)).toBe(false);
      }
      for (const o of f.buildings) {
        expect(convexOverlap(infill[i].pts, o.pts, 0)).toBe(false);
      }
    }
  });

  it('차도 위에 짓지 않는다', () => {
    const f = fixture();
    const infill = makeInfill({ ...f, seed: 1 });
    for (const b of infill) {
      for (const r of f.roads) {
        for (let k = 0; k + 1 < r.pts.length; k++) {
          expect(polygonSegDist(b.pts, r.pts[k], r.pts[k + 1])).toBeGreaterThan(r.width / 2);
        }
      }
    }
  });

  it('건물 모양: 필지 깊이 안, source 가 infill, id 는 i-N', () => {
    const f = fixture();
    const infill = makeInfill({ ...f, seed: 1 });
    for (const b of infill) {
      expect(b.source).toBe('infill');
      expect(b.id).toMatch(/^i-\d+$/);
      expect(b.levels).toBeGreaterThanOrEqual(1);
      expect(b.h).toBe(b.levels * 3 + 1);
      expect(['villa', 'house', 'shop']).toContain(b.kind);
    }
  });

  it('공원 안에는 짓지 않는다', () => {
    const f = fixture();
    const park = f.areas.find((a) => a.kind === 'park');
    expect(park).toBeTruthy();
    const xs = park.pts.map((p) => p[0]);
    const zs = park.pts.map((p) => p[1]);
    const inside = (p) =>
      p[0] > Math.min(...xs) &&
      p[0] < Math.max(...xs) &&
      p[1] > Math.min(...zs) &&
      p[1] < Math.max(...zs);
    for (const b of makeInfill({ ...f, seed: 1 })) {
      expect(b.pts.some(inside)).toBe(false);
    }
  });
});
