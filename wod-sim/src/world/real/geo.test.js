import { describe, expect, it } from 'vitest';
import { makeProjection, round2 } from './geo.js';

// 실제 위치가 아닌 가짜 기준점
const ORIGIN = { lat: 37.5, lon: 127.0 };

describe('geo', () => {
  const proj = makeProjection(ORIGIN);

  it('기준점은 (0,0)', () => {
    const [x, z] = proj.toLocal(ORIGIN.lat, ORIGIN.lon);
    expect(x).toBeCloseTo(0, 6);
    expect(z).toBeCloseTo(0, 6);
  });

  it('동쪽은 +x, 남쪽은 +z', () => {
    const [x1, z1] = proj.toLocal(ORIGIN.lat, ORIGIN.lon + 0.001);
    expect(x1).toBeGreaterThan(0);
    expect(Math.abs(z1)).toBeLessThan(0.01);
    const [x2, z2] = proj.toLocal(ORIGIN.lat - 0.001, ORIGIN.lon);
    expect(z2).toBeGreaterThan(0);
    expect(Math.abs(x2)).toBeLessThan(0.01);
  });

  it('위도 0.001 도는 약 111 m, 경도는 cos(위도) 만큼 짧다', () => {
    const [, z] = proj.toLocal(ORIGIN.lat - 0.001, ORIGIN.lon);
    expect(z).toBeGreaterThan(110);
    expect(z).toBeLessThan(112);
    const [x] = proj.toLocal(ORIGIN.lat, ORIGIN.lon + 0.001);
    expect(x).toBeCloseTo(111.2 * Math.cos((ORIGIN.lat * Math.PI) / 180), 0);
  });

  it('toLatLon 은 toLocal 의 역', () => {
    const [x, z] = proj.toLocal(37.5012, 127.0034);
    const back = proj.toLatLon(x, z);
    expect(back.lat).toBeCloseTo(37.5012, 9);
    expect(back.lon).toBeCloseTo(127.0034, 9);
  });

  it('round2 는 소수 둘째 자리', () => {
    expect(round2(1.23456)).toBe(1.23);
    expect(round2(-0.005)).toBeCloseTo(-0, 10);
  });
});
