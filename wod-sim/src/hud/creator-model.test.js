import { describe, expect, it } from 'vitest';
import { HAIR_COLORS, HAIR_STYLES, SKIN_TONES } from '../data/appearance.js';
import { HERO_NAMES } from '../data/hero-names.js';
import { createProfile, normalizeProfile, updateProfile } from '../core/profile.js';
import { normalizeLook } from '../render/player/look.js';
import {
  ROWS,
  createCreatorState,
  creatorLook,
  creatorPatch,
  creatorView,
  keyAction,
  moveRow,
  pickValue,
  stepValue,
} from './creator-model.js';

describe('시작 상태', () => {
  it('기본 프로필이면 첫 이름, 남, 짧은 머리, 기본 색이다', () => {
    const s = createCreatorState(createProfile());
    expect(s.row).toBe(0);
    expect(HERO_NAMES[s.name]).toBe(HERO_NAMES[0]);
    expect(creatorLook(s)).toEqual({
      sex: 'male',
      skin: 0xd9a67c,
      hair: { style: 'short', color: 0x2a1d15 },
    });
  });

  it('프로필 값을 이어받고 팔레트 밖 색은 가장 가까운 색으로 본다', () => {
    const p = createProfile({
      name: 'Nate',
      sex: 'female',
      skin: 0x5f3a27,
      hair: { style: 'bob', color: 0xd8c08b },
    });
    const s = createCreatorState(p);
    expect(HERO_NAMES[s.name]).toBe('Nate');
    expect(creatorLook(s)).toMatchObject({
      sex: 'female',
      skin: 0x5e3a26,
      hair: { style: 'bob', color: 0xd8c08a },
    });
  });

  it('목록에 없는 이름은 첫 이름으로 시작한다', () => {
    expect(HERO_NAMES[createCreatorState({ name: '없는이름' }).name]).toBe(HERO_NAMES[0]);
  });
});

describe('조작', () => {
  it('칸 이동은 맨 끝에서 멈춘다', () => {
    let s = createCreatorState();
    s = moveRow(s, -1);
    expect(s.row).toBe(0);
    for (let i = 0; i < 20; i++) s = moveRow(s, 1);
    expect(s.row).toBe(ROWS.length - 1);
  });

  it('값 넘기기는 끝에서 반대쪽으로 돈다', () => {
    let s = createCreatorState();
    s = stepValue(s, 'name', -1);
    expect(HERO_NAMES[s.name]).toBe(HERO_NAMES.at(-1));
    s = stepValue(s, 'name', 1);
    expect(s.name).toBe(0);
    s = stepValue(s, 'sex', 1);
    expect(creatorLook(s).sex).toBe('female');
    s = stepValue(s, 'sex', 1);
    expect(creatorLook(s).sex).toBe('male');
    for (let i = 0; i < HAIR_STYLES.length; i++) s = stepValue(s, 'style', 1);
    expect(creatorLook(s).hair.style).toBe('short');
  });

  it('원래 상태는 바뀌지 않고 모르는 칸은 무시한다', () => {
    const s = createCreatorState();
    stepValue(s, 'skin', 1);
    expect(s.skin).toBe(createCreatorState().skin);
    expect(stepValue(s, 'shoes', 1)).toBe(s);
  });

  it('번호로 고른다(범위 밖은 그대로)', () => {
    const s = createCreatorState();
    expect(creatorLook(pickValue(s, 'skin', 5)).skin).toBe(SKIN_TONES[5].color);
    expect(creatorLook(pickValue(s, 'hairColor', 7)).hair.color).toBe(HAIR_COLORS[7].color);
    expect(pickValue(s, 'skin', 99)).toBe(s);
    expect(pickValue(s, 'skin', -1)).toBe(s);
    expect(pickValue(s, 'skin', 1.5)).toBe(s);
  });

  it('키: 방향키 좌우, 위아래, Enter, Escape', () => {
    expect(keyAction('ArrowLeft')).toEqual({ type: 'value', d: -1 });
    expect(keyAction('ArrowRight')).toEqual({ type: 'value', d: 1 });
    expect(keyAction('ArrowUp')).toEqual({ type: 'row', d: -1 });
    expect(keyAction('ArrowDown')).toEqual({ type: 'row', d: 1 });
    expect(keyAction('Enter')).toEqual({ type: 'confirm' });
    expect(keyAction('Escape')).toEqual({ type: 'cancel' });
    expect(keyAction('Space')).toBeNull();
    expect(keyAction('KeyE')).toBeNull();
  });
});

describe('결과', () => {
  it('patch 는 프로필이 그대로 받고 만들기를 마친 것이 된다', () => {
    let s = createCreatorState(createProfile());
    s = stepValue(s, 'name', 2);
    s = stepValue(s, 'sex', 1);
    s = pickValue(s, 'skin', 4);
    s = stepValue(s, 'style', 3);
    const p = updateProfile(createProfile(), creatorPatch(s));
    expect(p.created).toBe(true);
    expect(p.name).toBe(HERO_NAMES[2]);
    expect(p.sex).toBe('female');
    expect(p.skin).toBe(SKIN_TONES[4].color);
    expect(p.hair.style).toBe(HAIR_STYLES[(1 + 3) % HAIR_STYLES.length]);
    expect(normalizeProfile(p)).toEqual(p);
  });

  it('모든 선택 조합이 선수 look 이 받는 값이다', () => {
    let s = createCreatorState();
    for (const row of ['sex', 'style', 'hairColor', 'skin']) {
      const n = creatorView(s).find((r) => r.id === row).count;
      for (let i = 0; i < n; i++) {
        s = stepValue(s, row, 1);
        const look = creatorLook(s);
        expect(normalizeLook(look)).toMatchObject(look);
      }
    }
  });

  it('화면 값: 칸 순서, 포커스 하나, 색 칸만 색 점', () => {
    const v = creatorView(moveRow(createCreatorState(), 2));
    expect(v.map((r) => r.id)).toEqual(ROWS);
    expect(v.filter((r) => r.focused).map((r) => r.id)).toEqual(['style']);
    expect(v.filter((r) => r.swatches).map((r) => r.id)).toEqual(['hairColor', 'skin']);
    expect(v.find((r) => r.id === 'sex').text).toBe('남');
    expect(v.find((r) => r.id === 'style').text).toBe('짧은 머리');
  });
});
