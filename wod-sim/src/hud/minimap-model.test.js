import { describe, expect, it } from 'vitest';
import {
  BAKE_MAX_PX,
  MINI_SPAN_M,
  areaColor,
  bakeSpec,
  bigMapSize,
  clampToCanvas,
  cropFor,
  roadDrawWidth,
  roadStyle,
  smallMapSize,
  toCanvas,
  viewRect,
} from './minimap-model.js';

const bounds = { minX: -300, maxX: 200, minZ: -150, maxZ: 250 };

describe('미니맵: 미리 그린 그림', () => {
  it('맵보다 여백만큼 크고 긴 변이 상한 안이다', () => {
    const s = bakeSpec(bounds);
    expect(s.x0).toBeLessThan(bounds.minX);
    expect(s.x1).toBeGreaterThan(bounds.maxX);
    expect(Math.max(s.w, s.h)).toBeLessThanOrEqual(BAKE_MAX_PX + 1);
    expect(s.w).toBe(Math.ceil((s.x1 - s.x0) * s.ppm));
  });

  it('아주 작은 맵도 ppm 이 너무 크지 않다', () => {
    const s = bakeSpec({ minX: 0, maxX: 10, minZ: 0, maxZ: 10 });
    expect(s.ppm).toBeLessThanOrEqual(4);
  });
});

describe('미니맵: 보이는 구역', () => {
  it('작은 지도는 내 주변 120 m 정사각형이고 내가 가운데다', () => {
    const v = viewRect({ big: false, px: 30, pz: -20, bounds });
    expect(v.x1 - v.x0).toBeCloseTo(MINI_SPAN_M, 9);
    expect(v.z1 - v.z0).toBeCloseTo(MINI_SPAN_M, 9);
    expect((v.x0 + v.x1) / 2).toBeCloseTo(30, 9);
    expect((v.z0 + v.z1) / 2).toBeCloseTo(-20, 9);
  });

  it('가로가 긴 캔버스는 세로를 줄여 같은 m 당 픽셀로 맞춘다', () => {
    const v = viewRect({ big: false, px: 0, pz: 0, bounds, aspect: 2 });
    expect((v.x1 - v.x0) / (v.z1 - v.z0)).toBeCloseTo(2, 9);
  });

  it('큰 지도는 맵 전체를 담고 가로세로비를 캔버스에 맞춘다', () => {
    for (const aspect of [0.7, 1, 1.6]) {
      const v = viewRect({ big: true, px: 0, pz: 0, bounds, aspect });
      expect(v.x0).toBeLessThanOrEqual(bounds.minX);
      expect(v.x1).toBeGreaterThanOrEqual(bounds.maxX);
      expect(v.z0).toBeLessThanOrEqual(bounds.minZ);
      expect(v.z1).toBeGreaterThanOrEqual(bounds.maxZ);
      expect((v.x1 - v.x0) / (v.z1 - v.z0)).toBeCloseTo(aspect, 9);
    }
  });
});

describe('미니맵: 좌표 바꾸기', () => {
  const view = { x0: 100, z0: 200, x1: 220, z1: 320 };

  it('월드 좌표를 캔버스로: 북쪽(-z)이 위, 동쪽(+x)이 오른쪽', () => {
    expect(toCanvas(view, 240, 240, 100, 200)).toEqual({ x: 0, y: 0 });
    expect(toCanvas(view, 240, 240, 220, 320)).toEqual({ x: 240, y: 240 });
    const mid = toCanvas(view, 240, 240, 160, 260);
    expect(mid).toEqual({ x: 120, y: 120 });
    // 더 북쪽(작은 z)은 더 위(작은 y)
    expect(toCanvas(view, 240, 240, 160, 230).y).toBeLessThan(mid.y);
  });

  it('밖의 점은 가장자리 안쪽으로 끌어오고 clamped 를 켠다', () => {
    const inside = clampToCanvas({ x: 50, y: 60 }, 240, 240, 10);
    expect(inside).toEqual({ x: 50, y: 60, clamped: false });
    const out = clampToCanvas({ x: -30, y: 500 }, 240, 240, 10);
    expect(out).toEqual({ x: 10, y: 230, clamped: true });
  });

  it('미리 그린 그림 안의 구역은 통째로, 밖에 걸친 구역은 잘라서', () => {
    const bake = { x0: 0, z0: 0, x1: 100, z1: 100, ppm: 2 };
    const full = cropFor({ x0: 20, z0: 20, x1: 60, z1: 60 }, bake, 400, 400);
    expect(full).toEqual({ sx: 40, sy: 40, sw: 80, sh: 80, dx: 0, dy: 0, dw: 400, dh: 400 });
    const part = cropFor({ x0: -20, z0: 80, x1: 20, z1: 120 }, bake, 400, 400);
    expect(part.sx).toBe(0);
    expect(part.sw).toBe(40);
    expect(part.dx).toBe(200);
    expect(part.dw).toBe(200);
    expect(part.sy).toBe(160);
    expect(part.sh).toBe(40);
    expect(part.dy).toBe(0);
    expect(part.dh).toBe(200);
  });

  it('겹치는 곳이 없으면 null', () => {
    const bake = { x0: 0, z0: 0, x1: 100, z1: 100, ppm: 2 };
    expect(cropFor({ x0: 200, z0: 200, x1: 260, z1: 260 }, bake, 100, 100)).toBeNull();
  });
});

describe('미니맵: 모양과 크기', () => {
  it('큰 길일수록 굵고 가는 길도 최소 폭이 있다', () => {
    const w = (cls, width) => roadDrawWidth({ cls, width });
    expect(w('footway', 0.5)).toBeGreaterThanOrEqual(roadStyle('footway').minW);
    expect(w('primary', 20)).toBeGreaterThan(w('residential', 6));
    expect(w('residential', 6)).toBeGreaterThan(w('footway', 2));
    // 알 수 없는 종류도 던지지 않는다
    expect(roadStyle('nope').color).toBeTruthy();
  });

  it('공원은 초록이고 주거 구역은 바탕색(null)', () => {
    expect(areaColor('park')).toMatch(/^#/);
    expect(areaColor('residential')).toBeNull();
  });

  it('큰 지도는 화면 안에 들고 맵 가로세로비를 지킨다', () => {
    for (const [vw, vh] of [
      [390, 844],
      [667, 375],
      [1440, 900],
    ]) {
      const s = bigMapSize(vw, vh, bounds);
      expect(s.w).toBeLessThanOrEqual(vw - 32);
      expect(s.h).toBeLessThanOrEqual(vh);
      const ratio = (bounds.maxX - bounds.minX + 24) / (bounds.maxZ - bounds.minZ + 24);
      expect(s.w / s.h).toBeCloseTo(ratio, 1);
    }
  });

  it('작은 지도는 폰에서 더 작다', () => {
    expect(smallMapSize(390, 844).w).toBeLessThan(smallMapSize(1440, 900).w);
    expect(smallMapSize(667, 375).w).toBeLessThan(smallMapSize(1440, 900).w);
  });
});
