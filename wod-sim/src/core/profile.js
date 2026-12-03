// 플레이어 프로필: { name, sex, skin, hair: { style, color }, created }. DOM, three.js, 시계를 모른다.
// 모양을 단순하게 둔다. 칸을 더 늘릴 때는 DEFAULT_PROFILE 과 normalizeProfile, updateProfile 에 한 줄씩 더한다.
//   name: 히어로 이름(data/hero-names.js 에서 고른다. 여기서는 12자까지의 아무 글자나 받는다)
//   sex: 'male' | 'female'(무게 목표와 체형에 쓴다)
//   skin: 0xRRGGBB, hair: { style, color }(허용 머리 모양은 render/player/look.js 의 HAIR_STYLES)
//   created: 캐릭터 만들기를 마쳤는가(false 면 시작 전에 만들기 화면이 뜬다)
//
// 저장은 원판 저장(hud/plates-model.js)과 같은 방식이다: localStorage 꼴 { getItem, setItem } 을 받고,
// 없거나 깨졌거나 접근이 막혀도 기본값으로 돈다(던지지 않는다).
// 옛 저장값(name, sex 만 있는 것)은 빠진 칸을 기본값으로 채워 읽는다.

import { DEFAULT_LOOK, HAIR_STYLES, SEXES } from '../render/player/look.js';

export const STORAGE_KEY = 'wod-sim.profile';
export { SEXES };
export const NAME_MAX = 12; // 이름 길이 상한(글자 수)

export const DEFAULT_PROFILE = Object.freeze({
  name: '',
  sex: 'male',
  skin: DEFAULT_LOOK.skin,
  hair: Object.freeze({ style: DEFAULT_LOOK.hair.style, color: DEFAULT_LOOK.hair.color }),
  created: false,
});

const isColor = (v) => Number.isInteger(v) && v >= 0 && v <= 0xffffff;
const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// 어떤 값이 와도 프로필 모양으로 맞춘다. 모르는 칸은 버리고 틀린 칸은 기본값이다.
export function normalizeProfile(raw) {
  const src = isPlain(raw) ? raw : {};
  const hair = isPlain(src.hair) ? src.hair : {};
  const D = DEFAULT_PROFILE;
  return Object.freeze({
    name: typeof src.name === 'string' ? src.name.trim().slice(0, NAME_MAX) : '',
    sex: SEXES.includes(src.sex) ? src.sex : D.sex,
    skin: isColor(src.skin) ? src.skin : D.skin,
    hair: Object.freeze({
      style: HAIR_STYLES.includes(hair.style) ? hair.style : D.hair.style,
      color: isColor(hair.color) ? hair.color : D.hair.color,
    }),
    created: src.created === true,
  });
}

export const createProfile = (patch = {}) => normalizeProfile({ ...DEFAULT_PROFILE, ...patch });

// 새 프로필을 돌려준다(원본은 안 바꾼다). 모르는 칸은 무시하고, 틀린 값은 지금 값을 지킨다.
// hair 는 { style } 이나 { color } 만 줘도 된다(준 칸만 바뀐다).
export function updateProfile(profile, patch = {}) {
  const base = normalizeProfile(profile);
  const next = { ...base, hair: { ...base.hair } };
  if (typeof patch.name === 'string') next.name = patch.name;
  if (SEXES.includes(patch.sex)) next.sex = patch.sex;
  if (isColor(patch.skin)) next.skin = patch.skin;
  if (isPlain(patch.hair)) {
    if (HAIR_STYLES.includes(patch.hair.style)) next.hair.style = patch.hair.style;
    if (isColor(patch.hair.color)) next.hair.color = patch.hair.color;
  }
  if (typeof patch.created === 'boolean') next.created = patch.created;
  return normalizeProfile(next);
}

// 프로필의 외모 칸을 선수 look 의 일부(sex, skin, hair)로 바꾼다. 옷은 건드리지 않는다.
export const profileLook = (profile) => {
  const p = normalizeProfile(profile);
  return { sex: p.sex, skin: p.skin, hair: { ...p.hair } };
};

export function loadProfile(storage) {
  try {
    const raw = storage?.getItem(STORAGE_KEY) ?? null;
    return raw === null ? createProfile() : normalizeProfile(JSON.parse(raw));
  } catch {
    return createProfile();
  }
}

// 저장에 성공하면 true. 저장소가 없거나 막혀 있으면 false.
export function saveProfile(storage, profile) {
  try {
    if (!storage) return false;
    storage.setItem(STORAGE_KEY, JSON.stringify(normalizeProfile(profile)));
    return true;
  } catch {
    return false;
  }
}
