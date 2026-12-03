import { describe, expect, it } from 'vitest';
import { createTalk } from '../world/npc-talk.js';
import { TALK_PROMPT, tagName, talkHudModel } from './talk-model.js';

describe('말 걸기 화면 값', () => {
  it('아무도 없으면 아무것도 띄우지 않는다', () => {
    expect(talkHudModel(createTalk())).toEqual({ prompt: null, tagId: null, dialog: null });
  });

  it('가까운 사람이 있으면 E 말 걸기 안내와 이름표 대상이 나온다', () => {
    const t = createTalk();
    t.near = 'seungwoo';
    const m = talkHudModel(t);
    expect(m.prompt).toEqual(TALK_PROMPT);
    expect(m.tagId).toBe('seungwoo');
    expect(m.dialog).toBeNull();
  });

  it('대화 중이면 안내는 접고 대화창을 보인다', () => {
    const t = createTalk();
    t.open = 'chaewon';
    t.name = '채원';
    t.text = '안녕하세요';
    const m = talkHudModel(t);
    expect(m.prompt).toBeNull();
    expect(m.tagId).toBe('chaewon');
    expect(m.dialog.name).toBe('채원');
    expect(m.dialog.text).toBe('안녕하세요');
  });

  it('안내와 힌트에 가운뎃점과 줄표가 없다', () => {
    const t = createTalk();
    t.open = 'chaewon';
    const all = JSON.stringify([TALK_PROMPT, talkHudModel(t).dialog.hint]);
    expect(all).not.toMatch(/[·—]/);
  });

  it('이름표 이름은 NPC 데이터에서 온다', () => {
    expect(tagName('cashew')).toBe('캐슈');
    expect(tagName('없는사람')).toBe('');
  });
});
