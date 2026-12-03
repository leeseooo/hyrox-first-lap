// 걷기 건너뛰기: 동네에서 집 앞과 박스 앞을 오가는 먼 길을 한 번에 건넌다. 순수 로직이다(DOM, 시계를 모른다).
//   집에서 나왔으면 박스 앞으로, 박스에서 나왔으면 집 앞으로 간다.
//   건너뛰고 나면 방향이 뒤집힌다(박스 앞에 섰으니 다음은 집 앞). 같은 키를 또 누르면 되돌아간다.
//   도착은 문으로 나왔을 때와 같다: 동네의 그 문 앞 스폰에 서고 가까운 문 안내가 뜬다(placeAt 이 정한다).
//
// 쓰는 순서: s = createWalkSkip() -> 월드 사건마다 noteTravel(s, events)
//   -> 동네에 있을 때 skipPlan(s, w) 가 있으면 단추와 키를 보여 준다 -> 눌리면 applySkip(s, w).

import { placeAt } from './world.js';

export const SKIP_CODE = 'KeyT'; // 키보드 한 개
export const SKIP_KEY = 'T';
export const SKIP_HINT = `, ${SKIP_KEY} 로 건너뛰기`; // 걷기 안내 문구 뒤에 붙인다

export const END_HOME = 'home'; // 집 쪽 끝
export const END_BOX = 'box'; // 박스 쪽 끝

// 건너뛴 곳: 동네의 스폰 이름과 단추 글
const TARGETS = {
  [END_BOX]: { spawn: 'gym-door', text: '박스 앞으로 건너뛰기' },
  [END_HOME]: { spawn: 'home-door', text: '집 앞으로 건너뛰기' },
};

// origin: 지금 서 있는(또는 방금 떠나온) 쪽 끝. 처음엔 집에서 나온 것으로 본다.
export function createWalkSkip() {
  return { origin: END_HOME };
}

// 월드 사건을 훑어 동네로 나온 문을 기억한다. 집에서 나왔으면 home, 박스에서 나왔으면 box.
export function noteTravel(s, events) {
  for (const e of events ?? []) {
    if (e.type !== 'travel' || e.to !== 'town') continue;
    if (e.from === 'home') s.origin = END_HOME;
    else if (e.from === 'box') s.origin = END_BOX;
  }
  return s;
}

// 건너뛸 수 있으면 { to, spawn, text }, 동네가 아니면 null
export function skipPlan(s, w) {
  if (w.place !== 'town') return null;
  const to = s.origin === END_HOME ? END_BOX : END_HOME;
  return { to, ...TARGETS[to] };
}

// 건너뛴다: 동네의 목적지 문 앞 스폰으로 옮기고 방향을 뒤집는다. 건너뛸 수 없으면 null.
export function applySkip(s, w) {
  const plan = skipPlan(s, w);
  if (!plan) return null;
  placeAt(w, 'town', plan.spawn);
  s.origin = plan.to;
  return plan;
}
