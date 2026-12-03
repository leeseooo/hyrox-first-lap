// 화면에 보이는 길 글자: 실제 도로명과 번길 번호는 화면에 내지 않는다(공개 저장소의 실제 동네 데이터).
// 길은 등급(cls)으로 큰길, 샛길, 골목, 보행로, 계단 같은 일반어로만 부른다. 순수 함수만 있다.
//
// 쓰는 곳: 안내 문구(route.js), 서 있는 길 알림(guide.js, guide-model.js), 3D 도로명판과 정류장 판(build.js, signs.js).
// 길 이름은 데이터 안에서 같은 길인지 가르는 데만 쓰고 글자로 옮기지 않는다.

export const KIND_MAIN = '큰길';
export const KIND_SIDE = '샛길';
export const KIND_ALLEY = '골목';
export const KIND_FOOT = '보행로';
export const KIND_STEPS = '계단';

export const ROAD_KIND_LABELS = [KIND_MAIN, KIND_SIDE, KIND_ALLEY, KIND_FOOT, KIND_STEPS];

// 도로 등급 -> 일반어. 등급이 없거나 낯설면 골목으로 본다.
const KIND_BY_CLS = {
  motorway: KIND_MAIN,
  trunk: KIND_MAIN,
  primary: KIND_MAIN,
  secondary: KIND_MAIN,
  tertiary: KIND_SIDE,
  residential: KIND_ALLEY,
  service: KIND_ALLEY,
  living_street: KIND_ALLEY,
  unclassified: KIND_ALLEY,
  footway: KIND_FOOT,
  pedestrian: KIND_FOOT,
  path: KIND_FOOT,
  steps: KIND_STEPS,
};

/** 도로 등급 -> '큰길' | '샛길' | '골목' | '보행로' | '계단' */
export function roadKindLabel(cls) {
  return KIND_BY_CLS[cls] ?? KIND_ALLEY;
}

/** 값이 우리가 내는 일반어인가(아니면 실제 이름일 수 있어 화면에 내지 않는다) */
export function isGenericRoadLabel(text) {
  return ROAD_KIND_LABELS.includes(text);
}

// 3D 도로명판 글자: 큰길 표지는 ROAD, 골목 입구 표지는 ALLEY. 번호도 이름도 없다.
export const PLATE_ROAD = 'ROAD';
export const PLATE_ALLEY = 'ALLEY';
export const BUS_STOP_TEXT = '정류장';

/** 도로명판 종류('road'|'alley') -> 판에 쓰는 글자 */
export function plateTextOf(kind) {
  return kind === 'alley' ? PLATE_ALLEY : PLATE_ROAD;
}

/** 판에 새길 글자를 걸러 낸다: 우리가 내는 글자만 통과하고 나머지(옛 데이터의 실제 이름)는 번길로 끝나면 ALLEY, 아니면 ROAD */
export function safePlateText(text) {
  if (text === PLATE_ROAD || text === PLATE_ALLEY) return text;
  return /번길\s*$/.test(String(text ?? '')) ? PLATE_ALLEY : PLATE_ROAD;
}
