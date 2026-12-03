import { describe, expect, it } from 'vitest';
import { TALK } from '../data/box-npcs.js';
import { NPC_LINES, PHASES, lineAt } from '../data/npc-lines.js';
import { ALL_NPCS } from '../data/people.js';
import { createBrains } from './npc-brain.js';
import { closeTalk, createTalk, nearestTalkable, pressTalk, updateTalk } from './npc-talk.js';

const setup = () => ({ b: createBrains(), t: createTalk() });
// NPC 에서 dx 만큼 떨어진 자리
const beside = (b, id, dx, dz = 0) => ({ px: b.byId[id].x + dx, pz: b.byId[id].z + dz });

describe('npc-lines: 대사 데이터', () => {
  const entries = Object.entries(NPC_LINES);

  it('모든 NPC 가 운동 전과 후 두 묶음을 가진다', () => {
    expect(Object.keys(NPC_LINES).sort()).toEqual(ALL_NPCS.map((n) => n.id).sort());
    for (const [id, set] of entries) {
      expect(Object.keys(set).sort(), id).toEqual([...PHASES].sort());
      for (const ph of PHASES) expect(set[ph].length, `${id} ${ph}`).toBeGreaterThanOrEqual(2);
    }
  });

  it('정해 둔 대사 개수와 문구가 그대로다', () => {
    expect(NPC_LINES.seungwoo.before).toEqual([
      '안녕하십니까.',
      '오 언제 왔어요? 오는걸 못봤는데?',
    ]);
    expect(NPC_LINES.seungwoo.after).toHaveLength(2);
    expect(NPC_LINES.sanghyun.before).toHaveLength(4);
    expect(NPC_LINES.sanghyun.after[1]).toBe('이번주 언제 올거에요?');
    expect(NPC_LINES.sanghyun.after[0]).toMatch(/나이스\./);
    expect(NPC_LINES.jeonga.before.slice(0, 2)).toEqual(['왔어~?', '아이고~']);
    expect(NPC_LINES.jeonga.before).toHaveLength(4);
    expect(NPC_LINES.jeonga.after).toHaveLength(3);
    expect(NPC_LINES.chaewon.before).toHaveLength(4);
    expect(NPC_LINES.chaewon.after).toEqual(['잘가용~', '주말 잘 보내용~']);
    expect(NPC_LINES.cashew.before).toHaveLength(2);
    expect(NPC_LINES.cashew.after).toHaveLength(2);
  });

  it('줄은 짧고 비어 있지 않고 가운뎃점과 줄표를 쓰지 않고 태민은 없다', () => {
    for (const [id, set] of entries) {
      for (const ph of PHASES) {
        const lines = set[ph];
        expect(new Set(lines).size, `${id} ${ph} 중복`).toBe(lines.length);
        for (const s of lines) {
          expect(s.trim().length).toBeGreaterThan(1);
          expect(s.length, s).toBeLessThanOrEqual(70);
          expect(s).not.toMatch(/[·—]/);
        }
      }
    }
    expect(NPC_LINES.taemin).toBeUndefined();
  });

  it('lineAt 은 묶음별로 돌아서 범위 안에 들어온다', () => {
    const before = NPC_LINES.chaewon.before;
    const after = NPC_LINES.chaewon.after;
    expect(lineAt('chaewon', 0)).toBe(before[0]);
    expect(lineAt('chaewon', before.length, 'before')).toBe(before[0]);
    expect(lineAt('chaewon', -1, 'before')).toBe(before[before.length - 1]);
    expect(lineAt('chaewon', 0, 'after')).toBe(after[0]);
    expect(lineAt('chaewon', 3, 'after')).toBe(after[1]);
    expect(lineAt('nobody', 3)).toBe('');
  });

  it('성격이 줄에 드러난다', () => {
    expect(
      NPC_LINES.jeonga.before.concat(NPC_LINES.jeonga.after).every((s) => /[~.]/.test(s)),
    ).toBe(true);
    expect(NPC_LINES.cashew.before.some((s) => /멍|낑/.test(s))).toBe(true);
    expect(NPC_LINES.cashew.after.some((s) => /왈|멍/.test(s))).toBe(true);
  });
});

describe('npc-talk: 가까이 가기', () => {
  it('거리 안이면 가장 가까운 NPC 가 말 걸 대상이다', () => {
    const { b, t } = setup();
    const p = beside(b, 'sanghyun', 1.0);
    updateTalk(t, b, p.px, p.pz);
    expect(t.near).toBe('sanghyun');
    expect(t.open).toBeNull();
  });

  it('멀면 아무도 없다', () => {
    const { b, t } = setup();
    updateTalk(t, b, 0, 0.5);
    expect(t.near).toBeNull();
    expect(pressTalk(t)).toBe(false);
  });

  it('여럿이 가까우면 더 가까운 쪽이다(캐슈와 채원)', () => {
    const { b } = setup();
    const dog = b.byId.cashew;
    expect(nearestTalkable(b, dog.x + 0.3, dog.z + 0.3)).toBe('cashew');
    const owner = b.byId.chaewon;
    expect(nearestTalkable(b, owner.x + 0.6, owner.z + 0.9)).toBe('chaewon');
  });

  it('문 근처에서는 말 걸기가 뜨지 않는다(문이 먼저다)', () => {
    const { b, t } = setup();
    const p = beside(b, 'sanghyun', 1.0);
    updateTalk(t, b, p.px, p.pz, true);
    expect(t.near).toBeNull();
    expect(pressTalk(t)).toBe(false);
  });
});

describe('npc-talk: E 로 줄 넘기기', () => {
  it('처음 E 는 대화를 열고 첫 줄을 보인다', () => {
    const { b, t } = setup();
    const p = beside(b, 'sanghyun', 1.0);
    updateTalk(t, b, p.px, p.pz);
    expect(pressTalk(t)).toBe(true);
    expect(t.open).toBe('sanghyun');
    expect(t.name).toBe('상현');
    expect(t.text).toBe(NPC_LINES.sanghyun.before[0]);
    expect(t.near).toBeNull();
  });

  it('E 를 누를 때마다 다음 줄이 나오고 끝나면 처음으로 돈다', () => {
    const { b, t } = setup();
    const p = beside(b, 'sanghyun', 1.0);
    updateTalk(t, b, p.px, p.pz);
    const seen = [];
    const total = NPC_LINES.sanghyun.before.length;
    for (let i = 0; i < total + 2; i += 1) {
      expect(pressTalk(t)).toBe(true);
      updateTalk(t, b, p.px, p.pz);
      seen.push(t.text);
    }
    expect(seen.slice(0, total)).toEqual(NPC_LINES.sanghyun.before);
    expect(seen[total]).toBe(NPC_LINES.sanghyun.before[0]);
    expect(seen[total + 1]).toBe(NPC_LINES.sanghyun.before[1]);
  });

  it('줄이 바뀔 때마다 seq 가 늘어난다', () => {
    const { b, t } = setup();
    const p = beside(b, 'sanghyun', 1.0);
    updateTalk(t, b, p.px, p.pz);
    const s0 = t.seq;
    pressTalk(t);
    pressTalk(t);
    expect(t.seq).toBe(s0 + 2);
  });

  it('닫았다 다시 열면 이어서 다음 줄이 나온다', () => {
    const { b, t } = setup();
    const p = beside(b, 'jeonga', 1.0);
    updateTalk(t, b, p.px, p.pz);
    pressTalk(t);
    pressTalk(t);
    closeTalk(t);
    updateTalk(t, b, p.px, p.pz);
    pressTalk(t);
    expect(t.text).toBe(NPC_LINES.jeonga.before[2]);
  });
});

describe('npc-talk: 운동 전후 대사', () => {
  it('phase 가 after 면 운동 후 묶음이 나오고 묶음마다 따로 센다', () => {
    const { b, t } = setup();
    const p = beside(b, 'chaewon', 1.0);
    updateTalk(t, b, p.px, p.pz);
    pressTalk(t);
    expect(t.text).toBe(NPC_LINES.chaewon.before[0]);
    t.phase = 'after';
    pressTalk(t);
    expect(t.text).toBe(NPC_LINES.chaewon.after[0]);
    pressTalk(t);
    pressTalk(t);
    expect(t.text).toBe(NPC_LINES.chaewon.after[0]); // 두 줄이라 돌아서 처음으로
    t.phase = 'before';
    pressTalk(t);
    expect(t.text).toBe(NPC_LINES.chaewon.before[1]);
  });
});

describe('npc-talk: 멀어지면 닫힌다', () => {
  it('말 걸 수 있는 거리를 조금 벗어나도 안 닫히고 더 멀어지면 닫힌다(여유 거리)', () => {
    const { b, t } = setup();
    const r = TALK.radius.sanghyun;
    const p = beside(b, 'sanghyun', -(r - 0.2));
    updateTalk(t, b, p.px, p.pz);
    pressTalk(t);
    const p2 = beside(b, 'sanghyun', -(r + TALK.hysteresis * 0.5));
    updateTalk(t, b, p2.px, p2.pz);
    expect(t.open).toBe('sanghyun');
    const p3 = beside(b, 'sanghyun', -(r + TALK.hysteresis + 0.1));
    updateTalk(t, b, p3.px, p3.pz);
    expect(t.open).toBeNull();
    expect(t.text).toBe('');
    // 닫힌 뒤에는 다시 가까워져야 말 걸기가 뜬다
    expect(t.near).toBeNull();
    updateTalk(t, b, p.px, p.pz);
    expect(t.near).toBe('sanghyun');
  });

  it('대화 중 문 근처로 가면 닫힌다', () => {
    const { b, t } = setup();
    const p = beside(b, 'sanghyun', 1.0);
    updateTalk(t, b, p.px, p.pz);
    pressTalk(t);
    updateTalk(t, b, p.px, p.pz, true);
    expect(t.open).toBeNull();
  });

  it('대화 중에는 말 걸기 안내가 따로 뜨지 않는다', () => {
    const { b, t } = setup();
    const p = beside(b, 'sanghyun', 1.0);
    updateTalk(t, b, p.px, p.pz);
    pressTalk(t);
    updateTalk(t, b, p.px, p.pz);
    expect(t.near).toBeNull();
    expect(t.open).toBe('sanghyun');
  });
});
