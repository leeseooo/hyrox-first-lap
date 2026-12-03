// 말 걸기 화면 값. 순수 함수라서 DOM 없이 시험한다. world/npc-talk.js 의 상태 t 를 화면이 읽을 값으로 바꾼다.
//   prompt  "E 말 걸기" 안내를 띄울 때의 { key, text }, 아니면 null (대화 중이거나 가까운 사람이 없으면 없다)
//   tagId   머리 위 이름표를 달 NPC id(말 걸 수 있거나 대화 중인 사람), 없으면 null
//   dialog  대화창에 보일 { name, text, hint }, 대화 중이 아니면 null

import { getNpc } from '../data/people.js';

export const TALK_PROMPT = { key: 'E', text: '말 걸기' };
export const TALK_NEXT_HINT = 'E 다음 말, 멀어지면 닫힘';

export function talkHudModel(t) {
  if (t.open) {
    return {
      prompt: null,
      tagId: t.open,
      dialog: { name: t.name, text: t.text, hint: TALK_NEXT_HINT },
    };
  }
  if (t.near) return { prompt: TALK_PROMPT, tagId: t.near, dialog: null };
  return { prompt: null, tagId: null, dialog: null };
}

export function tagName(id) {
  return getNpc(id)?.name ?? '';
}
