import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOK, HAIR_STYLES, normalizeLook } from '../render/player/look.js';
import {
  DEFAULT_PROFILE,
  NAME_MAX,
  STORAGE_KEY,
  createProfile,
  loadProfile,
  normalizeProfile,
  profileLook,
  saveProfile,
  updateProfile,
} from './profile.js';

const memoryStorage = (init = {}) => {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    m,
  };
};

describe('프로필 기본값과 정리', () => {
  it('기본은 이름 없음, 남성, 기본 외모, 만들기 전이다', () => {
    expect(DEFAULT_PROFILE).toEqual({
      name: '',
      sex: 'male',
      skin: DEFAULT_LOOK.skin,
      hair: { style: DEFAULT_LOOK.hair.style, color: DEFAULT_LOOK.hair.color },
      created: false,
    });
    expect(createProfile()).toEqual(DEFAULT_PROFILE);
  });

  it('틀린 값은 기본값으로, 모르는 칸은 버린다', () => {
    expect(normalizeProfile(null)).toEqual(DEFAULT_PROFILE);
    expect(normalizeProfile([1])).toEqual(DEFAULT_PROFILE);
    expect(normalizeProfile({ name: 3, sex: 'x', extra: 1 })).toEqual(DEFAULT_PROFILE);
    expect(normalizeProfile({ name: ' 영 ', sex: 'female' })).toEqual({
      ...DEFAULT_PROFILE,
      name: '영',
      sex: 'female',
    });
  });

  it('외모 칸: 허용 머리 모양과 색 범위만 받는다', () => {
    const bad = { skin: 'red', hair: { style: 'mohawk', color: -1 }, created: 'yes' };
    expect(normalizeProfile(bad)).toEqual(DEFAULT_PROFILE);
    expect(normalizeProfile({ skin: 1.5, hair: { color: 0x1000000 } })).toEqual(DEFAULT_PROFILE);
    expect(normalizeProfile({ hair: 'long' })).toEqual(DEFAULT_PROFILE);
    const ok = { skin: 0x8d5a3b, hair: { style: 'bob', color: 0xa8321f }, created: true };
    expect(normalizeProfile(ok)).toEqual({ ...DEFAULT_PROFILE, ...ok });
    for (const style of HAIR_STYLES) {
      expect(normalizeProfile({ hair: { style } }).hair.style).toBe(style);
    }
  });

  it('옛 저장값(name, sex 만)은 빠진 칸을 기본값으로 채우고 만들기 전으로 읽는다', () => {
    const st = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ name: 'Murph', sex: 'female' }) });
    expect(loadProfile(st)).toEqual({ ...DEFAULT_PROFILE, name: 'Murph', sex: 'female' });
    expect(loadProfile(st).created).toBe(false);
  });

  it('프로필은 얼어 있다', () => {
    const p = createProfile();
    expect(Object.isFrozen(p)).toBe(true);
    expect(Object.isFrozen(p.hair)).toBe(true);
  });

  it('이름은 상한을 넘으면 자른다', () => {
    expect(normalizeProfile({ name: 'a'.repeat(50) }).name).toHaveLength(NAME_MAX);
  });
});

describe('프로필 고치기', () => {
  it('원본을 안 바꾸고 새 프로필을 돌려준다', () => {
    const p = createProfile({ name: 'A' });
    const n = updateProfile(p, { sex: 'female' });
    expect(n).toEqual({ ...DEFAULT_PROFILE, name: 'A', sex: 'female' });
    expect(p.sex).toBe('male');
  });

  it('외모를 고친다(머리는 준 칸만 바뀐다)', () => {
    const p = createProfile({ hair: { style: 'curly', color: 0xa8321f } });
    const a = updateProfile(p, { hair: { style: 'bob' } });
    expect(a.hair).toEqual({ style: 'bob', color: 0xa8321f });
    const b = updateProfile(a, { hair: { color: 0x15100d }, skin: 0x5e3a26, created: true });
    expect(b).toMatchObject({
      skin: 0x5e3a26,
      created: true,
      hair: { style: 'bob', color: 0x15100d },
    });
    expect(p.hair.style).toBe('curly');
  });

  it('틀린 외모 값은 지금 값을 지킨다', () => {
    const p = createProfile({ skin: 0x8d5a3b, hair: { style: 'bob' }, created: true });
    expect(
      updateProfile(p, { skin: 'x', hair: { style: 'afro', color: 1e9 }, created: 1 }),
    ).toEqual(p);
  });

  it('profileLook 은 선수 look 의 외모 칸이 되고 normalizeLook 이 받는다', () => {
    const p = createProfile({
      sex: 'female',
      skin: 0x5e3a26,
      hair: { style: 'ponytail', color: 0xd8c08a },
    });
    const look = normalizeLook(profileLook(p));
    expect(look).toMatchObject({
      sex: 'female',
      skin: 0x5e3a26,
      hair: { style: 'ponytail', color: 0xd8c08a },
    });
    expect(look.top.color).toBe(DEFAULT_LOOK.top.color); // 옷은 기본 그대로
  });

  it('틀린 값은 지금 값을 지킨다', () => {
    const p = createProfile({ name: 'A', sex: 'female' });
    expect(updateProfile(p, { sex: 'robot', name: 9 })).toEqual(p);
    expect(updateProfile(p, undefined)).toEqual(p);
  });
});

describe('프로필 저장', () => {
  it('저장하고 다시 읽으면 같다', () => {
    const st = memoryStorage();
    const p = createProfile({ name: '영', sex: 'female' });
    expect(saveProfile(st, p)).toBe(true);
    expect(st.m.has(STORAGE_KEY)).toBe(true);
    expect(loadProfile(st)).toEqual(p);
  });

  it('없거나 깨졌거나 막혀 있으면 기본값이다', () => {
    expect(loadProfile(memoryStorage())).toEqual(DEFAULT_PROFILE);
    expect(loadProfile(memoryStorage({ [STORAGE_KEY]: '{깨짐' }))).toEqual(DEFAULT_PROFILE);
    expect(loadProfile(null)).toEqual(DEFAULT_PROFILE);
    const throwing = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadProfile(throwing)).toEqual(DEFAULT_PROFILE);
    expect(saveProfile(throwing, createProfile())).toBe(false);
    expect(saveProfile(null, createProfile())).toBe(false);
  });

  it('저장값의 틀린 칸은 읽을 때 고쳐진다', () => {
    const st = memoryStorage({ [STORAGE_KEY]: JSON.stringify({ name: 'B', sex: 'zzz' }) });
    expect(loadProfile(st)).toEqual({ ...DEFAULT_PROFILE, name: 'B' });
  });
});
