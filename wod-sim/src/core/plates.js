// 바벨 원판 계산. DOM, three.js, 시계, Math.random 을 모른다. 모든 함수가 순수하다.
//
// 상태: { barId, plates }. plates 는 한쪽 슬리브의 원판 id 목록이고 안쪽(봉 가운데 쪽)부터 바깥 순서다.
// 순서는 항상 무거운 것이 안쪽, 가벼운 것이 바깥이다(sortPlates). 만들 때, 끼울 때, 저장값을 읽을 때 모두 같은 순서로 맞춘다.
// 양쪽은 같은 원판을 끼운 대칭이라고 본다. 상태는 바꾸지 않고 새 상태를 돌려준다.
// 바꾸는 함수는 { ok, state, reason } 를 돌려준다. 안 되면 ok=false 이고 state 는 그대로다.
//
// 무게는 lb 로 센다. kg 은 lb 에서 환산한다(봉도 45lb = 20.41kg 으로 센다. 새겨진 20kg 표기는 data 에 따로 있다).
// 이 값은 보여주기용이다. 와드 난이도(loadRel)에 곧바로 이어지지 않는다.

import {
  BARS,
  COLLAR_LB,
  DEFAULT_BAR_ID,
  KG_PER_LB,
  PLATES,
  STEP_LB,
  barById,
  plateById,
} from '../data/plates.js';

const EPS = 1e-9;

// ---------- 상태 ----------

// 무거운 원판이 앞(안쪽)으로 오게 정렬한 새 목록. 무게가 같으면 들어온 순서를 지킨다. 입력은 바꾸지 않는다.
export function sortPlates(plates) {
  return [...plates].sort((a, b) => (plateById(b)?.lb ?? 0) - (plateById(a)?.lb ?? 0));
}

export function createBarbell({ barId = DEFAULT_BAR_ID, plates = [] } = {}) {
  return Object.freeze({
    barId: barById(barId) ? barId : DEFAULT_BAR_ID,
    plates: Object.freeze(sortPlates(plates.filter((id) => plateById(id)))),
  });
}

const withPlates = (state, plates) => ({
  ...state,
  plates: Object.freeze(sortPlates(plates)),
});
const fail = (state, reason) => ({ ok: false, state, reason });
const ok = (state, extra) => ({ ok: true, state, ...extra });

// ---------- 길이와 무게 ----------

export function usedSleeveMm(plates) {
  let sum = 0;
  for (const id of plates) sum += plateById(id)?.thicknessMm ?? 0;
  return sum;
}

export function sleeveRemainingMm(state) {
  return barById(state.barId).sleeveMm - usedSleeveMm(state.plates);
}

export function fitsSleeve(barId, plates) {
  return usedSleeveMm(plates) <= barById(barId).sleeveMm + EPS;
}

export function sideLb(plates) {
  let sum = 0;
  for (const id of plates) sum += plateById(id)?.lb ?? 0;
  return sum;
}

export function totalLb(state) {
  return barById(state.barId).lb + COLLAR_LB * 2 + sideLb(state.plates) * 2;
}

export const lbToKg = (lb) => lb * KG_PER_LB;
export const totalKg = (state) => lbToKg(totalLb(state));

// 한 번에 보는 요약. kg 은 환산한 그대로(반올림은 표시 함수가 한다).
export function weightOf(state) {
  const side = sideLb(state.plates);
  const total = totalLb(state);
  return {
    barLb: barById(state.barId).lb,
    sideLb: side,
    sideKg: lbToKg(side),
    totalLb: total,
    totalKg: lbToKg(total),
    plateCount: state.plates.length * 2,
    sleeveUsedMm: usedSleeveMm(state.plates),
    sleeveRemainingMm: sleeveRemainingMm(state),
  };
}

// ---------- 바꾸기(불변) ----------

// 원판을 끼운다. 자리는 무게가 정한다(무거운 것이 안쪽). 같은 무게끼리는 먼저 끼운 것이 안쪽이다.
export function addPlate(state, plateId) {
  const plate = plateById(plateId);
  if (!plate) return fail(state, 'unknown-plate');
  const next = [...state.plates, plateId];
  if (!fitsSleeve(state.barId, next)) return fail(state, 'sleeve-full');
  return ok(withPlates(state, next));
}

// index 를 안 주면 가장 바깥 원판을 뺀다.
export function removePlate(state, index = state.plates.length - 1) {
  if (state.plates.length === 0) return fail(state, 'empty');
  if (!Number.isInteger(index) || index < 0 || index >= state.plates.length) {
    return fail(state, 'bad-position');
  }
  const next = [...state.plates];
  const [removed] = next.splice(index, 1);
  return ok(withPlates(state, next), { removed });
}

export function clearPlates(state) {
  return ok(withPlates(state, []));
}

// 봉을 바꾼다. 새 봉의 슬리브에 안 들어가면 바꾸지 않는다.
export function setBar(state, barId) {
  if (!barById(barId)) return fail(state, 'unknown-bar');
  if (!fitsSleeve(barId, state.plates)) return fail(state, 'sleeve-full');
  return ok({ ...state, barId });
}

// ---------- 순서 검증(막지 않고 경고만) ----------

// 상태는 늘 정렬되어 있어 경고가 나올 일이 없다. 정렬 전 목록(밖에서 온 값)을 점검하는 데 쓴다.
// 안쪽부터 큰 것이 오는 순서가 권장이다. 같은 무게끼리는 순서를 따지지 않는다.
export const recommendedOrder = sortPlates;

// 바로 이웃한 두 원판에서 바깥 것이 안쪽 것보다 무거우면 경고 하나.
// 이웃만 보므로 큰 것 하나가 작은 것들 바깥에 있어도 경고는 한 번이다.
export function validateStack(state) {
  const warnings = [];
  const p = state.plates;
  for (let i = 0; i + 1 < p.length; i += 1) {
    if (plateById(p[i + 1]).lb > plateById(p[i]).lb) {
      warnings.push({ code: 'big-outside', index: i + 1, inner: p[i], outer: p[i + 1] });
    }
  }
  return { ok: warnings.length === 0, warnings };
}

export function describeWarning(w) {
  if (w.code === 'big-outside') {
    const inner = plateById(w.inner).label;
    const outer = plateById(w.outer).label;
    return `${outer} lb 원판이 ${inner} lb 원판보다 바깥에 있어요. 큰 원판을 안쪽에 두는 것이 보통이에요.`;
  }
  return '';
}

// ---------- 목표 무게 자동 구성 ----------

// 한쪽에서 만들 수 있는 모든 무게(STEP_LB 의 배수)를 개수 우선, 두께 다음으로 가장 적게 쓰는 조합으로 푼다.
// 원판 종류별 개수는 무한이라고 본다. 같은 개수면 두께가 얇은 쪽이 슬리브에 덜 찬다.
const UNITS = PLATES.map((p) => ({
  id: p.id,
  steps: Math.round(p.lb / STEP_LB),
  thick: p.thicknessMm,
}));
const COUNT_WEIGHT = 1e6;

function solveMin(maxSteps, costOf) {
  const best = new Array(maxSteps + 1).fill(Infinity);
  const pick = new Array(maxSteps + 1).fill(-1);
  best[0] = 0;
  for (let s = 1; s <= maxSteps; s += 1) {
    for (let u = 0; u < UNITS.length; u += 1) {
      const prev = s - UNITS[u].steps;
      if (prev < 0 || best[prev] === Infinity) continue;
      const cost = best[prev] + costOf(UNITS[u]);
      // 같은 값이면 먼저 나온(큰) 원판을 고른다
      if (cost < best[s]) {
        best[s] = cost;
        pick[s] = u;
      }
    }
  }
  return { best, pick };
}

function rebuild(pick, steps) {
  const ids = [];
  for (let s = steps; s > 0; s -= UNITS[pick[s]].steps) ids.push(UNITS[pick[s]].id);
  return sortPlates(ids);
}

// 슬리브에 이론상 낼 수 있는 한쪽 최대 칸 수(무게 대비 두께가 가장 좋은 원판으로 채운 값). 터무니없는 목표가 큰 표를 만들지 않게 막는다.
const BEST_STEPS_PER_MM = Math.max(...UNITS.map((u) => u.steps / u.thick));
const maxStepsFor = (barId) => Math.floor(barById(barId).sleeveMm * BEST_STEPS_PER_MM + EPS);

// 한쪽 steps 칸을 슬리브에 맞게 만드는 조합. 개수 최소를 먼저 보고, 안 맞으면 두께 최소로 다시 본다.
function sidePlan(barId, steps, count, thin) {
  for (const t of [count, thin]) {
    if (t.best[steps] === Infinity) continue;
    const plates = rebuild(t.pick, steps);
    if (fitsSleeve(barId, plates)) return plates;
  }
  return null;
}

// 목표 총 무게(lb)를 가장 적은 원판 수로 만든다.
// 돌려주는 값: { exact, reason, targetLb, achievedLb, state }
//   exact=false 면 가장 가까운 아래 무게로 만든 것이고 reason 이 이유다.
//   reason: 'invalid'(숫자가 아님) | 'below-bar'(봉보다 가벼움) | 'not-multiple'(5lb 단위가 아님) | 'over-sleeve'(슬리브에 안 들어감)
export function planForTarget(targetLb, { barId = DEFAULT_BAR_ID } = {}) {
  const bar = barById(barId) ?? barById(DEFAULT_BAR_ID);
  const empty = createBarbell({ barId: bar.id });
  const base = (state, exact, reason) => ({
    exact,
    reason,
    targetLb,
    achievedLb: totalLb(state),
    state,
  });

  if (typeof targetLb !== 'number' || !Number.isFinite(targetLb)) {
    return base(empty, false, 'invalid');
  }
  const extra = targetLb - bar.lb - COLLAR_LB * 2;
  if (extra < -EPS) return base(empty, false, 'below-bar');

  const rawSteps = extra / 2 / STEP_LB;
  const roundedSteps = Math.round(rawSteps);
  const aligned = Math.abs(rawSteps - roundedSteps) < EPS;
  let steps = aligned ? roundedSteps : Math.floor(rawSteps);
  let reason = aligned ? null : 'not-multiple';
  const cap = maxStepsFor(bar.id);
  if (steps > cap) {
    steps = cap;
    reason = 'over-sleeve';
  }
  const count = solveMin(steps, (u) => COUNT_WEIGHT + u.thick);
  const thin = solveMin(steps, (u) => u.thick);

  // 슬리브에 안 맞으면 한 칸씩 내려서 맞는 가장 큰 무게를 찾는다
  while (steps > 0) {
    const plates = sidePlan(bar.id, steps, count, thin);
    if (plates) return base(createBarbell({ barId: bar.id, plates }), reason === null, reason);
    reason = 'over-sleeve';
    steps -= 1;
  }
  return base(empty, reason === null, reason);
}

// ---------- 표시 ----------

const numText = (n) => String(Number(n.toFixed(2)));

export function formatLb(lb) {
  return numText(lb);
}

export function formatKg(kg) {
  return kg.toFixed(1);
}

// 예: '총 135 lb / 61.2 kg'
export function formatTotal(state) {
  return `총 ${formatLb(totalLb(state))} lb / ${formatKg(totalKg(state))} kg`;
}

// 예: '45 + 25 + 10' (안쪽부터 바깥 순서). 없으면 '원판 없음'
export function formatSide(state) {
  if (state.plates.length === 0) return '원판 없음';
  return state.plates.map((id) => plateById(id).label).join(' + ');
}

// ---------- 저장 ----------

const SAVE_VERSION = 1;

export function toSaveData(state) {
  return { v: SAVE_VERSION, bar: state.barId, plates: [...state.plates] };
}

export const serializeBarbell = (state) => JSON.stringify(toSaveData(state));

// 저장값(JSON 글자 또는 객체)을 상태로 되돌린다. 깨진 값은 거르고 가능한 만큼만 살린다.
//   모르는 원판 id 는 무시한다. 모르는 봉이면 기본 봉이다. 슬리브를 넘는 바깥 원판은 버린다.
// 돌려주는 값: { state, dropped, invalid }. dropped 는 버려진 원판 수, invalid 는 읽을 수 없는 입력이었는지.
export function parseBarbell(raw) {
  let data = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      data = null;
    }
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    return { state: createBarbell(), dropped: 0, invalid: true };
  }
  const list = Array.isArray(data.plates) ? data.plates : [];
  const barId = barById(data.bar) ? data.bar : DEFAULT_BAR_ID;
  const known = list.filter((id) => typeof id === 'string' && plateById(id));
  const kept = [];
  for (const id of known) {
    if (!fitsSleeve(barId, [...kept, id])) break;
    kept.push(id);
  }
  return {
    state: createBarbell({ barId, plates: kept }),
    dropped: list.length - kept.length,
    invalid: false,
  };
}

export { BARS, PLATES };
