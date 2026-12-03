// 옷 껍질: 몸 메시 삼각형을 영역 장(field)으로 잘라 법선 방향으로 살짝 부풀린 한 덩어리 메시로 만든다(순수 계산, three 를 쓰지 않는다).
// 몸과 같은 뼈 가중치를 쓰므로 어떤 포즈에서도 몸과 함께 움직인다. 상의, 하의, 신발이 한 메시 한 드로우콜이다.
//
// 영역은 묶는 자세(T 포즈)의 위치로 정한다. 높이와 팔 방향(x)만 쓰므로 뼈를 따로 읽지 않는다.
// 치수는 뼈 월드 위치에서 뽑은 anatomy 로 맞춘다(anatomyOf).
import { clipByField, inflate, mergeGeos, relax, splitZones } from './shell.js';

// 색 칸. 꼭짓점마다 하나씩 갖고, 팔레트로 바뀐다(paintClothes).
export const ZONE = Object.freeze({
  TOP: 0,
  TOP_TRIM: 1,
  BOTTOM: 2,
  BOTTOM_TRIM: 3,
  SHOE: 4,
  SOLE: 5,
});

// 부풀리는 두께(m). 위에 입은 것이 두껍다(상의 > 하의): 상의 밑단이 바지 허리를 덮는다.
const THICK = { top: 0.0085, bottom: 0.0065, shoe: 0.013 };
const TOE_EXTRA = 0.014;

export const SLEEVES = ['short', 'long'];
export const LEGS = ['short', 'long'];

// 뼈 월드 위치({ 이름: [x, y, z] })에서 옷 치수에 쓰는 값을 뽑는다.
export function anatomyOf(at) {
  const hipY = at.pelvis[1];
  const kneeY = (at.calf_l[1] + at.calf_r[1]) / 2;
  const ankleY = (at.foot_l[1] + at.foot_r[1]) / 2;
  const shoulderX = Math.abs(at.upperarm_l[0]);
  const elbowX = Math.abs(at.lowerarm_l[0]);
  const wristX = Math.abs(at.hand_l[0]);
  return {
    hipY,
    kneeY,
    ankleY,
    shoulderX,
    elbowX,
    wristX,
    neckY: at.neck_01[1],
    neckZ: at.neck_01[2],
    ankleZ: (at.foot_l[2] + at.foot_r[2]) / 2,
  };
}

// 몇 가지 모양 값을 정한다. 모양이 같으면 같은 껍질이다(색은 따로 칠한다).
export function normalizeCut(cut = {}) {
  return {
    sleeve: SLEEVES.includes(cut.sleeve) ? cut.sleeve : 'short',
    legs: LEGS.includes(cut.legs) ? cut.legs : 'short',
  };
}

export function cutKey(cut) {
  const c = normalizeCut(cut);
  return `${c.sleeve}|${c.legs}`;
}

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// 각 옷의 영역 장과 띠(밑단, 소매 끝, 목둘레) 장. 모두 (x, y, z) => m, 0 이상이 안쪽.
export function garmentFields(A, cut) {
  const c = normalizeCut(cut);

  // ---- 상의 ----
  const hemY = A.hipY - 0.07; // 밑단: 엉덩이 관절보다 조금 아래
  const sleeveX =
    c.sleeve === 'long' ? A.wristX - 0.03 : A.shoulderX + 0.5 * (A.elbowX - A.shoulderX);
  // 목둘레: 목 중심에서 가로세로 거리 d 가 클수록 높은 곳까지 덮는다(어깨 능선을 따라 오른다). 앞은 조금 더 판다.
  const neckLine = (x, z) => {
    const d = Math.hypot(x / 1.0, (z - A.neckZ) / 1.0);
    const dip = 0.026 * smooth(0, 0.08, z - A.neckZ);
    return A.neckY - 0.045 + 1.25 * Math.max(0, d - 0.075) - dip;
  };
  const top = (x, y, z) => Math.min(y - hemY, sleeveX - Math.abs(x), neckLine(x, z) - y);
  const topBands = [
    { field: (x, y) => hemY + 0.03 - y, zone: ZONE.TOP_TRIM },
    { field: (x) => Math.abs(x) - (sleeveX - 0.03), zone: ZONE.TOP_TRIM },
    { field: (x, y, z) => y - (neckLine(x, z) - 0.018), zone: ZONE.TOP_TRIM },
  ];

  // ---- 하의 ----
  const waistY = A.hipY + 0.03;
  const legHemY = c.legs === 'long' ? A.ankleY + 0.07 : A.kneeY + 0.075;
  const bottom = (x, y) => Math.min(waistY - y, y - legHemY);
  const bottomBands = [
    { field: (x, y) => legHemY + 0.025 - y, zone: ZONE.BOTTOM_TRIM },
    { field: (x, y) => y - (waistY - 0.03), zone: ZONE.BOTTOM_TRIM },
  ];

  // ---- 신발 ----
  const shoeTopY = A.ankleY + 0.06;
  const shoe = (x, y) => shoeTopY - y;
  const soleBands = [{ field: (x, y) => 0.03 - y, zone: ZONE.SOLE }];
  // 앞발(발가락 쪽)은 골을 펴서 한 덩어리 신발코로 만든다
  const toeSmooth = (x, y, z) => smooth(A.ankleZ + 0.04, A.ankleZ + 0.12, z);

  return { top, topBands, bottom, bottomBands, shoe, soleBands, toeSmooth, hemY, waistY, legHemY };
}

// 몸 지오메트리(source: position, 다듬은 normal, skinIndex, skinWeight, index)에서 옷 껍질 하나를 만든다.
// 돌려주는 값: 지오메트리 + zone(Uint8Array, 꼭짓점마다 색 칸)
export function buildClothes(source, A, cut) {
  const F = garmentFields(A, cut);
  const pieces = [];
  // 자르고 부풀리고 다듬은 뒤에 색 칸으로 가른다(다듬기가 칸 경계를 어긋나게 하지 않도록 한 덩어리로 한다)
  const push = (clipField, bands, baseZone, thick, down, smoothW) => {
    const shell = clipByField(source, clipField);
    // 다듬으면 발끝이 안으로 말리므로 다듬는 자리는 미리 더 부풀린다
    const amount = smoothW ? (x, y, z) => thick + TOE_EXTRA * smoothW(x, y, z) : thick;
    let position = inflate(shell, amount, { keepDown: down });
    if (smoothW) position = relax(shell, position, smoothW);
    const grown = { ...shell, position };
    for (const part of splitZones(grown, bands, baseZone)) {
      const zone = new Uint8Array(part.geo.position.length / 3).fill(part.zone);
      pieces.push({ ...part.geo, zone });
    }
  };
  push(F.top, F.topBands, ZONE.TOP, THICK.top, false, null);
  push(F.bottom, F.bottomBands, ZONE.BOTTOM, THICK.bottom, false, null);
  push(F.shoe, F.soleBands, ZONE.SHOE, THICK.shoe, true, F.toeSmooth);
  return mergeGeos(pieces, ['zone']);
}

// 색 칸마다 선형 RGB 를 칠한다. palette: { [ZONE]: [r, g, b] }
export function paintClothes(zone, palette) {
  const out = new Float32Array(zone.length * 3);
  for (let i = 0; i < zone.length; i++) {
    const c = palette[zone[i]] ?? palette[ZONE.TOP];
    out[i * 3] = c[0];
    out[i * 3 + 1] = c[1];
    out[i * 3 + 2] = c[2];
  }
  return out;
}
