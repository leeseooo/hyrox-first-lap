// 선수의 겉모습(look) 값. THREE 를 쓰지 않는 순수 데이터와 계산이다.
//
// look = {
//   sex: 'male' | 'female',        체형. 뼈 길이는 거의 같고(키만 조금 다르다) 몸 굵기와 어깨, 골반 폭이 달라진다.
//   skin: 0xRRGGBB,
//   hair: { style, color },         style: buzz short slick curly bob ponytail
//   top: { color, accent },         반팔 티. accent 는 밑단과 소매 끝, 목둘레
//   bottom: { color, accent },      반바지. accent 는 밑단
//   shoes: { color, sole? },
// }
// 값이 빠지면 DEFAULT_LOOK 으로 채운다(normalizeLook).

export const SEXES = ['male', 'female'];
export const HAIR_STYLES = ['buzz', 'short', 'slick', 'curly', 'bob', 'ponytail'];

// 기본 차림: 검은 반팔 티, 검은 반바지, 짧은 머리, 남자 체형
export const DEFAULT_LOOK = Object.freeze({
  sex: 'male',
  skin: 0xd9a67c,
  hair: { style: 'short', color: 0x2a1d15 },
  top: { color: 0x17171a, accent: 0x232327 },
  bottom: { color: 0x131316, accent: 0x1d1d21 },
  shoes: { color: 0x2c2d33, sole: 0xe7e4dc },
});

// 체형 값. rig 는 뼈대 모양(키 배율과 어깨, 골반 간격), body 는 people 체형 값(몸 굵기)
// 남자는 athlete.glb 와 같은 뼈대(키 1.81 m)라서 포즈 표의 절대 값(m)이 그대로 맞는다.
export const SEX_PRESETS = {
  male: {
    rig: { scale: 1, shoulderK: 1, hipK: 1 },
    height: 1.81,
    body: {
      shoulderW: 1.04,
      chestW: 1.1,
      torsoD: 1.06,
      waistW: 1.0,
      hipW: 1.0,
      belly: 0,
      armT: 1.16,
      legT: 1.15,
      neckT: 1.12,
      trap: 1.1,
      armLen: 1,
      legLen: 1,
      neckLen: 1,
      headS: 1,
    },
    legFit: 1,
    face: {
      width: 1.02,
      depth: 1,
      jaw: 1.06,
      eye: 0.96,
      eyeGap: 1,
      eyeTilt: -1,
      noseLen: 1.02,
      noseW: 1.05,
      noseTip: 1,
      mouth: 1.02,
      smile: 0.05,
      ear: 1,
      browThick: 1.2,
      browTilt: -2,
      browGap: 0.92,
      cheek: 1,
    },
  },
  female: {
    // 키 1.70 m. 뼈 길이가 줄어서 포즈의 절대 값(바 높이 등)이 조금 어긋난다(IK 가 맞춘다).
    rig: { scale: 0.94, shoulderK: 0.88, hipK: 1.02 },
    height: 1.81 * 0.94,
    body: {
      shoulderW: 0.88,
      chestW: 0.86,
      torsoD: 0.88,
      waistW: 0.88,
      hipW: 1.04,
      belly: 0,
      armT: 0.8,
      legT: 0.9,
      neckT: 0.76,
      trap: 0.7,
      armLen: 1,
      legLen: 1,
      neckLen: 1.04,
      headS: 1.03,
    },
    legFit: 0.9,
    face: {
      width: 0.95,
      depth: 0.95,
      jaw: 0.88,
      eye: 1.16,
      eyeGap: 1,
      eyeTilt: -3,
      noseLen: 0.88,
      noseW: 0.86,
      noseTip: 0.9,
      mouth: 0.92,
      smile: 0.2,
      ear: 0.8,
      browThick: 0.75,
      browTilt: 2,
      browGap: 1.08,
      cheek: 1.15,
    },
  },
};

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

// 뼈대와 메시 모양이 같은 look 인지 가르는 열쇠. 같으면 색만 바꿔 끼운다(applyLook).
export function shapeKey(look) {
  return `${look.sex}|${look.hair.style}`;
}

// 뼈대 모양이 같은지(성별). 다르면 뼈 위치부터 다시 잡는다.
export function rigKey(look) {
  return look.sex;
}

// people 의 buildHead 가 읽는 형태(spec)로 바꾼다. 몸 값은 body 쪽이 따로 읽는다.
export function lookToSpec(look) {
  const L = normalizeLook(look);
  const P = SEX_PRESETS[L.sex];
  const hairColor = L.hair.color;
  return {
    id: 'player',
    sex: L.sex === 'male' ? 'm' : 'f',
    height: P.height,
    body: P.body,
    skin: L.skin,
    face: P.face,
    brow: hairColor,
    eyeColor: 0x2b1b12,
    hair: { kind: L.hair.style, color: hairColor, stubble: L.sex === 'male' ? 0.12 : 0 },
    outfit: {
      top: { kind: 'tee', color: L.top.color, trim: L.top.accent, fit: 0.05 },
      bottom: { kind: 'shorts', color: L.bottom.color, trim: L.bottom.accent },
      shoes: { color: L.shoes.color, sole: L.shoes.sole },
    },
    posture: { armOut: 7 },
    gait: { step: 1, swing: 1, bounce: 1 },
  };
}
