// 박스 NPC 의 작은 상태 기계. 순수 로직이다(DOM, THREE, 시계, Math.random 이 없다).
// 매 프레임 stepBrains 가 미리 만든 상태 객체를 제자리에서 고친다(새 객체를 만들지 않는다).
//
// const b = createBrains();
// stepBrains(b, dt, { talkId: null | 'chaewon', px, pz });   // px, pz: 걷는 사람 자리(말 거는 쪽을 쳐다볼 때 쓴다)
// b.list[i] = { id, x, z, yaw, anim, speed, u, talk, wag, pant, lookYaw, lookPitch, r }  -> 그리는 쪽이 읽는다
//   anim  'idle' | 'walk' | 'squat' | 'rest' | 'sitType'(사람), 'idle' | 'walk'(강아지)
//   u     반복 동작의 진행 0~1(squat)
//   talk  0~1 말하는 정도, wag/pant 는 강아지 꼬리와 헐떡임
//   lookYaw, lookPitch  강아지 고개: 몸 방향 기준 좌우 돌림과 위로 드는 각(rad). 매 프레임 채원 쪽을 가리킨다
//
// 대화 중이면 그 사람(과 짝)의 시계를 멈추고 걷는 사람 쪽을 본다. 대화가 끝나도 resumeSec 동안 그대로 서 있다가 하던 일로 돌아온다.

import { CASHEW, CHAEWON, DOG_R, DUO, NPC_R, SANGHYUN, TALK } from '../data/box-npcs.js';
import { normalizeAngle, turnToward } from './movement.js';

const TURN = 5; // rad/s, 서 있다가 몸을 돌리는 빠르기
const WALK_TURN = 9; // rad/s, 걸으며 방향을 바꾸는 빠르기

const entry = (id, r, x, z, yaw, anim) => ({
  id,
  r,
  x,
  z,
  yaw,
  anim,
  speed: 0,
  u: 0,
  talk: 0,
  wag: 0,
  pant: 0,
  lookYaw: 0,
  lookPitch: 0,
  moving: false,
});

// 캐슈가 서는 자리(채원 자리에서 spotOff 만큼 옆, 채원이 움직이면 같이 간다)
export function cashewSpot(owner = CHAEWON.seat) {
  return { x: owner.x + CASHEW.spotOff.x, z: owner.z + CASHEW.spotOff.z };
}

export function createBrains() {
  const list = [];
  const byId = {};
  const add = (e) => {
    list.push(e);
    byId[e.id] = e;
    return e;
  };

  const first = DUO.firstWorker;
  for (const id of DUO.ids) {
    const s = DUO.stations[id];
    const at = id === first ? s.work : s.rest;
    add(entry(id, NPC_R, at.x, at.z, at.yaw, id === first ? 'squat' : 'rest'));
  }
  const stop0 = SANGHYUN.stops[0];
  add(entry(SANGHYUN.id, NPC_R, stop0.x, stop0.z, 0, 'idle'));
  add(entry(CHAEWON.id, NPC_R, CHAEWON.seat.x, CHAEWON.seat.z, CHAEWON.seat.yaw, 'sitType'));
  const dog = add(entry(CASHEW.id, DOG_R, 0, 0, 0, 'idle'));
  const home = cashewSpot();
  dog.x = home.x;
  dog.z = home.z;
  dog.yaw = Math.atan2(CHAEWON.seat.x - home.x, CHAEWON.seat.z - home.z);
  dog.lookPitch = CASHEW.lookPitch;

  return {
    list,
    byId,
    duo: { worker: first, mode: 'work', t: 0 },
    coach: { mode: 'pause', t: 0, stop: 0, dir: 1 },
    dog: { mode: 'stand' },
    holdId: null,
    holdT: 0,
    time: 0,
  };
}

// ---- 도움 함수 ----

function dist(ax, az, bx, bz) {
  return Math.hypot(ax - bx, az - bz);
}

function faceYaw(n, yaw, dt, rate = TURN) {
  n.yaw = turnToward(n.yaw, yaw, rate * dt);
}

function faceTarget(n, tx, tz, dt) {
  if (dist(n.x, n.z, tx, tz) > 1e-6) faceYaw(n, Math.atan2(tx - n.x, tz - n.z), dt);
}

// (tx, tz) 로 speed m/s 로 걷는다. 닿으면 true.
function walkTo(n, tx, tz, speed, dt) {
  const dx = tx - n.x;
  const dz = tz - n.z;
  const dd = Math.hypot(dx, dz);
  if (dd < 1e-6) {
    n.speed = 0;
    return true;
  }
  const step = Math.min(dd, speed * dt);
  n.x += (dx / dd) * step;
  n.z += (dz / dd) * step;
  n.yaw = turnToward(n.yaw, Math.atan2(dx, dz), WALK_TURN * dt);
  n.anim = 'walk';
  n.speed = step < dd ? speed : 0;
  return step >= dd - 1e-9;
}

function calm(n) {
  n.speed = 0;
  n.talk = 0;
  n.wag = 0;
  n.pant = 0;
}

function hold(n) {
  calm(n);
  n.anim = n.id === CHAEWON.id ? 'sitType' : 'idle';
}

// ---- 사람마다 ----

// 승우와 정아: worker 는 스쿼트, 나머지는 숨 고르기. workSec 마다 줄을 따라 걸어 자리를 바꾼다.
function stepDuo(b, dt) {
  const D = b.duo;
  if (D.mode === 'work') {
    D.t += dt;
    for (let i = 0; i < DUO.ids.length; i += 1) {
      const n = b.byId[DUO.ids[i]];
      const st = DUO.stations[n.id];
      const working = n.id === D.worker;
      n.anim = working ? 'squat' : 'rest';
      n.u = working ? (D.t / DUO.repSec) % 1 : 0;
      calm(n);
      faceYaw(n, (working ? st.work : st.rest).yaw, dt);
    }
    if (D.t >= DUO.workSec) {
      D.mode = 'swap';
      D.t = 0;
    }
    return;
  }
  // 자리 바꾸기: 일하던 사람은 쉬는 구석으로, 쉬던 사람은 스쿼트 자리로
  let both = true;
  for (let i = 0; i < DUO.ids.length; i += 1) {
    const n = b.byId[DUO.ids[i]];
    const st = DUO.stations[n.id];
    const goal = n.id === D.worker ? st.rest : st.work;
    n.u = 0;
    n.talk = 0;
    n.wag = 0;
    n.pant = 0;
    if (walkTo(n, goal.x, goal.z, DUO.walkSpeed, dt)) {
      n.anim = 'idle';
      faceYaw(n, goal.yaw, dt);
    } else both = false;
  }
  if (both) {
    D.worker = D.worker === DUO.ids[0] ? DUO.ids[1] : DUO.ids[0];
    D.mode = 'work';
    D.t = 0;
  }
}

// 상현: 멈춰서 이야기하고 다음 자리로 천천히 걷는다. 가는 순서는 0 -> 1 -> 2 -> 1 -> 0 ...
function stepCoach(b, dt) {
  const C = b.coach;
  const n = b.byId[SANGHYUN.id];
  const stops = SANGHYUN.stops;
  if (C.mode === 'pause') {
    const s = stops[C.stop];
    C.t += dt;
    calm(n);
    n.anim = 'idle';
    n.talk = 0.75;
    faceTarget(n, s.look.x, s.look.z, dt);
    if (C.t >= s.pauseSec) {
      C.mode = 'walk';
      C.t = 0;
      if (C.stop + C.dir < 0 || C.stop + C.dir >= stops.length) C.dir = -C.dir;
      C.stop += C.dir;
    }
    return;
  }
  n.talk = 0;
  const s = stops[C.stop];
  if (walkTo(n, s.x, s.z, SANGHYUN.speed, dt)) {
    C.mode = 'pause';
    C.t = 0;
    calm(n);
    n.anim = 'idle';
  }
}

// 채원: 앉아서 노트북을 한다(자리가 곧 의자)
function stepOwner(b, dt, talking) {
  const n = b.byId[CHAEWON.id];
  n.x = CHAEWON.seat.x;
  n.z = CHAEWON.seat.z;
  n.anim = 'sitType';
  n.speed = 0;
  n.wag = 0;
  n.pant = 0;
  // 말할 때도 노트북을 본 채로 손짓만 작게 한다
  n.talk += ((talking ? 0.45 : 0) - n.talk) * Math.min(1, dt * 8);
  faceYaw(n, CHAEWON.seat.yaw, dt);
}

// 캐슈: 채원 곁 자리에 서서 몸과 고개를 늘 채원 쪽으로 둔다(앉지 않는다). 자리에서 leash 보다 멀어지면 걸어서 돌아온다.
// 고개는 매 프레임 채원 방향으로 돌린다: 몸 방향 기준 각을 lookMax 안으로 잘라 부드럽게 따라가고, 위로 lookPitch 만큼 든다.
function stepDog(b, dt, talking) {
  const G = b.dog;
  const n = b.byId[CASHEW.id];
  const o = b.byId[CASHEW.owner];
  const home = cashewSpot(o);
  n.pant = 0;
  n.talk = 0;
  n.wag = talking ? 1 : 0.5;
  if (talking) n.pant = 0.7;
  if (dist(n.x, n.z, home.x, home.z) > CASHEW.leash) G.mode = 'go';
  if (G.mode === 'go' && !talking) {
    n.wag = 0.6;
    if (walkTo(n, home.x, home.z, CASHEW.walkSpeed, dt)) G.mode = 'stand';
  } else {
    n.speed = 0;
    n.anim = 'idle';
    faceTarget(n, o.x, o.z, dt);
  }
  // 고개: 채원이 있는 방향 - 몸 방향
  const want = Math.atan2(o.x - n.x, o.z - n.z);
  const rel = Math.max(-CASHEW.lookMax, Math.min(CASHEW.lookMax, normalizeAngle(want - n.yaw)));
  const k = Math.min(1, dt * 10);
  n.lookYaw += (rel - n.lookYaw) * k;
  n.lookPitch += (CASHEW.lookPitch - n.lookPitch) * k;
}

// ---- 한 프레임 ----

const isDuo = (id) => id === DUO.ids[0] || id === DUO.ids[1];

export function stepBrains(b, dt, ctx = {}) {
  const { talkId = null, px = 0, pz = 0 } = ctx;
  b.time += dt;
  // 누구와 이야기 중이거나, 막 끝나서 멈춰 서 있는 사람
  if (talkId) {
    b.holdId = talkId;
    b.holdT = TALK.resumeSec;
  } else if (b.holdT > 0) {
    b.holdT -= dt;
    if (b.holdT <= 0) b.holdId = null;
  }
  const active = talkId ?? (b.holdT > 0 ? b.holdId : null);
  const talking = talkId !== null;

  // 승우와 정아는 둘 중 하나가 말을 걸어 오면 둘 다 멈춘다
  if (active && isDuo(active)) {
    for (const id of DUO.ids) {
      const n = b.byId[id];
      hold(n);
      n.u = 0;
      if (id === active) {
        n.talk = talking ? 1 : 0;
        faceTarget(n, px, pz, dt);
      }
    }
  } else {
    stepDuo(b, dt);
  }

  if (active === SANGHYUN.id) {
    const n = b.byId[SANGHYUN.id];
    hold(n);
    n.talk = talking ? 1 : 0;
    faceTarget(n, px, pz, dt);
  } else {
    stepCoach(b, dt);
  }

  stepOwner(b, dt, talkId === CHAEWON.id);
  stepDog(b, dt, talkId === CASHEW.id);
  for (const n of b.list) {
    n.moving = n.speed > 0.05;
    n.yaw = normalizeAngle(n.yaw);
    if (n.u > 1) n.u -= Math.floor(n.u);
  }
}

// 걷는 사람(px, pz, 반지름 pr)이 NPC 와 겹치면 걷는 사람만 밀어낸다. { x, z } 를 out 에 쓰고 out 을 돌려준다.
export function separateFromNpcs(b, px, pz, pr, out) {
  let x = px;
  let z = pz;
  for (let pass = 0; pass < 2; pass += 1) {
    for (const n of b.list) {
      if (n.id === CHAEWON.id) continue; // 접수대 뒤라 닿을 일이 없다
      const dx = x - n.x;
      const dz = z - n.z;
      const dd = Math.hypot(dx, dz);
      const need = pr + n.r;
      if (dd >= need) continue;
      if (dd < 1e-6) {
        x += need;
      } else {
        x = n.x + (dx / dd) * need;
        z = n.z + (dz / dd) * need;
      }
    }
  }
  out.x = x;
  out.z = z;
  return out;
}
