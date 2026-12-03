// NPC 와 말 걸기 상태. 순수 로직이다(DOM, THREE, 시계가 없다).
//
// const t = createTalk();
// updateTalk(t, brains, px, pz, doorNear);   // 매 프레임(박스 안에서만). doorNear 는 문 근처인지(문이 먼저다)
// if (pressTalk(t)) ...                       // E 를 눌렀을 때. 말 걸 사람이 있으면 true(그때 E 는 문에 넘기지 않는다)
//
// t.near   말을 걸 수 있는 가장 가까운 NPC id(없으면 null). HUD 가 "E 말 걸기" 를 띄운다.
// t.open   지금 대화 중인 NPC id(없으면 null). brain 에는 이것을 talkId 로 넘긴다.
// t.name, t.text, t.seq   대화창에 보일 이름, 줄, 줄이 바뀔 때마다 늘어나는 번호
//
// 같은 사람에게 E 를 계속 누르면 다음 줄이 나오고 끝나면 처음으로 돈다. 대화를 닫아도 어디까지 봤는지 기억한다.
// t.phase('before' | 'after')는 운동 전후 대사 묶음이다(box-flow 가 정한다). 묶음마다 따로 센다.
// 대화 중인 사람에게서 radius + hysteresis 보다 멀어지거나 문 가까이 가면 대화가 닫힌다.

import { TALK } from '../data/box-npcs.js';
import { lineAt } from '../data/npc-lines.js';
import { getNpc } from '../data/people.js';

export function createTalk() {
  return { near: null, open: null, name: '', text: '', seq: 0, next: {}, phase: 'before' };
}

function rangeOf(id) {
  return TALK.radius[id] ?? 0;
}

// 말 걸 수 있는 거리 안의 가장 가까운 NPC id
export function nearestTalkable(brains, px, pz) {
  let best = null;
  let bestD = Infinity;
  for (let i = 0; i < brains.list.length; i += 1) {
    const n = brains.list[i];
    const d = Math.hypot(px - n.x, pz - n.z);
    if (d <= rangeOf(n.id) && d < bestD) {
      best = n.id;
      bestD = d;
    }
  }
  return best;
}

export function closeTalk(t) {
  t.open = null;
  t.text = '';
  t.name = '';
}

export function updateTalk(t, brains, px, pz, doorNear = false) {
  if (t.open) {
    const n = brains.byId[t.open];
    const d = Math.hypot(px - n.x, pz - n.z);
    if (doorNear || d > rangeOf(t.open) + TALK.hysteresis) closeTalk(t);
  }
  t.near = t.open || doorNear ? null : nearestTalkable(brains, px, pz);
}

// E. 대화 중이면 같은 사람의 다음 줄, 아니면 가까운 사람과 대화를 연다. 말 걸 사람이 없으면 false.
export function pressTalk(t) {
  const id = t.open ?? t.near;
  if (!id) return false;
  const key = `${id}:${t.phase}`;
  const k = t.next[key] ?? 0;
  t.next[key] = k + 1;
  t.open = id;
  t.name = getNpc(id)?.name ?? id;
  t.text = lineAt(id, k, t.phase);
  t.seq += 1;
  t.near = null;
  return true;
}
