import { describe, expect, it } from 'vitest';
import { createWallet, equip, purchase, unequip } from './economy.js';
import { hexToInt, lookFrom } from './player-look.js';
import { DEFAULT_LOOK, normalizeLook } from '../render/player/look.js';
import { SHOP_ITEMS, STARTER_IDS, itemById } from '../data/shop-items.js';

const rich = (level = 30) => ({ ...createWallet(), yen: 9_999_999, level });

describe('hexToInt', () => {
  it('16진 색 문자열을 숫자로 바꾼다', () => {
    expect(hexToInt('#1f3a5f')).toBe(0x1f3a5f);
    expect(hexToInt('#FFFFFF')).toBe(0xffffff);
  });
  it('형식이 틀리면 null', () => {
    expect(hexToInt('red')).toBeNull();
    expect(hexToInt('#fff')).toBeNull();
    expect(hexToInt(undefined)).toBeNull();
  });
});

describe('lookFrom', () => {
  it('새 사용자는 시작 옷(검은 반팔, 검은 반바지, 흰 운동화)이다', () => {
    const L = lookFrom({ sex: 'male' }, createWallet());
    expect(L.sex).toBe('male');
    for (const id of Object.values(STARTER_IDS)) {
      const it = itemById(id);
      expect(L[it.slot].color).toBe(hexToInt(it.look.color));
    }
  });

  it('프로필 없이도 돈다(기본 외모)', () => {
    const L = lookFrom(null, createWallet());
    expect(L.sex).toBe(DEFAULT_LOOK.sex);
    expect(L.skin).toBe(DEFAULT_LOOK.skin);
    expect(L.hair.style).toBe(DEFAULT_LOOK.hair.style);
  });

  it('프로필의 성별, 피부, 머리를 그대로 옮긴다', () => {
    const L = lookFrom(
      { sex: 'female', skin: 0x8d5a3b, hair: { style: 'bob', color: 0x112233 } },
      createWallet(),
    );
    expect(L.sex).toBe('female');
    expect(L.skin).toBe(0x8d5a3b);
    expect(L.hair).toEqual({ style: 'bob', color: 0x112233 });
  });

  it('외모 칸이 빠지면 look.js 기본값이다', () => {
    const L = lookFrom({ sex: 'female' }, createWallet());
    expect(L.skin).toBe(DEFAULT_LOOK.skin);
    expect(L.hair.style).toBe(DEFAULT_LOOK.hair.style);
  });

  it('입은 옷의 색이 슬롯마다 들어간다(신발은 밑창이 trim)', () => {
    let w = rich();
    for (const id of ['top-dryfit-navy', 'bottom-gray-short', 'shoes-lifter-red']) {
      w = equip(purchase(w, id).wallet, id).wallet;
    }
    const top = SHOP_ITEMS.find((i) => i.id === 'top-dryfit-navy');
    const shoes = SHOP_ITEMS.find((i) => i.id === 'shoes-lifter-red');
    const L = lookFrom({ sex: 'male' }, w);
    expect(L.top.color).toBe(hexToInt(top.look.color));
    expect(L.top.accent).toBe(hexToInt(top.look.trim));
    expect(L.shoes.color).toBe(hexToInt(shoes.look.color));
    expect(L.shoes.sole).toBe(hexToInt(shoes.look.trim));
    const bottom = SHOP_ITEMS.find((i) => i.id === 'bottom-gray-short');
    expect(L.bottom.color).toBe(hexToInt(bottom.look.color));
  });

  it('모든 카탈로그 옷이 숫자 색으로 바뀐다', () => {
    for (const it of SHOP_ITEMS) {
      const w = { ...createWallet(), equipped: { top: null, bottom: null, shoes: null } };
      w.equipped[it.slot] = it.id;
      const L = lookFrom({}, w);
      expect(L[it.slot].color).toBe(hexToInt(it.look.color));
    }
  });

  it('슬롯을 벗으면 기본 옷으로 돌아간다', () => {
    let w = rich();
    w = equip(purchase(w, 'top-dryfit-navy').wallet, 'top-dryfit-navy').wallet;
    expect(lookFrom({}, w).top.color).not.toBe(DEFAULT_LOOK.top.color);
    w = unequip(w, 'top').wallet;
    const L = lookFrom({}, w);
    expect(L.top).toEqual(normalizeLook().top);
  });

  it('슬롯이 다른 옷 id 는 무시한다', () => {
    const w = {
      ...createWallet(),
      equipped: { top: 'shoes-basic-white', bottom: null, shoes: null },
    };
    expect(lookFrom({}, w).top).toEqual(normalizeLook().top);
  });

  it('입력을 바꾸지 않는다', () => {
    const profile = Object.freeze({
      sex: 'male',
      hair: Object.freeze({ style: 'buzz', color: 1 }),
    });
    const w = createWallet();
    const before = JSON.stringify(w);
    lookFrom(profile, w);
    expect(JSON.stringify(w)).toBe(before);
  });
});
