import { describe, expect, it } from 'vitest';
import { MeshData } from './mesh-data.js';
import { TREE_KINDS, TREE_LODS, TREE_VARIANTS, buildTreeLod } from './tree-geom.js';
import { TREE_CELLS, treeCellUv } from './tree-atlas.js';
import { treeItem } from './props.js';

const build = (kind, lod, variant) => {
  const m = new MeshData();
  buildTreeLod(m, kind, lod, variant);
  return m;
};

// 삼각형 수 상한(단계별). 휴대폰에서 장면 전체가 가벼워야 해서 넉넉히 잡되 늘어나면 시험이 막는다.
const TRI_CAP = [1500, 450, 300];

describe('나무 모양 만들기', () => {
  it('같은 종류, 단계, 변형이면 정점과 색인이 똑같다(결정적)', () => {
    for (const kind of TREE_KINDS) {
      for (let lod = 0; lod < TREE_LODS; lod++) {
        const a = build(kind, lod, 0);
        const b = build(kind, lod, 0);
        expect(b.pos).toEqual(a.pos);
        expect(b.idx).toEqual(a.idx);
        expect(b.col).toEqual(a.col);
      }
    }
  });

  it('변형 번호가 다르면 모양이 다르다', () => {
    for (const kind of TREE_KINDS) {
      const a = build(kind, 0, 0);
      const b = build(kind, 0, 1);
      expect(TREE_VARIANTS).toBeGreaterThan(1);
      expect(b.pos).not.toEqual(a.pos);
    }
  });

  it('정점 수와 삼각형 수가 상한 안이다', () => {
    for (const kind of TREE_KINDS) {
      for (let lod = 0; lod < TREE_LODS; lod++) {
        for (let v = 0; v < TREE_VARIANTS; v++) {
          const m = build(kind, lod, v);
          const tris = m.idx.length / 3;
          expect(tris).toBeGreaterThan(20);
          expect(tris).toBeLessThanOrEqual(TRI_CAP[lod]);
          expect(m.count).toBeLessThan(65535);
        }
      }
    }
  });

  it('먼 단계일수록 삼각형이 적다', () => {
    for (const kind of TREE_KINDS) {
      const t = [0, 1, 2].map((l) => build(kind, l, 0).idx.length / 3);
      expect(t[1]).toBeLessThan(t[0]);
      expect(t[2]).toBeLessThan(t[1]);
    }
  });

  it('모든 값이 유한하고 색인이 정점 범위 안이며 uv 가 그림판 안이다', () => {
    for (const kind of TREE_KINDS) {
      for (let lod = 0; lod < TREE_LODS; lod++) {
        const m = build(kind, lod, 0);
        expect(m.pos.every(Number.isFinite)).toBe(true);
        expect(m.nor.every(Number.isFinite)).toBe(true);
        expect(m.idx.every((i) => i >= 0 && i < m.count)).toBe(true);
        expect(m.uv.every((u) => u >= 0 && u <= 1)).toBe(true);
      }
    }
  });

  it('키가 대략 한 칸(약 7m 기준) 안쪽이다', () => {
    for (const kind of TREE_KINDS) {
      const m = build(kind, 0, 0);
      let top = -Infinity;
      let bottom = Infinity;
      for (let i = 1; i < m.pos.length; i += 3) {
        top = Math.max(top, m.pos[i]);
        bottom = Math.min(bottom, m.pos[i]);
      }
      expect(bottom).toBeGreaterThan(-0.6);
      expect(top).toBeGreaterThan(4);
      expect(top).toBeLessThan(13);
    }
  });
});

describe('나무 그림판 칸', () => {
  it('칸마다 uv 범위가 겹치지 않고 0..1 안이다', () => {
    const boxes = Object.keys(TREE_CELLS).map((k) => treeCellUv(k, 0));
    for (const b of boxes) {
      expect(b.u0).toBeGreaterThanOrEqual(0);
      expect(b.u1).toBeLessThanOrEqual(1);
      expect(b.v0).toBeGreaterThanOrEqual(0);
      expect(b.v1).toBeLessThanOrEqual(1);
    }
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const overlap = a.u0 < b.u1 && b.u0 < a.u1 && a.v0 < b.v1 && b.v0 < a.v1;
        expect(overlap).toBe(false);
      }
    }
  });
});

describe('나무 한 그루 값', () => {
  const t = { x: 10, z: -4, rot: 1.2, h: 8, seed: 123456789 };

  it('같은 데이터면 같은 값이 나온다', () => {
    for (const kind of TREE_KINDS) {
      expect(treeItem(t, kind)).toEqual(treeItem({ ...t }, kind));
    }
  });

  it('번호표가 다르면 크기, 기울기, 색이 달라진다', () => {
    const a = treeItem(t, 'zelkova');
    const b = treeItem({ ...t, seed: 987654321 }, 'zelkova');
    expect([a.sx, a.sy, a.tx, a.tint[0]]).not.toEqual([b.sx, b.sy, b.tx, b.tint[0]]);
  });

  it('크기와 기울기가 정해진 범위 안이다', () => {
    for (let s = 1; s < 400; s++) {
      const it = treeItem({ ...t, seed: s * 2654435761 }, 'pine');
      for (const v of [it.sx, it.sy, it.sz]) {
        expect(v).toBeGreaterThan(0.4);
        expect(v).toBeLessThan(2.8);
      }
      expect(Math.abs(it.tx)).toBeLessThanOrEqual(0.061);
      expect(Math.abs(it.tz)).toBeLessThanOrEqual(0.061);
      expect(it.variant).toBeLessThan(TREE_VARIANTS);
    }
  });
});
