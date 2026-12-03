import { describe, expect, it } from 'vitest';
import { hash32, hashStr, linearRgb, mulberry32, tileFbm, tileNoise } from './rng.js';

describe('rng', () => {
  it('같은 씨앗이면 같은 수열', () => {
    const a = mulberry32(7);
    const b = mulberry32(7);
    for (let i = 0; i < 10; i++) expect(a()).toBe(b());
  });
  it('난수는 0 이상 1 미만', () => {
    const r = mulberry32(1);
    for (let i = 0; i < 1000; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
  it('해시는 결정적이고 문자열마다 다르다', () => {
    expect(hash32(5)).toBe(hash32(5));
    expect(hashStr('가')).not.toBe(hashStr('나'));
  });
  it('타일 노이즈는 주기마다 같은 값(이음매 없음)', () => {
    for (const [x, y] of [
      [0.3, 1.7],
      [2.2, 0.4],
    ]) {
      expect(tileNoise(x, y, 8, 3)).toBeCloseTo(tileNoise(x + 8, y, 8, 3), 9);
      expect(tileNoise(x, y, 8, 3)).toBeCloseTo(tileNoise(x, y + 8, 8, 3), 9);
    }
    expect(tileFbm(0.1, 0.2, 4, 3)).toBeCloseTo(tileFbm(1.1, 1.2, 4, 3), 9);
  });
  it('sRGB 를 선형으로 바꾼다', () => {
    expect(linearRgb(0xffffff)[0]).toBeCloseTo(1, 5);
    expect(linearRgb(0x808080)[1]).toBeLessThan(0.25);
  });
});
