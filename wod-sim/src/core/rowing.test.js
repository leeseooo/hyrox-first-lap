import { describe, expect, it } from 'vitest';
import { bodyAt, createRowing, HANDLE_TRAVEL, stepRowing, TUNE } from './rowing.js';
import { addFatigue, createStamina, limits, spend, TUNE as TUNE_STAMINA } from './stamina.js';

const DT = 1 / 60;

// 규칙대로 젓는 봇: 캐치에서 당기고 피니시에서 놓는다. pauseSec 은 캐치에서 더 쉬는 시간
function makeBot(pauseSec = 0) {
  let wait = 0;
  return (s) => {
    if (s.phase === 'catch') {
      wait += DT;
      return wait >= pauseSec;
    }
    wait = 0;
    return s.phase === 'drive';
  };
}

function runUntilDone(s, bot, extra = {}, maxSec = 600) {
  const events = [];
  for (let i = 0; i < maxSec * 60 && !s.done; i += 1) {
    events.push(...stepRowing(s, { pull: bot(s), ...extra }, DT));
  }
  return events;
}

describe('rowing', () => {
  it('advance 만으로 200m 를 채우면 끝난다', () => {
    const s = createRowing();
    const events = runUntilDone(s, makeBot());
    expect(s.done).toBe(true);
    expect(s.distance).toBe(200);
    expect(events.filter((e) => e === 'done')).toHaveLength(1);
    expect(s.strokes).toBeGreaterThan(10);
    expect(s.t).toBeGreaterThan(30);
    expect(s.t).toBeLessThan(90);
    // 끝난 뒤에는 아무 일도 없다
    expect(stepRowing(s, { pull: true }, DT)).toEqual([]);
    expect(s.distance).toBe(200);
  });

  it('같은 입력이면 같은 상태다(결정적)', () => {
    const a = createRowing();
    const b = createRowing();
    for (let i = 0; i < 1800; i += 1) {
      const input = { pull: (i * 5) % 130 < 70, fatigue: i / 1800 };
      stepRowing(a, input, DT);
      stepRowing(b, input, DT);
    }
    expect(a).toEqual(b);
  });

  it('단계가 catch, drive, finish, recovery 순서로 돈다', () => {
    const s = createRowing();
    const order = [];
    const bot = makeBot();
    for (let i = 0; i < 60 * 8; i += 1) {
      stepRowing(s, { pull: bot(s) }, DT);
      if (s.enteredPhase) order.push(s.enteredPhase);
    }
    expect(order.slice(0, 5)).toEqual(['drive', 'finish', 'recovery', 'catch', 'drive']);
  });

  it('드라이브는 다리, 몸통, 팔 순서이고 회복은 반대로 돌아간다', () => {
    const s = createRowing();
    const stages = [];
    let sawLegsFirst = null;
    let seat = 0;
    let handle = 0;
    for (let i = 0; i < 60 * 6; i += 1) {
      stepRowing(s, { pull: s.phase === 'catch' || s.phase === 'drive' }, DT);
      if (s.stage && stages[stages.length - 1] !== s.stage) stages.push(s.stage);
      if (sawLegsFirst === null && s.legs > 0.2) sawLegsFirst = s.body < 0.05 && s.arms === 0;
      seat = Math.max(seat, s.seatM);
      handle = Math.max(handle, s.handleM);
    }
    expect(stages.slice(0, 3)).toEqual(['legs', 'body', 'arms']);
    expect(sawLegsFirst).toBe(true);
    expect(seat).toBeCloseTo(TUNE.seatTravel, 2);
    expect(handle).toBeCloseTo(HANDLE_TRAVEL, 2);
    // 회복으로 들어가면 팔, 몸통, 다리 순서로 접힌다
    const r = createRowing();
    const back = [];
    for (let i = 0; i < 60 * 8; i += 1) {
      stepRowing(r, { pull: r.phase === 'catch' || r.phase === 'drive' }, DT);
      if (r.phase === 'recovery' && r.stage && back[back.length - 1] !== r.stage)
        back.push(r.stage);
      if (back.length === 3) break;
    }
    expect(back).toEqual(['arms', 'body', 'legs']);
  });

  it('의자와 핸들 위치가 몸 위치 함수와 같고 범위를 넘지 않는다', () => {
    const s = createRowing();
    const bot = makeBot();
    for (let i = 0; i < 60 * 20; i += 1) {
      stepRowing(s, { pull: bot(s) }, DT);
      const b = bodyAt(s.pos);
      expect(s.seatM).toBeCloseTo(b.seatM, 9);
      expect(s.handleM).toBeCloseTo(b.handleM, 9);
      expect(s.seatM).toBeGreaterThanOrEqual(0);
      expect(s.seatM).toBeLessThanOrEqual(TUNE.seatTravel + 1e-9);
      expect(s.handleM).toBeGreaterThanOrEqual(s.seatM - 1e-9);
      expect(s.handleM).toBeLessThanOrEqual(HANDLE_TRAVEL + 1e-9);
    }
  });

  it('핸들 속도가 단계 경계에서 끊기지 않는다(다 당기는 동안 멈추지 않음)', () => {
    let prev = bodyAt(0).handleM;
    for (let p = 0.01; p <= 0.99; p += 0.01) {
      const h = bodyAt(p).handleM;
      expect(h - prev).toBeGreaterThan(0);
      prev = h;
    }
  });

  it('spm 이 나오고 보통 젓기에서 20 에서 35 사이다', () => {
    const s = createRowing();
    runUntilDone(s, makeBot());
    expect(s.spm).toBeGreaterThan(20);
    expect(s.spm).toBeLessThan(35);
  });

  it('쉬엄쉬엄 저으면 spm 이 낮아지고 더 오래 걸린다', () => {
    const fast = createRowing();
    const slow = createRowing();
    runUntilDone(fast, makeBot());
    runUntilDone(slow, makeBot(1.5));
    expect(slow.spm).toBeLessThan(fast.spm);
    expect(slow.t).toBeGreaterThan(fast.t);
  });

  it('noRep 사건이 없다', () => {
    const s = createRowing();
    const events = [];
    for (let i = 0; i < 60 * 30; i += 1) {
      events.push(...stepRowing(s, { pull: (i * 11) % 7 < 3 }, DT));
    }
    expect(events).not.toContain('noRep');
    expect(s.noReps).toBeUndefined();
  });

  it('연타해도 스트로크 최소 시간보다 빨라지지 않는다', () => {
    const bot = createRowing();
    for (let i = 0; i < 60 * 30; i += 1) stepRowing(bot, { pull: makeBotStep(bot) }, DT);
    const mash = createRowing();
    for (let i = 0; i < 60 * 30; i += 1) stepRowing(mash, { pull: i % 2 === 0 }, DT);
    expect(mash.distance).toBeLessThan(bot.distance);
    // 봇의 스트로크 간격은 드라이브와 회복 최소 시간의 합보다 짧을 수 없다
    const minGap = TUNE.driveSec + TUNE.recoverSec;
    expect(60 / bot.spm).toBeGreaterThanOrEqual(minGap - 0.1);
    expect(bot.strokes).toBeLessThanOrEqual(Math.ceil(30 / minGap));
  });

  it('누르고만 있으면 피니시에서 멈춘다', () => {
    const s = createRowing();
    for (let i = 0; i < 60 * 20; i += 1) stepRowing(s, { pull: true }, DT);
    expect(s.phase).toBe('finish');
    expect(s.strokes).toBe(1);
  });

  it('지치면 같은 규칙으로 더 느리게 간다', () => {
    const fresh = createRowing();
    const tired = createRowing();
    runUntilDone(fresh, makeBot());
    runUntilDone(tired, makeBot(), { fatigue: 0.8 });
    expect(tired.t).toBeGreaterThan(fresh.t * 1.2);
  });

  it('피로가 쌓이면 스트로크 최소 시간이 늘어난다', () => {
    const st = createStamina();
    for (let i = 0; i < 40; i += 1) addFatigue(st, 'row', 1);
    const strokeSec = (lim) => {
      const s = createRowing();
      const bot = makeBot();
      const starts = [];
      for (let i = 0; i < 60 * 12 && starts.length < 2; i += 1) {
        stepRowing(s, { pull: bot(s), limits: lim }, DT);
        if (s.enteredPhase === 'drive') starts.push(s.t);
      }
      return starts[1] - starts[0];
    };
    expect(strokeSec(limits(st))).toBeGreaterThan(strokeSec(limits(createStamina())));
  });

  it('W 가 바닥나면 출력이 바닥 상한(CP 보다 낮다)으로 떨어져 속도가 안 난다', () => {
    const st = createStamina();
    const s = createRowing({ targetM: 100000 });
    const bot = makeBot();
    let depletedLimits = null;
    for (let i = 0; i < 60 * 600 && !depletedLimits; i += 1) {
      stepRowing(s, { pull: bot(s), limits: limits(st) }, DT);
      spend(st, s.power, DT);
      if (st.depleted) depletedLimits = limits(st);
    }
    expect(depletedLimits).not.toBeNull();
    expect(depletedLimits.powerCap).toBe(TUNE_STAMINA.cp * TUNE_STAMINA.depletedFrac);
    // 바닥난 상태로 40초 저으면 평균 출력이 CP 근처 아래로 눌린다
    const probe = createRowing({ targetM: 100000 });
    const pb = makeBot();
    let sum = 0;
    let n = 0;
    for (let i = 0; i < 60 * 40; i += 1) {
      stepRowing(probe, { pull: pb(probe), limits: depletedLimits }, DT);
      if (probe.t > 10) {
        sum += probe.power;
        n += 1;
      }
    }
    expect(sum / n).toBeLessThan(TUNE_STAMINA.cp * 1.1);
    // 온전할 때보다 느리다
    const fresh = createRowing({ targetM: 100000 });
    const fb = makeBot();
    for (let i = 0; i < 60 * 40; i += 1) stepRowing(fresh, { pull: fb(fresh) }, DT);
    expect(probe.distance).toBeLessThan(fresh.distance * 0.85);
  });

  it('값이 항상 유한하고 pos 가 0 과 1 사이다', () => {
    const s = createRowing({ targetM: 100000 });
    for (let i = 0; i < 6000; i += 1) {
      stepRowing(s, { pull: (i * 7) % 13 < 8, fatigue: (i % 100) / 100 }, DT);
      for (const k of ['pos', 'speed', 'distance', 'seatM', 'handleM', 'power', 'energy']) {
        expect(Number.isFinite(s[k])).toBe(true);
      }
      expect(s.pos).toBeGreaterThanOrEqual(0);
      expect(s.pos).toBeLessThanOrEqual(1);
    }
  });
});

// 위 테스트에서 상태를 보고 바로 정하는 봇(pauseSec 0)
function makeBotStep(s) {
  return s.phase === 'catch' || s.phase === 'drive';
}
