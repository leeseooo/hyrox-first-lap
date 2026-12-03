import { describe, expect, it } from 'vitest';
import {
  ChunkSink,
  chunkBox,
  chunkIndex,
  chunksOverlapping,
  clipPolygonToBox,
  distToBox,
} from './chunks.js';
import { RoadIndex } from './road-index.js';

describe('chunks', () => {
  it('음수 좌표도 아래로 내림한다', () => {
    expect(chunkIndex(-0.1)).toBe(-1);
    expect(chunkIndex(99.9)).toBe(0);
    expect(chunkIndex(100)).toBe(1);
  });
  it('상자까지 거리', () => {
    const b = chunkBox(0, 0);
    expect(distToBox(50, 50, b)).toBe(0);
    expect(distToBox(130, 50, b)).toBe(30);
    expect(distToBox(103, 104, b)).toBeCloseTo(5, 6);
  });
  it('범위가 걸치는 청크 목록', () => {
    const list = chunksOverlapping({ minX: 90, maxX: 210, minZ: -10, maxZ: 10 });
    expect(list.length).toBe(3 * 2);
  });
  it('같은 청크의 같은 층은 한 메시 데이터', () => {
    const s = new ChunkSink();
    expect(s.mesh('a', 10, 10)).toBe(s.mesh('a', 90, 90));
    expect(s.mesh('a', 10, 10)).not.toBe(s.mesh('a', 110, 10));
    expect(s.mesh('a', 10, 10)).not.toBe(s.mesh('b', 10, 10));
  });
  it('다각형 자르기: 사각형을 반으로', () => {
    const sq = [
      [-50, 10],
      [150, 10],
      [150, 60],
      [-50, 60],
    ];
    const out = clipPolygonToBox(sq, chunkBox(0, 0));
    const xs = out.map((p) => p[0]);
    expect(Math.min(...xs)).toBe(0);
    expect(Math.max(...xs)).toBe(100);
    expect(clipPolygonToBox(sq, chunkBox(5, 5))).toEqual([]);
  });
});

describe('RoadIndex', () => {
  const roads = [
    {
      id: 'a',
      width: 10,
      pts: [
        [0, 0],
        [100, 0],
      ],
    },
    {
      id: 'b',
      width: 4,
      pts: [
        [50, 0],
        [50, 80],
      ],
    },
  ];
  it('가장 가까운 길과 가장자리 거리를 준다', () => {
    const idx = new RoadIndex(roads);
    const n = idx.nearest(20, 8, 30);
    expect(n.road.id).toBe('a');
    expect(n.d).toBeCloseTo(8, 6);
    expect(n.edge).toBeCloseTo(3, 6);
    expect(idx.nearest(50, 40, 10).road.id).toBe('b');
    expect(idx.nearest(500, 500, 10)).toBeNull();
  });
});
