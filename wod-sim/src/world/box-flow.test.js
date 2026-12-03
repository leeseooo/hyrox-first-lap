import { describe, expect, it } from 'vitest';
import { NPC_LINES } from '../data/npc-lines.js';
import { collidesAt, WALKER_R } from './movement.js';
import {
  BOX_ID,
  arriveInBox,
  createBoxSession,
  finishWorkout,
  routeBoxEvents,
  stepBox,
  takeBoxTalk,
} from './box-flow.js';
import { collidersOf, PLACES } from './map.js';
import { createWorld, stepWorld } from './world.js';

const still = { up: false, down: false, left: false, right: false, run: false, interact: false };

describe('박스 흐름: 장면 길', () => {
  it('동네 체육관 문을 열면 박스 입구로 들어간다', () => {
    const w = createWorld({ place: 'town', spawn: 'gym-door' });
    const door = PLACES.town.doors.find((d) => d.to.gym);
    w.x = door.x;
    w.z = door.z + 0.1;
    const events = stepWorld(w, { ...still, interact: true }, 1 / 60);
    expect(events).toEqual([{ type: 'enterGym' }]);
    routeBoxEvents(w, events);
    expect(events).toEqual([{ type: 'travel', from: 'town', to: BOX_ID, spawn: 'entry' }]);
    expect(w.place).toBe(BOX_ID);
    const entry = PLACES.box.spawns.entry;
    expect([w.x, w.z]).toEqual([entry.x, entry.z]);
  });

  it('박스 안 운동 문은 운동 장면(enterGym)으로 간다', () => {
    const w = createWorld({ place: BOX_ID, spawn: 'platform' });
    const door = PLACES.box.doors.find((d) => d.to.gym);
    w.x = door.x;
    w.z = door.z + 0.1;
    const events = stepWorld(w, { ...still, interact: true }, 1 / 60);
    expect(routeBoxEvents(w, events)).toEqual([{ type: 'enterGym' }]);
    expect(w.place).toBe(BOX_ID);
  });

  it('운동 장면에서 나오면 박스의 운동 자리 앞에 선다', () => {
    const w = createWorld({ place: BOX_ID });
    arriveInBox(w);
    const sp = PLACES.box.spawns.platform;
    expect([w.place, w.x, w.z]).toEqual([BOX_ID, sp.x, sp.z]);
  });
});

describe('박스 흐름: 말 걸기와 문의 우선순위', () => {
  const nearNpc = (s, id, dx = 0, dz = 0.9) => {
    const n = s.brains.byId[id];
    const w = createWorld({ place: BOX_ID, spawn: 'entry' });
    w.x = n.x + dx;
    w.z = n.z + dz;
    w.near = null;
    return w;
  };

  it('문이 없고 NPC 가 가까우면 E 는 말 걸기가 먹는다', () => {
    const s = createBoxSession();
    const w = nearNpc(s, 'sanghyun', 0.9, 0);
    stepBox(s, w, 1 / 60);
    expect(s.talk.near).toBe('sanghyun');
    expect(takeBoxTalk(s, w, true)).toBe(false);
    expect(s.talk.open).toBe('sanghyun');
  });

  it('문 근처면 E 는 문으로 가고 말 걸기는 받지 않는다', () => {
    const s = createBoxSession();
    const w = nearNpc(s, 'sanghyun', 0.9, 0);
    w.near = PLACES.box.doors[0];
    stepBox(s, w, 1 / 60);
    expect(s.talk.near).toBeNull();
    expect(takeBoxTalk(s, w, true)).toBe(true);
    expect(s.talk.open).toBeNull();
  });

  it('E 가 안 눌렸거나 박스 밖이면 건드리지 않는다', () => {
    const s = createBoxSession();
    const w = nearNpc(s, 'sanghyun', 0.9, 0);
    stepBox(s, w, 1 / 60);
    expect(takeBoxTalk(s, w, false)).toBe(false);
    expect(s.talk.open).toBeNull();
    w.place = 'town';
    expect(takeBoxTalk(s, w, true)).toBe(true);
  });

  it('대화 중 멀어지면 닫히고 문 가까이 가도 닫힌다', () => {
    const s = createBoxSession();
    const w = nearNpc(s, 'sanghyun', 0.9, 0);
    stepBox(s, w, 1 / 60);
    takeBoxTalk(s, w, true);
    expect(s.talk.open).toBe('sanghyun');
    w.x += 5;
    stepBox(s, w, 1 / 60);
    expect(s.talk.open).toBeNull();
  });

  it('박스를 떠나면 대화가 닫힌다', () => {
    const s = createBoxSession();
    const w = nearNpc(s, 'sanghyun', 0.9, 0);
    stepBox(s, w, 1 / 60);
    takeBoxTalk(s, w, true);
    w.place = 'town';
    stepBox(s, w, 1 / 60);
    expect(s.talk.open).toBeNull();
    expect(s.talk.near).toBeNull();
  });
});

describe('박스 흐름: 운동 전후 대사', () => {
  it('운동 장면에서 돌아오면 운동 후 대사가 되고 박스를 떠나면 다시 운동 전이다', () => {
    const s = createBoxSession();
    const n = s.brains.byId.sanghyun;
    const w = createWorld({ place: BOX_ID, spawn: 'entry' });
    w.x = n.x + 0.9;
    w.z = n.z;
    w.near = null;
    expect(s.talk.phase).toBe('before');
    stepBox(s, w, 1 / 60);
    finishWorkout(s);
    expect(s.talk.phase).toBe('after');
    stepBox(s, w, 1 / 60);
    expect(s.talk.phase).toBe('after'); // 박스 안에 있는 동안은 그대로다
    expect(takeBoxTalk(s, w, true)).toBe(false);
    expect(s.talk.text).toBe(NPC_LINES.sanghyun.after[0]);
    w.place = 'town';
    stepBox(s, w, 1 / 60);
    expect(s.talk.phase).toBe('before');
  });
});

describe('박스 흐름: 걷는 사람과 NPC', () => {
  it('NPC 위에 서 있으면 밖으로 밀리고 고정물 안으로 들어가지 않는다', () => {
    const s = createBoxSession();
    const colliders = collidersOf(BOX_ID);
    const bounds = PLACES.box.bounds;
    for (const n of s.brains.list) {
      if (n.id === 'chaewon' || n.id === 'cashew') continue; // 접수대 뒤라 걷는 사람이 설 수 없다
      const w = createWorld({ place: BOX_ID, spawn: 'entry' });
      w.x = n.x + 0.05;
      w.z = n.z + 0.05;
      stepBox(s, w, 1 / 60);
      expect(collidesAt(w.x, w.z, WALKER_R, colliders, bounds), n.id).toBe(false);
      expect(Math.hypot(w.x - n.x, w.z - n.z), n.id).toBeGreaterThanOrEqual(WALKER_R + n.r - 0.3);
    }
  });

  it('오래 돌려도 NPC 가 고정물 안에 들어가지 않는다(걷는 사람이 가만히 있어도)', () => {
    const s = createBoxSession();
    const w = createWorld({ place: BOX_ID, spawn: 'entry' });
    for (let i = 0; i < 60 * 90; i += 1) stepBox(s, w, 1 / 60);
    const colliders = collidersOf(BOX_ID);
    for (const n of s.brains.list) {
      if (n.id === 'chaewon' || n.id === 'cashew') continue;
      expect(collidesAt(n.x, n.z, n.r, colliders, PLACES.box.bounds), n.id).toBe(false);
    }
  });
});
