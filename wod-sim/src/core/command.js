// 조작 후보 C: 단계별 방향키 커맨드. DOM, 시계, Math.random 을 모른다.
//
// 운동 한 동작을 2~4개 단계로 나누고, 단계마다 정해진 방향키를 "완벽한 타이밍" 근처에서 한 번 누른다.
// 입력은 다음 구간을 움직이는 명령이다. 키를 누르면 코어가 그 단계의 체크포인트(cap)까지 올라가 멈추고,
// 그 자리에서 다음 키를 기다린다(바벨이 떨어지지 않는다). 다음 단계는 새 입력이 있어야 간다.
// 코어는 이 모듈을 모른다. 코어에는 pull 과 cap 과 limits 를 대신 만들어 준다(조작 후보 B 의 리듬 막대와 같은 자리).
//
// 상태(status): arm(키를 기다림) | move(체크포인트까지 이동 중) | lower(내림 또는 실패 복귀)
// 입력 keys: 이번 걸음에 새로 눌린 키 코드 배열(key repeat 는 바깥에서 거른다). 키를 놓는 것은 입력이 아니다.
// 판정: 중심 대비 오차 ±perfectMs PERFECT, ±goodMs GOOD, 그 밖에 표시가 뜬 뒤부터 시간 초과 전까지 BAD.
//   표시 전(연타)과 틀린 키는 입력이 잠깐 잠기고 단계는 그대로다(반복해도 lockMaxSec 를 넘지 않는다).
//   시간 초과(MISS): 첫 단계는 다시 기다리고, 둘째 단계는 바벨을 내려놓고, 마지막 단계는 noRep 이다.

import { COMMANDS, CMD_TUNE } from '../data/commands.js';

export const COMMAND_EXERCISES = Object.keys(COMMANDS);

export function createCommand() {
  return {
    status: 'arm',
    step: 0,
    cueT: 0, // 기준 순간부터 지난 시간(초)
    lock: 0, // 입력이 잠긴 남은 시간(초)
    q: 1, // 지금 구간의 속도 배율(직전 판정이 정한다)
    last: null, // { kind, step, offsetMs } 마지막 판정(HUD 가 읽는다)
    stats: { perfect: 0, good: 0, bad: 0, miss: 0, wrong: 0, early: 0, idle: 0 },
  };
}

// HUD 와 봇이 읽는 이번 단계의 창 값(초). 지친 만큼 창이 좁아진다.
export function cueWindow(s, ex, lim) {
  const steps = COMMANDS[ex];
  const st = steps[Math.min(s.step, steps.length - 1)];
  const wm = lim?.windowMul ?? 1;
  const center = st.centerSec;
  return {
    step: st,
    center,
    open: center - CMD_TUNE.leadMs / 1000,
    perfect: (CMD_TUNE.perfectMs / 1000) * wm,
    good: (CMD_TUNE.goodMs / 1000) * wm,
    timeout: center + CMD_TUNE.timeoutMs / 1000,
  };
}

function note(s, events, kind, offsetMs = 0) {
  s.last = { kind, step: s.step, offsetMs };
  // 첫 단계의 시간 초과는 아직 시작하지 않은 것이라 기술 점수에 넣지 않는다(놀고 있어도 깎이지 않게)
  if (kind === 'miss' && s.step === 0) s.stats.idle += 1;
  else if (kind in s.stats) s.stats[kind] += 1;
  events.push('cmd');
}

function addLock(s, sec) {
  s.lock = Math.min(CMD_TUNE.lockMaxSec, Math.max(s.lock + CMD_TUNE.lockAddSec, sec));
}

// 한 걸음. 돌려주는 값: { signal, cap, limits, events }. events 에는 'cmd'(새 판정이 있음)와 'noRep' 이 들어간다.
export function stepCommand(s, ex, core, keys, lim, dt) {
  const steps = COMMANDS[ex];
  if (!steps) throw new Error(`커맨드가 없는 운동: ${ex}`);
  const events = [];
  s.lock = Math.max(0, s.lock - dt);

  if (s.status === 'lower') {
    // 내림이나 실패 복귀가 끝나 바닥에 닿으면 처음 단계로 돌아간다
    if (core.phase === 'ready' && !core.needRelease) {
      s.status = 'arm';
      s.step = 0;
      s.cueT = 0;
      s.q = 1;
    }
    return { signal: false, cap: 1, limits: lim, events };
  }

  if (s.status === 'move') {
    if (core.phase === 'lower') {
      s.status = 'lower';
      return { signal: false, cap: 1, limits: lim, events };
    }
    const cur = steps[s.step];
    if (core.held && cur.cap < 1) {
      s.step += 1;
      s.status = 'arm';
      s.cueT = 0;
      return stepArm(s, steps, ex, core, [], lim, dt, events, false);
    }
    return {
      signal: true,
      cap: cur.cap,
      limits: { ...lim, speedMul: lim.speedMul * s.q },
      events,
    };
  }

  return stepArm(s, steps, ex, core, keys, lim, dt, events, true);
}

function stepArm(s, steps, ex, core, keys, lim, dt, events, tick) {
  if (tick) s.cueT += dt;
  const win = cueWindow(s, ex, lim);
  // 체크포인트에서는 붙들고 있고(바벨이 떨어지지 않는다), 첫 단계는 바닥에서 기다린다
  const holdCap = s.step > 0 ? steps[s.step - 1].cap : 1;
  const out = { signal: s.step > 0, cap: holdCap, limits: lim, events };

  for (const code of keys) {
    if (s.lock > 0) {
      addLock(s, s.lock);
      note(s, events, 'locked');
      continue;
    }
    if (code !== win.step.key) {
      addLock(s, CMD_TUNE.wrongLockSec);
      note(s, events, 'wrong');
      continue;
    }
    const t = s.cueT - dt / 2; // 이번 걸음의 한가운데에 눌렸다고 본다
    if (t < win.open) {
      addLock(s, CMD_TUNE.earlyLockSec);
      note(s, events, 'early');
      continue;
    }
    const off = t - win.center;
    const abs = Math.abs(off);
    const kind = abs <= win.perfect ? 'perfect' : abs <= win.good ? 'good' : 'bad';
    note(s, events, kind, Math.round(off * 1000));
    s.q = CMD_TUNE.speedMul[kind];
    s.status = 'move';
    return {
      signal: true,
      cap: win.step.cap,
      limits: { ...lim, speedMul: lim.speedMul * s.q },
      events,
    };
  }

  if (s.cueT > win.timeout) {
    note(s, events, 'miss');
    if (s.step === 0) {
      s.cueT = 0; // 바닥에서 다시 숨을 고른다
    } else {
      if (s.step === steps.length - 1) events.push('noRep');
      s.status = 'lower';
      return { signal: false, cap: 1, limits: lim, events };
    }
  }
  return out;
}

// 기술 점수 0..100. 판정이 없으면 null.
export function formScore(stats) {
  const n = stats.perfect + stats.good + stats.bad + stats.miss;
  if (n === 0) return null;
  return Math.round((100 * (stats.perfect + 0.7 * stats.good + 0.2 * stats.bad)) / n);
}
