// 조작 후보 B: 리듬 막대. DOM, 시계, Math.random 을 모른다.
//
// 운동마다 "한 동작" 단위(unit)가 있고, 그 동작을 시작할 수 있는 상태가 되면 막대가 왼쪽에서 오른쪽으로 찬다.
// 막대 위에 "좋은 구간(window)"이 있다. 스페이스를 한 번 눌러 그 구간에 맞추면 동작이 가장 좋게 나가고,
// 일찍/늦게 누르면 느리거나 약한 동작이 된다. 막대 앞쪽(earlyLock 앞)에서 누르면 막대가 잠긴다(연타 불이익).
// 코어에는 기존 입력(press/pull)을 대신 만들어 준다. 코어는 이 모듈을 모른다.
//
// 단위:
//   deadlift: lift(한 번 들기). 누른 순간부터 락아웃에서 rep 가 나올 때까지 pull 을 대신 눌러 준다.
//   burpee: down(손 짚고 가슴 내리기), jump(발을 당긴 뒤 점프). 두 박이 한 번의 버피다.
//   rowing: stroke(한 번 당기기). 피니시까지 pull 을 대신 눌러 주고 떼면 회복이 이어진다.
// 약한 동작(weak)은 끝까지 가지 않고 일찍 놓아서 noRep 이 나게 한다(로잉은 스트로크로 세지 않는다).
// 코어를 새로 짜지 않고, 빠르기와 힘은 limits(speedMul, minTimeMul, force)를 바꿔 넘기는 것으로 정한다.

import { PARTS } from './stamina.js';

export const TUNE = {
  beatSec: { lift: 0.7, down: 0.55, jump: 0.5, stroke: 0.6 }, // TUNE: 막대가 가득 차는 시간(힘이 온전할 때). 지칠수록 speedMul 로 길어진다
  windowCenter: 0.74, // TUNE: 좋은 구간의 가운데(막대 길이 대비 0..1)
  windowHalf: 0.11, // TUNE: 좋은 구간 반폭(온전할 때). 지치면 windowMul 만큼 좁아진다
  earlyLock: 0.3, // TUNE: 막대가 이만큼 차기 전에 누르면 연타로 보고 잠근다
  lockSec: 0.8, // TUNE: 잠기는 시간
  lockAddSec: 0.3, // TUNE: 잠긴 동안 또 누를 때마다 더해지는 시간
  lockMaxSec: 2, // TUNE: 잠김 시간의 상한
  perfectMul: 1.15, // TUNE: 좋은 구간에 맞췄을 때의 속도와 힘 배율
  qMin: 0.55, // TUNE: 막대 앞 끝(earlyLock)이나 뒤 끝(가득 참)에서 누를 때의 배율
  weakBelow: 0.6, // TUNE: 배율이 이 아래면 약한 동작(일찍 놓아 noRep)
  weakAt: 0.6, // TUNE: 약한 동작이 이 진행률에서 놓는다(버피, 로잉)
  readyPos: 0.35, // TUNE: 로잉에서 회복이 이만큼 남았으면 다음 스트로크 막대를 켠다
  actionTimeoutSec: 8, // 동작이 이 시간을 넘으면 놓는다(어긋남 방지)
};

export const UNITS = ['lift', 'down', 'jump', 'stroke'];

export function createRhythm() {
  return {
    state: 'idle', // idle(시작할 수 없음) | bar(막대가 찬다) | locked(잠김) | act(동작 중)
    unit: null,
    fill: 0, // 막대가 찬 정도 0..1
    rate: 0, // 막대가 차는 속도(초당 fill). 봇이 앞서 누를 때 읽는다
    winStart: 0,
    winEnd: 0,
    lock: 0, // 잠김 남은 시간(초)
    lockTotal: 0,
    q: 1, // 지금 동작의 배율
    weak: false,
    actT: 0,
    seen: false,
    prevRaw: false,
    last: null, // { kind: 'perfect'|'early'|'late'|'locked'|'miss', q } 마지막 판정(HUD 가 읽는다)
    streak: 0, // 연속 perfect
  };
}

// 이 운동의 코어가 새 동작을 받을 수 있는 상태면 단위 이름을 돌려준다.
export function readyUnit(ex, c) {
  if (ex === 'deadlift') return c.phase === 'ready' && !c.needRelease ? 'lift' : null;
  if (ex === 'burpee') {
    if (c.phase === 'stand' && !c.needRelease) return 'down';
    if (c.phase === 'tuck' && c.progress >= 1 && !c.failed) return 'jump';
    return null;
  }
  if (ex === 'rowing') {
    if (c.done) return null;
    if (c.phase === 'catch') return 'stroke';
    if (c.phase === 'recovery' && c.pos <= TUNE.readyPos) return 'stroke';
    return null;
  }
  return null;
}

// 누른 순간 막대 위치 p(0..1)와 구간으로 배율 q 와 종류를 낸다. p < earlyLock 은 호출하는 쪽이 먼저 걸러낸다.
export function judgePress(p, winStart, winEnd) {
  if (p >= winStart && p <= winEnd) return { kind: 'perfect', q: TUNE.perfectMul };
  if (p < winStart) {
    const span = Math.max(1e-6, winStart - TUNE.earlyLock);
    const x = Math.min(1, Math.max(0, (p - TUNE.earlyLock) / span));
    return { kind: 'early', q: TUNE.qMin + (1 - TUNE.qMin) * x };
  }
  const span = Math.max(1e-6, 1 - winEnd);
  const x = Math.min(1, Math.max(0, (p - winEnd) / span));
  return { kind: 'late', q: 1 - (1 - TUNE.qMin) * x };
}

// q 에 맞춰 코어에 줄 limits 를 만든다(속도와 힘이 q 배).
export function shapeLimits(lim, unit, q) {
  const out = { ...lim, speedMul: lim.speedMul * q, minTimeMul: lim.minTimeMul / q };
  if (unit === 'stroke') {
    out.force = {};
    for (const p of PARTS) out.force[p] = lim.force[p] * q;
  }
  return out;
}

// 동작을 끝낼(코어 입력을 놓을) 때인가
function actionOver(r, ex, c) {
  const weak = r.weak;
  if (r.unit === 'lift') {
    if (c.phase === 'lift' || c.phase === 'lockout') r.seen = true;
    if (c.phase === 'lower') return true;
    if (c.phase === 'lockout' && weak) return true; // 락아웃에서 바로 놓아 noRep
    return r.seen && c.phase === 'ready';
  }
  if (r.unit === 'down') {
    if (c.phase === 'chest') {
      r.seen = true;
      return c.progress >= (weak ? TUNE.weakAt : 1 - 1e-9);
    }
    return r.seen || c.phase === 'push' || c.phase === 'tuck';
  }
  if (r.unit === 'jump') {
    if (c.phase !== 'jump') return r.seen;
    r.seen = true;
    if (c.landing) return true;
    return weak && c.progress >= TUNE.weakAt;
  }
  if (r.unit === 'stroke') {
    if (c.phase === 'drive') {
      r.seen = true;
      return weak && c.pos >= TUNE.weakAt;
    }
    return r.seen && c.phase !== 'drive';
  }
  return true;
}

// 한 걸음. raw 는 스페이스를 누르고 있는지, c 는 지금 운동의 코어 상태, lim 은 stamina.limits(st).
// 돌려주는 값: { signal, limits, events }. signal 이 코어에 줄 press/pull 이다.
// events: 'beat'(동작 시작, r.last 에 판정), 'locked', 'miss'(막대가 가득 찰 때까지 안 누름)
export function stepRhythm(r, ex, c, raw, lim, dt) {
  const events = [];
  const edge = !!raw && !r.prevRaw;
  r.prevRaw = !!raw;

  if (r.state === 'act') {
    r.actT += dt;
    if (r.actT > TUNE.actionTimeoutSec || actionOver(r, ex, c)) {
      r.state = 'idle';
      r.unit = null;
      r.fill = 0;
    } else {
      return { signal: true, limits: shapeLimits(lim, r.unit, r.q), events };
    }
  }

  const unit = readyUnit(ex, c);
  if (r.state === 'locked') {
    if (edge) {
      r.lock = Math.min(TUNE.lockMaxSec, r.lock + TUNE.lockAddSec);
      r.lockTotal = Math.max(r.lockTotal, r.lock);
      r.streak = 0;
      events.push('locked');
    }
    r.lock -= dt;
    if (r.lock <= 0) {
      r.lock = 0;
      r.state = 'idle';
      r.fill = 0;
    }
    return { signal: false, limits: lim, events };
  }

  if (!unit) {
    r.state = 'idle';
    r.unit = null;
    r.fill = 0;
    r.rate = 0;
    return { signal: false, limits: lim, events };
  }

  if (r.state === 'idle' || r.unit !== unit) {
    r.state = 'bar';
    r.unit = unit;
    r.fill = 0;
  }

  const half = TUNE.windowHalf * lim.windowMul;
  r.winStart = TUNE.windowCenter - half;
  r.winEnd = TUNE.windowCenter + half;
  const period = TUNE.beatSec[unit] / Math.max(0.3, lim.speedMul);
  r.rate = 1 / period;

  if (edge) {
    if (r.fill < TUNE.earlyLock) {
      r.state = 'locked';
      r.lock = TUNE.lockSec;
      r.lockTotal = TUNE.lockSec;
      r.streak = 0;
      r.last = { kind: 'locked', q: 0 };
      events.push('locked');
      return { signal: false, limits: lim, events };
    }
    const j = judgePress(r.fill, r.winStart, r.winEnd);
    r.q = j.q;
    r.weak = j.q < TUNE.weakBelow;
    r.state = 'act';
    r.actT = 0;
    r.seen = false;
    r.streak = j.kind === 'perfect' ? r.streak + 1 : 0;
    r.last = { kind: j.kind, q: j.q, weak: r.weak };
    events.push('beat');
    return { signal: true, limits: shapeLimits(lim, unit, r.q), events };
  }

  r.fill += dt * r.rate;
  if (r.fill >= 1) {
    // 안 눌러서 막대가 다 찼다. 다시 처음부터(쉬는 것과 같다)
    r.fill = 0;
    r.streak = 0;
    r.last = { kind: 'miss', q: 0 };
    events.push('miss');
  }
  return { signal: false, limits: lim, events };
}
