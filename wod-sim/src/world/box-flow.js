// 박스(걸어 다니는 체육관) 안의 한 프레임 흐름. 순수 로직이다(DOM, THREE, 시계가 없다).
// main.js 는 이것을 짧게 부르기만 한다.
//
//   const s = createBoxSession();                       // NPC 머릿속과 말 걸기 상태
//   interact = takeBoxTalk(s, w, interact);             // E 가 눌린 프레임: 문이 없고 말 걸 사람이 있으면 말을 걸고 E 를 먹는다(false)
//   events = routeBoxEvents(w, events);                 // 동네 체육관 문의 enterGym 을 박스로 가는 travel 로 바꾼다
//   finishWorkout(s);                                   // 운동 장면에서 박스로 돌아왔다: 대사가 운동 후 묶음이 된다(박스를 떠나면 다시 운동 전)
//   stepBox(s, w, dt);                                  // 걸음 조각마다: NPC 를 움직이고 걷는 사람을 NPC 밖으로 민다, 말 걸기 갱신
//
// 우선순위: 문과 운동 시작(E)이 먼저다. 문 반경 안이면 E 는 문으로 가고, 이미 열린 대화도 닫힌다.
// 운동 장면(gym)에서 나오면 동네가 아니라 박스의 운동 자리 앞(spawn 'platform')에 선다.

import { collidersOf, getPlace } from './map.js';
import { resolveCircle, WALKER_R } from './movement.js';
import { finishWorkout as toAfter, createBoxPhase, leaveBox, phaseOf } from './box-phase.js';
import { createBrains, separateFromNpcs, stepBrains } from './npc-brain.js';
import { closeTalk, createTalk, pressTalk, updateTalk } from './npc-talk.js';
import { placeAt } from './world.js';

export const BOX_ID = 'box';

export function createBoxSession() {
  return {
    brains: createBrains(),
    talk: createTalk(),
    phase: createBoxPhase(),
    tmp: { x: 0, z: 0 },
  };
}

export function inBox(w) {
  return w.place === BOX_ID;
}

// 월드 사건을 박스 규칙에 맞게 고친다(제자리에서 바꾸고 돌려준다).
// 동네에서 체육관 문을 열면 박스 안 입구로 들어가고, 박스의 운동 문은 그대로 enterGym 이다.
export function routeBoxEvents(w, events) {
  for (let i = 0; i < events.length; i += 1) {
    const e = events[i];
    if (e.type === 'enterGym' && w.place === 'town') {
      placeAt(w, BOX_ID, 'entry');
      events[i] = { type: 'travel', from: 'town', to: BOX_ID, spawn: 'entry' };
    }
  }
  return events;
}

// 운동 장면에서 나왔을 때: 박스의 운동 자리 앞에 선다
export function arriveInBox(w) {
  return placeAt(w, BOX_ID, 'platform');
}

// 운동 장면에서 박스로 돌아왔다. 대사가 운동 후 묶음이 된다.
export function finishWorkout(s) {
  toAfter(s.phase);
  s.talk.phase = phaseOf(s.phase);
}

// E 가 눌렸을 때 말 걸기가 먼저 받을지 정한다. 받았으면 false(문이나 운동으로 넘기지 않는다), 아니면 받은 값 그대로.
export function takeBoxTalk(s, w, interact) {
  if (!interact || !inBox(w) || w.near) return interact;
  return !pressTalk(s.talk);
}

// 박스 안에서 걸음 조각 하나. 박스가 아니면 아무것도 하지 않는다(대화 상태만 닫는다).
export function stepBox(s, w, dt) {
  if (!inBox(w)) {
    leaveBox(s.phase);
    s.talk.phase = phaseOf(s.phase);
    if (s.talk.open || s.talk.near) {
      closeTalk(s.talk);
      s.talk.near = null;
    }
    return;
  }
  stepBrains(s.brains, dt, { talkId: s.talk.open, px: w.x, pz: w.z });
  separateFromNpcs(s.brains, w.x, w.z, WALKER_R, s.tmp);
  if (s.tmp.x !== w.x || s.tmp.z !== w.z) {
    // NPC 가 밀어낸 자리가 벽이나 장비 안일 수 있어 다시 한 번 고정물 밖으로 뺀다
    const p = resolveCircle(
      s.tmp.x,
      s.tmp.z,
      WALKER_R,
      collidersOf(BOX_ID),
      getPlace(BOX_ID).bounds,
    );
    w.x = p.x;
    w.z = p.z;
  }
  updateTalk(s.talk, s.brains, w.x, w.z, !!w.near);
}
