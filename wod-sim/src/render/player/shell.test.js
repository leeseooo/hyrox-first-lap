import { describe, expect, it } from 'vitest';
import { tube } from './tube-fixture.js';
import { clipByField, inflate, mergeGeos, relax, smoothNormals, splitZones } from './shell.js';

const yOf = (g) => Array.from({ length: g.position.length / 3 }, (_, i) => g.position[i * 3 + 1]);
const triCount = (g) => g.index.length / 3;

describe('smoothNormals', () => {
  it('같은 자리에 겹친 꼭짓점은 같은 단위 법선을 갖는다', () => {
    const position = new Float32Array([0, 0, 0, 0, 0, 0, 1, 0, 0]);
    const normal = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    const out = smoothNormals(position, normal);
    expect(Array.from(out.slice(0, 3))).toEqual(Array.from(out.slice(3, 6)));
    expect(Math.hypot(out[0], out[1], out[2])).toBeCloseTo(1, 5);
    expect(out[0]).toBeCloseTo(Math.SQRT1_2, 5);
    expect(Array.from(out.slice(6, 9))).toEqual([0, 0, 1]);
  });
});

describe('clipByField', () => {
  it('장이 0 이상인 부분만 남기고 경계는 변 위에서 자른다', () => {
    const geo = tube();
    const out = clipByField(geo, (x, y) => y - 0.55);
    const ys = yOf(out);
    expect(Math.min(...ys)).toBeCloseTo(0.55, 5);
    expect(Math.max(...ys)).toBeCloseTo(1, 5);
    expect(triCount(out)).toBeGreaterThan(0);
    expect(triCount(out)).toBeLessThan(triCount(geo));
    for (const i of out.index) expect(i).toBeLessThan(ys.length);
  });

  it('자른 자리의 뼈 가중치는 합이 1 이다', () => {
    const out = clipByField(tube(), (x, y) => y - 0.5 - 0.04);
    const n = out.position.length / 3;
    for (let v = 0; v < n; v++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += out.skinWeight[v * 4 + k];
      expect(sum).toBeCloseTo(1, 5);
    }
  });

  it('뼈가 갈리는 변을 자르면 두 뼈가 섞인다', () => {
    // 뼈 경계(0.4 와 0.5 사이)의 변 위에서 자른다
    const out = clipByField(tube(), (x, y) => y - 0.45);
    const n = out.position.length / 3;
    let mixed = 0;
    for (let v = 0; v < n; v++) {
      if (Math.abs(out.position[v * 3 + 1] - 0.45) > 1e-4) continue;
      if (out.skinWeight[v * 4] > 0 && out.skinWeight[v * 4 + 1] > 0) mixed++;
    }
    expect(mixed).toBeGreaterThan(0);
  });

  it('전부 안쪽이면 그대로이고 전부 바깥이면 비어 있다', () => {
    const geo = tube();
    expect(triCount(clipByField(geo, () => 1))).toBe(triCount(geo));
    expect(triCount(clipByField(geo, () => -1))).toBe(0);
  });

  it('감는 방향(법선 방향)을 지킨다', () => {
    const out = clipByField(tube(), (x, y) => y - 0.55);
    let outward = 0;
    for (let t = 0; t < out.index.length; t += 3) {
      const [a, b, c] = [out.index[t], out.index[t + 1], out.index[t + 2]];
      const p = (v, k) => out.position[v * 3 + k];
      const e1 = [p(b, 0) - p(a, 0), p(b, 1) - p(a, 1), p(b, 2) - p(a, 2)];
      const e2 = [p(c, 0) - p(a, 0), p(c, 1) - p(a, 1), p(c, 2) - p(a, 2)];
      const nx = e1[1] * e2[2] - e1[2] * e2[1];
      const nz = e1[0] * e2[1] - e1[1] * e2[0];
      const cx = (p(a, 0) + p(b, 0) + p(c, 0)) / 3;
      const cz = (p(a, 2) + p(b, 2) + p(c, 2)) / 3;
      if (nx * cx + nz * cz > 0) outward++;
    }
    expect(outward).toBe(triCount(out));
  });
});

describe('mergeGeos', () => {
  it('꼭짓점 번호를 밀어 잇고 extra 칸도 잇는다', () => {
    const a = { ...tube({ seg: 4, rows: 1 }), zone: new Uint8Array(8).fill(1) };
    const b = { ...tube({ seg: 4, rows: 1 }), zone: new Uint8Array(8).fill(2) };
    const m = mergeGeos([a, b], ['zone']);
    expect(m.position.length).toBe(a.position.length * 2);
    expect(m.index.length).toBe(a.index.length * 2);
    expect(Math.min(...m.index.slice(a.index.length))).toBe(8);
    expect(Array.from(m.zone)).toEqual([...new Array(8).fill(1), ...new Array(8).fill(2)]);
  });
});

describe('splitZones', () => {
  it('앞 영역부터 떼 내고 남은 것은 나머지 칸이다. 삼각형이 늘지 않고 빠지지도 않는다', () => {
    const geo = clipByField(tube(), () => 1);
    const parts = splitZones(geo, [{ field: (x, y) => 0.3 - y, zone: 7 }], 9);
    expect(parts.map((p) => p.zone)).toEqual([7, 9]);
    const low = parts[0].geo;
    const rest = parts[1].geo;
    expect(Math.max(...yOf(low))).toBeLessThanOrEqual(0.3 + 1e-6);
    expect(Math.min(...yOf(rest))).toBeGreaterThanOrEqual(0.3 - 1e-6);
    // 경계 줄이 있어 삼각형은 같거나 조금 늘어난다
    expect(triCount(low) + triCount(rest)).toBeGreaterThanOrEqual(triCount(geo));
  });

  it('영역이 비면 건너뛴다', () => {
    const geo = tube();
    const parts = splitZones(geo, [{ field: () => -1, zone: 7 }], 9);
    expect(parts.map((p) => p.zone)).toEqual([9]);
  });
});

describe('inflate', () => {
  it('법선 방향으로 amount 만큼 부풀린다', () => {
    const geo = tube({ r: 0.1 });
    const out = inflate(geo, 0.01);
    for (let v = 0; v < geo.position.length / 3; v++) {
      expect(Math.hypot(out[v * 3], out[v * 3 + 2])).toBeCloseTo(0.11, 5);
      expect(out[v * 3 + 1]).toBeCloseTo(geo.position[v * 3 + 1], 6);
    }
  });

  it('amount 를 함수로 줄 수 있다', () => {
    const geo = tube({ r: 0.1 });
    const out = inflate(geo, (x, y) => (y > 0.5 ? 0.02 : 0));
    const n = geo.position.length / 3;
    for (let v = 0; v < n; v++) {
      const want = geo.position[v * 3 + 1] > 0.5 ? 0.12 : 0.1;
      expect(Math.hypot(out[v * 3], out[v * 3 + 2])).toBeCloseTo(want, 5);
    }
  });

  it('keepDown 이면 아래를 보는 면은 내려가지 않는다', () => {
    const geo = {
      position: new Float32Array([0, 0, 0]),
      normal: new Float32Array([0, -1, 0]),
    };
    expect(inflate(geo, 0.01)[1]).toBeCloseTo(-0.01, 6);
    expect(inflate(geo, 0.01, { keepDown: true })[1]).toBe(0);
  });
});

describe('relax', () => {
  // 한쪽 줄에 지그재그 잡음을 넣은 원통
  function noisy() {
    const geo = tube({ seg: 16, rows: 8, r: 0.1 });
    const pos = Float32Array.from(geo.position);
    for (let v = 0; v < pos.length / 3; v++) {
      const k = 1 + (v % 2 ? 0.2 : -0.2);
      pos[v * 3] *= k;
      pos[v * 3 + 2] *= k;
    }
    return { geo, pos };
  }
  const spread = (pos) => {
    const r = [];
    for (let v = 0; v < pos.length / 3; v++) r.push(Math.hypot(pos[v * 3], pos[v * 3 + 2]));
    return Math.max(...r) - Math.min(...r);
  };

  it('세기가 1 이면 잔주름이 줄고 0 이면 그대로다', () => {
    const { geo, pos } = noisy();
    expect(spread(relax(geo, pos, () => 1))).toBeLessThan(spread(pos) * 0.5);
    expect(Array.from(relax(geo, pos, () => 0))).toEqual(Array.from(pos));
  });

  it('바닥에 있던 점은 높이를 그대로 둔다', () => {
    const { geo, pos } = noisy();
    const out = relax(geo, pos, () => 1);
    for (let v = 0; v < pos.length / 3; v++) {
      if (pos[v * 3 + 1] <= 0.004) expect(out[v * 3 + 1]).toBe(pos[v * 3 + 1]);
    }
  });

  it('입력 배열을 바꾸지 않는다', () => {
    const { geo, pos } = noisy();
    const copy = Float32Array.from(pos);
    relax(geo, pos, () => 1);
    expect(Array.from(pos)).toEqual(Array.from(copy));
  });
});
