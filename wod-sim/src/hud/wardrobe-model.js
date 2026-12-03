// 옷장 화면의 순수 로직: 어떤 줄이 보이는지, 키가 무엇을 하는지, 사기와 입기 결과 문구. DOM, three.js 를 모른다.
// 문구는 한국어이고 가운뎃점과 줄표를 쓰지 않는다. 지갑을 바꾸는 일은 economy.js 의 purchase, equip, unequip 이 한다.
//
// 상태 st = { tab: 'wear' | 'shop', slot: 'top' | 'bottom' | 'shoes', index }  (index 는 목록 안에서 가리키는 줄)
//   입기 탭: 가진 옷(슬롯별)을 입거나 벗는다.   상점 탭: 아직 없는 옷(슬롯별)을 레벨과 원으로 산다.
// 줄 row: { id, name, brand, price, level, color, accent, trim, state, label, reason, locked, canAct }
//   state: 'equipped'(입는 중) | 'owned'(가졌고 안 입음) | 'buy'(살 수 있음) | 'need-level' | 'need-yen'
//   locked 는 레벨이 모자라 잠긴 줄(흐리게 보인다).

import { SHOP_ITEMS, SLOTS, SLOT_LABEL, sortedForShop } from '../data/shop-items.js';
import { equip, levelProgress, owns, purchase, unequip, yenText } from '../core/economy.js';

export const TABS = Object.freeze(['wear', 'shop']);
export const TAB_LABEL = Object.freeze({ wear: '입기', shop: '상점' });
export { SLOTS, SLOT_LABEL };

export const KEY_HINTS = Object.freeze([
  { keys: '위 아래', text: '고르기' },
  { keys: '왼쪽 오른쪽', text: '상의, 하의, 신발' },
  { keys: 'Tab', text: '입기와 상점' },
  { keys: 'Enter', text: '입기, 벗기, 사기' },
  { keys: 'Esc', text: '닫기' },
]);

export const createWardrobeState = () => ({ tab: 'wear', slot: 'top', index: 0 });

// 줄 하나(상태와 문구). 가진 것과 못 가진 것을 모두 다룬다.
export function rowOf(wallet, item) {
  const base = {
    id: item.id,
    name: item.name,
    brand: item.brand,
    price: item.price,
    level: item.level,
    color: item.look.color,
    accent: item.look.accent,
    trim: item.look.trim,
    locked: false,
    reason: '',
  };
  if (owns(wallet, item.id)) {
    const worn = wallet.equipped[item.slot] === item.id;
    return {
      ...base,
      state: worn ? 'equipped' : 'owned',
      label: worn ? '벗기' : '입기',
      reason: worn ? '입는 중' : '',
      canAct: true,
    };
  }
  if (wallet.level < item.level)
    return {
      ...base,
      state: 'need-level',
      label: '잠김',
      reason: `레벨 ${item.level} 부터`,
      locked: true,
      canAct: false,
    };
  if (wallet.yen < item.price)
    return {
      ...base,
      state: 'need-yen',
      label: '원 부족',
      reason: `${yenText(item.price - wallet.yen)} 모자라요`,
      canAct: false,
    };
  return { ...base, state: 'buy', label: '사기', reason: '', canAct: true };
}

// 지금 탭과 슬롯에 보이는 줄들(레벨 낮은 것부터, 같으면 싼 것부터)
export function rowsOf(wallet, tab, slot) {
  const inSlot = SHOP_ITEMS.filter((it) => it.slot === slot);
  const list = inSlot.filter((it) => (tab === 'wear' ? owns(wallet, it.id) : !owns(wallet, it.id)));
  return sortedForShop(list).map((it) => rowOf(wallet, it));
}

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

// index 가 목록 밖으로 나가지 않게
export function fixIndex(st, wallet) {
  const n = rowsOf(wallet, st.tab, st.slot).length;
  return { ...st, index: n === 0 ? 0 : clamp(st.index, 0, n - 1) };
}

// 가리키는 줄(없으면 null)
export function focusedRow(st, wallet) {
  const rows = rowsOf(wallet, st.tab, st.slot);
  return rows[st.index] ?? null;
}

// 탭이나 슬롯을 바꾼다. 줄은 맨 위로.
export const setTab = (st, tab) => (TABS.includes(tab) ? { ...st, tab, index: 0 } : st);
export const setSlot = (st, slot) => (SLOTS.includes(slot) ? { ...st, slot, index: 0 } : st);

// 키 하나. 돌려주는 값: { state, intent } intent: null | 'close' | 'act'
// 위 아래는 줄(끝에서 멈춘다), 왼쪽 오른쪽은 슬롯(끝에서 멈춘다), Tab 은 탭 바꾸기(Shift 는 거꾸로).
export function reduceKey(st, wallet, code, shift = false) {
  switch (code) {
    case 'Escape':
      return { state: st, intent: 'close' };
    case 'Enter':
    case 'NumpadEnter':
      return { state: st, intent: 'act' };
    case 'ArrowUp':
      return { state: fixIndex({ ...st, index: st.index - 1 }, wallet), intent: null };
    case 'ArrowDown':
      return { state: fixIndex({ ...st, index: st.index + 1 }, wallet), intent: null };
    case 'ArrowLeft':
    case 'ArrowRight': {
      const at = SLOTS.indexOf(st.slot) + (code === 'ArrowRight' ? 1 : -1);
      return { state: setSlot(st, SLOTS[clamp(at, 0, SLOTS.length - 1)]), intent: null };
    }
    case 'Tab': {
      const at = TABS.indexOf(st.tab) + (shift ? -1 : 1);
      return { state: setTab(st, TABS[(at + TABS.length) % TABS.length]), intent: null };
    }
    default:
      return { state: st, intent: null };
  }
}

// 지금 가리키는 줄에 대한 행동(입기, 벗기, 사기). 돌려주는 값: { wallet, message, ok, changed }
// 사면 바로 입는다. 막히면 지갑은 그대로이고 message 에 이유가 있다.
export function actOn(st, wallet) {
  const row = focusedRow(st, wallet);
  if (!row) return { wallet, message: '여기에는 아무것도 없어요', ok: false, changed: false };
  if (row.state === 'equipped') {
    const r = unequip(wallet, st.slot);
    return { wallet: r.wallet, message: `${row.name} 벗었어요`, ok: true, changed: true };
  }
  if (row.state === 'owned') {
    const r = equip(wallet, row.id);
    return { wallet: r.wallet, message: `${row.name} 입었어요`, ok: r.ok, changed: r.ok };
  }
  if (row.state === 'need-level')
    return { wallet, message: `레벨 ${row.level} 부터 살 수 있어요`, ok: false, changed: false };
  if (row.state === 'need-yen')
    return { wallet, message: `${row.reason}`, ok: false, changed: false };
  const bought = purchase(wallet, row.id);
  if (!bought.ok) return { wallet, message: '살 수 없어요', ok: false, changed: false };
  const worn = equip(bought.wallet, row.id);
  return {
    wallet: worn.ok ? worn.wallet : bought.wallet,
    message: `${row.name} 샀어요, 바로 입었어요`,
    ok: true,
    changed: true,
  };
}

// 미리보기용 지갑: 가리키는 줄이 입고 있는 것이 아니면 그 옷을 입어 본 모습(구매 전에도). 돌려주는 값: { wallet, trying }
// trying 은 입어 보는 줄(입는 중인 줄을 가리키면 null).
export function previewOf(st, wallet) {
  const row = focusedRow(st, wallet);
  if (!row || row.state === 'equipped') return { wallet, trying: null };
  return {
    wallet: { ...wallet, equipped: { ...wallet.equipped, [st.slot]: row.id } },
    trying: row,
  };
}

// 위쪽 줄: 보유 원, 레벨, 경험치 막대
export function headerOf(wallet) {
  const p = levelProgress(wallet.xp);
  return {
    yen: yenText(wallet.yen),
    level: `레벨 ${p.level}`,
    ratio: p.ratio,
    xp: p.max ? '최고 레벨' : `${p.into} / ${p.need} xp`,
  };
}

// 슬롯 탭 글: "상의 3" 처럼 이 탭에서 그 슬롯에 있는 개수
export function slotTabs(wallet, tab) {
  return SLOTS.map((slot) => ({
    slot,
    label: SLOT_LABEL[slot],
    count: rowsOf(wallet, tab, slot).length,
  }));
}

// 입고 있는 옷 이름 세 줄(미리보기 옆 요약)
export function wornSummary(wallet) {
  return SLOTS.map((slot) => {
    const it = SHOP_ITEMS.find((i) => i.id === wallet.equipped[slot]);
    return { slot, label: SLOT_LABEL[slot], name: it ? it.name : '기본 옷' };
  });
}
