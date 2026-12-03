import { describe, expect, it } from 'vitest';
import { createWallet, equip, purchase } from '../core/economy.js';
import { SHOP_ITEMS, SLOTS } from '../data/shop-items.js';
import {
  actOn,
  createWardrobeState,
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

const wallet = (over = {}) => ({ ...createWallet(), ...over });
const st = (over = {}) => ({ ...createWardrobeState(), ...over });

describe('줄 목록', () => {
  it('새 사용자의 입기 탭은 시작 옷 한 벌씩이고 모두 입는 중이다', () => {
    const w = createWallet();
    for (const slot of SLOTS) {
      const rows = rowsOf(w, 'wear', slot);
      expect(rows).toHaveLength(1);
      expect(rows[0].state).toBe('equipped');
      expect(rows[0].label).toBe('벗기');
    }
  });

  it('상점 탭은 못 가진 것만 레벨 낮은 순, 같으면 싼 순이다', () => {
    const rows = rowsOf(createWallet(), 'shop', 'top');
    expect(rows.find((r) => r.id === 'top-basic-black')).toBeUndefined();
    for (let i = 1; i < rows.length; i += 1) {
      const a = rows[i - 1];
      const b = rows[i];
      expect(a.level < b.level || (a.level === b.level && a.price <= b.price)).toBe(true);
    }
  });

  it('원이 모자라면 사기가 막히고 모자란 만큼을 보여 준다', () => {
    const w = wallet({ level: 30, yen: 1000 });
    const r = rowsOf(w, 'shop', 'top')[0];
    expect(r.state).toBe('need-yen');
    expect(r.canAct).toBe(false);
    expect(r.reason).toContain(`${(r.price - 1000).toLocaleString('en-US')}원`);
    expect(r.locked).toBe(false);
  });

  it('레벨이 모자라면 잠겨서 흐리게(locked) 표시한다', () => {
    const w = wallet({ level: 1, yen: 9_999_999 });
    const rows = rowsOf(w, 'shop', 'top');
    const locked = rows.filter((r) => r.state === 'need-level');
    expect(locked.length).toBeGreaterThan(0);
    for (const r of locked) {
      expect(r.locked).toBe(true);
      expect(r.canAct).toBe(false);
      expect(r.reason).toBe(`레벨 ${r.level} 부터`);
    }
  });

  it('레벨도 원도 되면 살 수 있다', () => {
    const w = wallet({ level: 30, yen: 9_999_999 });
    for (const r of rowsOf(w, 'shop', 'shoes')) {
      expect(r.state).toBe('buy');
      expect(r.canAct).toBe(true);
    }
  });

  it('산 옷은 상점에서 사라지고 입기 탭에 나타난다', () => {
    const w = purchase(wallet({ level: 30, yen: 9_999_999 }), 'top-dryfit-navy').wallet;
    expect(rowsOf(w, 'shop', 'top').some((r) => r.id === 'top-dryfit-navy')).toBe(false);
    const wear = rowsOf(w, 'wear', 'top');
    expect(wear.map((r) => r.id)).toContain('top-dryfit-navy');
    expect(wear.find((r) => r.id === 'top-dryfit-navy').state).toBe('owned');
  });

  it('카탈로그의 모든 옷이 입기 또는 상점 둘 중 하나에 한 번만 나온다', () => {
    const w = wallet({ level: 30, yen: 0 });
    const seen = [];
    for (const slot of SLOTS) {
      for (const tab of ['wear', 'shop']) seen.push(...rowsOf(w, tab, slot).map((r) => r.id));
    }
    expect(seen.sort()).toEqual(SHOP_ITEMS.map((i) => i.id).sort());
  });
});

describe('키', () => {
  const w = wallet({ level: 30, yen: 9_999_999 });

  it('위 아래는 줄을 옮기고 끝에서 멈춘다', () => {
    let s = st({ tab: 'shop' });
    s = reduceKey(s, w, 'ArrowUp').state;
    expect(s.index).toBe(0);
    s = reduceKey(s, w, 'ArrowDown').state;
    expect(s.index).toBe(1);
    const n = rowsOf(w, 'shop', 'top').length;
    for (let i = 0; i < n + 3; i += 1) s = reduceKey(s, w, 'ArrowDown').state;
    expect(s.index).toBe(n - 1);
  });

  it('왼쪽 오른쪽은 슬롯을 옮기고 줄을 맨 위로 돌린다', () => {
    let s = st({ index: 0, tab: 'shop' });
    s = reduceKey(s, w, 'ArrowDown').state;
    s = reduceKey(s, w, 'ArrowRight').state;
    expect([s.slot, s.index]).toEqual(['bottom', 0]);
    s = reduceKey(s, w, 'ArrowRight').state;
    s = reduceKey(s, w, 'ArrowRight').state;
    expect(s.slot).toBe('shoes');
    s = reduceKey(s, w, 'ArrowLeft').state;
    expect(s.slot).toBe('bottom');
    expect(reduceKey(st(), w, 'ArrowLeft').state.slot).toBe('top');
  });

  it('Tab 은 입기와 상점을 오간다', () => {
    let s = reduceKey(st(), w, 'Tab').state;
    expect(s.tab).toBe('shop');
    s = reduceKey(s, w, 'Tab', true).state;
    expect(s.tab).toBe('wear');
  });

  it('Esc 는 닫기, Enter 는 행동이고 그 밖의 키는 아무 일 없다', () => {
    expect(reduceKey(st(), w, 'Escape').intent).toBe('close');
    expect(reduceKey(st(), w, 'Enter').intent).toBe('act');
    const r = reduceKey(st(), w, 'KeyW');
    expect(r.intent).toBeNull();
    expect(r.state).toEqual(st());
  });

  it('모르는 탭과 슬롯은 무시한다', () => {
    expect(setTab(st(), 'x')).toEqual(st());
    expect(setSlot(st(), 'hat')).toEqual(st());
  });
});

describe('행동', () => {
  it('원이 모자라면 못 사고 지갑은 그대로, 이유를 알려 준다', () => {
    const w = wallet({ level: 30, yen: 100 });
    const r = actOn(st({ tab: 'shop' }), w);
    expect(r.ok).toBe(false);
    expect(r.wallet).toBe(w);
    expect(r.message).toContain('모자라요');
  });

  it('레벨이 모자라면 못 산다', () => {
    const w = wallet({ level: 1, yen: 9_999_999 });
    const rows = rowsOf(w, 'shop', 'top');
    const at = rows.findIndex((r) => r.state === 'need-level');
    const r = actOn(st({ tab: 'shop', index: at }), w);
    expect(r.ok).toBe(false);
    expect(r.wallet).toBe(w);
    expect(r.message).toContain('레벨');
  });

  it('사면 원이 깎이고 바로 입는다', () => {
    const w = wallet({ level: 30, yen: 100_000 });
    const row = rowsOf(w, 'shop', 'top')[0];
    const r = actOn(st({ tab: 'shop' }), w);
    expect(r.ok).toBe(true);
    expect(r.wallet.yen).toBe(100_000 - row.price);
    expect(r.wallet.owned).toContain(row.id);
    expect(r.wallet.equipped.top).toBe(row.id);
    expect(r.message).toContain('샀어요');
    expect(w.yen).toBe(100_000); // 원본은 그대로
  });

  it('가진 옷은 입고, 입는 중이면 벗는다', () => {
    let w = purchase(wallet({ level: 30, yen: 9_999_999 }), 'top-dryfit-navy').wallet;
    const rows = rowsOf(w, 'wear', 'top');
    const at = rows.findIndex((r) => r.id === 'top-dryfit-navy');
    const on = actOn(st({ index: at }), w);
    expect(on.wallet.equipped.top).toBe('top-dryfit-navy');
    w = on.wallet;
    const off = actOn(st({ index: at }), w);
    expect(off.wallet.equipped.top).toBeNull();
    expect(off.message).toContain('벗었어요');
  });

  it('빈 목록에서는 아무 일도 없다', () => {
    const w = wallet({ level: 30, yen: 9_999_999 });
    let all = w;
    for (const it of SHOP_ITEMS) if (it.slot === 'top') all = purchase(all, it.id).wallet ?? all;
    const r = actOn(st({ tab: 'shop' }), all);
    expect(r.ok).toBe(false);
    expect(r.changed).toBe(false);
  });
});

describe('입어 보기와 머리글', () => {
  it('상점에서 가리킨 옷을 입어 본 모습의 지갑을 준다(진짜 지갑은 그대로)', () => {
    const w = wallet({ level: 30, yen: 0 });
    const s = st({ tab: 'shop' });
    const p = previewOf(s, w);
    const row = focusedRow(s, w);
    expect(p.trying.id).toBe(row.id);
    expect(p.wallet.equipped.top).toBe(row.id);
    expect(w.equipped.top).toBe('top-basic-black');
  });

  it('입는 중인 줄을 가리키면 입어 보기가 없다', () => {
    const w = createWallet();
    expect(previewOf(st(), w).trying).toBeNull();
  });

  it('머리글에 원, 레벨, 경험치 진행이 있다', () => {
    const h = headerOf(wallet({ yen: 12345, xp: 280 }));
    expect(h.yen).toBe('12,345원');
    expect(h.level).toBe('레벨 2');
    expect(h.ratio).toBe(0);
    expect(h.xp).toContain('xp');
    expect(headerOf(wallet({ xp: 999999 })).xp).toBe('최고 레벨');
  });

  it('슬롯 탭 개수와 입은 옷 요약', () => {
    const w = createWallet();
    expect(slotTabs(w, 'wear').map((t) => t.count)).toEqual([1, 1, 1]);
    expect(wornSummary(w).map((x) => x.label)).toEqual(['상의', '하의', '신발']);
    const dressed = equip(
      purchase(wallet({ level: 30, yen: 9_999_999 }), 'top-dryfit-navy').wallet,
      'top-dryfit-navy',
    ).wallet;
    expect(wornSummary(dressed)[0].name).toBe('드라이핏 기능성 반팔');
  });
});
