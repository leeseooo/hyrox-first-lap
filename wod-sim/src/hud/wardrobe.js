// 옷장 화면: 집의 옷장 앞에서 E 를 누르면 열린다. 입기 탭(가진 옷 입고 벗기)과 상점 탭(레벨과 원으로 사기).
// 오른쪽(좁은 폭에서는 위)에 선수 미리보기가 돌고, 가리킨 옷은 사기 전에도 입어 본 모습으로 보인다.
// 줄을 고르고 누르는 규칙은 wardrobe-model.js(순수)가 하고, 여기는 DOM 과 키 가로채기만 한다.
// 열려 있는 동안 키는 모두 여기서 끝낸다: window 캡처 단계에서 가로채 게임의 keydown 으로 새지 않는다.
// 단추는 tabindex -1 이고 눌린 뒤 blur 한다(스페이스, Enter 가 단추를 다시 누르지 않게).
//
// const wardrobe = createWardrobe({ getWallet, setWallet, getProfile, onClose })
//   getWallet(), getProfile(): 지금 값. setWallet(next): 바뀐 지갑을 저장하고 게임 선수에도 입힌다.
// wardrobe.open() / close() / isOpen() / debug()
import { lookFrom } from '../core/player-look.js';
import { createPreview } from './creator-preview.js';
import {
  KEY_HINTS,
  TABS,
  TAB_LABEL,
  actOn,
  createWardrobeState,
  fixIndex,
  focusedRow,
  headerOf,
  previewOf,
  reduceKey,
  rowsOf,
  setSlot,
  setTab,
  slotTabs,
  wornSummary,
} from './wardrobe-model.js';
import { yenText } from '../core/economy.js';

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function button(cls, text, onClick) {
  const b = el('button', cls, text);
  b.type = 'button';
  b.tabIndex = -1;
  b.addEventListener('click', () => {
    onClick();
    b.blur();
  });
  return b;
}

export function createWardrobe({ getWallet, setWallet, getProfile, onClose, onRecreate }) {
  let root = null;
  let nodes = null;
  let state = createWardrobeState();
  let preview = null;
  let resizeObserver = null;
  let message = '';

  function build() {
    root = el('div', 'wr');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', '옷장');
    const panel = el('div', 'wr-panel');

    const head = el('div', 'wr-head');
    const title = el('h2', 'wr-title', '옷장');
    const yen = el('div', 'wr-yen');
    const lv = el('div', 'wr-lv');
    const xp = el('div', 'wr-xp');
    const xpFill = el('div', 'wr-xp-fill');
    xp.append(xpFill);
    const xpText = el('div', 'wr-xp-text');
    head.append(title, yen, lv, xp, xpText);

    const body = el('div', 'wr-body');
    const main = el('div', 'wr-main');
    const tabs = el('div', 'wr-tabs');
    const slots = el('div', 'wr-slots');
    const list = el('div', 'wr-list');
    const msg = el('div', 'wr-msg');
    msg.setAttribute('aria-live', 'polite');
    main.append(tabs, slots, list, msg);

    const side = el('div', 'wr-side');
    const canvas = el('canvas', 'wr-canvas');
    const trying = el('div', 'wr-trying');
    const worn = el('div', 'wr-worn');
    side.append(canvas, trying, worn);
    body.append(main, side);

    const foot = el('div', 'wr-foot');
    const hints = el('div', 'wr-hints');
    for (const h of KEY_HINTS) {
      const s = el('span', 'wr-hint');
      s.append(el('b', '', h.keys), document.createTextNode(` ${h.text}`));
      hints.append(s);
    }
    foot.append(hints);
    if (onRecreate) {
      foot.append(
        button('wr-close wr-recreate', '캐릭터 다시 만들기', () => {
          close();
          onRecreate();
        }),
      );
    }
    foot.append(button('wr-close', '닫기', close));

    panel.append(head, body, foot);
    root.append(panel);
    document.body.append(root);
    nodes = { yen, lv, xpFill, xpText, tabs, slots, list, msg, canvas, trying, worn };
  }

  function paintHead(wallet) {
    const h = headerOf(wallet);
    nodes.yen.textContent = h.yen;
    nodes.lv.textContent = h.level;
    nodes.xpFill.style.width = `${Math.round(h.ratio * 100)}%`;
    nodes.xpText.textContent = h.xp;
  }

  function paintTabs(wallet) {
    nodes.tabs.replaceChildren(
      ...TABS.map((t) => {
        const b = button(`wr-tab${state.tab === t ? ' on' : ''}`, TAB_LABEL[t], () => {
          state = setTab(state, t);
          message = '';
          paint();
        });
        return b;
      }),
    );
    nodes.slots.replaceChildren(
      ...slotTabs(wallet, state.tab).map((s) =>
        button(`wr-slot${state.slot === s.slot ? ' on' : ''}`, `${s.label} ${s.count}`, () => {
          state = setSlot(state, s.slot);
          message = '';
          paint();
        }),
      ),
    );
  }

  function rowNode(row, i) {
    const li = el('div', `wr-item ${row.state}${i === state.index ? ' on' : ''}`);
    li.dataset.id = row.id;
    const sw = el('span', 'wr-swatch');
    sw.style.background = row.color;
    sw.style.borderColor = row.trim ?? row.color;
    const text = el('div', 'wr-itext');
    text.append(el('div', 'wr-name', row.name), el('div', 'wr-brand', row.brand));
    const meta = el('div', 'wr-meta');
    meta.append(el('span', 'wr-price', row.price > 0 ? yenText(row.price) : '무료'));
    if (row.state !== 'need-level') meta.append(el('span', 'wr-need', `레벨 ${row.level}`)); // 잠긴 줄은 아래 이유가 같은 말
    if (row.reason) meta.append(el('span', 'wr-reason', row.reason));
    const act = button(`wr-act ${row.canAct ? 'can' : 'no'}`, row.label, () => {
      state = { ...state, index: i };
      act1();
    });
    li.addEventListener('click', (e) => {
      if (e.target.closest('.wr-act')) return;
      state = { ...state, index: i };
      paint();
    });
    li.append(sw, text, meta, act);
    return li;
  }

  function paintList(wallet) {
    const rows = rowsOf(wallet, state.tab, state.slot);
    if (rows.length === 0) {
      nodes.list.replaceChildren(
        el(
          'div',
          'wr-empty',
          state.tab === 'wear' ? '입을 옷이 없어요' : '살 수 있는 옷을 모두 샀어요',
        ),
      );
    } else {
      nodes.list.replaceChildren(...rows.map(rowNode));
      nodes.list.querySelector('.wr-item.on')?.scrollIntoView?.({ block: 'nearest' });
    }
    nodes.msg.textContent = message;
  }

  function paintPreview(wallet) {
    const p = previewOf(state, wallet);
    preview?.setLook(lookFrom(getProfile(), p.wallet));
    nodes.trying.textContent = p.trying ? `입어 보는 중: ${p.trying.name}` : '';
    nodes.trying.classList.toggle('on', Boolean(p.trying));
    nodes.worn.replaceChildren(
      ...wornSummary(wallet).map((w) => {
        const line = el('div', 'wr-worn-line');
        line.append(el('span', 'wr-worn-slot', w.label), el('span', 'wr-worn-name', w.name));
        return line;
      }),
    );
  }

  function paint() {
    if (!root) return;
    const wallet = getWallet();
    state = fixIndex(state, wallet);
    paintHead(wallet);
    paintTabs(wallet);
    paintList(wallet);
    paintPreview(wallet);
  }

  // 가리킨 줄에 대한 행동(입기, 벗기, 사기)
  function act1() {
    const r = actOn(state, getWallet());
    message = r.message;
    if (r.changed) setWallet(r.wallet);
    paint();
  }

  function onKey(e) {
    e.stopImmediatePropagation();
    if (e.ctrlKey || e.metaKey || e.altKey) return; // 브라우저 단축키는 그대로 둔다
    e.preventDefault();
    const wallet = getWallet();
    const r = reduceKey(state, wallet, e.code, e.shiftKey);
    if (r.intent === 'close') {
      if (!e.repeat) close();
      return;
    }
    if (r.intent === 'act') {
      if (!e.repeat) act1();
      return;
    }
    if (r.state !== state)
      message = r.state.tab !== state.tab || r.state.slot !== state.slot ? '' : message;
    state = r.state;
    paint();
  }

  function open() {
    if (root) return;
    state = createWardrobeState();
    message = '';
    window.dispatchEvent(new Event('blur')); // 눌려 있던 게임 키를 놓는다
    build();
    window.addEventListener('keydown', onKey, true);
    preview = createPreview(nodes.canvas, lookFrom(getProfile(), getWallet()));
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
    onClose?.();
  }

  return {
    open,
    close,
    isOpen: () => root !== null,
    // 시험용: 지금 상태와 가리키는 줄
    debug: () => ({ state: { ...state }, row: focusedRow(state, getWallet()), message, preview }),
  };
}
