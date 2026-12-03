// 버피 상태 기계. DOM, 시계, Math.random 을 모른다.
// 입력: { press: boolean, fatigue?: 0..1, limits?: stamina.limits(st) 의 결과 }. 포즈는 phase 와 progress 만 읽는다.
//
// 조작은 세 번이다: (1) 누른 채 내려가기, (2) 가슴이 바닥에 닿으면 떼서 일어서기, (3) 발을 당긴 뒤 다시 눌러 점프.
//
// phase 순서: stand -> squat(손 짚기) -> plank(뒤로 뻗기) -> chest(가슴 낮추기)
//             -> push(밀어 올림) -> tuck(발 당김) -> jump(점프와 위로 박수) -> stand
// progress: 각 단계 안에서 0..1. 렌더는 phase 와 progress 로 포즈를 고른다.
//   chest: 0 은 플랭크 높이, 1 은 가슴이 바닥. 누르는 동안 내려가고 떼면 push 로 넘어간다.
//   jump: 오르는 동안 0..1(1 은 위로 박수). 착지(landing)는 1..0 으로 내려온다.
//   tuck 은 1 에서 다음 누름을 기다린다.
// 판정: 가슴이 바닥에 닿기 전에 떼면 noRep, 점프가 덜 오른 채 떼면 noRep.
// 안티 연타: 단계마다 최소 시간이 있다. 더 빨리 눌러도 progress 는 그만큼만 오른다.

import { limitsAt } from './stamina.js';

export const TUNE = {
  squatSec: 0.25, // TUNE: 손 짚기까지(가벼울 때, 이하 같다)
  plankSec: 0.25, // TUNE: 뒤로 뻗기
  chestSec: 0.3, // TUNE: 가슴이 바닥까지
  pushSec: 0.35, // TUNE: 밀어 올림
  tuckSec: 0.25, // TUNE: 발 당김
  jumpSec: 0.4, // TUNE: 점프로 위 박수까지
  landSec: 0.3, // TUNE: 착지
  chestSlack: 0.04, // TUNE: 가슴이 닿았다고 보는 여유. 판정 창 배율을 곱해서 쓴다(지치면 더 깊이 내려가야 한다)
  jumpSlack: 0.05, // TUNE: 점프가 됐다고 보는 여유(같은 방식)
  clapHoldSec: 0.08, // TUNE: 위 박수에서 버티는 시간. 지나면 스스로 착지한다
  // 단계마다 내는 출력(W). stamina.spend 에 넘긴다
  power: {
    stand: 80, // TUNE
    squat: 300, // TUNE
    plank: 300, // TUNE
    chest: 250, // TUNE
    push: 450, // TUNE
    tuck: 300, // TUNE
    tuckWait: 200, // TUNE: 발을 당기고 점프를 기다리는 동안
    rise: 150, // TUNE: noRep 뒤 점프 없이 일어서는 동안
    jump: 600, // TUNE
    land: 300, // TUNE
  },
};

export const PHASES = ['stand', 'squat', 'plank', 'chest', 'push', 'tuck', 'jump', 'rise'];

export function createBurpee() {
  return {
    phase: 'stand',
    progress: 0,
    reps: 0,
    noReps: 0,
    needRelease: false,
    prevPress: false,
    armed: false, // 일어서는 동안(push, tuck) 새로 누른 채 유지 중이면 true. 발을 당기면 바로 점프한다
    landing: false, // jump 단계에서 내려오는 중
    failed: false, // 이번 반복은 이미 noRep 으로 처리됨
    repped: false, // 이번 반복은 이미 rep 로 셈
    holdT: 0,
    chestDepth: 0, // 뗀 순간의 가슴 깊이(0..1). push 첫 포즈를 이어 붙일 때 렌더가 읽는다
    enteredPhase: null, // 이번 걸음에 들어간 단계(없으면 null). phaseEnter 사건과 함께 쓴다
    speed: 0, // 마지막 걸음의 progress 변화 속도(초당)
    power: TUNE.power.stand, // 이번 걸음에 내는 출력(W). 바깥 틀이 stamina.spend 에 넘긴다
  };
}

function limitsOf(input) {
  return input.limits ?? limitsAt(input.fatigue ?? 0, 0);
}

function enter(s, id, events) {
  s.phase = id;
  s.progress = 0;
  s.enteredPhase = id;
  events.push('phaseEnter');
  if (id === 'stand') {
    s.failed = false;
    s.repped = false;
    s.landing = false;
    s.holdT = 0;
  }
  if (id === 'squat') s.chestDepth = 0;
}

// 한 걸음. 돌려주는 값은 이번 걸음에 생긴 사건 목록: 'phaseEnter', 'rep', 'noRep'
export function stepBurpee(s, input, dt) {
  const events = [];
  s.enteredPhase = null;
  const press = !!input.press;
  const edge = press && !s.prevPress;
  s.prevPress = press;
  const lim = limitsOf(input);
  const mul = lim.minTimeMul;
  const before = s.progress;
  const phaseBefore = s.phase;

  if (!press) s.needRelease = false;
  if (!press) s.armed = false;
  else if (edge && (s.phase === 'push' || s.phase === 'tuck')) s.armed = true;

  const chestNeed = 1 - TUNE.chestSlack * lim.windowMul;
  const jumpNeed = 1 - TUNE.jumpSlack * lim.windowMul;

  // key 단계의 출력이 바닥난 W 의 상한보다 크면 그만큼 느려진다
  const rateOf = (key) => Math.min(1, lim.powerCap / TUNE.power[key]);
  const grow = (sec, key) => (dt / (sec * mul)) * rateOf(key);
  let powerKey = s.phase;

  if (s.phase === 'stand') {
    if (press && !s.needRelease) enter(s, 'squat', events);
  } else if (s.phase === 'squat') {
    s.progress = Math.min(1, s.progress + grow(TUNE.squatSec, 'squat'));
    if (s.progress >= 1) enter(s, 'plank', events);
  } else if (s.phase === 'plank') {
    s.progress = Math.min(1, s.progress + grow(TUNE.plankSec, 'plank'));
    if (s.progress >= 1) enter(s, 'chest', events);
  } else if (s.phase === 'chest') {
    if (press) {
      s.progress = Math.min(1, s.progress + grow(TUNE.chestSec, 'chest'));
    } else {
      // 뗐다: 닿았으면 일어서고, 못 닿았으면 noRep(몸은 그대로 일어선다)
      s.chestDepth = s.progress;
      if (s.progress < chestNeed) {
        s.failed = true;
        s.noReps += 1;
        events.push('noRep');
      }
      enter(s, 'push', events);
    }
  } else if (s.phase === 'push') {
    s.progress = Math.min(1, s.progress + grow(TUNE.pushSec, 'push'));
    if (s.progress >= 1) enter(s, 'tuck', events);
  } else if (s.phase === 'tuck') {
    if (s.progress < 1) {
      s.progress = Math.min(1, s.progress + grow(TUNE.tuckSec, 'tuck'));
    } else if (s.failed) {
      // noRep 이 난 반복은 점프 없이, 쪼그린 자세에서 천천히 일어선다
      enter(s, 'rise', events);
      s.progress = 1;
    } else {
      powerKey = 'tuckWait';
      if (press && (edge || s.armed)) {
        s.armed = false;
        enter(s, 'jump', events);
      }
    }
  } else if (s.phase === 'rise') {
    s.progress -= grow(TUNE.squatSec, 'rise');
    if (s.progress <= 0) enter(s, 'stand', events);
  } else if (s.phase === 'jump') {
    if (!s.landing) {
      if (press) {
        s.progress = Math.min(1, s.progress + grow(TUNE.jumpSec, 'jump'));
        if (!s.repped && s.progress >= jumpNeed) {
          s.repped = true;
          s.reps += 1;
          events.push('rep');
        }
        if (s.progress >= 1) {
          s.holdT += dt;
          if (s.holdT >= TUNE.clapHoldSec) {
            s.landing = true;
            s.needRelease = true;
          }
        }
      } else {
        // 다 오르기 전에 뗐다
        if (!s.repped) {
          s.failed = true;
          s.noReps += 1;
          events.push('noRep');
        }
        s.landing = true;
        s.needRelease = true;
      }
    } else {
      powerKey = 'land';
      s.progress -= grow(TUNE.landSec, 'land');
      if (s.progress <= 0) enter(s, 'stand', events);
    }
  }

  s.progress = Math.min(1, Math.max(0, s.progress));
  s.power = Math.min(TUNE.power[powerKey], lim.powerCap);
  s.speed = dt > 0 && s.phase === phaseBefore ? (s.progress - before) / dt : 0;
  return events;
}
