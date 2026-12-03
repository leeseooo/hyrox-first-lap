// 월드 코어: 집 안과 동네를 방향키로 걸어 다닌다. 화면 그리기와 입력 연결은 이 파일 밖의 몫이다.
// DOM, 시계, Math.random 을 모른다. 바깥 틀이 dt 만 넣는다.
//
// 좌표 약속(map.js 머리말과 같다): 단위 m, 바닥은 xz 평면, 바닥 위가 +y.
//   카메라는 남쪽(+z)에서 북쪽(-z)을 내려다보는 고정 쿼터뷰라서
//   화면 위 = -z, 화면 아래 = +z, 화면 오른쪽 = +x, 화면 왼쪽 = -x.
//   yaw 는 three.js 약속: 앞 방향 = (sin yaw, cos yaw). 위(-z)를 보면 PI, 오른쪽(+x)이면 PI/2.
//
// 쓰는 순서: w = createWorld({ place, spawn }) -> 매 걸음 events = stepWorld(w, input, dt)
//   input = { up, down, left, right, run, interact } 전부 불리언.
//     up 은 -z, down 은 +z, left 는 -x, right 는 +x. 대각선은 속도를 정규화한다.
//     run(Shift)을 누르고 걸으면 뛴다(SPEED_RUN). 서 있으면 뛰지 않는다.
//     interact(E)는 이번 걸음에 새로 눌린 것만 true 로 준다(누르고 있는 동안 계속 true 로 주지 않는다).
//   dt 는 1/60 초 이하만 받는다고 가정한다. 큰 dt 는 호출 쪽이 clock.js 의 splitDt 로 나눠 여러 번 부른다.
//
// 상태 w: { place, x, z, yaw, moving, running, speed(m/s), walkPhase(0..1 반복, 걸음 주기 한 바퀴마다),
//           near(닿은 문 중 가장 가까운 문 객체 또는 null), station(닿은 스테이션, 문이 닿아 있으면 null),
//           steps(걸은 총 거리 m), guide }
//   near 는 화면이 문 안내(near.prompt)를 띄우는 데 쓴다.
//   running 은 뛰는 중(Shift 를 누르고 실제로 움직인다). 그리는 쪽은 speed 와 running 으로 자세를 고른다.
//   guide 는 실제 동네(PLACES.town.real)에 있을 때만 있는 이정표 값(guide.js 의 guideAt)이고, 아니면 null 이다.
//
// 사건 events[]:
//   { type:'travel', from, to, spawn }  다른 장소의 문을 열었다. w.place 와 위치는 이미 새 장소다.
//   { type:'enterGym' }                 박스 문을 열었다. 월드 위치는 문 앞 그대로다(박스 장면은 바깥에서 켠다).
//   박스에서 나올 때는 arriveFromGym(w) 를 부른다(town 의 'gym-door' 스폰으로 옮긴다).
//   같은 장소 안을 가리키는 문은 위치만 옮기고 사건을 내지 않는다(지금 데이터에는 없다).
//   { type:'station', id, kind }        문이 아닌 상호작용 자리(옷장)에서 E 를 눌렀다. 화면 쪽이 그 화면을 연다. 위치는 그대로다.
// 문이 먼저다: 문과 스테이션이 함께 닿으면 near(문)가 우선이고 E 는 문으로 간다. station 은 문이 없을 때만 채운다.
// 문을 열자마자 다른 문에 또 걸리지 않도록 모든 스폰은 문 반경 밖에 있다(시험이 지킨다).

import { collidersOf, getPlace } from './map.js';
import { WALKER_R, resolveCircle, stepWalker } from './movement.js';
import { guideAt } from './real/guide.js';

// 이정표 값: 실제 동네에 있을 때만(안내 색인이 있는 장소)
export function guideOf(w) {
  const idx = getPlace(w.place).guideIndex;
  return idx ? guideAt(idx, w.x, w.z) : null;
}

export function placeAt(w, placeId, spawnName) {
  const p = getPlace(placeId);
  const s = p.spawns[spawnName ?? p.defaultSpawn];
  if (!s) throw new Error(`알 수 없는 스폰: ${placeId}/${spawnName}`);
  w.place = placeId;
  w.x = s.x;
  w.z = s.z;
  w.yaw = s.yaw;
  w.moving = false;
  w.running = false;
  w.speed = 0;
  w.near = nearestDoor(placeId, s.x, s.z);
  w.station = nearestStation(placeId, s.x, s.z);
  w.guide = guideOf(w);
  return w;
}

// 중심이 문 반경 안에 든 문 중 가장 가까운 문
export function nearestDoor(placeId, x, z) {
  let best = null;
  let bestD = Infinity;
  for (const door of getPlace(placeId).doors) {
    const d = Math.hypot(x - door.x, z - door.z);
    if (d <= door.r && d < bestD) {
      best = door;
      bestD = d;
    }
  }
  return best;
}

// 중심이 스테이션 반경 안에 든 것 중 가장 가까운 것. 문이 닿아 있으면 null(문이 먼저다).
export function nearestStation(placeId, x, z) {
  if (nearestDoor(placeId, x, z)) return null;
  let best = null;
  let bestD = Infinity;
  for (const st of getPlace(placeId).stations ?? []) {
    const d = Math.hypot(x - st.x, z - st.z);
    if (d <= st.r && d < bestD) {
      best = st;
      bestD = d;
    }
  }
  return best;
}

export function createWorld({ place = 'home', spawn } = {}) {
  const w = { walkPhase: 0, steps: 0, running: false, guide: null, station: null };
  placeAt(w, place, spawn);
  return w;
}

// 박스 장면에서 나왔을 때: 동네 박스 문 앞으로 옮긴다
export function arriveFromGym(w) {
  return placeAt(w, 'town', 'gym-door');
}

// 이 장소의 (x, z) 로 옮긴다(개발 훅과 시험이 쓴다). 건물이나 범위 밖이면 가장 가까운 걸을 수 있는 곳으로 밀어낸다.
export function teleportWorld(w, x, z) {
  const place = getPlace(w.place);
  const p = resolveCircle(x, z, WALKER_R, collidersOf(w.place), place.bounds);
  w.x = p.x;
  w.z = p.z;
  w.moving = false;
  w.running = false;
  w.speed = 0;
  w.near = nearestDoor(w.place, w.x, w.z);
  w.station = nearestStation(w.place, w.x, w.z);
  w.guide = guideOf(w);
  return w;
}

export function stepWorld(w, input, dt) {
  const events = [];
  const inp = input ?? {};
  const place = getPlace(w.place);
  const dir = {
    x: (inp.right ? 1 : 0) - (inp.left ? 1 : 0),
    z: (inp.down ? 1 : 0) - (inp.up ? 1 : 0),
  };
  stepWalker(w, dir, collidersOf(w.place), place.bounds, dt, !!inp.run);
  w.near = nearestDoor(w.place, w.x, w.z);
  w.station = nearestStation(w.place, w.x, w.z);
  w.guide = guideOf(w);

  if (inp.interact && !w.near && w.station) {
    events.push({ type: 'station', id: w.station.id, kind: w.station.kind });
  } else if (inp.interact && w.near) {
    const door = w.near;
    if (door.to.gym) {
      events.push({ type: 'enterGym' });
    } else {
      const from = w.place;
      const { place: to, spawn } = door.to;
      placeAt(w, to, spawn);
      if (to !== from) events.push({ type: 'travel', from, to, spawn });
    }
  }
  return events;
}
