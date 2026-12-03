// 봇 시뮬: 렌더 없이 코어만으로 12분을 돌려 점수를 비교한다. 시드 고정, 벽시계 없음.
//
// 봇은 매 걸음 wod 상태를 보고 스페이스를 누를지(raw) 정한다. 사람처럼 반응이 늦고(지연선) 타이밍에 잡음이 있다.
//   pace  페이스 봇: 정확히 입력하고, 한 번 할 때마다 조금 쉬고, 체력(W)이 낮아지면 회복할 때까지 쉰다.
//   spam  스팸 봇: 코어 상태를 보지 않고 일정한 박자로 눌렀다 뗀다(연타). 박자를 여러 개 시험해 가장 잘 나온 것을 센다.
//   rush  전력 봇: 정확히 입력하되 쉬지 않는다(체력 전략의 비교 기준).
//   early 조급 봇: 후보 B 에서 막대가 잠기기 직전 위치에 바로바로 누른다(잠금 문턱 시험). 후보 A 에서는 rush 와 같다.

import { createWod, startWod, stepWod, wodScore, TUNE as WOD } from '../core/wod.js';
import { TUNE as STAMINA } from '../core/stamina.js';
import { TUNE as RHYTHM } from '../core/rhythm.js';

export const DT = 1 / 60;

// 스팸 봇의 박자(한 번 누르고 떼는 데 걸리는 걸음 수). 4 는 15 Hz, 30 은 2 Hz
export const SPAM_PERIODS = [4, 6, 8, 12, 20, 30];

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 가우시안 근사(합 12 균등)
function gauss(rng) {
  let s = 0;
  for (let i = 0; i < 12; i += 1) s += rng();
  return s - 6;
}

export const BOT_DEFAULTS = {
  pace: { restPerRepSec: 0, lowW: 0.15, highW: 0.4, restJitter: 0.3 },
  rush: { restPerRepSec: 0, lowW: 0, highW: 0, restJitter: 0 },
  early: { restPerRepSec: 0, lowW: 0, highW: 0, restJitter: 0, aim: RHYTHM.earlyLock + 0.03 },
};

const LATENCY_STEPS = [3, 4, 5, 6]; // 반응 지연 0.05 ~ 0.10 초(한 판 동안 고정)
const TAP_STEPS = 4; // 후보 B 에서 한 번 누를 때 키를 누르고 있는 걸음 수
const TIMING_SIGMA = 0.03; // 후보 B 에서 누르는 시각의 잡음(초)

// 운동 한 번의 입력을 코어 상태에서 읽어 정하는 "정확한" 입력(후보 A). 반환은 누를지.
function desiredA(w, m) {
  const c = w.ex === 'burpee' ? w.burpee : w.ex === 'rowing' ? w.row : w.dl;
  if (w.ex === 'deadlift') {
    if (m.hold) {
      if (c.reps > m.base || c.noReps > m.baseNo || c.phase === 'lower') m.hold = false;
    } else if (m.canStart && c.phase === 'ready' && !c.needRelease) {
      m.hold = true;
      m.base = c.reps;
      m.baseNo = c.noReps;
    }
    return m.hold;
  }
  if (w.ex === 'burpee') {
    if (m.hold === 'down') {
      if (
        c.phase === 'push' ||
        c.phase === 'tuck' ||
        (c.phase === 'chest' && c.progress >= 0.999)
      ) {
        m.hold = false;
      }
    } else if (m.hold === 'jump') {
      if (c.phase === 'jump') m.seen = true;
      if (m.seen && (c.phase !== 'jump' || c.landing)) m.hold = false;
    } else if (m.canStart && c.phase === 'stand' && !c.needRelease) {
      m.hold = 'down';
    } else if (c.phase === 'tuck' && c.progress >= 1 && !c.failed) {
      m.hold = 'jump';
      m.seen = false;
    }
    return !!m.hold;
  }
  // rowing
  if (m.hold) {
    if (c.phase === 'drive') m.seen = true;
    if (m.seen && c.phase !== 'drive') m.hold = false;
    else if (c.phase === 'recovery') m.hold = false;
  } else if (m.canStart && c.phase === 'catch' && !c.done) {
    m.hold = true;
    m.seen = false;
  }
  return m.hold;
}

// 후보 B: 막대가 차는 것을 보고 누를 시각을 정한다.
function desiredB(w, m, rng) {
  const r = w.rhythm;
  if (m.tap > 0) {
    m.tap -= 1;
    return true;
  }
  if (r.state !== 'bar') {
    m.target = null;
    return false;
  }
  // 쉬는 중이면 새 동작은 시작하지 않는다(막대가 한 바퀴 돌아 다시 시작한다). 버피 점프는 웅크린 채 버티는 자세라 쉬지 않고 끝낸다.
  if (!m.canStart && r.unit !== 'jump') return false;
  if (m.target === null) {
    const aim = m.cfg.aim ?? (r.winStart + r.winEnd) / 2;
    m.target = aim + gauss(rng) * TIMING_SIGMA * r.rate;
  }
  // 지연선 만큼 앞서 누른다
  const lead = r.rate * m.latency * DT;
  if (r.fill + lead >= m.target) {
    m.tap = TAP_STEPS - 1;
    m.target = null;
    return true;
  }
  return false;
}

export function createBot(kind, { seed = 1, mode = 'A', period = 6 } = {}) {
  const rng = mulberry32(seed * 7919 + 13);
  const latency = LATENCY_STEPS[Math.floor(rng() * LATENCY_STEPS.length)];
  const queue = new Array(latency).fill(false);
  const cfg = BOT_DEFAULTS[kind] ?? {};
  const m = { hold: false, base: 0, baseNo: 0, tap: 0, target: null, canStart: true, latency, cfg };
  let step = 0;
  let restUntil = 0;
  let resting = false;
  let seen = 0;

  return {
    kind,
    mode,
    // 한 걸음. 돌려주는 값은 이번 걸음에 스페이스를 누르고 있는가
    think(w) {
      step += 1;
      if (kind === 'spam') {
        // period 걸음마다 한 번, 앞의 60% 동안 누른다
        return step % period < Math.ceil(period * 0.6);
      }
      const t = w.clock.t;
      // 쉬는 규칙(체력이 낮으면 회복할 때까지, 한 번 끝낼 때마다 조금)
      const count = w.reps.deadlift + w.reps.burpee + w.noRepCount + w.strokes;
      if (count !== seen) {
        seen = count;
        if (cfg.restPerRepSec > 0) {
          restUntil = t + cfg.restPerRepSec * Math.max(0.2, 1 + cfg.restJitter * gauss(rng) * 0.3);
        }
      }
      const wRatio = w.st.W / STAMINA.wMax;
      if (cfg.lowW > 0) {
        if (wRatio < cfg.lowW) resting = true;
        else if (wRatio >= cfg.highW) resting = false;
      }
      m.canStart = !resting && t >= restUntil && !w.trans;
      const want = mode === 'B' ? desiredB(w, m, rng) : desiredA(w, m);
      queue.push(want);
      return queue.shift();
    },
  };
}

// 한 판을 코어만으로 끝까지 돌린다. 돌려주는 값은 점수와 지표.
export function simulate({ bot: kind, mode = 'A', seed = 1, dt = DT, period = 6 } = {}) {
  const w = createWod({ mode });
  startWod(w);
  const bot = createBot(kind, { seed, mode, period });
  let guard = 0;
  while (w.phase === 'run' && guard < 60 * 60 * 20) {
    stepWod(w, bot.think(w), dt);
    guard += 1;
  }
  const sc = wodScore(w);
  return {
    bot: kind,
    mode,
    seed,
    points: sc.points,
    rounds: sc.rounds,
    extra: sc.extra,
    text: sc.text,
    noReps: w.noRepCount,
    reps: { ...w.reps, rowM: Math.floor(w.rowMeters) },
    minW: w.minW,
    depletedSec: w.depletedSec,
    endFatigue: { ...w.st.fatigue },
    t: w.clock.t,
  };
}

export const SEEDS = [1, 2, 3, 4, 5];
export const BOT_KINDS = ['pace', 'spam', 'rush', 'early'];

function stats(runs) {
  const pts = runs.map((r) => r.points);
  const avg = (f) => runs.reduce((a, r) => a + f(r), 0) / runs.length;
  return {
    mean: pts.reduce((a, b) => a + b, 0) / pts.length,
    min: Math.min(...pts),
    max: Math.max(...pts),
    noReps: avg((r) => r.noReps),
    minW: avg((r) => r.minW),
    depletedSec: avg((r) => r.depletedSec),
    runs,
  };
}

// 봇마다 시드 여러 개의 평균 점수. { [mode]: { [bot]: { mean, min, max, ... } } }
// spam 은 박자(SPAM_PERIODS)마다 돌려 가장 높게 나온 박자의 값을 쓰고, period 와 byPeriod 에 어느 박자였는지 남긴다.
export function compare({ seeds = SEEDS, kinds = BOT_KINDS, modes = ['A', 'B'] } = {}) {
  const out = {};
  for (const mode of modes) {
    out[mode] = {};
    for (const kind of kinds) {
      if (kind === 'spam') {
        const byPeriod = {};
        let best = null;
        for (const period of SPAM_PERIODS) {
          const st = stats(seeds.map((seed) => simulate({ bot: kind, mode, seed, period })));
          byPeriod[period] = st.mean;
          if (!best || st.mean > best.mean) best = { ...st, period };
        }
        out[mode][kind] = { ...best, byPeriod };
      } else {
        out[mode][kind] = stats(seeds.map((seed) => simulate({ bot: kind, mode, seed })));
      }
    }
  }
  return out;
}

export { WOD };
