import { describe, expect, it } from 'vitest';
import { makeFixtureTown } from './fixture.js';
import { compassOf, compassText, createGuideIndex, guideAt, roadAt } from './guide.js';

const data = makeFixtureTown();
const idx = createGuideIndex(data);
// 경로: (0,0) -> (0,-33) -> (-12,-33) -> (-60,-33) -> (-110,-33), 총 길이 33 + 12 + 48 + 50 = 143

describe('방위', () => {
  it('북 0, 동 PI/2, 남 PI, 서 -PI/2', () => {
    expect(compassOf(0, -1)).toBeCloseTo(0, 9);
    expect(compassOf(1, 0)).toBeCloseTo(Math.PI / 2, 9);
    expect(Math.abs(compassOf(0, 1))).toBeCloseTo(Math.PI, 9);
    expect(compassOf(-1, 0)).toBeCloseTo(-Math.PI / 2, 9);
  });

  it('8방위 글', () => {
    expect(compassText(0)).toBe('북쪽');
    expect(compassText(Math.PI / 2)).toBe('동쪽');
    expect(compassText(-Math.PI / 2)).toBe('서쪽');
    expect(compassText(Math.PI)).toBe('남쪽');
    expect(compassText(-Math.PI / 4)).toBe('북서쪽');
    expect(compassText(Math.PI * 1.5)).toBe('서쪽');
  });
});

describe('경로 진행', () => {
  it('출발점에서는 진행 0, 남은 거리는 전체', () => {
    const g = guideAt(idx, 0, 0);
    expect(g.off).toBeCloseTo(0, 9);
    expect(g.along).toBeCloseTo(0, 9);
    expect(g.length).toBeCloseTo(143, 6);
    expect(g.progress).toBe(0);
    expect(g.remaining).toBeCloseTo(143, 6);
  });

  it('경로 위 중간 점의 진행과 남은 거리', () => {
    const g = guideAt(idx, -30, -33);
    // 33 + 12 + 18 = 63
    expect(g.along).toBeCloseTo(63, 6);
    expect(g.progress).toBeCloseTo(63 / 143, 6);
    expect(g.remaining).toBeCloseTo(80, 6);
    expect(g.off).toBeCloseTo(0, 9);
  });

  it('경로 옆으로 벗어난 거리와 돌아갈 점', () => {
    const g = guideAt(idx, -30, -23);
    expect(g.off).toBeCloseTo(10, 9);
    expect(g.back.x).toBeCloseTo(-30, 9);
    expect(g.back.z).toBeCloseTo(-33, 9);
    expect(g.back.dist).toBeCloseTo(10, 9);
    // 경로는 북쪽(위)에 있다
    expect(compassText(g.back.compass)).toBe('북쪽');
  });

  it('도착점에서는 진행 1, 남은 거리 0', () => {
    const g = guideAt(idx, -110, -33);
    expect(g.progress).toBeCloseTo(1, 9);
    expect(g.remaining).toBeCloseTo(0, 6);
    expect(g.step).toBeNull();
  });
});

describe('다음 안내', () => {
  it('출발에서는 첫 안내(큰길로 나가 서쪽으로)와 그 때까지 거리', () => {
    const g = guideAt(idx, 0, 0);
    expect(g.step.index).toBe(0);
    expect(g.step.text).toBe('큰길로 나가 서쪽으로');
    expect(g.step.dist).toBeCloseTo(33, 6);
    expect(g.step.street).toBe('큰길');
  });

  it('첫 안내 지점을 지나면 다음 안내로 넘어간다', () => {
    const g = guideAt(idx, -20, -33);
    expect(g.step.index).toBe(1);
    expect(g.step.text).toBe('지하 계단으로 내려가기');
    expect(g.step.dist).toBeCloseTo(90, 6);
  });

  it('안내 지점 1 m 안은 지난 것으로 본다', () => {
    expect(guideAt(idx, 0, -32.5).step.index).toBe(1);
    expect(guideAt(idx, 0, -30).step.index).toBe(0);
  });
});

describe('서 있는 도로 이름', () => {
  it('골목 위와 큰 길 위', () => {
    expect(roadAt(idx, 0, -10).name).toBe('가짜대로1번길');
    expect(guideAt(idx, 0, -10).road).toBe('골목');
    expect(guideAt(idx, -30, -33).road).toBe('큰길');
  });

  it('보도가 있는 큰 길은 차도 밖 보도까지, 보도가 없는 골목은 갓길까지', () => {
    // 큰길 중심 z=-40, 반폭 7 + 보도 2.5 = 9.5
    expect(guideAt(idx, -90, -40 + 9).road).toBe('큰길');
    expect(guideAt(idx, -90, -40 + 10.5).road).toBeNull();
    // 골목1번길 반폭 2.5 + 갓길 1
    expect(guideAt(idx, 3.2, 10).road).toBe('골목');
    expect(guideAt(idx, 5, 10).road).toBeNull();
  });

  it('길이 아니면 null 이고 이름 없는 길도 종류 글이 나온다', () => {
    const g = guideAt(idx, -20, 50);
    expect(g.road).toBeNull();
    expect(g.onRoad).toBe(false);
    const f = guideAt(idx, -30, 20);
    expect(f.road).toBe('보행로');
    expect(f.onRoad).toBe(true);
  });

  it('서 있는 길과 다음 안내에 실제 도로명이 나오지 않는다', () => {
    const names = data.roads.map((r) => r.name).filter(Boolean);
    expect(names.length).toBeGreaterThan(0);
    for (const [x, z] of [
      [0, -10],
      [-30, -33],
      [3.2, 10],
      [-30, 20],
    ]) {
      const g = guideAt(idx, x, z);
      const shown = JSON.stringify([g.road, g.step?.text, g.step?.street]);
      for (const n of names) expect(shown).not.toContain(n);
    }
  });

  it('여러 길이 겹친 곳은 가장자리에 더 깊이 든 길', () => {
    // 골목1번길 끝(0,-34)이 큰길(-40) 보도 안: 골목 중심 쪽이 더 깊다
    expect(guideAt(idx, 0, -34).road).toBe('골목');
  });
});

describe('목적지 방향과 직선 거리', () => {
  it('박스 문까지의 거리와 방위', () => {
    const g = guideAt(idx, 0, 0);
    expect(g.goal.dist).toBeCloseTo(Math.hypot(110, 33), 9);
    expect(g.goal.dir).toBe('서쪽');
    expect(g.goal.dx).toBeCloseTo(-110, 9);
    expect(g.goal.dz).toBeCloseTo(-33, 9);
  });

  it('문 바로 위에서는 0', () => {
    expect(guideAt(idx, -110, -33).goal.dist).toBeCloseTo(0, 9);
  });

  it('남동쪽에서 보면 북서쪽', () => {
    expect(guideAt(idx, -50, 40).goal.dir).toBe('북서쪽');
  });
});
