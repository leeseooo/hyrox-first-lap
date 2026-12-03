// HUD 가 그릴 값을 wod 상태에서 뽑는다. DOM 을 모르는 순수 함수라 시험할 수 있다.

import { progressOf, timeLeftText, wodScore, TUNE as WOD } from '../core/wod.js';
import { TUNE as STAMINA } from '../core/stamina.js';
import { COMMAND_EXERCISES, cueWindow, formScore } from '../core/command.js';
import { COMMANDS, CMD_TUNE } from '../data/commands.js';

export const MODE_LABEL = {
  A: '후보 A  스페이스를 누르고 있기',
  B: '후보 B  리듬 막대',
  C: '후보 C  방향키 커맨드',
};

export const MODE_HELP = {
  A: '데드리프트: 누르고 있다가 락아웃에서 놓는다. 버피: 누르고 가슴이 닿으면 놓고, 일어나 발을 당긴 뒤 다시 누르면 점프. 로잉: 당기고 놓고를 되풀이.',
  B: '막대가 차오를 때 초록 구간에서 스페이스를 한 번 누른다. 너무 일찍 누르면 막대가 잠긴다. 버피는 두 박(내리기, 점프), 로잉은 한 번에 한 박.',
};

const KIND_TEXT = {
  perfect: 'PERFECT',
  early: '빠름',
  late: '늦음',
  locked: '잠김',
  miss: '놓침',
};

// 조작 C 의 판정 글(B 와 같은 낱말 early, miss 의 뜻이 달라서 따로 둔다)
const CMD_KIND_TEXT = {
  perfect: 'PERFECT',
  good: 'GOOD',
  bad: 'BAD',
  early: 'EARLY',
  wrong: 'WRONG KEY',
  locked: '잠김',
  miss: 'MISS',
};

const CHIP_TEXT = { done: '완료', now: '지금', next: '다음', wait: '대기' };

export const EX_LABEL = { deadlift: 'DEADLIFT', burpee: 'BURPEE', rowing: 'ROW' };

// 체력 막대 색 단계
export function staminaTone(ratio, depleted) {
  if (depleted || ratio <= 0.15) return 'empty';
  if (ratio < 0.4) return 'low';
  return 'ok';
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));

// 조작 C 가 도는 운동인가(C 는 데드리프트만, 나머지는 B 막대로 돈다)
export function usesCommandHud(w) {
  return w.mode === 'C' && COMMAND_EXERCISES.includes(w.ex);
}

// 단계 칩, 타이밍 막대(창은 0..timeout 을 0..1 로 편 비율), 마커, 잠김. 조작 C 의 커맨드 운동이 아니면 null.
export function cmdModel(w) {
  if (!usesCommandHud(w)) return null;
  const c = w.cmd;
  const steps = COMMANDS[w.ex];
  const win = cueWindow(c, w.ex, w.lim);
  const T = win.timeout;
  const r = (sec) => clamp01(sec / T);
  const lowering = c.status === 'lower';
  const chips = steps.map((st, i) => {
    const state = lowering ? 'wait' : i < c.step ? 'done' : i === c.step ? 'now' : 'next';
    return { id: st.id, label: st.label, state, text: CHIP_TEXT[state] };
  });
  const moving = c.status === 'move';
  return {
    status: c.status,
    step: c.step,
    label: win.step.label,
    cue: win.step.cue,
    chips,
    win: {
      open: r(win.open),
      center: r(win.center),
      goodStart: r(win.center - win.good),
      goodEnd: r(win.center + win.good),
      perfectStart: r(win.center - win.perfect),
      perfectEnd: r(win.center + win.perfect),
    },
    marker: r(c.cueT),
    markerVisible: c.status === 'arm',
    ready: c.status === 'arm' && c.cueT >= win.open, // 키 표시가 떴다(지금 눌러도 된다)
    moving,
    locked: c.lock > 0,
    lockRatio: clamp01(c.lock / CMD_TUNE.lockMaxSec),
  };
}

// 결과 카드용 기술 점수 줄. stats 는 C 가 센 판정(PERFECT, GOOD, BAD, MISS).
export function formText(stats) {
  const score = formScore(stats);
  const head = score === null ? '기술 -' : `기술 ${score}점`;
  return `${head}  PERFECT ${stats.perfect}  GOOD ${stats.good}  BAD ${stats.bad}  MISS ${stats.miss}`;
}

// totals: 운동이 바뀔 때 w.cmd 가 새로 만들어지므로, 바깥이 한 판 동안 센 판정 합계를 넘길 수 있다(없으면 w.cmd.stats)
export function hudModel(w, totals = null) {
  const prog = progressOf(w);
  const ratio = Math.max(0, Math.min(1, w.st.W / STAMINA.wMax));
  const sc = wodScore(w);
  const r = w.rhythm;
  const cmd = cmdModel(w);
  const showRhythm = w.mode === 'B' || (w.mode === 'C' && !cmd);
  let rhythm = null;
  if (showRhythm) {
    const lockRatio =
      r.state === 'locked' && r.lockTotal > 0 ? Math.min(1, r.lock / r.lockTotal) : 0;
    rhythm = {
      state: r.state,
      fill: r.state === 'bar' ? r.fill : 0,
      winStart: r.state === 'bar' ? r.winStart : 0,
      winEnd: r.state === 'bar' ? r.winEnd : 0,
      lockRatio,
      unit: r.unit,
      streak: r.streak,
    };
  }
  return {
    phase: w.phase,
    practice: !!w.practice,
    ex: w.ex,
    mode: w.mode,
    modeLabel: MODE_LABEL[w.mode],
    help: MODE_HELP[w.mode],
    time: timeLeftText(w),
    round: w.round + 1,
    exLabel: prog.label,
    count: prog.unit
      ? `${prog.done} / ${prog.target} ${prog.unit}`
      : `${prog.done} / ${prog.target}`,
    points: w.points,
    stamina: ratio,
    tone: staminaTone(ratio, w.st.depleted),
    depleted: w.st.depleted,
    transition: !!w.trans,
    showRhythm,
    rhythm,
    cmd,
    result: {
      points: sc.points,
      text: sc.text,
      noReps: w.noRepCount,
      deadlift: w.reps.deadlift,
      burpee: w.reps.burpee,
      rowM: Math.floor(w.rowMeters),
      rowPoints: Math.floor(w.rowMeters / WOD.rowMetersPerPoint),
      form: w.mode === 'C' ? formText(totals ?? w.cmd.stats) : null,
    },
  };
}

// 판정 사건을 짧은 글로
// scheme 'C' 는 조작 C 의 글, 그 밖에는 B 리듬 막대의 글
export function noteText(kind, scheme = 'B') {
  return (scheme === 'C' ? CMD_KIND_TEXT : KIND_TEXT)[kind] ?? '';
}

// 옆 사람이 외치는 말. call 은 wod.call({ kind, n, target }). 렙은 숫자, 마지막 렙은 느낌표, 노렙은 NO REP!, 로잉은 거리.
export function callText(call) {
  if (!call) return null;
  const meters = call.ex === 'rowing';
  if (call.kind === 'noRep') return { text: 'NO REP!', say: 'No rep!', tone: 'bad' };
  const num = meters ? `${call.n}m` : String(call.n);
  if (call.kind === 'last') return { text: `${num}!`, say: `${call.n}! Time!`, tone: 'last' };
  return { text: num, say: String(call.n), tone: 'rep' };
}
