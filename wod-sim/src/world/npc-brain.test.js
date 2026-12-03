import { describe, expect, it } from 'vitest';
import { CASHEW, CHAEWON, DUO, SANGHYUN, TALK } from '../data/box-npcs.js';
import { ALL_NPCS } from '../data/people.js';
import { cashewSpot, createBrains, separateFromNpcs, stepBrains } from './npc-brain.js';

const DT = 1 / 60;
const NO_TALK = { talkId: null, px: 0, pz: 0 };

function run(b, sec, ctx = NO_TALK) {
  for (let i = 0; i < Math.round(sec / DT); i += 1) stepBrains(b, DT, ctx);
}
const dist = (a, p) => Math.hypot(a.x - p.x, a.z - p.z);

describe('npc-brain: 만들기', () => {
  it('다섯 NPC 가 모두 있고 처음 자리에 선다', () => {
    const b = createBrains();
    expect(b.list.map((n) => n.id).sort()).toEqual(ALL_NPCS.map((n) => n.id).sort());
    const w = b.byId[DUO.firstWorker];
    expect(dist(w, DUO.stations[DUO.firstWorker].work)).toBeLessThan(1e-9);
    expect(w.anim).toBe('squat');
    const other = DUO.ids.find((id) => id !== DUO.firstWorker);
    expect(dist(b.byId[other], DUO.stations[other].rest)).toBeLessThan(1e-9);
  });
});

describe('npc-brain: 승우와 정아', () => {
  it('한 사람이 스쿼트하는 동안 다른 사람은 쉰다', () => {
    const b = createBrains();
    run(b, 5);
    const [a, c] = DUO.ids.map((id) => b.byId[id]);
    expect([a.anim, c.anim].sort()).toEqual(['rest', 'squat']);
    const worker = [a, c].find((n) => n.anim === 'squat');
    expect(worker.u).toBeGreaterThan(0);
    expect(worker.u).toBeLessThan(1);
  });

  it('스쿼트 진행 u 는 repSec 마다 한 바퀴 돈다', () => {
    const b = createBrains();
    const n = b.byId[DUO.firstWorker];
    run(b, DUO.repSec * 0.5);
    expect(n.u).toBeCloseTo(0.5, 1);
    run(b, DUO.repSec * 0.5 + 0.01);
    expect(n.u).toBeLessThan(0.05);
  });

  it('workSec 가 지나면 줄을 따라 걸어 자리를 바꾼다', () => {
    const b = createBrains();
    const first = DUO.firstWorker;
    const second = DUO.ids.find((id) => id !== first);
    run(b, DUO.workSec + 0.5);
    expect(b.byId[first].anim).toBe('walk');
    expect(b.byId[second].anim).toBe('walk');
    expect(b.byId[first].speed).toBeCloseTo(DUO.walkSpeed, 5);
    // 걷는 동안 서로 줄을 벗어나지 않는다
    for (const id of DUO.ids) expect(b.byId[id].x).toBeCloseTo(DUO.stations[id].work.x, 6);
    run(b, 5);
    expect(b.duo.worker).toBe(second);
    expect(b.byId[second].anim).toBe('squat');
    expect(b.byId[first].anim).toBe('rest');
    expect(dist(b.byId[first], DUO.stations[first].rest)).toBeLessThan(1e-6);
    expect(dist(b.byId[second], DUO.stations[second].work)).toBeLessThan(1e-6);
  });

  it('오래 돌려도 자리를 벗어나지 않고 값이 깨지지 않는다', () => {
    const b = createBrains();
    run(b, 400);
    for (const id of DUO.ids) {
      const n = b.byId[id];
      const s = DUO.stations[id];
      expect(Number.isFinite(n.x + n.z + n.yaw + n.u)).toBe(true);
      expect(Math.abs(n.x - s.work.x)).toBeLessThan(1e-6);
      expect(n.z).toBeLessThanOrEqual(s.work.z + 1e-6);
      expect(n.z).toBeGreaterThanOrEqual(s.rest.z - 1e-6);
    }
  });
});

describe('npc-brain: 시간 맞춤', () => {
  it('스쿼트 시간은 repSec 의 정수배라 바닥(u=0)에서 끝난다', () => {
    expect(DUO.workSec / DUO.repSec).toBeCloseTo(Math.round(DUO.workSec / DUO.repSec), 6);
  });
});

describe('npc-brain: 상현', () => {
  it('멈춰 서 이야기하고 다음 자리로 천천히 걷는다', () => {
    const b = createBrains();
    const n = b.byId[SANGHYUN.id];
    run(b, 1);
    expect(n.anim).toBe('idle');
    expect(n.talk).toBeGreaterThan(0.5);
    run(b, SANGHYUN.stops[0].pauseSec);
    expect(n.anim).toBe('walk');
    expect(n.speed).toBeCloseTo(SANGHYUN.speed, 5);
  });

  it('모든 멈춤 자리를 돌고 처음으로 되돌아온다', () => {
    const b = createBrains();
    const n = b.byId[SANGHYUN.id];
    const visited = new Set();
    let maxStep = 0;
    let px = n.x;
    let pz = n.z;
    for (let i = 0; i < 90 * 60; i += 1) {
      stepBrains(b, DT, NO_TALK);
      maxStep = Math.max(maxStep, Math.hypot(n.x - px, n.z - pz));
      px = n.x;
      pz = n.z;
      SANGHYUN.stops.forEach((s, k) => {
        if (dist(n, s) < 0.02) visited.add(k);
      });
    }
    expect(visited.size).toBe(SANGHYUN.stops.length);
    expect(maxStep).toBeLessThanOrEqual(SANGHYUN.speed * DT + 1e-9);
  });
});

describe('npc-brain: 채원과 캐슈', () => {
  it('채원은 계속 앉아 타자를 치고 자리를 안 옮긴다', () => {
    const b = createBrains();
    run(b, 60);
    const n = b.byId[CHAEWON.id];
    expect(n.anim).toBe('sitType');
    expect(n.x).toBe(CHAEWON.seat.x);
    expect(n.z).toBe(CHAEWON.seat.z);
  });

  it('캐슈는 앉지 않고 서서 자리를 지키며 채원 곁을 벗어나지 않는다', () => {
    const b = createBrains();
    const dog = b.byId[CASHEW.id];
    const spot = cashewSpot();
    expect(dist(dog, spot)).toBeLessThan(1e-9);
    let far = 0;
    for (let i = 0; i < 60 * 60; i += 1) {
      stepBrains(b, DT, NO_TALK);
      expect(dog.anim === 'idle' || dog.anim === 'walk').toBe(true);
      far = Math.max(far, dist(dog, spot));
    }
    expect(far).toBeLessThan(CASHEW.leash);
    expect(dog.anim).toBe('idle');
  });

  it('캐슈를 멀리 떼어 놓으면 자리로 돌아온다', () => {
    const b = createBrains();
    const dog = b.byId[CASHEW.id];
    const spot = cashewSpot();
    dog.x += 1.8;
    dog.z += 1.2;
    expect(dist(dog, spot)).toBeGreaterThan(CASHEW.leash);
    run(b, 6);
    expect(dist(dog, spot)).toBeLessThan(CASHEW.leash);
  });

  it('캐슈는 매 프레임 고개를 채원 쪽으로 들어 돌린다', () => {
    const b = createBrains();
    const dog = b.byId[CASHEW.id];
    const owner = b.byId[CHAEWON.id];
    run(b, 1);
    expect(dog.lookPitch).toBeCloseTo(CASHEW.lookPitch, 2);
    const bearing = () => Math.atan2(owner.x - dog.x, owner.z - dog.z);
    // 몸이 어디를 보든 몸 방향 + 고개 돌림 = 채원 방향(범위 안일 때)
    dog.yaw = bearing() + 0.6;
    stepBrains(b, 1, NO_TALK); // dt 가 커서 한 번에 따라간다
    const rel = Math.atan2(Math.sin(bearing() - dog.yaw), Math.cos(bearing() - dog.yaw));
    expect(Math.abs(dog.lookYaw - rel)).toBeLessThan(0.05);
    expect(Math.abs(dog.lookYaw)).toBeLessThanOrEqual(CASHEW.lookMax + 1e-9);
  });
});

describe('npc-brain: 말 걸기', () => {
  const talkTo = (id, px = 0, pz = 0) => ({ talkId: id, px, pz });

  it('말을 거는 NPC 는 하던 일을 멈추고 말하는 자세가 된다', () => {
    const b = createBrains();
    run(b, 3);
    run(b, 1, talkTo('sanghyun', 0, 0));
    const n = b.byId.sanghyun;
    expect(n.anim).toBe('idle');
    expect(n.talk).toBe(1);
    expect(n.speed).toBe(0);
  });

  it('승우에게 말을 걸면 정아도 같이 멈춘다', () => {
    const b = createBrains();
    run(b, 3);
    run(b, 1, talkTo('seungwoo', 0, 0));
    for (const id of DUO.ids) {
      expect(b.byId[id].anim).toBe('idle');
      expect(b.byId[id].speed).toBe(0);
    }
    expect(b.byId.seungwoo.talk).toBe(1);
    expect(b.byId.jeonga.talk).toBe(0);
    const t = b.duo.t;
    run(b, 5, talkTo('seungwoo'));
    expect(b.duo.t).toBeCloseTo(t, 6);
  });

  it('걷는 사람 쪽으로 몸을 돌린다', () => {
    const b = createBrains();
    run(b, 1);
    const n = b.byId.sanghyun;
    const px = n.x + 3;
    run(b, 2, talkTo('sanghyun', px, n.z));
    expect(n.yaw).toBeCloseTo(Math.PI / 2, 2);
  });

  it('끝난 뒤 resumeSec 동안 서 있다가 하던 일로 돌아온다', () => {
    const b = createBrains();
    run(b, 2);
    run(b, 1, talkTo(DUO.firstWorker));
    run(b, TALK.resumeSec * 0.5);
    expect(b.byId[DUO.firstWorker].anim).toBe('idle');
    expect(b.byId[DUO.firstWorker].talk).toBe(0);
    run(b, TALK.resumeSec);
    expect(b.byId[DUO.firstWorker].anim).toBe('squat');
  });

  it('상현은 걷다가 말을 걸면 서고 끝난 뒤 이어서 걷는다', () => {
    const b = createBrains();
    run(b, SANGHYUN.stops[0].pauseSec + 1);
    expect(b.byId.sanghyun.anim).toBe('walk');
    run(b, 0.5, talkTo('sanghyun'));
    expect(b.byId.sanghyun.speed).toBe(0);
    run(b, 5);
    expect(b.byId.sanghyun.anim === 'walk' || b.byId.sanghyun.anim === 'idle').toBe(true);
  });

  it('채원은 노트북을 보며 말하고 캐슈는 꼬리를 흔들며 헐떡인다', () => {
    const b = createBrains();
    run(b, 1, talkTo('chaewon', 1, -1));
    expect(b.byId.chaewon.anim).toBe('sitType');
    expect(b.byId.chaewon.talk).toBeGreaterThan(0.3);
    expect(b.byId.chaewon.yaw).toBeCloseTo(CHAEWON.seat.yaw, 6);
    run(b, 1, talkTo('cashew', 1, -1));
    expect(b.byId.cashew.wag).toBe(1);
    expect(b.byId.cashew.pant).toBeGreaterThan(0.5);
  });
});

describe('npc-brain: 걷는 사람과 겹치지 않기', () => {
  it('겹치면 걷는 사람만 NPC 밖으로 밀려난다', () => {
    const b = createBrains();
    const n = b.byId.seungwoo;
    const out = { x: 0, z: 0 };
    separateFromNpcs(b, n.x + 0.1, n.z, 0.3, out);
    expect(Math.hypot(out.x - n.x, out.z - n.z)).toBeGreaterThanOrEqual(n.r + 0.3 - 1e-9);
    // 멀면 그대로다
    separateFromNpcs(b, n.x + 3, n.z, 0.3, out);
    expect(out.x).toBe(n.x + 3);
  });

  it('정확히 같은 자리여도 NaN 이 되지 않는다', () => {
    const b = createBrains();
    const n = b.byId.seungwoo;
    const out = { x: 0, z: 0 };
    separateFromNpcs(b, n.x, n.z, 0.3, out);
    expect(Number.isFinite(out.x + out.z)).toBe(true);
  });
});

describe('npc-brain: 프레임마다 새 객체를 만들지 않는다', () => {
  it('상태 객체와 목록이 그대로다', () => {
    const b = createBrains();
    const list = b.list;
    const ids = list.slice();
    run(b, 20);
    run(b, 2, { talkId: 'jeonga', px: 1, pz: 1 });
    expect(b.list).toBe(list);
    expect(b.list.every((n, i) => n === ids[i])).toBe(true);
  });
});
