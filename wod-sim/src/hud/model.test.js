import { describe, expect, it } from 'vitest';
import { createWod, setWodMode, startPractice, stepWod } from '../core/wod.js';
import { cueWindow } from '../core/command.js';
import {
  MODE_LABEL,
  callText,
  cmdModel,
  formText,
  hudModel,
  noteText,
  staminaTone,
} from './model.js';

describe('hud model', () => {
  it('시작 상태: 12:00, ROUND 1, 체력 가득, 후보 A 에서는 리듬 막대가 없다', () => {
    const m = hudModel(createWod());
    expect(m.time).toBe('12:00');
    expect(m.round).toBe(1);
    expect(m.exLabel).toBe('DEADLIFT');
    expect(m.count).toBe('0 / 10');
    expect(m.stamina).toBe(1);
    expect(m.tone).toBe('ok');
    expect(m.showRhythm).toBe(false);
    expect(m.rhythm).toBeNull();
    expect(m.modeLabel).toBe(MODE_LABEL.A);
  });

  it('후보 B 에서만 리듬 막대 값이 있다', () => {
    const w = createWod();
    setWodMode(w, 'B');
    const m = hudModel(w);
    expect(m.showRhythm).toBe(true);
    expect(m.rhythm.state).toBe('idle');
    expect(m.modeLabel).toBe(MODE_LABEL.B);
  });

  it('체력 막대 색은 비율과 바닥 여부로 정한다', () => {
    expect(staminaTone(0.9, false)).toBe('ok');
    expect(staminaTone(0.3, false)).toBe('low');
    expect(staminaTone(0.1, false)).toBe('empty');
    expect(staminaTone(0.9, true)).toBe('empty');
  });

  it('결과 값은 라운드 + 점수와 운동별 횟수를 낸다', () => {
    const w = createWod();
    w.round = 2;
    w.roundPoints = 5;
    w.points = 85;
    w.reps.deadlift = 25;
    w.reps.burpee = 22;
    w.rowMeters = 430;
    const r = hudModel(w).result;
    expect(r).toMatchObject({
      points: 85,
      text: '2 + 5',
      deadlift: 25,
      burpee: 22,
      rowM: 430,
      rowPoints: 43,
    });
  });

  it('판정 글', () => {
    expect(noteText('perfect')).toBe('PERFECT');
    expect(noteText('nope')).toBe('');
  });

  it('판정 글: 조작 C 는 GOOD, BAD, EARLY, WRONG KEY, MISS 를 글자로 낸다', () => {
    expect(noteText('good', 'C')).toBe('GOOD');
    expect(noteText('bad', 'C')).toBe('BAD');
    expect(noteText('early', 'C')).toBe('EARLY');
    expect(noteText('wrong', 'C')).toBe('WRONG KEY');
    expect(noteText('locked', 'C')).toBe('잠김');
    expect(noteText('miss', 'C')).toBe('MISS');
    expect(noteText('early')).toBe('빠름'); // B 의 글은 그대로
  });
});

describe('hud model: 조작 C', () => {
  const dt = 1 / 60;
  function practiceC(ex = 'deadlift') {
    const w = createWod({ mode: 'C' });
    startPractice(w, ex);
    return w;
  }
  function run(w, sec, keys = []) {
    let first = true;
    for (let t = 0; t < sec - 1e-9; t += dt) {
      stepWod(w, false, dt, first ? keys : []);
      first = false;
    }
  }

  it('C 가 아니면 cmd 는 null 이다', () => {
    expect(hudModel(createWod()).cmd).toBeNull();
    const b = createWod({ mode: 'B' });
    expect(hudModel(b).cmd).toBeNull();
  });

  it('C 의 데드리프트: 막대 대신 cmd 가 있고 단계 칩은 지금과 다음으로 나뉜다', () => {
    const m = hudModel(practiceC());
    expect(m.showRhythm).toBe(false);
    expect(m.rhythm).toBeNull();
    expect(m.modeLabel).toBe(MODE_LABEL.C);
    expect(m.cmd.chips.map((c) => [c.label, c.state, c.text])).toEqual([
      ['↑', 'now', '지금'],
      ['→', 'next', '다음'],
      ['↑', 'next', '다음'],
    ]);
    expect(m.cmd.markerVisible).toBe(true);
    expect(m.cmd.locked).toBe(false);
  });

  it('C 인데 버피와 로잉이면 B 막대가 그대로 보이고 cmd 는 없다', () => {
    for (const ex of ['burpee', 'rowing']) {
      const m = hudModel(practiceC(ex));
      expect(m.cmd).toBeNull();
      expect(m.showRhythm).toBe(true);
      expect(m.rhythm).not.toBeNull();
    }
  });

  it('창 비율은 0..시간 초과를 0..1 로 편 값이고 perfect 는 good 안에 든다', () => {
    const w = practiceC();
    const win = cueWindow(w.cmd, w.ex, w.lim);
    const { win: x } = cmdModel(w);
    expect(x.open).toBeCloseTo(win.open / win.timeout, 6);
    expect(x.center).toBeCloseTo(win.center / win.timeout, 6);
    expect(x.goodStart).toBeCloseTo((win.center - win.good) / win.timeout, 6);
    expect(x.goodEnd).toBeCloseTo((win.center + win.good) / win.timeout, 6);
    expect(x.open).toBeLessThan(x.goodStart);
    expect(x.goodStart).toBeLessThanOrEqual(x.perfectStart);
    expect(x.perfectEnd).toBeLessThanOrEqual(x.goodEnd);
    expect(x.goodEnd).toBeLessThan(1);
  });

  it('마커는 cueT 를 따라 움직이고, 키 표시가 뜬 뒤에야 ready 가 된다', () => {
    const w = practiceC();
    const win = cueWindow(w.cmd, w.ex, w.lim);
    run(w, win.open * 0.5);
    let c = cmdModel(w);
    expect(c.marker).toBeCloseTo(w.cmd.cueT / win.timeout, 6);
    expect(c.ready).toBe(false);
    run(w, win.center - win.open * 0.5 + 0.02);
    c = cmdModel(w);
    expect(c.ready).toBe(true);
    expect(c.marker).toBeGreaterThan(c.win.open);
    expect(c.marker).toBeLessThan(1);
  });

  it('맞는 키를 누르면 이동 중이라 마커가 숨고, 도착하면 둘째 단계가 지금이 된다', () => {
    const w = practiceC();
    const win = cueWindow(w.cmd, w.ex, w.lim);
    run(w, win.center - dt / 2);
    run(w, dt, ['ArrowUp']);
    let c = cmdModel(w);
    expect(c.status).toBe('move');
    expect(c.markerVisible).toBe(false);
    expect(c.chips[0].state).toBe('now');
    run(w, 1); // 체크포인트에 닿을 만큼(둘째 단계 시간 초과 전)
    c = cmdModel(w);
    expect(c.status).toBe('arm');
    expect(c.chips.map((x) => x.state)).toEqual(['done', 'now', 'next']);
    expect(c.chips.map((x) => x.text)).toEqual(['완료', '지금', '다음']);
    expect(c.label).toBe('→');
  });

  it('표시 전에 누르면 잠김: locked 와 잠김 비율이 선다', () => {
    const w = practiceC();
    run(w, dt, ['ArrowUp']);
    const c = cmdModel(w);
    expect(c.locked).toBe(true);
    expect(c.lockRatio).toBeGreaterThan(0);
    expect(c.lockRatio).toBeLessThanOrEqual(1);
    expect(w.cmd.last.kind).toBe('early');
  });

  it('결과 줄: C 일 때만 기술 점수와 판정 개수를 한 줄로 낸다', () => {
    expect(hudModel(createWod()).result.form).toBeNull();
    const w = createWod({ mode: 'C' });
    expect(hudModel(w).result.form).toBe('기술 -  PERFECT 0  GOOD 0  BAD 0  MISS 0');
    w.cmd.stats = { perfect: 2, good: 1, bad: 1, miss: 0, wrong: 3, early: 1 };
    expect(hudModel(w).result.form).toBe('기술 73점  PERFECT 2  GOOD 1  BAD 1  MISS 0');
    // 바깥이 센 합계를 넘기면 그것을 쓴다
    const totals = { perfect: 4, good: 0, bad: 0, miss: 0, wrong: 0, early: 0 };
    expect(hudModel(w, totals).result.form).toBe('기술 100점  PERFECT 4  GOOD 0  BAD 0  MISS 0');
    expect(formText(totals)).toContain('기술 100점');
  });
});

describe('callText', () => {
  it('렙은 숫자, 마지막 렙은 느낌표, 노렙은 NO REP!, 로잉은 거리로 외친다', () => {
    expect(callText({ kind: 'rep', ex: 'deadlift', n: 3 })).toMatchObject({
      text: '3',
      tone: 'rep',
    });
    expect(callText({ kind: 'last', ex: 'burpee', n: 10 })).toMatchObject({
      text: '10!',
      tone: 'last',
    });
    expect(callText({ kind: 'noRep', ex: 'deadlift', n: 4 })).toMatchObject({
      text: 'NO REP!',
      tone: 'bad',
    });
    expect(callText({ kind: 'meter', ex: 'rowing', n: 50 })).toMatchObject({ text: '50m' });
    expect(callText(null)).toBeNull();
  });
});
