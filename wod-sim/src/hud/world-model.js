// 월드 HUD 모델: 월드 상태에서 화면에 띄울 글과 가림 조건을 정한다. 순수 함수만 있다(DOM 을 모른다).
// 문구는 한국어이고 가운뎃점과 줄표를 쓰지 않는다.

import { navModel } from './guide-model.js';
import { SKIP_HINT, SKIP_KEY } from '../world/walk-skip.js';

export const PLACE_CHIP = { home: '집', town: '동네', box: '박스' };
export const WALK_HINT = '방향키로 걷기, Shift 로 뛰기';
export const MAP_HINT = '방향키로 걷기, Shift 로 뛰기, N 으로 지도';

// 문 문구("E 박스에 들어가기")를 키 글자와 설명으로 나눈다. 앞에 "E " 가 없으면 키 칸은 비운다.
export function splitPrompt(prompt) {
  const m = /^E\s+(.+)$/.exec(prompt ?? '');
  if (m) return { key: 'E', text: m[1] };
  return { key: '', text: prompt ?? '' };
}

// scene: 'world' | 'gym'. w: 월드 상태(place, near, guide). 월드가 아니면 HUD 를 숨긴다.
// nav: 실제 동네를 걸을 때만 있는 이정표 모델(guide-model.js), 아니면 null. 있으면 안내 한 줄, 방향 화살표, 지도가 켜진다.
// skip: 걷기 건너뛰기 계획(walk-skip.js 의 skipPlan 값) 또는 null. 있으면 단추와 안내 문구에 건너뛰기가 붙는다.
export function worldHudModel(w, scene, skip = null) {
  const visible = scene === 'world';
  // 문이 먼저, 그다음 스테이션(옷장). 둘 다 같은 안내 칸에 뜬다.
  const spot = w.near ?? w.station ?? null;
  const door = visible && spot ? splitPrompt(spot.prompt) : null;
  const nav = visible && w.guide ? navModel(w.guide) : null;
  // 문 앞에서는 건너뛰기를 숨긴다(문 안내와 자리가 겹치고 이미 문 앞이다)
  const canSkip = visible && !!skip && !door;
  return {
    visible,
    place: PLACE_CHIP[w.place] ?? w.place,
    hint: (nav ? MAP_HINT : WALK_HINT) + (canSkip ? SKIP_HINT : ''),
    skip: canSkip ? { key: SKIP_KEY, text: skip.text } : null,
    door,
    nav,
    // 문 근처에서는 문 문구가 크게 나오고 걷기 안내는 작게 물러난다
    hintDim: !!door,
  };
}
