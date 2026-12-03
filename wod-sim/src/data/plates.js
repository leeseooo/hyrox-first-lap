// 원판과 바벨 카탈로그. 값만 있고 계산은 core/plates.js 가 한다.
// DOM, three.js, 시계를 모른다. 단위는 이름에 적는다(lb, kg, cm, mm).
//
// 색이 겹치는 쌍이 있다: 2.5 와 25 는 초록, 5 와 45 는 파랑.
// 그래서 원판을 알아보는 단서는 색 하나가 아니라 지름(크기)과 표시 글자(label)를 함께 쓴다.

export const KG_PER_LB = 0.45359237; // 국제 표준 정의값(정확한 환산)

// 한쪽 원판 무게는 모두 STEP_LB 의 배수다. 자동 구성이 정수 계산으로 풀 때 쓴다.
export const STEP_LB = 2.5;

// 안쪽부터 바깥으로 갈수록 작아지는 것이 보통이라 큰 원판부터 적는다.
export const PLATES = [
  { id: 'p45', lb: 45, color: '#1f5fbf', diameterCm: 45, thicknessMm: 30, label: '45' }, // 파랑
  { id: 'p35', lb: 35, color: '#f2c230', diameterCm: 40, thicknessMm: 26, label: '35' }, // 노랑
  { id: 'p25', lb: 25, color: '#2e9e4f', diameterCm: 34, thicknessMm: 22, label: '25' }, // 초록
  { id: 'p15', lb: 15, color: '#8d9096', diameterCm: 27, thicknessMm: 18, label: '15' }, // 회색
  { id: 'p10', lb: 10, color: '#1c1c1f', diameterCm: 23, thicknessMm: 14, label: '10' }, // 검정
  { id: 'p5', lb: 5, color: '#1f5fbf', diameterCm: 19, thicknessMm: 10, label: '5' }, // 파랑(작은 원판)
  { id: 'p2_5', lb: 2.5, color: '#2e9e4f', diameterCm: 15, thicknessMm: 8, label: '2.5' }, // 초록(작은 원판)
].map((p) => Object.freeze({ ...p, kg: p.lb * KG_PER_LB, boreMm: 51 }));

// 칼라(고정쇠) 무게는 0 으로 둔다. 슬리브 길이(sleeveMm)는 칼라 없이 원판을 끼울 수 있는 길이다.
// lb 가 계산에 쓰는 무게이고, nominalKg 는 봉에 새겨진 표기(20kg, 15kg)다.
export const BARS = [
  {
    id: 'bar45',
    lb: 45,
    nominalKg: 20,
    lengthMm: 2200,
    sleeveMm: 410,
    shaftMm: 28,
    sleeveDiameterMm: 50,
    label: '45',
  },
  {
    id: 'bar35',
    lb: 35,
    nominalKg: 15,
    lengthMm: 2010,
    sleeveMm: 400,
    shaftMm: 25,
    sleeveDiameterMm: 50,
    label: '35',
  },
].map((b) => Object.freeze({ ...b, kg: b.lb * KG_PER_LB }));

export const COLLAR_LB = 0;
export const DEFAULT_BAR_ID = 'bar45';

const PLATE_BY_ID = new Map(PLATES.map((p) => [p.id, p]));
const BAR_BY_ID = new Map(BARS.map((b) => [b.id, b]));

export const plateById = (id) => PLATE_BY_ID.get(id) ?? null;
export const barById = (id) => BAR_BY_ID.get(id) ?? null;
