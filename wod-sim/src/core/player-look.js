// 프로필(성별, 외모)과 지갑(입고 있는 옷)을 합쳐 선수 look 을 만든다. 순수 함수다(DOM, three.js, 시계를 모른다).
//
//   lookFrom(profile, wallet) -> normalizeLook 을 거친 look(render/player/look.js 참고)
//
// 외모(skin, hair)가 프로필에 없으면 look.js 기본값을 쓴다. 슬롯이 비어 있으면(벗기) 그 슬롯은 기본 옷으로 돌아간다.
// 옷 항목의 look 색(CSS 16진 문자열)을 선수 look 의 숫자 색으로 옮기는 규칙:
//   상의와 하의: color -> color, trim -> accent(밑단, 소매 끝, 목둘레)
//   신발: color -> color, trim -> sole(밑창)
// 항목의 accent(로고와 큰 무늬)는 지금 모델에 그릴 자리가 없어 쓰지 않는다.

import { itemById } from '../data/shop-items.js';
import { normalizeLook } from '../render/player/look.js';

// '#rrggbb' -> 0xrrggbb. 형식이 틀리면 null(그 칸은 기본색으로 남는다).
export function hexToInt(css) {
  if (typeof css !== 'string') return null;
  const m = /^#([0-9a-f]{6})$/i.exec(css.trim());
  return m ? parseInt(m[1], 16) : null;
}

// 슬롯 하나의 look 조각. 옷이 없거나 슬롯이 다르면 null.
function pieceOf(slot, id) {
  const it = id ? itemById(id) : null;
  if (!it || it.slot !== slot) return null;
  const color = hexToInt(it.look.color);
  const trim = hexToInt(it.look.trim);
  if (color === null) return null;
  if (slot === 'shoes') return trim === null ? { color } : { color, sole: trim };
  return trim === null ? { color } : { color, accent: trim };
}

export function lookFrom(profile, wallet) {
  const look = {};
  if (profile) {
    look.sex = profile.sex;
    look.skin = profile.skin;
    look.hair = profile.hair ? { ...profile.hair } : undefined;
  }
  const eq = wallet?.equipped ?? {};
  for (const slot of ['top', 'bottom', 'shoes']) {
    const piece = pieceOf(slot, eq[slot]);
    if (piece) look[slot] = piece;
  }
  return normalizeLook(look);
}
