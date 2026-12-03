import { describe, expect, it } from 'vitest';
import { NAME_MAX } from '../core/profile.js';
import { DEFAULT_LOOK, HAIR_STYLES } from '../render/player/look.js';
import { HAIR_COLORS, HAIR_STYLE_LABELS, SKIN_TONES } from './appearance.js';
import { HERO_NAMES } from './hero-names.js';

describe('히어로 이름 목록', () => {
  it('20개 안팎이고 겹치지 않으며 12자 이내다', () => {
    expect(HERO_NAMES.length).toBeGreaterThanOrEqual(15);
    expect(HERO_NAMES.length).toBeLessThanOrEqual(25);
    expect(new Set(HERO_NAMES).size).toBe(HERO_NAMES.length);
    for (const n of HERO_NAMES) {
      expect(n.length).toBeGreaterThan(0);
      expect(n.length).toBeLessThanOrEqual(NAME_MAX);
      expect(n).toBe(n.trim());
    }
  });
});

describe('외모 선택지', () => {
  it('기본 외모의 색이 목록에 들어 있다', () => {
    expect(SKIN_TONES.map((s) => s.color)).toContain(DEFAULT_LOOK.skin);
    expect(HAIR_COLORS.map((s) => s.color)).toContain(DEFAULT_LOOK.hair.color);
  });

  it('색이 겹치지 않고 이름이 있다', () => {
    for (const list of [SKIN_TONES, HAIR_COLORS]) {
      expect(new Set(list.map((c) => c.color)).size).toBe(list.length);
      for (const c of list) expect(c.label).toBeTruthy();
    }
  });

  it('모든 머리 모양에 화면 이름이 있다', () => {
    for (const s of HAIR_STYLES) expect(HAIR_STYLE_LABELS[s]).toBeTruthy();
  });
});
