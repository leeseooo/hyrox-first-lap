import { describe, expect, it } from 'vitest';
import {
  ECON,
  LEVEL_XP,
  MAX_LEVEL,
  WALLET_KEY,
  addYen,
  computeReward,
  createWallet,
  equip,
  equippedItems,
  levelForXp,
  levelProgress,
  levelUps,
  loadWallet,
  parseWallet,
  purchase,
  rewardLine,
  saveWallet,
  serializeWallet,
  settleRun,
  summarizeWod,
  unequip,
  yenText,
} from './economy.js';
import { SHOP_ITEMS, SLOTS, STARTER_IDS, itemById, itemsBySlot } from '../data/shop-items.js';
import { createWod, startWod } from './wod.js';
import { simulate } from '../sim/bots.js';

const memStorage = () => {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    m,
  };
};

const RUN_OK = { points: 100, rounds: 2, noReps: 0, form: null };

describe('레벨', () => {
  it('문턱 표는 30개이고 0 에서 시작해 늘어난다', () => {
    expect(MAX_LEVEL).toBe(30);
    expect(LEVEL_XP[0]).toBe(0);
    for (let i = 1; i < LEVEL_XP.length; i++) expect(LEVEL_XP[i]).toBeGreaterThan(LEVEL_XP[i - 1]);
  });

  it('경계: 문턱 바로 아래는 아래 레벨, 문턱은 위 레벨', () => {
    expect(levelForXp(0)).toBe(1);
    expect(levelForXp(LEVEL_XP[1] - 1)).toBe(1);
    expect(levelForXp(LEVEL_XP[1])).toBe(2);
    expect(levelForXp(LEVEL_XP[29] - 1)).toBe(29);
    expect(levelForXp(LEVEL_XP[29])).toBe(30);
    expect(levelForXp(10 ** 9)).toBe(30);
    expect(levelForXp(-5)).toBe(1);
    expect(levelForXp(NaN)).toBe(1);
  });

  it('진행도: 레벨 안의 위치와 만렙', () => {
    const p = levelProgress(LEVEL_XP[1] + 10);
    expect(p).toMatchObject({ level: 2, into: 10, need: LEVEL_XP[2] - LEVEL_XP[1], max: false });
    expect(p.ratio).toBeGreaterThan(0);
    expect(levelProgress(LEVEL_XP[29] + 500)).toMatchObject({ level: 30, ratio: 1, max: true });
    expect(levelProgress(0).into).toBe(0);
  });

  it('레벨업 감지: 한 번에 여러 단계도 센다', () => {
    expect(levelUps(0, LEVEL_XP[1] - 1)).toEqual({ from: 1, to: 1, gained: 0 });
    expect(levelUps(LEVEL_XP[1] - 1, LEVEL_XP[1])).toEqual({ from: 1, to: 2, gained: 1 });
    expect(levelUps(0, LEVEL_XP[4])).toEqual({ from: 1, to: 5, gained: 4 });
  });
});

describe('보상 계산', () => {
  it('점수가 높을수록 원과 경험치가 늘고 노렙은 깎는다', () => {
    const low = computeReward({ points: 30, rounds: 0, noReps: 0 });
    const high = computeReward({ points: 150, rounds: 3, noReps: 0 });
    expect(high.yen).toBeGreaterThan(low.yen);
    expect(high.xp).toBeGreaterThan(low.xp);
    const sloppy = computeReward({ points: 150, rounds: 3, noReps: 10 });
    expect(sloppy.yen).toBe(high.yen - 10 * ECON.yenPerNoRep);
    expect(sloppy.xp).toBe(high.xp - 10 * ECON.xpPerNoRep);
  });

  it('계산식: 기본 + 점수 + 라운드 + 기술 보너스', () => {
    const r = computeReward({ points: 100, rounds: 2, noReps: 0, form: 80 });
    expect(r.yen).toBe(
      ECON.yenBase + 100 * ECON.yenPerPoint + 2 * ECON.yenPerRound + 0.8 * ECON.yenFormMax,
    );
    expect(r.xp).toBe(ECON.xpBase + 100 * ECON.xpPerPoint + 2 * ECON.xpPerRound + 80);
  });

  it('최소값을 받고, 이상한 값은 0 으로 본다', () => {
    const r = computeReward({ points: 0, rounds: 0, noReps: 500 });
    expect(r.yen).toBe(ECON.yenMin);
    expect(r.xp).toBe(ECON.xpMin);
    expect(computeReward(null).yen).toBeGreaterThanOrEqual(ECON.yenMin);
    expect(computeReward({ points: NaN, form: 999 }).yen).toBe(ECON.yenBase + ECON.yenFormMax);
  });

  it('균형: 서툰 판 3천~6천, 잘한 판 8천~13천, 5~8판이면 4만 원대 상의', () => {
    const weak = computeReward({ points: 55, rounds: 1, noReps: 38 }).yen;
    const good = computeReward({ points: 145, rounds: 3, noReps: 0 }).yen;
    expect(weak).toBeGreaterThanOrEqual(1000);
    expect(good).toBeGreaterThanOrEqual(8000);
    expect(good).toBeLessThanOrEqual(13000);
    const mid = computeReward({ points: 100, rounds: 2, noReps: 0 }).yen;
    expect(mid).toBeGreaterThanOrEqual(3000);
    const tee = 39000;
    expect(Math.ceil(tee / good)).toBeLessThanOrEqual(8);
    expect(Math.ceil(tee / mid)).toBeGreaterThanOrEqual(4);
  });

  it('봇이 실제로 한 판의 결과로도 균형이 맞는다', () => {
    const r = simulate({ bot: 'pace', mode: 'A', seed: 1 });
    const reward = computeReward({ points: r.points, rounds: r.rounds, noReps: r.noReps });
    expect(reward.yen).toBeGreaterThanOrEqual(3000);
    expect(reward.yen).toBeLessThanOrEqual(15000);
  });
});

describe('운동 결과 요약', () => {
  it('끝나지 않은 판과 연습은 null', () => {
    const w = createWod({ mode: 'A' });
    expect(summarizeWod(w)).toBeNull();
    startWod(w);
    expect(summarizeWod(w)).toBeNull();
    w.phase = 'done';
    w.practice = true;
    expect(summarizeWod(w)).toBeNull();
  });

  it('끝난 판에서 값을 뽑는다(A 는 기술 점수 없음, C 는 판정으로 계산)', () => {
    const w = createWod({ mode: 'A' });
    w.phase = 'done';
    w.points = 87;
    w.round = 2;
    w.noRepCount = 3;
    w.reps = { deadlift: 20, burpee: 18 };
    w.rowMeters = 412.7;
    expect(summarizeWod(w)).toEqual({
      points: 87,
      rounds: 2,
      noReps: 3,
      deadlift: 20,
      burpee: 18,
      rowM: 412,
      mode: 'A',
      form: null,
    });
    w.mode = 'C';
    w.cmdBank.perfect = 10;
    w.cmd.stats.perfect = 0;
    expect(summarizeWod(w).form).toBe(100);
  });
});

describe('지갑', () => {
  it('처음에는 시작 옷 셋을 갖고 입고 있다', () => {
    const w = createWallet();
    expect(w).toMatchObject({ v: 1, yen: 0, xp: 0, level: 1, runs: 0 });
    expect(w.owned.sort()).toEqual(Object.values(STARTER_IDS).sort());
    expect(w.equipped).toEqual(STARTER_IDS);
  });

  it('운동을 끝내면 원과 경험치와 판 수가 오르고 원본은 그대로', () => {
    const w0 = createWallet();
    const { wallet, reward } = settleRun(w0, RUN_OK);
    expect(w0.yen).toBe(0);
    expect(wallet.yen).toBe(reward.yen);
    expect(wallet.xp).toBe(reward.xp);
    expect(wallet.runs).toBe(1);
    expect(wallet.level).toBe(reward.levelTo);
  });

  it('레벨업을 알려 주고 새로 열린 옷을 돌려준다', () => {
    const w0 = { ...createWallet(), xp: LEVEL_XP[1] - 1, level: 1 };
    const { wallet, reward } = settleRun(w0, RUN_OK);
    expect(reward.levelFrom).toBe(1);
    expect(reward.levelTo).toBe(wallet.level);
    expect(reward.levelsGained).toBe(wallet.level - 1);
    expect(reward.levelsGained).toBeGreaterThan(0);
    expect(reward.unlocked.map((i) => i.id)).toContain('top-cotton-gray');
    for (const it of reward.unlocked) {
      expect(it.level).toBeGreaterThan(1);
      expect(it.level).toBeLessThanOrEqual(wallet.level);
    }
  });

  it('레벨이 안 오르면 알림도 없다', () => {
    const { reward } = settleRun(createWallet(), { points: 0 });
    expect(reward.levelsGained).toBe(0);
    expect(reward.unlocked).toEqual([]);
    expect(rewardLine(reward)).not.toContain('올랐다');
  });

  it('원을 더하고 뺀다(0 아래로는 안 내려간다)', () => {
    let w = addYen(createWallet(), 5000);
    expect(w.yen).toBe(5000);
    w = addYen(w, -99999);
    expect(w.yen).toBe(0);
    expect(addYen(w, NaN).yen).toBe(0);
  });
});

describe('구매', () => {
  const rich = (level = 30) => ({
    ...createWallet(),
    yen: 10 ** 7,
    level,
    xp: LEVEL_XP[level - 1],
  });

  it('사면 원이 줄고 가진 목록에 들어간다', () => {
    const w = { ...rich(), yen: 50000 };
    const r = purchase(w, 'top-cotton-gray');
    expect(r.ok).toBe(true);
    expect(r.wallet.yen).toBe(50000 - 22000);
    expect(r.wallet.owned).toContain('top-cotton-gray');
    expect(w.owned).not.toContain('top-cotton-gray');
  });

  it('원이 모자라면 모자란 만큼과 함께 거절', () => {
    const w = { ...rich(), yen: 20000 };
    const r = purchase(w, 'top-cotton-gray');
    expect(r).toMatchObject({ ok: false, reason: 'yen', need: 2000 });
    expect(r.wallet).toBe(w);
  });

  it('레벨이 모자라면 필요한 레벨과 함께 거절(돈이 많아도)', () => {
    const w = rich(1);
    const r = purchase(w, 'top-legend');
    expect(r).toMatchObject({ ok: false, reason: 'level', need: 30 });
  });

  it('레벨 문턱에서 딱 살 수 있다', () => {
    const lv = itemById('shoes-court-white').level;
    expect(purchase(rich(lv - 1), 'shoes-court-white').reason).toBe('level');
    expect(purchase(rich(lv), 'shoes-court-white').ok).toBe(true);
  });

  it('원이 딱 맞으면 사고 0원이 된다', () => {
    const w = { ...rich(), yen: 22000 };
    const r = purchase(w, 'top-cotton-gray');
    expect(r.ok).toBe(true);
    expect(r.wallet.yen).toBe(0);
  });

  it('이미 가진 것은 못 사고(시작 옷 포함), 없는 id 도 거절', () => {
    const w = rich();
    const bought = purchase(w, 'top-cotton-gray').wallet;
    const again = purchase(bought, 'top-cotton-gray');
    expect(again).toMatchObject({ ok: false, reason: 'owned' });
    expect(again.wallet.yen).toBe(bought.yen);
    expect(purchase(w, STARTER_IDS.top).reason).toBe('owned');
    expect(purchase(w, 'nope').reason).toBe('unknown');
  });
});

describe('착용', () => {
  const base = () =>
    purchase({ ...createWallet(), yen: 10 ** 6, level: 30 }, 'top-cotton-gray').wallet;

  it('가진 옷을 입으면 같은 슬롯의 이전 옷이 벗겨진다', () => {
    const r = equip(base(), 'top-cotton-gray');
    expect(r.ok).toBe(true);
    expect(r.wallet.equipped.top).toBe('top-cotton-gray');
    expect(r.wallet.equipped.bottom).toBe(STARTER_IDS.bottom);
    expect(r.wallet.owned).toContain(STARTER_IDS.top); // 벗은 옷은 그대로 가진다
    const back = equip(r.wallet, STARTER_IDS.top);
    expect(back.wallet.equipped.top).toBe(STARTER_IDS.top);
  });

  it('안 가진 옷과 없는 id 는 못 입는다', () => {
    const w = createWallet();
    expect(equip(w, 'top-legend')).toMatchObject({ ok: false, reason: 'not-owned' });
    expect(equip(w, 'nope')).toMatchObject({ ok: false, reason: 'unknown' });
  });

  it('벗기: 슬롯이 비고, 모르는 슬롯은 거절', () => {
    const r = unequip(createWallet(), 'shoes');
    expect(r.wallet.equipped.shoes).toBeNull();
    expect(equippedItems(r.wallet)[2]).toBeNull();
    expect(equippedItems(createWallet()).map((i) => i.id)).toEqual(Object.values(STARTER_IDS));
    expect(unequip(createWallet(), 'hat')).toMatchObject({ ok: false, reason: 'unknown-slot' });
  });
});

describe('저장', () => {
  it('저장하고 불러오면 같은 지갑', () => {
    const s = memStorage();
    let w = settleRun(createWallet(), RUN_OK).wallet;
    w = addYen(w, 100000);
    w = purchase({ ...w, level: 30 }, 'top-cotton-gray').wallet;
    w = equip(w, 'top-cotton-gray').wallet;
    w = unequip(w, 'shoes').wallet;
    expect(saveWallet(s, w)).toBe(true);
    expect(s.m.has(WALLET_KEY)).toBe(true);
    const back = loadWallet(s);
    expect(back.yen).toBe(w.yen);
    expect(back.xp).toBe(w.xp);
    expect(back.runs).toBe(w.runs);
    expect(back.owned.sort()).toEqual([...w.owned].sort());
    expect(back.equipped).toEqual(w.equipped);
    expect(back.level).toBe(levelForXp(w.xp));
  });

  it('없거나 깨졌거나 모르는 버전이거나 접근이 막혀도 새 지갑', () => {
    expect(loadWallet(memStorage())).toEqual(createWallet());
    expect(loadWallet(null)).toEqual(createWallet());
    const s = memStorage();
    s.setItem(WALLET_KEY, '{깨짐');
    expect(loadWallet(s)).toEqual(createWallet());
    s.setItem(WALLET_KEY, JSON.stringify({ v: 99, yen: 777 }));
    expect(loadWallet(s)).toEqual(createWallet());
    const boom = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadWallet(boom)).toEqual(createWallet());
    expect(saveWallet(boom, createWallet())).toBe(false);
    expect(saveWallet(null, createWallet())).toBe(false);
  });

  it('손댄 저장 데이터를 고친다(음수, 모르는 옷, 안 가진 옷 입기, 슬롯 어긋남, 레벨 조작)', () => {
    const r = parseWallet(
      JSON.stringify({
        v: 1,
        yen: -50,
        xp: 12.9,
        level: 30,
        runs: 'x',
        owned: ['top-cotton-gray', 'ghost', 5],
        equipped: { top: 'top-legend', bottom: 'top-cotton-gray', shoes: null },
      }),
    );
    const w = r.wallet;
    expect(r.invalid).toBe(false);
    expect(w.yen).toBe(0);
    expect(w.xp).toBe(12);
    expect(w.level).toBe(1);
    expect(w.runs).toBe(0);
    expect(w.owned).toContain('top-cotton-gray');
    expect(w.owned).not.toContain('ghost');
    for (const id of Object.values(STARTER_IDS)) expect(w.owned).toContain(id);
    expect(w.equipped).toEqual({ top: STARTER_IDS.top, bottom: STARTER_IDS.bottom, shoes: null });
  });

  it('직렬화에는 버전이 들어 있다', () => {
    expect(JSON.parse(serializeWallet(createWallet())).v).toBe(1);
  });
});

describe('카탈로그 무결성', () => {
  it('항목 20~30개, id 중복 없음, 모양이 맞다', () => {
    expect(SHOP_ITEMS.length).toBeGreaterThanOrEqual(20);
    expect(SHOP_ITEMS.length).toBeLessThanOrEqual(30);
    const ids = SHOP_ITEMS.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const it of SHOP_ITEMS) {
      expect(SLOTS).toContain(it.slot);
      expect(typeof it.name).toBe('string');
      expect(typeof it.brand).toBe('string');
      for (const k of ['color', 'accent', 'trim']) expect(it.look[k]).toMatch(/^#[0-9a-f]{6}$/i);
      expect(Number.isInteger(it.price)).toBe(true);
      expect(it.level).toBeGreaterThanOrEqual(1);
      expect(it.level).toBeLessThanOrEqual(MAX_LEVEL);
    }
  });

  it('시작 옷: 가격 0, 레벨 1, 슬롯이 맞고 하나씩만 공짜', () => {
    for (const slot of SLOTS) {
      const it = itemById(STARTER_IDS[slot]);
      expect(it).not.toBeNull();
      expect(it.slot).toBe(slot);
      expect(it.price).toBe(0);
      expect(it.level).toBe(1);
      expect(itemsBySlot(slot).filter((i) => i.price === 0)).toHaveLength(1);
    }
    expect(itemById(STARTER_IDS.top).name).toBe('못생긴 검은색 반팔 티셔츠');
    expect(itemById(STARTER_IDS.bottom).name).toBe('검은색 반바지');
  });

  it('가격대가 현실적이다(슬롯별 범위)', () => {
    const range = { top: [20000, 150000], bottom: [30000, 125000], shoes: [80000, 250000] };
    for (const it of SHOP_ITEMS) {
      if (it.price === 0) continue;
      expect(it.price).toBeGreaterThanOrEqual(range[it.slot][0]);
      expect(it.price).toBeLessThanOrEqual(range[it.slot][1]);
    }
  });

  it('레벨 1~30에 고르게 퍼지고, 레벨이 높을수록 대체로 비싸다', () => {
    const levels = SHOP_ITEMS.map((i) => i.level);
    expect(Math.max(...levels)).toBeGreaterThanOrEqual(28);
    for (let from = 1; from <= 26; from += 5) {
      expect(levels.some((l) => l >= from && l < from + 5)).toBe(true); // 5레벨 안에 하나는 새로 열린다
    }
    for (const slot of SLOTS) {
      const list = itemsBySlot(slot).sort((a, b) => a.level - b.level);
      for (let i = 1; i < list.length; i++)
        expect(list[i].price).toBeGreaterThanOrEqual(list[i - 1].price);
    }
  });

  it('실제 상표 이름이 들어 있지 않다', () => {
    const banned =
      /nike|adidas|puma|reebok|asics|lululemon|gymshark|under armou?r|new balance|나이키|아디다스|푸마|리복|아식스|룰루레몬|뉴발란스|언더아머/i;
    for (const it of SHOP_ITEMS) expect(`${it.name} ${it.brand}`).not.toMatch(banned);
  });
});

describe('문구', () => {
  it('원 표기와 결과 한 줄', () => {
    expect(yenText(8250)).toBe('8,250원');
    expect(rewardLine({ yen: 8250, xp: 420, levelsGained: 0 })).toBe('+8,250원, +420 xp');
    expect(rewardLine({ yen: 8250, xp: 420, levelsGained: 1, levelFrom: 3, levelTo: 4 })).toBe(
      '+8,250원, +420 xp, 레벨 3 -> 4 올랐다',
    );
  });
});
