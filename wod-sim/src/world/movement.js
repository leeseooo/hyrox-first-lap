// 걷기 이동: 원(반지름 0.3 m) 대 축정렬 박스(AABB) 충돌, 벽 따라 미끄러지기, 대각선 속도 정규화, 방향 전환 보간.
// DOM, 시계, Math.random 을 모른다. dt 로만 움직인다.
//
// 좌표 약속(map.js 와 같다): 단위 m, 바닥은 xz 평면, 화면 위 = -z, 화면 오른쪽 = +x.
//   yaw 는 three.js 약속: 앞 방향 = (sin yaw, cos yaw). 위(-z)를 보면 PI, 오른쪽(+x)이면 PI/2.
//
// stepWalker(w, dir, colliders, bounds, dt, run) -> moved(m)
//   w        걷는 사람. 읽고 쓰는 칸: x, z, yaw, speed, moving, running, walkPhase, steps.
//            (없는 칸은 0 으로 본다. 제자리에서 바꾸고 이번에 실제로 간 거리를 돌려준다.)
//   dir      { x, z } 원하는 방향. 길이는 아무래도 된다(0 이면 멈춤, 아니면 길이 1 로 맞춘다).
//   colliders [{ x, z, w, d }] 중심과 크기. 통과 못 한다. bounds 밖으로도 못 나간다.
//            사각형 말고 다각형({ pts:[[x,z],...], x, z, w, d })도 받는다(실제 동네의 건물). 배열 대신
//            격자(createColliderGrid, near(x, z, r) 를 가진 것)도 받아 가까운 것만 검사한다.
//   run      true 면 뛴다(SPEED_RUN). 멈춰 있으면 running 은 false.
//   dt       초. 아무리 커도 안전하다(이동을 SUB_DIST 보다 짧은 조각으로 나눠 처리해 벽을 못 뚫는다).
//            그래도 코어 전체 규칙에 맞춰 호출 쪽은 splitDt 로 1/60 이하로 나눠 부르는 것이 기본이다.
// 결과: x, z 는 충돌 밖. yaw 는 입력 방향으로 TURN_RATE 이내로 최단 각도 회전.
//   speed = 이번에 실제로 간 거리 / dt (벽에 비비면 줄어든다), moving = speed 가 MOVING_MIN 넘음,
//   walkPhase 는 0..1 반복으로 STRIDE_M(m) 마다 한 바퀴, steps 는 걸은 총 거리.

import { candidates, circleHitsPolygon, isExempt, pushOutOfPolygon } from './real/grid.js';

export const SPEED_WALK = 2.8; // m/s
export const SPEED_RUN = 5.5; // m/s, Shift 를 누르고 있을 때
export const WALKER_R = 0.3; // m
export const STRIDE_M = 1.4; // 걸음 주기 한 바퀴당 이동 거리(m)
export const STRIDE_RUN_M = 2.4; // 뛸 때 걸음 주기 한 바퀴당 이동 거리(m). 보폭이 더 길다
export const TURN_RATE = 14; // rad/s, 180도 도는 데 약 0.22초
export const MOVING_MIN = 0.3; // m/s, 이보다 느리면 서 있는 것으로 본다
export const SUB_DIST = 0.05; // m, 한 조각 이동 상한(반지름 0.3 보다 훨씬 작아야 벽을 못 뚫는다)

// 밀려난 뒤의 자리까지 한 번에 보려고 후보를 조금 넉넉히 꺼낸다(m)
const PUSH_MARGIN = 1;
const TWO_PI = Math.PI * 2;
const EPS = 1e-9;

// 각도를 (-PI, PI] 로 맞춘다
export function normalizeAngle(a) {
  let x = a % TWO_PI;
  if (x > Math.PI) x -= TWO_PI;
  else if (x <= -Math.PI) x += TWO_PI;
  return x;
}

// 현재 각도에서 목표 각도로 최단 방향으로 최대 maxDelta 만큼 돈다
export function turnToward(yaw, target, maxDelta) {
  const diff = normalizeAngle(target - yaw);
  if (Math.abs(diff) <= maxDelta) return normalizeAngle(target);
  return normalizeAngle(yaw + Math.sign(diff) * maxDelta);
}

// 원(x, z, r)을 박스와 경계에서 밀어낸 위치. 모서리끼리 겹칠 때를 위해 몇 번 되풀이한다.
export function resolveCircle(x, z, r, colliders, bounds) {
  let px = x;
  let pz = z;
  for (let pass = 0; pass < 4; pass += 1) {
    let changed = false;
    for (const c of candidates(colliders, px, pz, r + PUSH_MARGIN)) {
      if (c.exempt && isExempt(c, px, pz)) continue;
      if (c.pts) {
        const q = pushOutOfPolygon(px, pz, r, c);
        if (q) {
          px = q.x;
          pz = q.z;
          changed = true;
        }
        continue;
      }
      const hw = c.w / 2;
      const hd = c.d / 2;
      const nx = Math.min(Math.max(px, c.x - hw), c.x + hw);
      const nz = Math.min(Math.max(pz, c.z - hd), c.z + hd);
      const dx = px - nx;
      const dz = pz - nz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r - EPS) continue;
      changed = true;
      if (d2 > EPS) {
        const k = r / Math.sqrt(d2);
        px = nx + dx * k;
        pz = nz + dz * k;
      } else {
        // 중심이 박스 안: 가장 얕게 들어간 면으로 뺀다
        const left = px - (c.x - hw);
        const right = c.x + hw - px;
        const top = pz - (c.z - hd);
        const bottom = c.z + hd - pz;
        const m = Math.min(left, right, top, bottom);
        if (m === left) px = c.x - hw - r;
        else if (m === right) px = c.x + hw + r;
        else if (m === top) pz = c.z - hd - r;
        else pz = c.z + hd + r;
      }
    }
    px = Math.min(Math.max(px, bounds.minX + r), bounds.maxX - r);
    pz = Math.min(Math.max(pz, bounds.minZ + r), bounds.maxZ - r);
    if (!changed) break;
  }
  return { x: px, z: pz };
}

// 이 자리에 원을 놓으면 박스나 경계에 걸리는가
export function collidesAt(x, z, r, colliders, bounds) {
  if (x < bounds.minX + r - 1e-6 || x > bounds.maxX - r + 1e-6) return true;
  if (z < bounds.minZ + r - 1e-6 || z > bounds.maxZ - r + 1e-6) return true;
  for (const c of candidates(colliders, x, z, r)) {
    if (c.exempt && isExempt(c, x, z)) continue;
    if (c.pts) {
      if (circleHitsPolygon(x, z, r - 1e-6, c)) return true;
      continue;
    }
    const hw = c.w / 2;
    const hd = c.d / 2;
    const dx = x - Math.min(Math.max(x, c.x - hw), c.x + hw);
    const dz = z - Math.min(Math.max(z, c.z - hd), c.z + hd);
    if (dx * dx + dz * dz < (r - 1e-6) * (r - 1e-6)) return true;
  }
  return false;
}

export function stepWalker(w, dir, colliders, bounds, dt, run = false) {
  if (w.walkPhase === undefined) w.walkPhase = 0;
  if (w.steps === undefined) w.steps = 0;
  if (!(dt > 0)) return 0;

  const len = Math.hypot(dir.x, dir.z);
  let moved = 0;
  if (len > EPS) {
    const ux = dir.x / len;
    const uz = dir.z / len;
    w.yaw = turnToward(w.yaw ?? 0, Math.atan2(ux, uz), TURN_RATE * dt);

    const dist = (run ? SPEED_RUN : SPEED_WALK) * dt;
    const n = Math.max(1, Math.ceil(dist / SUB_DIST));
    const sx = w.x;
    const sz = w.z;
    let x = sx;
    let z = sz;
    for (let i = 0; i < n; i += 1) {
      const p = resolveCircle(
        x + (ux * dist) / n,
        z + (uz * dist) / n,
        WALKER_R,
        colliders,
        bounds,
      );
      x = p.x;
      z = p.z;
    }
    w.x = x;
    w.z = z;
    moved = Math.hypot(x - sx, z - sz);
  }

  w.speed = moved / dt;
  w.moving = w.speed > MOVING_MIN;
  w.running = !!run && w.moving;
  w.walkPhase = (w.walkPhase + moved / (w.running ? STRIDE_RUN_M : STRIDE_M)) % 1;
  w.steps += moved;
  return moved;
}
