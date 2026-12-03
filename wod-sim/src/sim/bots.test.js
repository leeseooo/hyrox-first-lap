import { describe, expect, it } from 'vitest';
import { compare, createBot, mulberry32, simulate, SPAM_PERIODS } from './bots.js';

const SEEDS = [1, 2];

describe('bots: 시드 고정', () => {
  it('mulberry32 는 같은 시드에서 같은 수열을 낸다', () => {
    const a = mulberry32(5);
    const b = mulberry32(5);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(mulberry32(6)()).not.toBe(mulberry32(5)());
  });

  it('같은 봇과 시드는 같은 점수를 낸다', () => {
    for (const mode of ['A', 'B']) {
      expect(simulate({ bot: 'pace', mode, seed: 1 }).points).toBe(
        simulate({ bot: 'pace', mode, seed: 1 }).points,
      );
    }
  });

  it('봇은 키를 누르는 시각만 정하고 코어 안을 건드리지 않는다', () => {
    const bot = createBot('spam', { seed: 1 });
    const seen = new Set();
    for (let i = 0; i < 60; i += 1) seen.add(bot.think({ clock: { t: i / 60 } }));
    expect(seen.has(true) && seen.has(false)).toBe(true);
  });
});

describe('bots: 연타 방지(수락 기준)', () => {
  const result = compare({ seeds: SEEDS, kinds: ['pace', 'spam'] });

  it.each(['A', 'B'])('후보 %s: 스팸 봇은 페이스 봇보다 10% 넘게 낮다', (mode) => {
    const pace = result[mode].pace.mean;
    const spam = result[mode].spam.mean;
    expect(pace).toBeGreaterThan(100); // 페이스 봇이 판을 제대로 돈다
    expect(spam).toBeLessThan(pace * 0.9);
  });

  it('스팸 봇은 박자를 바꿔 봐도 어느 박자에서도 페이스 봇을 못 따라온다', () => {
    for (const mode of ['A', 'B']) {
      for (const p of SPAM_PERIODS) {
        expect(result[mode].spam.byPeriod[p]).toBeLessThan(result[mode].pace.mean * 0.9);
      }
    }
  });

  it('후보 B 에서 막대 앞쪽만 노리는 봇은 노렙이 쌓여 점수가 낮다', () => {
    const pace = simulate({ bot: 'pace', mode: 'B', seed: 1 });
    const early = simulate({ bot: 'early', mode: 'B', seed: 1 });
    expect(early.points).toBeLessThan(pace.points * 0.5);
    expect(early.noReps).toBeGreaterThan(pace.noReps);
  });
});

describe('bots: 정상 입력의 점수대', () => {
  it('두 후보 모두 정확히 입력하면 12분에 100점 넘게 낸다(한 라운드 40점)', () => {
    for (const mode of ['A', 'B']) {
      for (const bot of ['pace', 'rush']) {
        const r = simulate({ bot, mode, seed: 1 });
        expect(r.points).toBeGreaterThan(100);
        expect(r.points).toBeLessThan(240); // 체력 없이 한 라운드 2분보다 빠를 수 없다
      }
    }
  });

  it('쉬지 않고 몰아치는 봇은 W 가 바닥난 시간이 길다(체력 전략의 신호)', () => {
    const rush = simulate({ bot: 'rush', mode: 'A', seed: 1 });
    const pace = simulate({ bot: 'pace', mode: 'A', seed: 1 });
    expect(rush.depletedSec).toBeGreaterThan(pace.depletedSec);
  });
});
