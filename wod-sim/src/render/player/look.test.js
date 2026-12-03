import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOK, HAIR_STYLES, SEXES, normalizeLook } from './look.js';

describe('선수 look 값', () => {
  it('빈 값은 검은 반팔, 검은 반바지, 짧은 머리, 남자다', () => {
    const L = normalizeLook();
    expect(L.sex).toBe('male');
    expect(L.hair.style).toBe('short');
    expect(L.top.color).toBe(DEFAULT_LOOK.top.color);
    expect(L.bottom.color).toBe(DEFAULT_LOOK.bottom.color);
    expect(L.shoes.sole).toBe(DEFAULT_LOOK.shoes.sole);
  });

  it('잘못된 값은 기본값으로 되돌리고 입력은 건드리지 않는다', () => {
    const input = { sex: 'x', skin: 'red', hair: { style: 'afro', color: NaN } };
    const L = normalizeLook(input);
    expect(L.sex).toBe('male');
    expect(L.skin).toBe(DEFAULT_LOOK.skin);
    expect(L.hair.style).toBe('short');
    expect(L.hair.color).toBe(DEFAULT_LOOK.hair.color);
    expect(input.sex).toBe('x');
  });

  it('윗옷 색만 주면 강조색도 그 색을 따른다', () => {
    expect(normalizeLook({ top: { color: 0xff0000 } }).top.accent).toBe(0xff0000);
    expect(normalizeLook({ bottom: { color: 0x00ff00 } }).bottom.accent).toBe(0x00ff00);
  });

  it('모든 성별과 머리 모양을 받아들인다', () => {
    for (const sex of SEXES) expect(normalizeLook({ sex }).sex).toBe(sex);
    for (const style of HAIR_STYLES)
      expect(normalizeLook({ hair: { style } }).hair.style).toBe(style);
  });

  it('기본 머리 모양은 허용 목록에 들어 있다', () => {
    expect(HAIR_STYLES).toContain(DEFAULT_LOOK.hair.style);
  });

  it('normalizeLook 은 새 객체를 돌려준다(기본값을 공유하지 않는다)', () => {
    const a = normalizeLook();
    a.top.color = 1;
    expect(normalizeLook().top.color).toBe(DEFAULT_LOOK.top.color);
  });
});
