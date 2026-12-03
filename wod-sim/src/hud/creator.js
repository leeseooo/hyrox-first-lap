// 캐릭터 만들기 화면의 DOM 쪽: creator-model.js 가 준 값을 요소에 옮기고, 키보드 마우스 터치 입력을 모델 행동으로 바꾼다.
// 인라인 스크립트 없이 이 파일 하나로 돈다. 요소는 여기서 만든다(index.html 에는 스타일 링크만 있다).
//
// const creator = createCharacterCreator({
//   get(): 지금 프로필, set(patch): 프로필을 고치고 저장한다(main 의 setProfile),
//   outfit?(): 미리보기에 입힐 옷 { top, bottom, shoes }(없으면 기본 옷), onDone?(profile): 끝냈을 때
// })
// creator.open()   처음이면 닫을 수 없다(끝내야 한다). 이미 만든 적이 있으면 Esc 와 닫기 단추로 취소할 수 있다.
//
// 열려 있는 동안 키는 모두 여기서 끝낸다: window 캡처 단계에서 가로채 게임의 keydown 으로 새지 않는다.
// 열 때 window 에 blur 를 한 번 보내 눌려 있던 게임 키를 놓게 한다(main 의 releaseEverything 이 듣는다).

import {
  CREATOR_TEXT,
  creatorLook,
  creatorPatch,
  creatorView,
  createCreatorState,
  keyAction,
  moveRow,
  pickValue,
  stepValue,
} from './creator-model.js';
import { createPreview } from './creator-preview.js';

function el(tag, className, text) {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = text;
  return n;
}

function button(className, text, label) {
  const b = el('button', className, text);
  b.type = 'button';
  b.tabIndex = -1; // 키는 모두 이 화면이 처리한다. 포커스가 남으면 Enter 가 단추에 한 번 더 먹힌다
  if (label) b.setAttribute('aria-label', label);
  return b;
}

const hex = (c) => `#${c.toString(16).padStart(6, '0')}`;

export function createCharacterCreator({ get, set, outfit, onDone }) {
  let root = null;
  let state = null;
  let preview = null;
  let canCancel = false;
  let nodes = null;
  let resizeObserver = null;

  const lookOf = () => ({ ...(outfit?.() ?? {}), ...creatorLook(state) });

  function build() {
    const view = creatorView(state);
    root = el('div', 'cr');
    root.id = 'creator';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', CREATOR_TEXT.title);

    const panel = el('div', 'cr-panel');
    const stage = el('div', 'cr-stage');
    const canvas = el('canvas', 'cr-canvas');
    canvas.setAttribute('aria-hidden', 'true');
    stage.append(canvas);

    const form = el('div', 'cr-form');
    form.append(el('h2', 'cr-title', CREATOR_TEXT.title));
    const rowsBox = el('div', 'cr-rows');
    const rows = {};
    for (const r of view) {
      const row = el('div', 'cr-row');
      row.dataset.row = r.id;
      row.append(el('div', 'cr-label', r.label));
      const ctl = el('div', 'cr-ctl');
      const prev = button('cr-arrow', '◀', `${r.label} 이전`);
      const next = button('cr-arrow', '▶', `${r.label} 다음`);
      prev.dataset.d = '-1';
      next.dataset.d = '1';
      const value = el('div', 'cr-value');
      ctl.append(prev, value, next);
      row.append(ctl);
      let swatches = null;
      if (r.swatches) {
        swatches = el('div', 'cr-swatches');
        r.swatches.forEach((s, i) => {
          const b = button('cr-swatch', '', s.label);
          b.dataset.i = String(i);
          b.style.setProperty('--c', hex(s.color));
          swatches.append(b);
        });
        row.append(swatches);
      }
      rowsBox.append(row);
      rows[r.id] = { row, value, swatches };
    }
    form.append(rowsBox);

    const actions = el('div', 'cr-actions');
    const close = button('cr-close', CREATOR_TEXT.close);
    const go = button('cr-go', '');
    go.append(el('span', 'cr-go-text'), el('kbd', '', 'Enter'));
    actions.append(close, go);
    form.append(actions, el('div', 'cr-hint', CREATOR_TEXT.hint));

    panel.append(form, stage);
    root.append(panel);
    document.body.append(root);
    nodes = { canvas, rows, close, go, goText: go.querySelector('.cr-go-text') };

    root.addEventListener('click', onClick);
  }

  function paint() {
    const view = creatorView(state);
    for (const r of view) {
      const n = nodes.rows[r.id];
      n.row.classList.toggle('on', r.focused);
      if (n.value.textContent !== r.text) n.value.textContent = r.text;
      n.swatches?.querySelectorAll('.cr-swatch').forEach((b, i) => {
        const sel = i === r.index;
        b.classList.toggle('sel', sel);
        b.setAttribute('aria-pressed', String(sel));
      });
    }
    nodes.close.hidden = !canCancel;
    nodes.goText.textContent = canCancel ? CREATOR_TEXT.save : CREATOR_TEXT.start;
    preview?.setLook(lookOf());
  }

  function confirm() {
    set(creatorPatch(state));
    const profile = get();
    close();
    onDone?.(profile);
  }

  function cancel() {
    if (canCancel) close();
  }

  function onClick(e) {
    const b = e.target.closest('button');
    if (!b) {
      const row = e.target.closest('.cr-row');
      if (row) focusRow(row.dataset.row);
      return;
    }
    const rowEl = b.closest('.cr-row');
    if (rowEl) {
      const id = rowEl.dataset.row;
      focusRow(id);
      if (b.dataset.d) state = stepValue(state, id, Number(b.dataset.d));
      else if (b.dataset.i) state = pickValue(state, id, Number(b.dataset.i));
    } else if (b === nodes.go) {
      confirm();
      return;
    } else if (b === nodes.close) {
      cancel();
      return;
    }
    paint();
  }

  function focusRow(id) {
    const i = creatorView(state).findIndex((r) => r.id === id);
    if (i >= 0) state = moveRow(state, i - state.row);
  }

  // window 캡처 단계: 게임의 keydown 보다 먼저 받아 끝낸다
  function onKey(e) {
    e.stopImmediatePropagation();
    if (e.ctrlKey || e.metaKey || e.altKey) return; // 브라우저 단축키는 그대로 둔다
    e.preventDefault();
    const a = keyAction(e.code);
    if (!a) return;
    if (a.type === 'row') state = moveRow(state, a.d);
    else if (a.type === 'value') state = stepValue(state, creatorView(state)[state.row].id, a.d);
    else if (a.type === 'confirm') {
      if (!e.repeat) confirm();
      return;
    } else if (a.type === 'cancel') {
      if (!e.repeat) cancel();
      return;
    }
    paint();
  }
  // 키를 뗄 때는 막지 않는다(열기 전에 누른 키를 게임이 놓을 수 있게)

  function open() {
    if (root) return;
    state = createCreatorState(get());
    canCancel = get().created === true;
    window.dispatchEvent(new Event('blur')); // 눌려 있던 게임 키를 놓는다
    build();
    window.addEventListener('keydown', onKey, true);
    preview = createPreview(nodes.canvas, lookOf());
    if (preview) {
      preview.start();
      if (typeof ResizeObserver === 'function') {
        resizeObserver = new ResizeObserver(() => preview?.resize());
        resizeObserver.observe(nodes.canvas);
      }
    } else {
      root.classList.add('no-preview');
    }
    paint();
  }

  function close() {
    if (!root) return;
    window.removeEventListener('keydown', onKey, true);
    resizeObserver?.disconnect();
    resizeObserver = null;
    preview?.dispose();
    preview = null;
    root.remove();
    root = null;
    nodes = null;
  }

  return {
    open,
    close,
    isOpen: () => root !== null,
    // 시험용: 미리보기 선수와 지금 상태
    debug: () => ({ state: state && { ...state }, preview }),
  };
}
