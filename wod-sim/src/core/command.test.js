import { describe, expect, it } from 'vitest';
import { COMMANDS, CMD_TUNE } from '../data/commands.js';
import { createDeadlift, stepDeadlift } from './deadlift.js';
import { createCommand, cueWindow, formScore, stepCommand } from './command.js';
import { createStamina, limits } from './stamina.js';
import { createWod, setWodMode, startPractice, stepWod } from './wod.js';

const DT = 1 / 60;
const FRESH = limits(createStamina());
const UP = 'ArrowUp';
const RIGHT = 'ArrowRight';
const STEPS = COMMANDS.deadlift;

function rig(lim = FRESH, dt = DT) {
  return { s: createCommand(), c: createDeadlift({ loadRel: 0.5 }), lim, dt, events: [] };
}

// 한 걸음: 커맨드 계층과 데드리프트 코어를 이어서 돌린다
function tick(r, keys = []) {
  const out = stepCommand(r.s, 'deadlift', r.c, keys, r.lim, r.dt);
  r.events.push(...out.events);
  stepDeadlift(r.c, { pull: out.signal, cap: out.cap, limits: out.limits }, r.dt);
  return out;
}

// cueT 가 sec 에 가장 가까운 걸음까지 키 없이 돌린다(arm 상태에서)
function waitCue(r, sec) {
  while (r.s.status === 'arm' && r.s.cueT + r.dt / 2 < sec) tick(r);
}

// 중심에서 offsetMs 만큼 어긋난 순간에 키를 누른다
function pressAt(r, key, offsetMs) {
  const target = STEPS[r.s.step].centerSec + offsetMs / 1000;
  waitCue(r, target - r.dt);
  return tick(r, [key]);
}

function settle(r, maxSec = 3) {
  for (let i = 0; i < maxSec / r.dt && r.s.status === 'move'; i += 1) tick(r);
}

// 세 단계를 모두 완벽하게 눌러 한 렙을 끝낸다
function perfectRep(r) {
  for (const st of STEPS) {
    pressAt(r, st.key, 0);
    settle(r);
  }
  for (let i = 0; i < 6 / r.dt && r.s.status !== 'arm'; i += 1) tick(r);
}

describe('command: 판정 경계', () => {
  it('중심에서 90ms 이내는 PERFECT 이고 단계가 움직이기 시작한다', () => {
    const r = rig();
    pressAt(r, UP, 0);
    expect(r.s.last.kind).toBe('perfect');
    expect(r.s.status).toBe('move');
    expect(r.s.stats.perfect).toBe(1);
  });

  it('PERFECT 와 GOOD 의 경계는 90ms, GOOD 과 BAD 의 경계는 220ms 다', () => {
    const probe = (ms) => {
      const r = rig();
      pressAt(r, UP, ms);
      return r.s.last.kind;
    };
    expect(probe(60)).toBe('perfect');
    expect(probe(150)).toBe('good');
    expect(probe(-150)).toBe('good');
    expect(probe(320)).toBe('bad');
    expect(probe(-300)).toBe('bad');
  });

  it('한 걸음 길이가 달라도 같은 판정이다', () => {
    for (const dt of [1 / 30, 1 / 60, 1 / 120]) {
      const r = rig(FRESH, dt);
      pressAt(r, UP, 0);
      expect(r.s.last.kind).toBe('perfect');
    }
  });

  it('지친 만큼 창이 좁아진다', () => {
    const tired = { ...FRESH, windowMul: 0.5 };
    expect(cueWindow(createCommand(), 'deadlift', tired).perfect).toBeCloseTo(0.045, 5);
    const r = rig(tired);
    pressAt(r, UP, 70);
    expect(r.s.last.kind).toBe('good');
  });
});

describe('command: 틀린 입력', () => {
  it('틀린 키는 잠기고 단계는 그대로다', () => {
    const r = rig();
    pressAt(r, RIGHT, 0);
    expect(r.s.last.kind).toBe('wrong');
    expect(r.s.step).toBe(0);
    expect(r.s.status).toBe('arm');
    expect(r.s.lock).toBeGreaterThan(0);
  });

  it('잠긴 동안 맞는 키를 눌러도 받지 않는다', () => {
    const r = rig();
    pressAt(r, RIGHT, 0);
    tick(r, [UP]);
    expect(r.s.last.kind).toBe('locked');
    expect(r.s.status).toBe('arm');
  });

  it('잠김이 풀리면 다시 눌러 통과한다', () => {
    const r = rig();
    pressAt(r, RIGHT, -350);
    for (let i = 0; i < 1 / DT && r.s.lock > 0; i += 1) tick(r);
    expect(r.s.lock).toBe(0);
    tick(r, [UP]);
    expect(['perfect', 'good', 'bad']).toContain(r.s.last.kind);
    expect(r.s.status).toBe('move');
  });

  it('표시 전에 누르면 EARLY 로 잠기고 단계는 그대로다', () => {
    const r = rig();
    tick(r);
    tick(r, [UP]);
    expect(r.s.last.kind).toBe('early');
    expect(r.s.stats.early).toBe(1);
    expect(r.s.lock).toBeCloseTo(CMD_TUNE.earlyLockSec, 5);
    expect(r.s.status).toBe('arm');
  });

  it('연타해도 잠김은 상한을 넘지 않고, 연타하는 동안은 한 번도 통과하지 못한다', () => {
    const r = rig();
    for (let i = 0; i < 30 / DT; i += 1) {
      tick(r, [UP]);
      expect(r.s.lock).toBeLessThanOrEqual(CMD_TUNE.lockMaxSec + 1e-9);
    }
    expect(r.c.reps).toBe(0);
    expect(r.s.stats.perfect + r.s.stats.good + r.s.stats.bad).toBe(0);
  });

  it('키를 놓는 것은 입력이 아니다(키 없는 걸음은 판정을 만들지 않는다)', () => {
    const r = rig();
    for (let i = 0; i < 40; i += 1) tick(r, []);
    expect(r.s.last).toBeNull();
  });
});

describe('command: 시간 초과', () => {
  it('첫 단계는 MISS 로 숨을 고르고 처음 단계를 다시 기다린다', () => {
    const r = rig();
    for (let i = 0; i < 2.5 / DT; i += 1) tick(r);
    expect(r.s.stats.idle).toBeGreaterThanOrEqual(1);
    expect(r.s.stats.miss).toBe(0); // 시작 전 시간 초과는 기술 점수에 넣지 않는다
    expect(r.s.last.kind).toBe('miss');
    expect(r.s.step).toBe(0);
    expect(r.s.status).toBe('arm');
    expect(r.c.progress).toBe(0);
    expect(r.events).not.toContain('noRep');
  });

  it('둘째 단계 MISS 는 바벨을 내려놓고 처음 단계로 돌아간다(noRep 아님)', () => {
    const r = rig();
    pressAt(r, UP, 0);
    settle(r);
    expect(r.s.step).toBe(1);
    expect(r.c.progress).toBeCloseTo(STEPS[0].cap, 2);
    for (let i = 0; i < 3 / DT && r.s.status !== 'lower'; i += 1) tick(r);
    expect(r.s.status).toBe('lower');
    expect(r.s.stats.miss).toBe(1);
    for (let i = 0; i < 3 / DT && r.s.status !== 'arm'; i += 1) tick(r);
    expect(r.s.status).toBe('arm');
    expect(r.s.step).toBe(0);
    expect(r.c.progress).toBe(0);
    expect(r.events).not.toContain('noRep');
  });

  it('마지막 단계 MISS 는 noRep 이다', () => {
    const r = rig();
    for (const st of STEPS.slice(0, 2)) {
      pressAt(r, st.key, 0);
      settle(r);
    }
    expect(r.s.step).toBe(2);
    for (let i = 0; i < 3 / DT && r.s.status === 'arm'; i += 1) tick(r);
    expect(r.s.status).toBe('lower');
    expect(r.events).toContain('noRep');
  });

  it('내리는 동안 누른 키는 받지 않는다', () => {
    const r = rig();
    pressAt(r, UP, 0);
    settle(r);
    for (let i = 0; i < 3 / DT && r.s.status !== 'lower'; i += 1) tick(r);
    const before = { ...r.s.stats };
    tick(r, [UP]);
    expect(r.s.stats).toEqual(before);
  });
});

describe('command: 체크포인트와 한 렙', () => {
  it('체크포인트에서는 바벨이 떨어지지 않고 그 높이에서 다음 키를 기다린다', () => {
    const r = rig();
    pressAt(r, UP, 0);
    settle(r);
    expect(r.s.step).toBe(1);
    for (let i = 0; i < 0.5 / DT; i += 1) {
      tick(r);
      expect(r.c.progress).toBeGreaterThanOrEqual(STEPS[0].cap - 0.01);
      expect(r.c.progress).toBeLessThanOrEqual(STEPS[0].cap + 1e-6);
    }
  });

  it('세 단계를 모두 맞추면 한 렙이 오르고 처음 단계로 돌아온다', () => {
    const r = rig();
    perfectRep(r);
    expect(r.c.reps).toBe(1);
    expect(r.s.status).toBe('arm');
    expect(r.s.step).toBe(0);
    expect(r.s.stats.perfect).toBe(3);
  });

  it('BAD 로 눌러도 렙은 오르지만 더 느리다', () => {
    const run = (ms) => {
      const r = rig();
      for (const st of STEPS) {
        pressAt(r, st.key, ms);
        settle(r);
      }
      return r;
    };
    const slow = run(350);
    expect(slow.c.reps).toBe(1);
    expect(slow.s.stats.bad).toBe(3);
  });

  it('PERFECT 연속이 BAD 연속보다 움직이는 시간이 짧다', () => {
    const moveSteps = (ms) => {
      const r = rig();
      let n = 0;
      for (const st of STEPS) {
        pressAt(r, st.key, ms);
        while (r.s.status === 'move') {
          tick(r);
          n += 1;
        }
      }
      return n;
    };
    expect(moveSteps(0)).toBeLessThan(moveSteps(350));
  });
});

describe('command: 기술 점수', () => {
  it('판정이 없으면 null', () => {
    expect(formScore(createCommand().stats)).toBeNull();
  });

  it('PERFECT 1, GOOD 0.7, BAD 0.2, MISS 0 의 가중 평균이다', () => {
    expect(formScore({ perfect: 3, good: 0, bad: 0, miss: 0 })).toBe(100);
    expect(formScore({ perfect: 0, good: 1, bad: 0, miss: 0 })).toBe(70);
    expect(formScore({ perfect: 1, good: 0, bad: 0, miss: 1 })).toBe(50);
    expect(formScore({ perfect: 0, good: 0, bad: 0, miss: 4 })).toBe(0);
  });

  it('틀린 키와 EARLY 는 분모에 들어가지 않는다(잠기는 벌만 받는다)', () => {
    expect(formScore({ perfect: 2, good: 0, bad: 0, miss: 0, wrong: 9, early: 9 })).toBe(100);
  });
});

describe('command: WOD 틀 안에서', () => {
  function practiceC() {
    const w = createWod({ mode: 'C' });
    startPractice(w, 'deadlift');
    return w;
  }

  it('연습에서 방향키로 한 렙을 끝낸다', () => {
    const w = practiceC();
    const need = [];
    for (const st of STEPS) need.push(st);
    let step = 0;
    for (let i = 0; i < 30 / DT && w.dl.reps < 1; i += 1) {
      let keys = [];
      if (w.cmd.status === 'arm' && step < need.length && w.cmd.step === step) {
        const win = cueWindow(w.cmd, w.ex, w.lim);
        if (w.cmd.cueT + DT / 2 >= win.center) {
          keys = [need[step].key];
          step += 1;
        }
      }
      stepWod(w, false, DT, keys);
    }
    expect(w.dl.reps).toBe(1);
  });

  it('스페이스(raw)는 C 에서 데드리프트를 움직이지 않는다', () => {
    const w = practiceC();
    for (let i = 0; i < 10 / DT; i += 1) stepWod(w, true, DT, []);
    expect(w.dl.reps).toBe(0);
    expect(w.dl.progress).toBe(0);
  });

  it('조작을 바꾸면 커맨드 상태가 비워진다', () => {
    const w = practiceC();
    for (let i = 0; i < 90; i += 1) stepWod(w, false, DT, i === 80 ? [RIGHT] : []);
    expect(w.cmd.stats.wrong).toBe(1);
    setWodMode(w, 'B');
    expect(w.cmd.stats.wrong).toBe(0);
  });
});
