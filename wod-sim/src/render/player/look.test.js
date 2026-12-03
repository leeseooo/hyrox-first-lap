import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LOOK,
  HAIR_STYLES,
  SEX_PRESETS,
  SEXES,
  normalizeLook,
  rigKey,
  shapeKey,
} from './look.js';

describe('선수 look 값', () => {
  it('빈 값은 검은 반팔, 검은 반바지, 짧은 머리, 남자 체형이다', () => {
    const L = normalizeLook();
    expect(L.sex).toBe('male');
    expect(L.hair.style).toBe('short');
    expect(L.top.color).toBe(DEFAULT_LOOK.top.color);
    expect(L.bottom.color).toBe(DEFAULT_LOOK.bottom.color);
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
  });

  it('성별과 머리 모양만 모양 열쇠를 바꾼다', () => {
    const a = normalizeLook();
    expect(shapeKey(normalizeLook({ top: { color: 0xff0000 } }))).toBe(shapeKey(a));
    expect(shapeKey(normalizeLook({ hair: { style: 'bob' } }))).not.toBe(shapeKey(a));
    expect(rigKey(normalizeLook({ hair: { style: 'bob' } }))).toBe(rigKey(a));
    expect(rigKey(normalizeLook({ sex: 'female' }))).not.toBe(rigKey(a));
  });

  it('모든 성별과 머리 모양을 받아들인다', () => {
    for (const sex of SEXES) expect(normalizeLook({ sex }).sex).toBe(sex);
    for (const style of HAIR_STYLES)
      expect(normalizeLook({ hair: { style } }).hair.style).toBe(style);
  });

  it('남자 뼈대는 원본 그대로이고 여자는 더 작다', () => {
    expect(SEX_PRESETS.male.rig.scale).toBe(1);
    expect(SEX_PRESETS.female.rig.scale).toBeLessThan(1);
    expect(SEX_PRESETS.female.height).toBeLessThan(SEX_PRESETS.male.height);
  });
});
