// 로잉 상태 기계. DOM, 시계, Math.random 을 모른다.
// 입력: { pull: boolean, fatigue?: 0..1, limits?: stamina.limits(st) 의 결과 }. 누르는 동안 drive, 떼면 recovery.
// noRep 은 없다. 대신 속도(spm 과 힘의 균형)가 기록이 되고, 목표 거리를 채우면 끝난다.
//
// phase: catch(몸을 앞으로 접은 준비) -> drive -> finish(당김 끝, 누르고 있으면 유지) -> recovery -> catch
// pos: 스트로크 위치 0..1. 0 은 캐치, 1 은 피니시. drive 에서 오르고 recovery 에서 내려온다.
//   모든 몸 위치는 pos 에서 나온다. 드라이브는 다리, 몸통, 팔 순서이고 recovery 는 그 반대로 되돌아간다.
// 렌더가 읽는 값: phase, stage(legs|body|arms|null), pos, legs, body, arms(각 0..1), seatM, handleM
//   seatM: 의자가 캐치 자리에서 레일을 따라 움직인 거리(m). 0 에서 seatTravel
//   handleM: 핸들이 캐치 자리에서 당겨 나온 거리(m). 0 에서 seatTravel + bodyReach + armReach
// 물리: 핸들에 한 일(힘 x 거리)이 플라이휠 에너지로 들어가고 항력(2.8 v^3, Concept2 식)으로 빠진다.
//   speed(v)는 배의 속도(m/s), distance 는 지나온 거리(m)이다.

import { limitsAt } from './stamina.js';

export const TUNE = {
  targetM: 200, // 목표 거리(m)
  seatTravel: 0.75, // TUNE: 의자가 레일을 움직이는 거리(m). 다리 구간
  bodyReach: 0.3, // TUNE: 몸통을 젖혀 핸들이 더 나오는 거리(m)
  armReach: 0.15, // TUNE: 팔을 당겨 핸들이 더 나오는 거리(m)
  driveSec: 0.9, // TUNE: 드라이브 최소 시간(가벼울 때)
  recoverSec: 1.1, // TUNE: 피니시에서 캐치까지 회복 최소 시간
  baseForce: 390, // TUNE: 드라이브 평균 힘(N). 온전할 때. 스트로크 일은 힘 x 1.2m 로 약 470J
  recoverPower: 60, // TUNE: 회복 중 내는 출력(W)
  flywheelKg: 80, // TUNE: 플라이휠과 배의 등가 질량. 클수록 속도가 덜 출렁인다
  dragC: 2.8, // 항력 상수. 출력 = dragC * v^3
  strokeMin: 0.9, // TUNE: 이 이상 당겨야 스트로크 1회로 센다
  // 몸 부분별 움직임 구간(pos). 겹치게 해서 핸들 속도가 끊기지 않게 한다
  legsRange: [0, 0.55],
  bodyRange: [0.4, 0.85],
  armsRange: [0.7, 1],
  // 부위별 힘 가중(합 1)
  weights: { lower: 0.5, back: 0.3, grip: 0.1, shoulder: 0.1 }, // TUNE
};

export const PHASES = ['catch', 'drive', 'finish', 'recovery'];

const smooth = (x) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};
const part = (pos, [a, b]) => smooth((pos - a) / (b - a));

// pos 에서 몸 부분별 진행(0..1)과 의자, 핸들 위치(m)를 구한다.
export function bodyAt(pos) {
  const legs = part(pos, TUNE.legsRange);
  const body = part(pos, TUNE.bodyRange);
  const arms = part(pos, TUNE.armsRange);
  const seatM = TUNE.seatTravel * legs;
  const handleM = seatM + TUNE.bodyReach * body + TUNE.armReach * arms;
  return { legs, body, arms, seatM, handleM };
}

function stageAt(pos) {
  if (pos <= 0) return null;
  if (pos < 0.45) return 'legs';
  if (pos < 0.8) return 'body';
  return 'arms';
}

export const HANDLE_TRAVEL = TUNE.seatTravel + TUNE.bodyReach + TUNE.armReach;
// 힘이 온전하고 바닥나지 않았을 때의 드라이브 평균 출력(W). 바닥난 W 의 상한과 견줄 때 쓴다
const NOMINAL_DRIVE_POWER = (TUNE.baseForce * HANDLE_TRAVEL) / TUNE.driveSec;

export function createRowing({ targetM = TUNE.targetM } = {}) {
  return {
    phase: 'catch',
    stage: null,
    pos: 0,
    legs: 0,
    body: 0,
    arms: 0,
    seatM: 0,
    handleM: 0,
    energy: 0, // 플라이휠 에너지(J)
    speed: 0, // 배 속도(m/s)
    distance: 0, // 지나온 거리(m)
    targetM,
    t: 0, // 시작 뒤 걸린 시간(초). 시계가 아니라 이 판이 받은 dt 의 합
    strokes: 0,
    spm: 0, // 분당 스트로크. 마지막 두 드라이브 시작 간격에서 나온다
    lastDriveT: null,
    power: TUNE.recoverPower, // 이번 걸음에 내는 출력(W). 바깥 틀이 stamina.spend 에 넘긴다
    done: false,
    enteredPhase: null,
  };
}

function limitsOf(input) {
  return input.limits ?? limitsAt(input.fatigue ?? 0, 0);
}

function forceMulOf(lim) {
  let sum = 0;
  for (const [p, w] of Object.entries(TUNE.weights)) sum += w * lim.force[p];
  return sum;
}

function enter(s, id, events) {
  s.phase = id;
  s.enteredPhase = id;
  events.push('phaseEnter');
}

// 한 걸음. 돌려주는 값은 이번 걸음에 생긴 사건 목록: 'phaseEnter', 'stroke', 'done'
export function stepRowing(s, input, dt) {
  const events = [];
  s.enteredPhase = null;
  if (s.done) return events;
  const pull = !!input.pull;
  const lim = limitsOf(input);
  const mul = lim.minTimeMul;
  s.t += dt;

  // 바닥난 W 의 출력 상한 때문에 힘과 속도가 같은 비율로 줄어든다(출력은 둘의 곱)
  const ratio = Math.min(1, lim.powerCap / NOMINAL_DRIVE_POWER);
  const damp = Math.sqrt(ratio);
  const force = TUNE.baseForce * forceMulOf(lim) * damp;
  let work = 0;
  let power = TUNE.recoverPower;

  if (s.phase === 'catch') {
    if (pull) {
      enter(s, 'drive', events);
      if (s.lastDriveT !== null && s.t > s.lastDriveT) s.spm = 60 / (s.t - s.lastDriveT);
      s.lastDriveT = s.t;
    }
  } else if (s.phase === 'drive') {
    if (pull) {
      const next = Math.min(1, s.pos + (dt / (TUNE.driveSec * mul)) * damp);
      work = force * (bodyAt(next).handleM - bodyAt(s.pos).handleM);
      power = dt > 0 ? work / dt : 0;
      s.pos = next;
      if (s.pos >= 1) {
        s.strokes += 1;
        events.push('stroke');
        enter(s, 'finish', events);
      }
    } else {
      if (s.pos >= TUNE.strokeMin) {
        s.strokes += 1;
        events.push('stroke');
      }
      enter(s, 'recovery', events);
    }
  } else if (s.phase === 'finish') {
    if (!pull) enter(s, 'recovery', events);
  } else if (s.phase === 'recovery') {
    s.pos = Math.max(0, s.pos - dt / (TUNE.recoverSec * mul));
    if (s.pos <= 0) enter(s, 'catch', events);
  }

  const b = bodyAt(s.pos);
  s.legs = b.legs;
  s.body = b.body;
  s.arms = b.arms;
  s.seatM = b.seatM;
  s.handleM = b.handleM;
  s.stage = stageAt(s.pos);
  s.power = power;

  // 플라이휠: 한 일이 에너지로 들어가고 항력으로 빠진다
  const drag = TUNE.dragC * s.speed ** 3 * dt;
  s.energy = Math.max(0, s.energy + work - drag);
  s.speed = Math.sqrt((2 * s.energy) / TUNE.flywheelKg);
  s.distance += s.speed * dt;

  // 마지막 드라이브 시작 뒤 한참 지났으면 spm 이 그 간격만큼 떨어진 것으로 본다
  if (s.lastDriveT !== null && s.t - s.lastDriveT > 0 && s.spm > 0) {
    s.spm = Math.min(s.spm, 60 / (s.t - s.lastDriveT));
  }

  if (s.distance >= s.targetM) {
    s.distance = s.targetM;
    s.done = true;
    events.push('done');
  }
  return events;
}
