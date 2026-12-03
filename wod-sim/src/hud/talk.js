// 말 걸기 화면의 DOM 쪽: talkHudModel 이 준 값을 요소에 옮긴다. 인라인 스크립트 없이 이 파일 하나로 돈다.
// 이름표는 NPC 머리 위 월드 좌표를 화면 좌표로 바꿔 따라다닌다(project 를 main 이 준다).

import { tagName, talkHudModel } from './talk-model.js';

export function createTalkHud() {
  const $ = (id) => document.getElementById(id);
  const el = {
    prompt: $('w-talk'),
    key: $('w-talk-key'),
    text: $('w-talk-text'),
    tag: $('w-tag'),
    dialog: $('w-dialog'),
    name: $('w-dialog-name'),
    line: $('w-dialog-line'),
    hint: $('w-dialog-hint'),
  };
  let seq = -1;
  let tagId = null;

  const setText = (node, text) => {
    if (node.textContent !== text) node.textContent = text;
  };

  return {
    // t: npc-talk 상태, active: 박스 안인가, project(id) -> { x, y } 화면 좌표 또는 null
    update(t, active, project) {
      const m = active ? talkHudModel(t) : { prompt: null, tagId: null, dialog: null };
      el.prompt.hidden = !m.prompt;
      if (m.prompt) {
        setText(el.key, m.prompt.key);
        setText(el.text, m.prompt.text);
      }
      el.dialog.hidden = !m.dialog;
      if (m.dialog) {
        setText(el.name, m.dialog.name);
        setText(el.line, m.dialog.text);
        setText(el.hint, m.dialog.hint);
        // 다음 줄로 넘어갈 때마다 톡 튄다
        if (t.seq !== seq) {
          el.dialog.classList.remove('pop');
          void el.dialog.offsetWidth;
          el.dialog.classList.add('pop');
        }
      }
      seq = m.dialog ? t.seq : -1;

      const p = m.tagId && project ? project(m.tagId) : null;
      el.tag.hidden = !p;
      if (p) {
        if (m.tagId !== tagId) setText(el.tag, tagName(m.tagId));
        el.tag.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, -100%)`;
      }
      tagId = m.tagId;
    },
  };
}
