// 조작 후보 C 봇: 렌더 없이 코어만으로 커맨드를 얼마나 잘 누르는지 비교한다. 시드 고정, 벽시계 없음.
// 후보 C 에서 데드리프트는 방향키 커맨드로, 버피와 로잉은 아직 B 리듬 막대로 돈다. 그래서 데드리프트 렙과 기술 점수를 따로 본다.
//
//   exact   정확한 봇: 중심에 정확히, 반응 지연 없이 누른다(상한 기준).
//   human   사람 봇: 중심 ±40ms 가우시안 잡음에 반응 지연 0.05~0.10 초.
//   late    굼뜬 봇: 늘 0.25 초 늦게 누른다(BAD 구간).
//   random  무작위 봇: 방향키 넷 중 아무거나 0.35 초마다.
//   mash    연타 봇: 올림 키를 4 걸음마다 계속 누른다.

import { cmdTotals, createWod, startPractice, startWod, stepWod, wodScore } from '../core/wod.js';
import { cueWindow, formScore } from '../core/command.js';
import { createBot, DT, mulberry32 } from './bots.js';

export const CMD_BOT_KINDS = ['exact', 'human', 'late', 'random', 'mash'];
const ARROWS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
const LATENCY = [3, 4, 5, 6];

function gauss(rng) {
  let s = 0;
  for (let i = 0; i < 12; i += 1) s += rng();
  return s - 6;
}

export function createCmdBot(kind, { seed = 1 } = {}) {
  const rng = mulberry32(seed * 104729 + 7);
  const latency = LATENCY[Math.floor(rng() * LATENCY.length)] * DT;
  const ab = createBot('rush', { seed, mode: 'B' }); // 버피와 로잉은 B 막대 봇이 맡는다
  let target = null;
  let prevCue = 0;
  let step = 0;
  let nextRandom = 0;
  const bot = {
    kind,
    keys: [],
    think(w) {
      step += 1;
      const raw = ab.think(w);
      bot.keys = [];
      if (w.mode !== 'C' || w.ex !== 'deadlift' || w.trans) return raw;
      const cmd = w.cmd;
      if (kind === 'mash') {
        if (step % 4 === 0) bot.keys = ['ArrowUp'];
        return false;
      }
      if (kind === 'random') {
        if (w.clock.t >= nextRandom) {
          bot.keys = [ARROWS[Math.floor(rng() * ARROWS.length)]];
          nextRandom = w.clock.t + 0.35;
        }
        return false;
      }
      if (cmd.status !== 'arm' || cmd.lock > 0) {
        target = null;
        prevCue = 0;
        return false;
      }
      const win = cueWindow(cmd, w.ex, w.lim);
      if (target === null || cmd.cueT < prevCue) {
        const off = kind === 'late' ? 0.25 : kind === 'human' ? gauss(rng) * 0.04 : 0;
        target = win.center + off;
      }
      prevCue = cmd.cueT;
      const lead = kind === 'exact' ? 0 : latency;
      if (cmd.cueT + lead >= target) {
        bot.keys = [win.step.key];
        target = null;
      }
      return false;
    },
  };
  return bot;
}

// 한 판(12분 WOD)을 돌린다. 데드리프트 렙, 기술 점수, 전체 점수를 돌려준다.
export function simulateCmd({ bot: kind, seed = 1 } = {}) {
  const w = createWod({ mode: 'C' });
  startWod(w);
  const bot = createCmdBot(kind, { seed });
  let guard = 0;
  while (w.phase === 'run' && guard < 60 * 60 * 20) {
    stepWod(w, bot.think(w), DT, bot.keys);
    guard += 1;
  }
  const sc = wodScore(w);
  return {
    bot: kind,
    seed,
    points: sc.points,
    text: sc.text,
    deadlift: w.reps.deadlift,
    noReps: w.noRepCount,
    form: formScore(cmdTotals(w)),
    stats: cmdTotals(w),
  };
}

// 연습(체력 없음)에서 일정 시간 동안 데드리프트 렙을 센다. 커맨드만의 손맛을 본다.
export function practiceCmd({ bot: kind, seed = 1, sec = 120 } = {}) {
  const w = createWod({ mode: 'C' });
  startPractice(w, 'deadlift');
  const bot = createCmdBot(kind, { seed });
  for (let i = 0; i < Math.round(sec / DT); i += 1) {
    bot.think(w);
    stepWod(w, false, DT, bot.keys);
  }
  return {
    bot: kind,
    seed,
    reps: w.dl.reps,
    form: formScore(w.cmd.stats),
    stats: { ...w.cmd.stats },
  };
}

export function compareCmd({ seeds = [1, 2, 3, 4, 5], kinds = CMD_BOT_KINDS } = {}) {
  const out = {};
  for (const kind of kinds) {
    const runs = seeds.map((seed) => simulateCmd({ bot: kind, seed }));
    const mean = (f) => runs.reduce((a, r) => a + f(r), 0) / runs.length;
    const forms = runs.map((r) => r.form).filter((f) => f !== null);
    out[kind] = {
      points: mean((r) => r.points),
      deadlift: mean((r) => r.deadlift),
      noReps: mean((r) => r.noReps),
      form: forms.length ? forms.reduce((a, b) => a + b, 0) / forms.length : null,
      runs,
    };
  }
  return out;
}
