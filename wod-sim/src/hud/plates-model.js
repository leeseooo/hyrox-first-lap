// 바벨 원판 패널의 상태 모델. DOM 을 모르는 순수 함수라 시험할 수 있다.
//
// 패널 상태는 { barbell, sel } 두 값이다.
//   barbell: core/plates.js 의 상태 { barId, plates }. 원판을 실제로 정하는 값이다(저장도 이것만).
//   sel: 키보드로 고른 원판 종류의 칸 번호(PLATES 순서, 0 이 45 lb). 마우스에는 상관없다.
// 바꾸는 일은 applyAction(상태, 행동) 하나로 한다. 돌려주는 값은 { barbell, sel, message, changed } 다.
// 화면에 그릴 값은 panelView 가 만들고, DOM 쪽(plates-panel.js)은 그것을 요소에 옮기기만 한다.

import {
  addPlate,
  clearPlates,
  createBarbell,
  formatKg,
  formatLb,
  formatSide,
  formatTotal,
  parseBarbell,
  planForTarget,
  removePlate,
  serializeBarbell,
  setBar,
  sleeveRemainingMm,
  totalKg,
  totalLb,
  validateStack,
} from '../core/plates.js';
import { BARS, DEFAULT_BAR_ID, PLATES, barById, plateById } from '../data/plates.js';

export const STORAGE_KEY = 'wod-sim.barbell';

// 처음 상태: 지금까지 GLB 에 구워져 있던 것과 같은 135 lb(45 lb 봉에 한쪽 45 lb 한 장)
export const DEFAULT_PLATES = Object.freeze(['p45']);
export const defaultBarbell = () =>
  createBarbell({ barId: DEFAULT_BAR_ID, plates: [...DEFAULT_PLATES] });

export const TARGETS = Object.freeze([95, 135, 185, 225]);

// 화면 치수(px). 원판 단추와 슬리브 그림은 같은 눈금이라 크기 비례가 맞는다.
export const PX_PER_CM = 0.8; // 지름 45 cm 가 36 px
export const PX_PER_MM = 0.55; // 슬리브 410 mm 가 약 225 px
export const MIN_PLATE_PX = 5; // 얇은 원판도 그림에서는 이 폭 아래로 줄이지 않는다

// ---------- 저장 ----------

// 저장소(localStorage 꼴 { getItem, setItem })에서 읽는다. 없거나 깨졌거나 접근이 막혀도 기본 상태로 돈다.
export function loadBarbell(storage) {
  let raw;
  try {
    raw = storage?.getItem(STORAGE_KEY) ?? null;
  } catch {
    raw = null;
  }
  if (raw === null) return defaultBarbell();
  const r = parseBarbell(raw);
  return r.invalid ? defaultBarbell() : r.state;
}

// 저장에 성공하면 true. 저장소가 없거나 막혀 있으면 false(게임은 그대로 돈다).
export function saveBarbell(storage, state) {
  try {
    if (!storage) return false;
    storage.setItem(STORAGE_KEY, serializeBarbell(state));
    return true;
  } catch {
    return false;
  }
}

// ---------- 키 ----------

// 키 코드를 행동으로. 와드 시작(Space), Tab, R, M, 1 2 3, Esc, 방향키 위아래와 겹치지 않는 키만 쓴다.
export const PANEL_KEYS = Object.freeze({
  ArrowLeft: { type: 'sel', d: -1 },
  ArrowRight: { type: 'sel', d: 1 },
  Enter: { type: 'addSel' },
  NumpadEnter: { type: 'addSel' },
  Backspace: { type: 'removeOuter' },
  Delete: { type: 'clear' },
  KeyB: { type: 'toggleBar' },
  Digit4: { type: 'target', lb: TARGETS[0] },
  Digit5: { type: 'target', lb: TARGETS[1] },
  Digit6: { type: 'target', lb: TARGETS[2] },
  Digit7: { type: 'target', lb: TARGETS[3] },
});

export const keyAction = (code) => PANEL_KEYS[code] ?? null;

// 단추 옆에 보일 키 글자
export const KEY_HINTS = Object.freeze([
  { keys: '← →', text: '원판 고르기' },
  { keys: 'Enter', text: '끼우기' },
  { keys: 'Backspace', text: '바깥 원판 빼기' },
  { keys: 'Delete', text: '비우기' },
  { keys: 'B', text: '봉 바꾸기' },
  { keys: '4 5 6 7', text: '95, 135, 185, 225 lb' },
]);

// ---------- 화면 배치 ----------

// 패널이 차지한 만큼 3D 장면을 밀어 빈자리 가운데로 옮긴다(px, 화면 기준). 카메라 구도 자체는 그대로다.
//   세로 폰: 패널이 아래를 덮으므로 장면을 패널 높이의 절반만큼 위로, 오른쪽 연습 패널을 피해 왼쪽으로 조금 민다.
//   낮은 가로 폰: 패널이 왼쪽을 덮으므로 장면을 오른쪽으로 민다.
//   PC: 양옆 패널이 비슷해서 밀지 않는다.
export const LANDSCAPE_PHONE_SHIFT_X = 85;
export const PORTRAIT_SHIFT_X = -36; // 오른쪽 연습 패널이 바 오른쪽 끝을 덜 가리게 왼쪽으로 조금 민다
export function sceneShift({ active, portrait = false, shortLandscape = false, panelHeight = 0 }) {
  if (!active) return { x: 0, y: 0 };
  if (portrait) return { x: PORTRAIT_SHIFT_X, y: -Math.round(panelHeight / 2) };
  if (shortLandscape) return { x: LANDSCAPE_PHONE_SHIFT_X, y: 0 };
  return { x: 0, y: 0 };
}

// ---------- 문구 ----------

export const PLATES_UI_TEXT = Object.freeze({
  title: '바벨 원판',
  fold: '접기',
  open: '펼치기',
  target: '목표',
  goal: '무게',
  bar: '봉',
  clear: '비우기',
});

export const MESSAGES = Object.freeze({
  'sleeve-full': '슬리브가 꽉 찼어요. 원판을 빼야 더 끼울 수 있어요',
  empty: '뺄 원판이 없어요',
  locked: '와드 중에는 바꿀 수 없어요',
  'bar-sleeve-full': '이 봉은 슬리브가 짧아 지금 원판이 다 안 들어가요. 원판을 먼저 빼 주세요',
  'over-sleeve': '슬리브에 안 들어가서 가장 가까운 무게로 맞췄어요',
  'below-bar': '봉보다 가벼운 무게는 만들 수 없어요',
});

const barLabel = (id) => `${barById(id).lb} lb`;

// 순서 경고를 한 줄로(막지는 않는다). 여럿이면 첫 줄만 쓰고 개수를 붙인다.
export function warningText(state) {
  const { warnings } = validateStack(state);
  if (warnings.length === 0) return '';
  const w = warnings[0];
  const outer = plateById(w.outer).label;
  const inner = plateById(w.inner).label;
  const more = warnings.length > 1 ? ` 외 ${warnings.length - 1}곳` : '';
  return `큰 원판은 안쪽이 보통이에요 (${outer} lb 가 ${inner} lb 바깥)${more}`;
}

export const weightText = (state) => `${formatLb(totalLb(state))} lb`;
export const weightTextFull = (state) =>
  `${formatLb(totalLb(state))} lb (${formatKg(totalKg(state))} kg)`;

// ---------- 행동 ----------

const wrap = (i, d, n) => (((i + d) % n) + n) % n;

export function createPanelState(barbell = defaultBarbell(), sel = 0) {
  return { barbell, sel };
}

// 행동 하나를 적용한다. locked 이면 아무것도 바꾸지 않는다.
// 행동: { type: 'add', id } | 'addSel' | { type: 'remove', index } | 'removeOuter' | 'clear' | { type: 'bar', id } | 'toggleBar' | { type: 'target', lb } | { type: 'sel', d }
export function applyAction(panel, action, { locked = false } = {}) {
  const same = (message = '') => ({
    barbell: panel.barbell,
    sel: panel.sel,
    message,
    changed: false,
  });
  if (!action) return same();
  if (locked) return same(MESSAGES.locked);
  const done = (r, extra = {}) => ({
    barbell: r.state,
    sel: panel.sel,
    message: '',
    changed: true,
    ...extra,
  });
  const b = panel.barbell;

  switch (action.type) {
    case 'sel':
      return {
        barbell: b,
        sel: wrap(panel.sel, action.d, PLATES.length),
        message: '',
        changed: false,
      };
    case 'add':
    case 'addSel': {
      const id = action.type === 'add' ? action.id : PLATES[panel.sel].id;
      const r = addPlate(b, id);
      if (!r.ok) return same(MESSAGES[r.reason] ?? '');
      // 눌러 낀 원판을 키보드 선택도 따라가게 한다
      const sel = Math.max(
        0,
        PLATES.findIndex((p) => p.id === id),
      );
      return done(r, { sel });
    }
    case 'remove': {
      const r = removePlate(b, action.index);
      return r.ok ? done(r) : same(MESSAGES[r.reason] ?? '');
    }
    case 'removeOuter': {
      const r = removePlate(b);
      return r.ok ? done(r) : same(MESSAGES[r.reason] ?? '');
    }
    case 'clear': {
      if (b.plates.length === 0) return same(MESSAGES.empty);
      return done(clearPlates(b));
    }
    case 'bar':
    case 'toggleBar': {
      const id = action.type === 'bar' ? action.id : BARS.find((x) => x.id !== b.barId).id;
      if (id === b.barId) return same();
      const r = setBar(b, id);
      return r.ok ? done(r) : same(MESSAGES['bar-sleeve-full']);
    }
    case 'target': {
      const p = planForTarget(action.lb, { barId: b.barId });
      const next = p.state;
      const changed = next.plates.join() !== b.plates.join();
      const message = p.exact ? '' : (MESSAGES[p.reason] ?? '');
      return { barbell: next, sel: panel.sel, message, changed };
    }
    default:
      return same();
  }
}

// ---------- 화면 값 ----------

// 지금 상태에서 눌렀을 때 끼워지는지
export const canAdd = (barbell, plateId) => addPlate(barbell, plateId).ok;

// 무게 목표 선택지(core/wod-weights.js 의 goalOptions)를 패널 값으로. 지금 총 무게와 같은 선택지에 불이 켜진다.
function goalView(goals, current, locked) {
  return goals.map((g) => ({
    ex: g.ex,
    label: g.label,
    options: g.options.map((o) => ({
      kind: o.kind,
      lb: o.lb,
      text: `${o.label} ${o.lb}`,
      aria: `${g.label} ${o.label} ${o.lb} lb 로 자동 구성`,
      active: o.lb === current,
      disabled: locked || o.lb === null,
    })),
  }));
}

// 패널이 그릴 값. locked 이면 모든 단추가 꺼진다. goals 는 무게 목표 선택지(없으면 줄을 안 그린다).
export function panelView(panel, { locked = false, goals = [] } = {}) {
  const b = panel.barbell;
  const bar = barById(b.barId);
  const remaining = sleeveRemainingMm(b);
  const buttons = PLATES.map((p, i) => {
    const fits = canAdd(b, p.id);
    return {
      id: p.id,
      label: p.label,
      lb: p.lb,
      color: p.color,
      px: Math.round(p.diameterCm * PX_PER_CM),
      selected: i === panel.sel,
      disabled: locked || !fits,
      full: !fits,
    };
  });
  const minThick = Math.min(...PLATES.map((p) => p.thicknessMm));
  const sleeveFull = remaining < minThick;
  const warnIdx = new Set(validateStack(b).warnings.map((w) => w.index));
  const plates = b.plates.map((id, index) => {
    const p = plateById(id);
    return {
      index,
      id,
      label: p.label,
      color: p.color,
      h: Math.round(p.diameterCm * PX_PER_CM),
      w: Math.max(MIN_PLATE_PX, Math.round(p.thicknessMm * PX_PER_MM)),
      warn: warnIdx.has(index),
    };
  });
  const dis = buttons.filter((x) => x.full).length;
  let note = '';
  if (sleeveFull) note = MESSAGES['sleeve-full'];
  else if (dis > 0) note = `남은 자리 ${Math.floor(remaining)} mm, 흐린 원판은 안 들어가요`;
  return {
    locked,
    totalText: formatTotal(b),
    sideText: `한쪽 ${formatSide(b)}`,
    countText: b.plates.length === 0 ? '원판 없음' : `원판 ${b.plates.length * 2}장`,
    weightText: weightText(b),
    buttons,
    plates,
    sleevePx: Math.round(bar.sleeveMm * PX_PER_MM),
    sleeveUsedPct: Math.round(((bar.sleeveMm - remaining) / bar.sleeveMm) * 100),
    sleeveFull,
    bars: BARS.map((x) => ({
      id: x.id,
      label: barLabel(x.id),
      active: x.id === b.barId,
      nominal: `${x.nominalKg} kg`,
    })),
    targets: TARGETS.map((lb, i) => ({
      lb,
      key: String(i + 4),
      active: totalLb(b) === lb,
    })),
    goals: goalView(goals, totalLb(b), locked),
    warning: warningText(b),
    note,
    canClear: !locked && b.plates.length > 0,
    canRemove: !locked && b.plates.length > 0,
  };
}
