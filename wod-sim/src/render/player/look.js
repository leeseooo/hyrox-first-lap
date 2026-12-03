// 선수의 겉모습(look) 값. THREE 를 쓰지 않는 순수 데이터와 계산이다.
//
// look = {
//   sex: 'male' | 'female',        같은 몸에 머리카락(과 얼굴 그림자 보정)만 다르다.
//   skin: 0xRRGGBB,
//   hair: { style, color },         style: buzz short bob long buns none(눈썹만)
//   top: { color, accent },         반팔 티. accent 는 밑단과 소매 끝, 목둘레
//   bottom: { color, accent },      반바지. accent 는 밑단
//   shoes: { color, sole? },
// }
// 값이 빠지면 DEFAULT_LOOK 으로 채운다(normalizeLook).

export const SEXES = ['male', 'female'];
export const HAIR_STYLES = ['buzz', 'short', 'bob', 'long', 'buns', 'none'];

// 기본 차림: 검은 반팔 티, 검은 반바지, 짧은 머리, 남자
export const DEFAULT_LOOK = Object.freeze({
  sex: 'male',
  skin: 0xd9a67c,
  hair: { style: 'short', color: 0x2a1d15 },
  top: { color: 0x17171a, accent: 0x232327 },
  bottom: { color: 0x131316, accent: 0x1d1d21 },
  shoes: { color: 0x2c2d33, sole: 0xe7e4dc },
});

const num = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

// 빠진 값을 기본값으로 채우고 잘못된 값은 기본값으로 되돌린다. 새 객체를 돌려준다(입력은 건드리지 않는다).
export function normalizeLook(look = {}) {
  const D = DEFAULT_LOOK;
  const hairStyle = HAIR_STYLES.includes(look.hair?.style) ? look.hair.style : D.hair.style;
  return {
    sex: SEXES.includes(look.sex) ? look.sex : D.sex,
    skin: num(look.skin, D.skin),
    hair: { style: hairStyle, color: num(look.hair?.color, D.hair.color) },
    top: {
      color: num(look.top?.color, D.top.color),
      accent: num(look.top?.accent, num(look.top?.color, D.top.accent)),
    },
    bottom: {
      color: num(look.bottom?.color, D.bottom.color),
      accent: num(look.bottom?.accent, num(look.bottom?.color, D.bottom.accent)),
    },
    shoes: {
      color: num(look.shoes?.color, D.shoes.color),
      sole: num(look.shoes?.sole, D.shoes.sole),
    },
  };
}
