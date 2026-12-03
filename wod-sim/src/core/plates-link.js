// 원판 상태와 나머지 게임을 잇는 얇은 순수 함수들. DOM, three.js, 시계를 모른다.
//
// 지금 원판은 보여주기용이다. 이 파일에서 실제로 쓰는 것은 barRestHeightM 뿐(바가 바닥에 놓이는 높이).
// loadRelOfTotal 은 나중에 총 무게를 난이도(loadRel)로 잇는 자리다. 아직 아무 데서도 부르지 않는다.

import { barById, plateById } from '../data/plates.js';

// 45lb 봉에 45lb 원판 한 쌍(135 lb, 지금 기본값)일 때 loadRel 0.5 와 같은 눈금이 되게 잡은 값이다.
// TUNE: 난이도를 이을 때 정한다.
export const LOAD_REL_MIN_LB = 45; // 이 무게 이하는 loadRel 0
export const LOAD_REL_MAX_LB = 225; // 이 무게 이상은 loadRel 1

const clamp01 = (x) => Math.min(1, Math.max(0, x));

// 총 무게(lb)를 데드리프트 상대 중량(0..1)으로 바꾼다. 선형이고 범위 밖은 끝값이다. 숫자가 아니면 0.
export function loadRelOfTotal(totalLb, { minLb = LOAD_REL_MIN_LB, maxLb = LOAD_REL_MAX_LB } = {}) {
  if (typeof totalLb !== 'number' || !Number.isFinite(totalLb) || maxLb <= minLb) return 0;
  return clamp01((totalLb - minLb) / (maxLb - minLb));
}

// 바 중심이 바닥에 놓였을 때의 높이(m). 가장 큰 원판 반지름이다.
// 원판이 없으면 슬리브 반지름(바닥에 닿는 가장 두꺼운 곳)이다.
export function barRestHeightM(state) {
  const bar = barById(state?.barId);
  let r = bar ? bar.sleeveDiameterMm / 2000 : 0.025;
  for (const id of state?.plates ?? []) {
    const p = plateById(id);
    if (p) r = Math.max(r, p.diameterCm / 200);
  }
  return r;
}
