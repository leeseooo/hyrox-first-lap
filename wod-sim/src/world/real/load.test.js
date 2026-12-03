import { describe, expect, it, vi } from 'vitest';
import { makeFixtureTown } from './fixture.js';
import { loadTownData, pickTownData, townDataProblem } from './load.js';

describe('동네 데이터 불러오기', () => {
  it('가짜 동네는 쓸 수 있는 모양이다', () => {
    expect(townDataProblem(makeFixtureTown())).toBeNull();
  });

  it('모양이 틀리면 이유를 돌려준다', () => {
    const d = makeFixtureTown();
    expect(townDataProblem(null)).toMatch(/객체/);
    expect(townDataProblem({ ...d, version: 99 })).toMatch(/버전/);
    expect(townDataProblem({ ...d, bounds: { minX: 0 } })).toMatch(/bounds/);
    expect(townDataProblem({ ...d, bounds: { minX: 5, maxX: 1, minZ: 0, maxZ: 1 } })).toMatch(
      /bounds/,
    );
    expect(townDataProblem({ ...d, home: { x: 0 } })).toMatch(/home/);
    expect(townDataProblem({ ...d, gym: null })).toMatch(/gym/);
    expect(townDataProblem({ ...d, buildings: [{ pts: [[0, 0]] }] })).toMatch(/buildings/);
    expect(townDataProblem({ ...d, roads: [{ pts: [[0, 0]] }] })).toMatch(/roads/);
    expect(townDataProblem({ ...d, route: { pts: [] } })).toMatch(/route/);
  });

  it('pickTownData: 없으면 null, 올바르면 그 데이터, 틀리면 경고 후 null', () => {
    const warn = vi.fn();
    expect(pickTownData({}, warn)).toBeNull();
    expect(pickTownData(undefined, warn)).toBeNull();
    expect(warn).not.toHaveBeenCalled();
    const d = makeFixtureTown();
    expect(pickTownData({ a: d }, warn)).toBe(d);
    expect(pickTownData({ a: { default: d } }, warn)).toBe(d);
    expect(pickTownData({ a: { version: 3 } }, warn)).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('loadTownData 는 던지지 않고 데이터 또는 null 을 준다', async () => {
    const d = await loadTownData();
    expect(d === null || townDataProblem(d) === null).toBe(true);
  });
});
