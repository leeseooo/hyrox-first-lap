// 무게 목표 세 선택지(Rx'd, Scaled, 추천)와 지난 기록. DOM, three.js, 시계, Math.random 을 모른다.
// 무게는 겉모습 기능이다. 난이도(loadRel)에 이어지지 않는다.
//
// 추천 식(recommendLb):
//   준비도 r = (1 - 전체 피로 수준) * (0.5 + 0.5 * W / wMax)         0..1, 막 시작한 체력이면 1
//     (선수에게 따로 '힘' 값이 없어서, 지금 체력(W 저장량과 부위 피로)을 몸 상태로 본다)
//   기준점 a  = 지난 기록이 없으면 Scaled 와 Rx'd 의 한가운데
//               있으면 가장 최근 기록의 무게 ± stepLb(해냈으면 올리고, 못 했으면 내린다)
//   추천      = a - (1 - r) * tiredDropFrac * (Rx'd - Scaled), 5 lb 로 반올림,
//               Scaled * floorFrac 이상 Rx'd 이하, 빈 봉 이상

import { BARS } from '../data/plates.js';
import { RECOMMEND_TUNE, WOD_WEIGHTS } from '../data/wod-weights.js';
import { TUNE as STAMINA_TUNE, fatigueLevel } from './stamina.js';

export const KINDS = Object.freeze(['rx', 'scaled', 'recommend']);
export const KIND_LABELS = Object.freeze({ rx: "Rx'd", scaled: 'Scaled', recommend: '추천' });
export const HISTORY_KEY = 'wod-sim.liftHistory';

const ROUND_LB = 5;
const EMPTY_BAR_LB = Math.max(...BARS.map((b) => b.lb)); // 45 lb 봉 기준
const roundLb = (lb) => Math.round(lb / ROUND_LB) * ROUND_LB;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const sexOf = (sex) => (sex === 'female' ? 'female' : 'male');

// 바벨 운동 id 목록(와드 순서대로). 표에 있는 것만 나온다.
export const barbellExercises = (order = Object.keys(WOD_WEIGHTS)) =>
  order.filter((id) => WOD_WEIGHTS[id]);

// 그 운동의 기준 무게. 표에 없으면 null.
export function fixedLb(exId, sex, kind) {
  const row = WOD_WEIGHTS[exId];
  if (!row || (kind !== 'rx' && kind !== 'scaled')) return null;
  return row[kind][sexOf(sex)];
}

// 몸 상태 0..1. 체력 객체가 없으면 온전하다고 본다.
export function readinessOf(st) {
  if (!st) return 1;
  const wFrac = clamp((st.W ?? STAMINA_TUNE.wMax) / STAMINA_TUNE.wMax, 0, 1);
  return clamp((1 - fatigueLevel(st)) * (0.5 + 0.5 * wFrac), 0, 1);
}

// history: 오래된 것부터 [{ ex, lb, done }]. 그 운동의 가장 최근 기록이 기준점을 정한다.
export function recommendLb({ exId, sex, st = null, history = [] }) {
  const rx = fixedLb(exId, sex, 'rx');
  const scaled = fixedLb(exId, sex, 'scaled');
  if (rx === null || scaled === null) return null;
  const T = RECOMMEND_TUNE;
  const last = [...history].reverse().find((h) => h?.ex === exId && Number.isFinite(h.lb));
  const anchor = last ? last.lb + (last.done ? T.stepLb : -T.stepLb) : (scaled + rx) / 2;
  const tired = (1 - readinessOf(st)) * T.tiredDropFrac * (rx - scaled);
  const floor = Math.max(EMPTY_BAR_LB, roundLb(scaled * T.floorFrac)); // 빈 봉 아래로는 내려가지 않는다
  return clamp(roundLb(anchor - tired), floor, rx);
}

// 패널이 그릴 선택지. 운동마다 [{ kind, label, lb }] 셋.
export function goalOptions({ sex, st = null, history = [], exercises = barbellExercises() }) {
  return exercises
    .filter((id) => WOD_WEIGHTS[id])
    .map((id) => ({
      ex: id,
      label: WOD_WEIGHTS[id].label,
      options: KINDS.map((kind) => ({
        kind,
        label: KIND_LABELS[kind],
        lb:
          kind === 'recommend'
            ? recommendLb({ exId: id, sex, st, history })
            : fixedLb(id, sex, kind),
      })),
    }));
}

// 한 줄 글: "Rx'd 225"
export const optionText = (o) => `${o.label} ${o.lb}`;

// ---------- 지난 기록 ----------

// 기록 하나: { ex, lb, done }. done 은 와드에서 doneRounds 라운드 이상 채웠는가.
export function normalizeHistory(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const h of raw) {
    if (!h || typeof h !== 'object' || !WOD_WEIGHTS[h.ex]) continue;
    if (typeof h.lb !== 'number' || !Number.isFinite(h.lb) || h.lb <= 0) continue;
    out.push({ ex: h.ex, lb: h.lb, done: h.done === true });
  }
  return out.slice(-RECOMMEND_TUNE.historyCap);
}

export function appendLift(history, entry) {
  return normalizeHistory([...history, entry]);
}

export function loadLiftHistory(storage) {
  try {
    const raw = storage?.getItem(HISTORY_KEY) ?? null;
    return raw === null ? [] : normalizeHistory(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveLiftHistory(storage, history) {
  try {
    if (!storage) return false;
    storage.setItem(HISTORY_KEY, JSON.stringify(normalizeHistory(history)));
    return true;
  } catch {
    return false;
  }
}

// 끝난 와드에서 기록 하나를 만든다. 데드리프트처럼 바벨 운동이 아니면 null.
export function liftEntryOf(exId, totalLb, rounds) {
  if (!WOD_WEIGHTS[exId]) return null;
  return { ex: exId, lb: totalLb, done: rounds >= RECOMMEND_TUNE.doneRounds };
}
