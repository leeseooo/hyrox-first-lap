import { describe, expect, it } from 'vitest';
import { MeshData, addBoxData } from './mesh-data.js';

function faceNormals(m) {
  // 삼각형마다 (면 법선 방향, 중심) 을 구한다
  const out = [];
  for (let i = 0; i < m.idx.length; i += 3) {
    const [a, b, c] = [m.idx[i], m.idx[i + 1], m.idx[i + 2]].map((k) =>
      m.pos.slice(k * 3, k * 3 + 3),
    );
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const mid = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
    out.push({ n, mid });
  }
  return out;
}

describe('MeshData', () => {
  it('상자의 모든 면이 바깥을 본다(바닥 포함)', () => {
    const m = new MeshData();
    addBoxData(m, { x: 3, y: 0, z: -2, w: 4, h: 2, d: 6, ry: 0.7, bottom: true });
    const center = [3, 1, -2];
    for (const f of faceNormals(m)) {
      const out = [f.mid[0] - center[0], f.mid[1] - center[1], f.mid[2] - center[2]];
      expect(f.n[0] * out[0] + f.n[1] * out[1] + f.n[2] * out[2]).toBeGreaterThan(0);
    }
  });
  it('저장된 법선과 삼각형 방향이 일치한다', () => {
    const m = new MeshData();
    addBoxData(m, { x: 0, z: 0, w: 2, h: 1, d: 2, bottom: true });
    for (let i = 0; i < m.idx.length; i += 3) {
      const a = m.idx[i];
      const f = faceNormals({ idx: m.idx.slice(i, i + 3), pos: m.pos })[0];
      const nn = m.nor.slice(a * 3, a * 3 + 3);
      expect(f.n[0] * nn[0] + f.n[1] * nn[1] + f.n[2] * nn[2]).toBeGreaterThan(0);
    }
  });
  it('fan 은 위를 보는 삼각형만 만든다', () => {
    const m = new MeshData();
    m.fan(
      [
        [0, 0],
        [4, 0],
        [4, 4],
        [0, 4],
      ],
      [0, 1, 2, 0, 3, 2],
      5,
      (x, z) => [x, z],
      [1, 1, 1, 1],
    );
    for (const f of faceNormals(m)) expect(f.n[1]).toBeGreaterThan(0);
  });
  it('append 가 색인을 옮긴다', () => {
    const a = new MeshData();
    const b = new MeshData();
    addBoxData(a, { x: 0, z: 0, w: 1, h: 1, d: 1 });
    addBoxData(b, { x: 5, z: 0, w: 1, h: 1, d: 1 });
    const n = a.count;
    a.append(b);
    expect(a.count).toBe(n * 2);
    expect(Math.max(...a.idx)).toBe(a.count - 1);
  });
});
