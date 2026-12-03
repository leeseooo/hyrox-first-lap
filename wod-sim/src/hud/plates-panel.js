// 바벨 원판 패널의 DOM 쪽: plates-model.js 가 준 값을 요소에 옮기고, 마우스 터치 키보드 입력을 행동으로 바꿔 넘긴다.
// 인라인 스크립트 없이 이 파일 하나로 돈다. 규칙은 모델에 있고 여기에는 없다.
//
// 쓰는 쪽(main.js)이 넘기는 것:
//   goals(): 무게 목표 선택지(core/wod-weights.js 의 goalOptions 꼴), get(): 지금 바벨 상태, set(next): 바벨 상태를 바꾸고 저장하고 3D 에 반영하는 일,
//   active(): 지금 패널을 보이고 바꿀 수 있는 때인가(박스 장면의 와드 시작 대기)

import {
  KEY_HINTS,
  PLATES_UI_TEXT,
  applyAction,
  createPanelState,
  keyAction,
  panelView,
  sceneShift,
  weightText,
  weightTextFull,
} from './plates-model.js';

const $ = (id) => document.getElementById(id);
const MESSAGE_MS = 3000; // 안 된 이유를 띄워 두는 시간

function el(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = text;
  return n;
}

function button(className, text, data) {
  const b = el('button', className, text);
  b.type = 'button';
  b.tabIndex = -1; // 포커스가 남으면 스페이스가 단추에 먹힌다(연습 패널과 같은 방식)
  for (const [k, v] of Object.entries(data)) b.dataset[k] = v;
  return b;
}

export function createPlatesPanel({
  get,
  set,
  active,
  goals = () => [],
  hud = $('hud'),
  root = $('plates'),
}) {
  const hudWeight = $('ex-weight');
  const resWeight = $('res-weight');
  let sel = 0;
  let message = '';
  let messageTimer = 0;
  let folded = false;
  let lastKey = null;
  let lastStackKey = null;
  let lastGoalKey = null;
  let shift = { x: 0, y: 0 };

  // ---- 뼈대(한 번만 만든다) ----
  const head = el('div', 'pl-head');
  const title = el('span', 'pl-title', PLATES_UI_TEXT.title);
  const fold = button('pl-fold', PLATES_UI_TEXT.fold, { act: 'fold' });
  head.append(title, fold);

  const totalRow = el('div', 'pl-totalrow');
  const total = el('span', 'pl-total');
  const count = el('span', 'pl-count');
  totalRow.append(total, count);
  const stackWrap = el('div', 'pl-stack');
  const sleeve = el('div', 'pl-sleeve'); // 슬리브 길이만큼의 띠
  const rod = el('div', 'pl-rod'); // 봉이 슬리브 안에서 보이는 가는 선
  sleeve.append(rod);
  const side = el('div', 'pl-side');
  stackWrap.append(sleeve, side);

  const noteLine = el('div', 'pl-note');
  noteLine.setAttribute('role', 'status');
  noteLine.setAttribute('aria-live', 'polite');

  const plateRow = el('div', 'pl-plates');
  const plateButtons = new Map();
  for (const p of panelView(createPanelState()).buttons) {
    const b = button('pl-plate', '', { plate: p.id });
    const dot = el('span', 'pl-dot');
    dot.style.width = `${p.px}px`;
    dot.style.height = `${p.px}px`;
    dot.style.background = p.color;
    const lab = el('span', 'pl-lab', p.label);
    b.append(dot, lab);
    b.setAttribute('aria-label', `${p.label} lb 원판 끼우기`);
    plateRow.append(b);
    plateButtons.set(p.id, b);
  }

  const targetRow = el('div', 'pl-row');
  targetRow.append(el('span', 'pl-rowlabel', PLATES_UI_TEXT.target));
  const targetButtons = [];
  for (const lb of panelView(createPanelState()).targets) {
    const b = button('pl-chip', '', { target: String(lb.lb) });
    b.append(el('span', 'pl-chip-main', String(lb.lb)), el('kbd', '', lb.key));
    b.setAttribute('aria-label', `총 ${lb.lb} lb 로 자동 구성`);
    targetRow.append(b);
    targetButtons.push(b);
  }

  // 무게 목표 줄: 운동마다 Rx'd, Scaled, 추천 셋. 값이 바뀔 때만 다시 만든다.
  const goalBox = el('div', 'pl-goals');

  const barRow = el('div', 'pl-row');
  barRow.append(el('span', 'pl-rowlabel', PLATES_UI_TEXT.bar));
  const barButtons = new Map();
  for (const bar of panelView(createPanelState()).bars) {
    const b = button('pl-chip', bar.label, { bar: bar.id });
    b.setAttribute('aria-label', `${bar.label} 봉 고르기`);
    barRow.append(b);
    barButtons.set(bar.id, b);
  }
  const clearBtn = button('pl-chip pl-clear', PLATES_UI_TEXT.clear, { act: 'clear' });
  barRow.append(clearBtn);

  const keys = el('div', 'pl-keys');
  for (const h of KEY_HINTS) {
    const s = el('span', 'pl-key');
    s.append(el('kbd', '', h.keys), document.createTextNode(` ${h.text}`));
    keys.append(s);
  }

  const body = el('div', 'pl-body');
  body.append(totalRow, stackWrap, noteLine, plateRow, goalBox, targetRow, barRow, keys);
  root.replaceChildren(head, body);

  // ---- 그리기 ----
  function setText(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }

  function renderStack(v) {
    const key = `${v.sleevePx}:${v.plates.map((p) => `${p.id}${p.warn ? '!' : ''}`).join(',')}`;
    if (key === lastStackKey) return;
    lastStackKey = key;
    sleeve.style.width = `${v.sleevePx}px`;
    const nodes = v.plates.map((p) => {
      const b = button('pl-slab', '', { remove: String(p.index) });
      b.style.width = `${p.w}px`;
      b.style.height = `${p.h}px`;
      b.style.background = p.color;
      b.dataset.warn = String(p.warn);
      b.title = `${p.label} lb 원판 빼기`;
      b.setAttribute('aria-label', `${p.label} lb 원판 빼기`);
      return b;
    });
    sleeve.replaceChildren(rod, ...nodes);
  }

  function renderGoals(v) {
    const key = v.goals
      .map(
        (g) =>
          `${g.ex}:${g.options.map((o) => `${o.kind}${o.lb}${o.active ? '*' : ''}${o.disabled ? 'x' : ''}`).join(',')}`,
      )
      .join('|');
    if (key === lastGoalKey) return;
    lastGoalKey = key;
    const rows = v.goals.map((g) => {
      const row = el('div', 'pl-row pl-goal');
      row.dataset.ex = g.ex;
      row.append(el('span', 'pl-rowlabel', PLATES_UI_TEXT.goal));
      for (const o of g.options) {
        const b = button('pl-chip pl-goalchip', o.text, { goal: o.kind, target: String(o.lb) });
        b.dataset.on = String(o.active);
        b.disabled = o.disabled;
        b.setAttribute('aria-label', o.aria);
        row.append(b);
      }
      return row;
    });
    goalBox.replaceChildren(...rows);
  }

  function render(barbell, isActive) {
    const panel = createPanelState(barbell, sel);
    const v = panelView(panel, { locked: !isActive, goals: goals() });
    renderGoals(v);
    setText(total, v.totalText);
    setText(side, v.sideText);
    setText(count, v.countText);
    setText(fold, folded ? PLATES_UI_TEXT.open : PLATES_UI_TEXT.fold);
    renderStack(v);
    for (const b of v.buttons) {
      const node = plateButtons.get(b.id);
      node.disabled = b.disabled;
      node.dataset.full = String(b.full);
      node.dataset.selected = String(b.selected);
    }
    v.targets.forEach((t, i) => {
      targetButtons[i].dataset.on = String(t.active);
    });
    for (const b of v.bars) barButtons.get(b.id).dataset.on = String(b.active);
    clearBtn.disabled = !v.canClear;
    // 꽉 찬 이유는 단추가 꺼진 까닭이라 순서 경고보다 먼저 보인다
    const warn = v.sleeveFull ? '' : v.warning;
    const line = message || warn || v.note;
    noteLine.dataset.kind = message ? 'msg' : warn ? 'warn' : v.note ? 'info' : 'none';
    setText(noteLine, line);
    root.dataset.folded = String(folded);
    root.dataset.full = String(v.sleeveFull);
    return v;
  }

  // 와드 중과 결과 화면의 무게 글
  function renderWeight(barbell) {
    setText(hudWeight, `바벨 ${weightText(barbell)}`);
    setText(resWeight, weightTextFull(barbell));
  }

  // 매 프레임 불러도 싸다: 바뀐 게 없으면 아무것도 안 한다.
  function update() {
    const isActive = !!active();
    const barbell = get();
    const goalKey = JSON.stringify(goals());
    const key = `${isActive}|${barbell.barId}:${barbell.plates.join(',')}|${sel}|${message}|${folded}|${goalKey}`;
    if (key === lastKey) return;
    lastKey = key;
    root.hidden = !isActive;
    hud.dataset.plates = isActive ? 'on' : 'off';
    renderWeight(barbell);
    render(barbell, isActive);
    shift = sceneShift({
      active: isActive,
      portrait: matchMedia('(max-width: 820px) and (orientation: portrait)').matches,
      shortLandscape: matchMedia('(max-height: 520px)').matches,
      panelHeight: isActive ? root.offsetHeight : 0,
    });
  }

  function say(text) {
    message = text;
    clearTimeout(messageTimer);
    if (text) {
      messageTimer = setTimeout(() => {
        message = '';
        update();
      }, MESSAGE_MS);
    }
  }

  // 행동 하나를 적용한다. 바뀌면 set 으로 알린다.
  function dispatch(action) {
    if (!active()) return false;
    const r = applyAction(createPanelState(get(), sel), action);
    sel = r.sel;
    say(r.message);
    if (r.changed) set(r.barbell);
    update();
    return r.changed;
  }

  // ---- 입력 ----
  window.addEventListener('resize', () => {
    lastKey = null; // 화면 크기가 바뀌면 배치와 밀림을 다시 잰다
  });

  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !root.contains(b)) return;
    b.blur(); // 포커스가 남으면 스페이스와 Enter 가 단추에 먹힌다
    const d = b.dataset;
    if (d.act === 'fold') {
      folded = !folded;
      update();
    } else if (d.act === 'clear') dispatch({ type: 'clear' });
    else if (d.plate) dispatch({ type: 'add', id: d.plate });
    else if (d.remove !== undefined) dispatch({ type: 'remove', index: Number(d.remove) });
    else if (d.bar) dispatch({ type: 'bar', id: d.bar });
    else if (d.target) dispatch({ type: 'target', lb: Number(d.target) });
  });

  // 키를 먹었으면 true. main.js 의 keydown 맨 앞에서 부른다.
  function handleKey(e) {
    if (!active() || e.ctrlKey || e.metaKey || e.altKey) return false;
    const action = keyAction(e.code);
    if (!action) return false;
    e.preventDefault(); // 방향키 스크롤, Backspace 뒤로 가기를 막는다
    // 꾹 누르면 고르기와 빼기만 이어진다. 끼우기, 비우기, 봉, 목표는 한 번만
    if (e.repeat && action.type !== 'sel' && action.type !== 'removeOuter') return true;
    dispatch(action);
    return true;
  }

  // 3D 장면을 밀어야 하는 양(px). update 가 잰 값이다.
  return { update, handleKey, dispatch, shift: () => shift };
}
