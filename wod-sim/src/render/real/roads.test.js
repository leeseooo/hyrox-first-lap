import { describe, expect, it } from 'vitest';
import { ChunkSink, chunkStats } from './chunks.js';
import {
  buildRoads,
  findJunctions,
  mergeIntervals,
  prepPts,
  sidewalkHeightAt,
  subtractIntervals,
} from './roads.js';

const road = (id, cls, width, pts, extra = {}) => ({
  id,
  name: id,
  cls,
  width,
  lanes: cls === 'service' ? 0 : 4,
  oneway: false,
  sidewalk: cls === 'service' ? 'none' : 'both',
  bridge: false,
  tunnel: false,
  pts,
  ...extra,
});

const town = () => ({
  roads: [
    road('main', 'secondary', 14, [
      [-100, 0],
      [100, 0],
    ]),
    road('alley', 'service', 5, [
      [0, 60],
      [0, 0],
    ]),
    road('foot', 'footway', 2, [
      [-20, 30],
      [20, 30],
    ]),
  ],
  crossings: [{ x: -30, z: 0, yaw: Math.PI / 2, signal: true, w: 14 }],
});

describe('roads 구간 도우미', () => {
  it('구간을 합치고 뺀다', () => {
    expect(
      mergeIntervals([
        [5, 8],
        [1, 3],
        [2, 4],
      ]),
    ).toEqual([
      [1, 4],
      [5, 8],
    ]);
    expect(
      subtractIntervals(0, 10, [
        [2, 3],
        [7, 12],
      ]),
    ).toEqual([
      [0, 2],
      [3, 7],
    ]);
    expect(subtractIntervals(0, 10, [[-1, 11]])).toEqual([]);
  });
  it('점을 쪼갠다', () => {
    const p = prepPts([
      [0, 0],
      [0, 0],
      [50, 0],
    ]);
    expect(p.length).toBeGreaterThan(4);
  });
});

describe('roads 교차와 쌓기', () => {
  it('T 자 교차를 두 길 모두에서 찾는다', () => {
    const d = town();
    const roads = d.roads.map((r) => ({ ...r, pts: prepPts(r.pts) }));
    const j = findJunctions(roads);
    expect(j[0].some((x) => x.other === 1)).toBe(true);
    expect(j[1].some((x) => x.other === 0)).toBe(true);
    const onMain = j[0].find((x) => x.other === 1);
    expect(onMain.s).toBeCloseTo(100, 0);
    expect(onMain.half).toBeGreaterThan(2.5);
  });
  it('층별로 삼각형이 쌓인다', () => {
    const sink = new ChunkSink();
    const out = buildRoads(sink, town());
    const st = chunkStats(sink);
    expect(st.tris).toBeGreaterThan(200);
    const names = new Set();
    for (const c of sink.chunks.values()) for (const k of c.layers.keys()) names.add(k);
    for (const n of ['asphalt', 'alley', 'sidewalk', 'curb', 'paint', 'wear', 'tactile']) {
      expect(names.has(n)).toBe(true);
    }
    expect(out.crossings.length).toBe(1);
  });
  it('법선은 모두 위쪽(바닥 층)', () => {
    const sink = new ChunkSink();
    buildRoads(sink, town());
    for (const c of sink.chunks.values()) {
      for (const layer of ['asphalt', 'alley', 'paint']) {
        const m = c.layers.get(layer);
        if (!m) continue;
        for (let i = 1; i < m.nor.length; i += 3) expect(m.nor[i]).toBeGreaterThan(0.99);
      }
    }
  });
  it('보도 위 높이', () => {
    const d = town();
    const sink = new ChunkSink();
    const out = buildRoads(sink, d);
    // 큰길 북쪽 가장자리(z=-7) 바깥 1 m
    expect(sidewalkHeightAt(out.index, 50, -8)).toBeGreaterThan(0.1);
    expect(sidewalkHeightAt(out.index, 50, 0)).toBe(0);
  });
  it('차도 높이는 큰 길이 골목보다 높다', () => {
    const d = town();
    const sink = new ChunkSink();
    const out = buildRoads(sink, d);
    expect(out.levels[0]).toBeGreaterThan(out.levels[1]);
  });
});
