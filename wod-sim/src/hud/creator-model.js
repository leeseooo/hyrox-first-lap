// 캐릭터 만들기 화면의 규칙: 어떤 칸이 있고, 키가 무엇을 하고, 고른 것이 프로필과 외모(look)로 어떻게 바뀌는가.
// DOM, three.js 를 모른다. 화면(creator.js)은 이 값을 요소에 옮기기만 한다.
//
// 상태는 "각 칸에서 몇 번째를 골랐나" 와 "지금 어느 칸에 있나" 뿐이다. 값은 선택지 목록(data/)에서 읽는다.

import {
  HAIR_COLORS,
  HAIR_STYLES,
  HAIR_STYLE_LABELS,
  SEXES,
  SEX_LABELS,
  SKIN_TONES,
} from '../data/appearance.js';
import { normalizeProfile } from '../core/profile.js';
import { HERO_NAMES } from '../data/hero-names.js';

// 위에서 아래 순서. 이름 하나만 목록에서 고르는 글자 칸이고, 나머지 넷도 모두 좌우로 넘기는 칸이다.
export const ROWS = Object.freeze(['name', 'sex', 'style', 'hairColor', 'skin']);
export const ROW_LABELS = Object.freeze({
  name: '이름',
  sex: '성별',
  style: '머리 모양',
  hairColor: '머리 색',
  skin: '피부색',
});

export const CREATOR_TEXT = Object.freeze({
  title: '캐릭터 만들기',
  start: '시작',
  save: '저장',
  close: '닫기',
  hint: '위아래로 칸을 옮기고 좌우로 바꾼다. Enter 로 끝낸다.',
});

const COUNTS = {
  name: HERO_NAMES.length,
  sex: SEXES.length,
  style: HAIR_STYLES.length,
  hairColor: HAIR_COLORS.length,
  skin: SKIN_TONES.length,
};

const wrap = (i, n) => ((i % n) + n) % n;

// 팔레트에서 가장 가까운 색의 번호(저장값이 팔레트 밖의 색이어도 하나는 고른 것으로 보인다)
function nearestColor(list, color) {
  const exact = list.findIndex((c) => c.color === color);
  if (exact >= 0) return exact;
  const d = (a, b) =>
    (((a >> 16) & 255) - ((b >> 16) & 255)) ** 2 +
    (((a >> 8) & 255) - ((b >> 8) & 255)) ** 2 +
    ((a & 255) - (b & 255)) ** 2;
  let best = 0;
  for (let i = 1; i < list.length; i++)
    if (d(list[i].color, color) < d(list[best].color, color)) best = i;
  return best;
}

// 지금 프로필에서 시작한다. 이름이 목록에 없으면 첫 이름이다.
export function createCreatorState(raw = {}) {
  const profile = normalizeProfile(raw);
  const sex = SEXES.indexOf(profile.sex);
  const style = HAIR_STYLES.indexOf(profile.hair.style);
  const name = HERO_NAMES.indexOf(profile.name);
  return {
    row: 0,
    name: Math.max(0, name),
    sex: Math.max(0, sex),
    style: Math.max(0, style),
    hairColor: nearestColor(HAIR_COLORS, profile.hair.color),
    skin: nearestColor(SKIN_TONES, profile.skin),
  };
}

// 칸을 위아래로 옮긴다(맨 끝에서 멈춘다)
export function moveRow(state, d) {
  return { ...state, row: Math.min(ROWS.length - 1, Math.max(0, state.row + d)) };
}

// 칸 하나를 d 칸 넘긴다(끝에서 반대쪽으로 돈다)
export function stepValue(state, row, d) {
  if (!(row in COUNTS)) return state;
  return { ...state, [row]: wrap(state[row] + d, COUNTS[row]) };
}

// 칸 하나를 번호로 고른다(마우스, 터치로 색 점을 누를 때). 범위 밖이면 그대로.
export function pickValue(state, row, index) {
  if (!(row in COUNTS) || !Number.isInteger(index) || index < 0 || index >= COUNTS[row])
    return state;
  return { ...state, [row]: index };
}

// 키 하나가 하는 일: 칸 이동, 값 넘기기, 끝내기, 닫기. 모르는 키는 null(그래도 게임으로는 새지 않게 막는다).
export function keyAction(code) {
  switch (code) {
    case 'ArrowUp':
      return { type: 'row', d: -1 };
    case 'ArrowDown':
    case 'Tab':
      return { type: 'row', d: 1 };
    case 'ArrowLeft':
      return { type: 'value', d: -1 };
    case 'ArrowRight':
      return { type: 'value', d: 1 };
    case 'Enter':
    case 'NumpadEnter':
      return { type: 'confirm' };
    case 'Escape':
      return { type: 'cancel' };
    default:
      return null;
  }
}

// 선수 미리보기에 쓰는 외모(look 의 sex, skin, hair). 옷은 건드리지 않는다.
export function creatorLook(state) {
  return {
    sex: SEXES[state.sex],
    skin: SKIN_TONES[state.skin].color,
    hair: { style: HAIR_STYLES[state.style], color: HAIR_COLORS[state.hairColor].color },
  };
}

// 끝냈을 때 프로필에 쓸 patch(만들기를 마친 것으로 친다)
export function creatorPatch(state) {
  const look = creatorLook(state);
  return { name: HERO_NAMES[state.name], ...look, created: true };
}

// 화면에 그릴 값: 칸마다 { id, label, text, index, count, swatches?, focused }
export function creatorView(state) {
  const swatches = (list) => list.map((c) => ({ color: c.color, label: c.label }));
  const rows = {
    name: { text: HERO_NAMES[state.name], index: state.name },
    sex: { text: SEX_LABELS[SEXES[state.sex]], index: state.sex },
    style: { text: HAIR_STYLE_LABELS[HAIR_STYLES[state.style]], index: state.style },
    hairColor: {
      text: HAIR_COLORS[state.hairColor].label,
      index: state.hairColor,
      swatches: swatches(HAIR_COLORS),
    },
    skin: { text: SKIN_TONES[state.skin].label, index: state.skin, swatches: swatches(SKIN_TONES) },
  };
  return ROWS.map((id, i) => ({
    id,
    label: ROW_LABELS[id],
    count: COUNTS[id],
    focused: state.row === i,
    ...rows[id],
  }));
}
