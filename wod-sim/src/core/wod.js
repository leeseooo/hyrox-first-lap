// WOD 엔진: 12분 AMRAP(데드리프트 10, 버피 10, 로잉 200m)을 한 라운드로 반복한다.
// DOM, 시계, Math.random 을 모른다. 바깥 틀이 dt 만 넣는다.
//
// 쓰는 순서: w = createWod({ mode }) -> startWod(w) -> 매 걸음 stepWod(w, raw, dt)
//   raw 는 스페이스를 누르고 있는지(boolean). 조작 후보 A 는 그대로 코어에 주고,
//   후보 B 는 rhythm.js 가 코어 입력(press/pull)으로 바꿔 준다.
// 체력(stamina.js)은 이 엔진이 소유한다. 매 걸음 limits() 를 코어에 넘기고, 코어가 내는 power 를 spend 에 넘긴다.
//
// 점수: 완료한 횟수의 합. 데드리프트 1회 1점, 버피 1회 1점, 로잉은 rowMetersPerPoint(m)마다 1점. noRep 은 점수에 안 든다.
// 기록 표기는 "라운드 + 그 라운드에서 모은 점수"(예: "3 + 14").

import { createClock, tickClock } from './clock.js';
import { createDeadlift, stepDeadlift } from './deadlift.js';
import { createBurpee, stepBurpee } from './burpee.js';
import { createRowing, stepRowing } from './rowing.js';
import {
  addFatigue,
  createStamina,
  limits as staminaLimits,
  restStep,
  spend,
  TUNE as STAMINA_TUNE,
} from './stamina.js';
import { createRhythm, stepRhythm } from './rhythm.js';
import { COMMAND_EXERCISES, createCommand, stepCommand } from './command.js';

export const TUNE = {
  timeCapSec: 720, // 12분
  order: ['deadlift', 'burpee', 'rowing'],
  target: { deadlift: 10, burpee: 10, rowing: 200 }, // 회, 회, m
  transitionSec: 0.8, // TUNE: 운동 사이 이동 시간(시계는 간다)
  walkPower: 140, // TUNE: 이동 중 내는 출력(W). CP 보다 약하면 W 가 조금 찬다
  powerMul: 1, // TUNE: 코어가 내는 출력에 곱해 W 에서 빼는 배율(크면 더 빨리 지친다)
  restPower: 100, // TUNE: 코어가 내는 출력이 이 이하면 쉬는 걸음으로 본다(부위 피로도 풀린다)
  loadRel: 0.5, // TUNE: 데드리프트 상대 중량(코어 loadRel)
  rowMetersPerPoint: 10, // TUNE: 로잉 몇 m 에 1점인가
  // 반복(스트로크) 한 번의 피로에 쓰는 rel(선택 중량 대 능력). stamina.addFatigue 로 넘긴다
  rel: { deadlift: 0.6, burpee: 0.35, rowing: 0.35 }, // TUNE
};

// 한 라운드의 점수(데드리프트 + 버피 + 로잉)
export const ROUND_POINTS =
  TUNE.target.deadlift + TUNE.target.burpee + TUNE.target.rowing / TUNE.rowMetersPerPoint;

const LOG_CAP = 20000;
const STAMINA_KEY = { deadlift: 'deadlift', burpee: 'burpee', rowing: 'row' };

export function createWod({ mode = 'A', loadRel = TUNE.loadRel } = {}) {
  const w = {
    mode, // 'A' 누르고 있기 | 'B' 리듬 막대 | 'C' 단계별 방향키 커맨드(데드리프트만, 나머지 운동은 B 로 돈다)
    phase: 'ready', // ready(시작 대기) | run | done
    free: false, // 개발용: ready 에서도 운동만 자유롭게 돈다(시계만 간다, 체력과 점수 없음)
    practice: false, // 연습: 옆 패널에서 운동 하나를 골라 점수 없이 해 본다(조작 A, B 모두 쓴다)
    loadRel,
    clock: createClock(TUNE.timeCapSec),
    st: createStamina(),
    lim: null,
    rhythm: createRhythm(),
    cmd: createCommand(),
    cmdBank: { perfect: 0, good: 0, bad: 0, miss: 0, wrong: 0, early: 0, idle: 0 }, // 이미 끝난 구간의 C 판정 합(운동이 바뀔 때 쌓는다)
    ex: 'deadlift',
    dl: null,
    burpee: null,
    row: null,
    trans: null, // { left, next } 운동 사이 이동 중
    rowPts: 0, // 지금 로잉에서 이미 센 점수
    round: 0, // 끝낸 라운드 수
    roundPoints: 0, // 지금 라운드에서 모은 점수
    points: 0, // 전체 점수
    reps: { deadlift: 0, burpee: 0 },
    rowMeters: 0, // 로잉으로 간 거리(m)
    noReps: { deadlift: 0, burpee: 0 },
    noRepCount: 0,
    call: null, // 옆 사람이 외치는 소리: { id, kind: 'rep'|'last'|'noRep'|'meter', ex, n, target }(HUD 와 소리가 읽는다)
    callSeq: 0,
    strokes: 0,
    modeSwitches: 0,
    minW: 1, // 지나온 W 비율의 최소(밸런스 확인용)
    depletedSec: 0, // W 가 바닥나 있던 시간
    log: [],
    started: false,
  };
  // 개발 훅(setExercise, patchState)이 어느 운동이든 바로 만지도록 코어를 셋 다 만들어 둔다
  for (const ex of TUNE.order) freshCore(w, ex);
  enterExercise(w, 'deadlift');
  return w;
}

function logEvent(w, type, extra = {}) {
  if (w.log.length < LOG_CAP) w.log.push({ t: w.clock.t, type, ...extra });
}

function freshCore(w, ex) {
  if (ex === 'deadlift') w.dl = createDeadlift({ loadRel: w.loadRel });
  else if (ex === 'burpee') w.burpee = createBurpee();
  else {
    w.row = createRowing({ targetM: TUNE.target.rowing });
    w.rowPts = 0;
  }
}

function enterExercise(w, ex) {
  w.ex = ex;
  freshCore(w, ex);
  w.rhythm = createRhythm();
  w.rhythm.prevRaw = true; // 누르고 있던 키는 새 박이 아니다
  renewCommand(w);
}

// 개발용: 규칙(이동, 점수)을 거치지 않고 지금 운동을 바꾼다(포즈 확인용)
// C 의 커맨드 상태를 새로 만든다. 지금까지의 판정은 cmdBank 에 쌓아 두어 판 전체 기술 점수에 반영한다.
function renewCommand(w) {
  for (const k of Object.keys(w.cmdBank)) w.cmdBank[k] += w.cmd.stats[k];
  w.cmd = createCommand();
}

// 이 판에서 C 로 받은 판정 합(끝난 구간 + 지금 구간)
export function cmdTotals(w) {
  const t = {};
  for (const k of Object.keys(w.cmdBank)) t[k] = w.cmdBank[k] + w.cmd.stats[k];
  return t;
}

export function selectExercise(w, ex) {
  if (!TUNE.order.includes(ex)) throw new Error(`알 수 없는 운동: ${ex}`);
  w.ex = ex;
  w.rhythm = createRhythm();
  w.rhythm.prevRaw = true;
  renewCommand(w);
}

// 연습: 운동 하나를 점수와 체력 없이 해 본다. WOD 도중에는 못 바꾼다(false 를 돌려준다).
// 끝난 판(done)에서는 처음 상태로 돌린 뒤 시작한다.
export function startPractice(w, ex) {
  if (!TUNE.order.includes(ex)) throw new Error(`알 수 없는 운동: ${ex}`);
  if (w.phase === 'run') return false;
  if (w.phase === 'done') resetWod(w);
  w.practice = true;
  w.clock = createClock(TUNE.timeCapSec);
  enterExercise(w, ex);
  return true;
}

export function currentCore(w) {
  return w.ex === 'burpee' ? w.burpee : w.ex === 'rowing' ? w.row : w.dl;
}

export function startWod(w) {
  w.phase = 'run';
  w.started = true;
  logEvent(w, 'start', { mode: w.mode });
}

// 처음 상태로(R 키). 조작 후보는 그대로 둔다.
export function resetWod(w) {
  const fresh = createWod({ mode: w.mode, loadRel: w.loadRel });
  fresh.free = w.free;
  Object.assign(w, fresh);
}

export function setWodMode(w, mode) {
  if (mode !== 'A' && mode !== 'B' && mode !== 'C') throw new Error(`알 수 없는 조작: ${mode}`);
  if (w.mode === mode) return;
  w.mode = mode;
  w.rhythm = createRhythm();
  w.rhythm.prevRaw = true;
  renewCommand(w);
  if (w.phase === 'run') w.modeSwitches += 1;
  logEvent(w, 'mode', { mode });
}

// 이 운동을 지금 조작이 C 커맨드로 도는가, B 리듬 막대로 도는가(C 는 아직 데드리프트만이라 나머지는 B 로 돈다)
function usesCommand(w) {
  return w.mode === 'C' && COMMAND_EXERCISES.includes(w.ex);
}
function usesRhythm(w) {
  return w.mode === 'B' || (w.mode === 'C' && !usesCommand(w));
}

function stepCore(w, signal, lim, dt, cap = 1) {
  if (w.ex === 'deadlift')
    return stepDeadlift(w.dl, { pull: signal, cap, fatigue: lim.level, limits: lim }, dt);
  if (w.ex === 'burpee') return stepBurpee(w.burpee, { press: signal, limits: lim }, dt);
  return stepRowing(w.row, { pull: signal, limits: lim }, dt);
}

function spendStamina(w, power, dt) {
  if (power <= TUNE.restPower) restStep(w.st, dt);
  else spend(w.st, power * TUNE.powerMul, dt);
}

function addScore(w, n) {
  w.points += n;
  w.roundPoints += n;
}

const ROW_CALL_M = 50; // 로잉은 이 거리마다 외쳐 준다

function callOut(w, kind, ex, n, target) {
  w.callSeq += 1;
  w.call = { id: w.callSeq, kind, ex, n, target };
}

// 코어가 낸 사건을 점수, 피로, 로그에 옮긴다. 이 운동이 끝났으면 true.
function handleEvents(w, events) {
  let finished = false;
  const ex = w.ex;
  const key = STAMINA_KEY[ex];
  const rel = TUNE.rel[ex];
  for (const e of events) {
    if (e === 'rep') {
      w.reps[ex] += 1;
      addScore(w, 1);
      addFatigue(w.st, key, rel);
      logEvent(w, 'rep', { ex });
      // 이번 운동에서 센 횟수는 코어의 reps 다(운동마다 새 코어로 시작한다)
      const n = currentCore(w).reps;
      if (n >= TUNE.target[ex]) finished = true;
      callOut(w, finished ? 'last' : 'rep', ex, n, TUNE.target[ex]);
    } else if (e === 'noRep') {
      w.noReps[ex] += 1;
      w.noRepCount += 1;
      addFatigue(w.st, key, rel); // 실패한 시도도 힘은 쓴다
      logEvent(w, 'noRep', { ex });
      callOut(w, 'noRep', ex, currentCore(w).reps, TUNE.target[ex]);
    } else if (e === 'stroke') {
      w.strokes += 1;
      addFatigue(w.st, key, rel);
      logEvent(w, 'stroke', { ex });
    } else if (e === 'done') {
      finished = true;
    }
  }
  if (ex === 'rowing') {
    const pts = Math.floor(w.row.distance / TUNE.rowMetersPerPoint + 1e-9);
    while (w.rowPts < pts) {
      w.rowPts += 1;
      addScore(w, 1);
      logEvent(w, 'rep', { ex });
      const m = w.rowPts * TUNE.rowMetersPerPoint;
      if (m >= TUNE.target.rowing) callOut(w, 'last', ex, m, TUNE.target.rowing);
      else if (m % ROW_CALL_M === 0) callOut(w, 'meter', ex, m, TUNE.target.rowing);
    }
  }
  return finished;
}

function finishExercise(w) {
  const idx = TUNE.order.indexOf(w.ex);
  const next = TUNE.order[(idx + 1) % TUNE.order.length];
  if (w.ex === 'rowing') {
    w.rowMeters += w.row.distance;
    w.round += 1;
    w.roundPoints = 0;
  }
  w.trans = { left: TUNE.transitionSec, next };
  logEvent(w, 'switch', { from: w.ex, to: next });
}

function endWod(w) {
  w.phase = 'done';
  if (w.ex === 'rowing' && !w.trans) w.rowMeters += w.row.distance;
  logEvent(w, 'end', { points: w.points });
}

function trackStamina(w, dt) {
  const ratio = w.st.W / STAMINA_TUNE.wMax;
  if (ratio < w.minW) w.minW = ratio;
  if (w.st.depleted) w.depletedSec += dt;
}

// 연습에서도 렙과 노렙, 로잉 거리를 외쳐 준다(점수는 없다)
function callPractice(w, events) {
  if (!w.practice) return;
  const ex = w.ex;
  const core = currentCore(w);
  for (const e of events) {
    if (e === 'rep') {
      const last = core.reps >= TUNE.target[ex];
      callOut(w, last ? 'last' : 'rep', ex, core.reps, TUNE.target[ex]);
    } else if (e === 'noRep') {
      callOut(w, 'noRep', ex, core.reps, TUNE.target[ex]);
    }
  }
  if (ex === 'rowing') {
    const pts = Math.floor(w.row.distance / TUNE.rowMetersPerPoint + 1e-9);
    while (w.rowPts < pts) {
      w.rowPts += 1;
      const m = w.rowPts * TUNE.rowMetersPerPoint;
      if (m >= TUNE.target.rowing) callOut(w, 'last', ex, m, TUNE.target.rowing);
      else if (m % ROW_CALL_M === 0) callOut(w, 'meter', ex, m, TUNE.target.rowing);
    }
  }
}

// 자유 모드와 연습: 시계만 가고 체력, 점수, 이동은 없다(포즈와 코어 확인용).
// 연습에서는 조작 후보 B 의 리듬 막대도 돈다.
function stepFree(w, raw, dt, keys) {
  tickClock(w.clock, dt);
  if (w.clock.done) return [];
  const lim = { ...staminaLimits(createStamina()), level: 0 };
  let events;
  const out = [];
  if (w.practice && usesCommand(w)) {
    const c = stepCommand(w.cmd, w.ex, currentCore(w), keys, lim, dt);
    out.push(...c.events);
    events = stepCore(w, c.signal, c.limits, dt, c.cap);
  } else if (w.practice && usesRhythm(w)) {
    const r = stepRhythm(w.rhythm, w.ex, currentCore(w), !!raw, lim, dt);
    out.push(...r.events);
    events = stepCore(w, r.signal, r.limits, dt);
  } else {
    events = stepCore(w, !!raw, lim, dt);
  }
  out.push(...events);
  callPractice(w, events);
  // 연습 중 로잉 200m 를 채우면 처음부터 다시 저어 볼 수 있게 한다
  if (w.practice && w.ex === 'rowing' && w.row.done) enterExercise(w, 'rowing');
  return out;
}

// 한 걸음. raw: 스페이스를 누르고 있는가. 돌려주는 값은 이번 걸음의 사건 목록(코어 사건, 리듬 사건 포함).
// keys: 이번 걸음에 새로 눌린 방향키 코드(조작 C 가 쓴다. key repeat 는 바깥에서 거른다)
export function stepWod(w, raw, dt, keys = []) {
  if (w.phase === 'done') return [];
  if (w.phase === 'ready') return w.free || w.practice ? stepFree(w, raw, dt, keys) : [];

  tickClock(w.clock, dt);
  if (w.clock.done) {
    endWod(w);
    return ['end'];
  }

  const lim = staminaLimits(w.st);
  w.lim = lim;
  trackStamina(w, dt);

  // 이동 중: 입력은 막고, 끝난 운동의 코어는 입력 없이 마저 돈다(착지, 내림)
  if (w.trans) {
    stepCore(w, false, lim, dt);
    spendStamina(w, TUNE.walkPower, dt);
    w.trans.left -= dt;
    if (w.trans.left <= 0) {
      const next = w.trans.next;
      w.trans = null;
      enterExercise(w, next);
      return ['switch'];
    }
    return [];
  }

  const core = currentCore(w);
  let signal = !!raw;
  let coreLim = lim;
  const out = [];
  let cap = 1;
  const extra = []; // 조작 계층이 낸 사건 중 코어 사건처럼 세어야 하는 것(C 의 noRep)
  if (usesCommand(w)) {
    const c = stepCommand(w.cmd, w.ex, core, keys, lim, dt);
    signal = c.signal;
    coreLim = c.limits;
    cap = c.cap;
    out.push(...c.events.filter((e) => e !== 'noRep'));
    extra.push(...c.events.filter((e) => e === 'noRep'));
  } else if (usesRhythm(w)) {
    const r = stepRhythm(w.rhythm, w.ex, core, !!raw, lim, dt);
    signal = r.signal;
    coreLim = r.limits;
    out.push(...r.events);
  }
  const events = [...stepCore(w, signal, coreLim, dt, cap), ...extra];
  spendStamina(w, core.power, dt);
  const finished = handleEvents(w, events);
  out.push(...events);
  if (finished) finishExercise(w);
  return out;
}

// 점수 요약: { points, rounds, extra, text }
export function wodScore(w) {
  return {
    points: w.points,
    rounds: w.round,
    extra: w.roundPoints,
    text: `${w.round} + ${w.roundPoints}`,
  };
}

// HUD 용 "시간 mm:ss" (남은 시간)
export function timeLeftText(w) {
  const left = Math.max(0, w.clock.timeCapSec - w.clock.t);
  const m = Math.floor(left / 60);
  const s = Math.floor(left % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

// 지금 운동의 진행 표시: { label, done, target, unit }
export function progressOf(w) {
  if (w.ex === 'rowing') {
    return {
      label: 'ROW',
      done: Math.floor(w.row.distance),
      target: TUNE.target.rowing,
      unit: 'm',
    };
  }
  const c = currentCore(w);
  return {
    label: w.ex === 'burpee' ? 'BURPEE' : 'DEADLIFT',
    done: c.reps,
    target: TUNE.target[w.ex],
    unit: '',
  };
}
