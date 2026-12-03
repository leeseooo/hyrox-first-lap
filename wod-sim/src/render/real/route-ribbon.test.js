import { describe, expect, it } from 'vitest';
import { makeFixtureTown } from '../../world/real/fixture.js';
import { ARROW_CELL, ARROW_SWEEP, arrowPhase } from './route.js';
import { buildRibbon } from './route-ribbon.js';

// 구간 방향별 직선 경로(집 -> 박스 순서)
const LINES = {
  북쪽: [
    [0, 0],
    [0, -30],
  ],
  서쪽: [
    [0, 0],
    [-30, 0],
  ],
  동쪽: [
    [0, 0],
    [30, 0],
  ],
  남쪽: [
    [0, 0],
    [0, 30],
  ],
};

// 가운데 줄(uv.x 0, 1 의 중간) 점들
const centers = (r) => {
  const out = [];
  for (let i = 0; i < r.uv.length / 4; i++) {
    out.push({
      x: (r.pos[i * 6] + r.pos[i * 6 + 3]) / 2,
      z: (r.pos[i * 6 + 2] + r.pos[i * 6 + 5]) / 2,
      s: r.uv[i * 4 + 1],
    });
  }
  return out;
};

describe('길 안내선 띠 메시', () => {
  it('가짜 동네의 경로 점 순서대로 uv.y 가 늘고 끝값이 경로 길이다', () => {
    const pts = makeFixtureTown().route.pts;
    const r = buildRibbon(pts);
    const c = centers(r);
    for (let i = 1; i < c.length; i++) expect(c[i].s).toBeGreaterThanOrEqual(c[i - 1].s);
    expect(c[0]).toMatchObject({ x: pts[0][0], z: pts[0][1], s: 0 });
    const end = pts[pts.length - 1];
    expect(c[c.length - 1].x).toBeCloseTo(end[0]);
    expect(c[c.length - 1].z).toBeCloseTo(end[1]);
    let len = 0;
    for (let i = 0; i + 1 < pts.length; i++)
      len += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    expect(r.length).toBeCloseTo(len);
    expect(c[c.length - 1].s).toBeCloseTo(len);
  });

  for (const [name, pts] of Object.entries(LINES)) {
    it(`${name}으로 가는 구간에서 uv.y 가 커지는 쪽이 가는 방향이다`, () => {
      const c = centers(buildRibbon(pts));
      const first = c[0];
      const last = c[c.length - 1];
      const dir = [pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]];
      expect(Math.sign(last.x - first.x)).toBe(Math.sign(dir[0]));
      expect(Math.sign(last.z - first.z)).toBe(Math.sign(dir[1]));
      expect(last.s).toBeGreaterThan(first.s);
    });
  }
});

describe('화살표 무늬 방향', () => {
  const mod = (v) => ((v % ARROW_CELL) + ARROW_CELL) % ARROW_CELL;
  // 가로 위치 ax, 시간 t 에서 무늬 한가운데(칸 안 위치 0.145)가 오는 길이 s (0..한 칸)
  const bandS = (ax, t) => {
    let best = 0;
    let err = Infinity;
    for (let s = 0; s < ARROW_CELL; s += 0.002) {
      const e = Math.abs(arrowPhase(ax, s, t) - 0.145);
      if (e < err) {
        err = e;
        best = s;
      }
    }
    return best;
  };

  it('가운데가 가장자리보다 앞(uv.y 가 큰 쪽)에 있어 화살표가 가는 방향을 본다', () => {
    // 가운데 무늬가 가장자리 무늬보다 SWEEP * ax 칸만큼 앞에 있다(뒤에 있으면 칸 길이에서 뺀 값이 나온다)
    expect(mod(bandS(0, 0) - bandS(0.7, 0))).toBeCloseTo(ARROW_SWEEP * 0.7 * ARROW_CELL, 1);
    expect(mod(bandS(0, 0) - bandS(0.7, 0))).toBeLessThan(ARROW_CELL / 2);
  });

  it('시간이 가면 무늬가 uv.y 가 커지는 쪽(가는 방향)으로 흐른다', () => {
    expect(mod(bandS(0, 0.4) - bandS(0, 0))).toBeCloseTo(0.4 * 0.5 * ARROW_CELL, 1);
  });
});
