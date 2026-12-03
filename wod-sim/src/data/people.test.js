import { describe, expect, it } from 'vitest';
import { ALL_NPCS, DOG, PEOPLE, getNpc } from './people.js';

const byId = (id) => PEOPLE.find((p) => p.id === id);

describe('NPC 설정 값', () => {
  it('사람 넷과 강아지 한 마리다', () => {
    expect(PEOPLE).toHaveLength(4);
    expect(ALL_NPCS).toHaveLength(5);
    expect(DOG.kind).toBe('dog');
    expect(new Set(ALL_NPCS.map((n) => n.id)).size).toBe(5);
  });

  it('키가 설정과 맞는다', () => {
    expect(byId('seungwoo').height).toBeGreaterThanOrEqual(1.8);
    expect(byId('jeonga').height).toBeCloseTo(1.5, 1);
    expect(byId('sanghyun').height).toBeCloseTo(1.7, 1);
    expect(byId('chaewon').height).toBeGreaterThan(1.55);
    expect(byId('chaewon').height).toBeLessThan(1.75);
  });

  it('역할과 성별이 설정과 맞는다', () => {
    expect(byId('seungwoo').sex).toBe('m');
    expect(byId('jeonga').sex).toBe('f');
    expect(byId('sanghyun').role).toBe('coach');
    expect(byId('chaewon').role).toBe('owner');
    expect(DOG.owner).toBe('chaewon');
  });

  it('체형이 설정과 맞는다', () => {
    const seungwoo = byId('seungwoo');
    const jeonga = byId('jeonga');
    expect(seungwoo.body.shoulderW).toBeGreaterThan(jeonga.body.shoulderW);
    expect(seungwoo.body.legT).toBeGreaterThan(jeonga.body.legT);
  });

  it('네 명의 옷 색이 서로 다르다', () => {
    const colors = PEOPLE.map((p) => p.outfit.top.color);
    expect(new Set(colors).size).toBe(4);
  });

  it('머리 모양이 서로 구분된다', () => {
    const kinds = new Set(PEOPLE.map((p) => p.hair.kind));
    expect(kinds.size).toBeGreaterThanOrEqual(3);
    expect(byId('sanghyun').hair.kind).toBe('slick');
  });

  it('getNpc 가 id 로 찾는다', () => {
    expect(getNpc('cashew')).toBe(DOG);
    expect(getNpc('없는사람')).toBeNull();
  });
});
