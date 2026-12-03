import { describe, expect, it } from 'vitest';
import { WOD_WEIGHTS, RECOMMEND_TUNE } from '../data/wod-weights.js';
import { createStamina, TUNE as ST } from './stamina.js';
import { planForTarget, totalLb } from './plates.js';
import {
  HISTORY_KEY,
  appendLift,
  barbellExercises,
  fixedLb,
  goalOptions,
  liftEntryOf,
  loadLiftHistory,
  normalizeHistory,
  optionText,
  readinessOf,
  recommendLb,
  saveLiftHistory,
} from './wod-weights.js';

const memoryStorage = (init = {}) => {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    m,
  };
};
const tired = (f) => {
  const st = createStamina();
  for (const k of Object.keys(st.fatigue)) st.fatigue[k] = f;
  return st;
};

describe('Rx 와 Scaled 기준', () => {
  it('성별에 따라 고정값이 나온다', () => {
    expect(fixedLb('deadlift', 'male', 'rx')).toBe(225);
    expect(fixedLb('deadlift', 'female', 'rx')).toBe(155);
    expect(fixedLb('deadlift', 'male', 'scaled')).toBe(155);
    expect(fixedLb('deadlift', 'female', 'scaled')).toBe(105);
  });

  it('모르는 성별은 남성 기준, 모르는 운동과 종류는 null', () => {
    expect(fixedLb('deadlift', 'x', 'rx')).toBe(225);
    expect(fixedLb('burpee', 'male', 'rx')).toBeNull();
    expect(fixedLb('deadlift', 'male', 'recommend')).toBeNull();
  });

  it('표의 모든 무게는 5 lb 의 배수이고 Scaled 는 Rx 보다 가볍다', () => {
    for (const row of Object.values(WOD_WEIGHTS)) {
      for (const sex of ['male', 'female']) {
        expect(row.rx[sex] % 5).toBe(0);
        expect(row.scaled[sex] % 5).toBe(0);
        expect(row.scaled[sex]).toBeLessThan(row.rx[sex]);
      }
    }
  });

  it('바벨 운동은 표에 있는 것만 나온다', () => {
    expect(barbellExercises(['deadlift', 'burpee', 'rowing'])).toEqual(['deadlift']);
  });
});

describe('준비도', () => {
  it('막 시작한 체력은 1, 지칠수록 작아진다', () => {
    expect(readinessOf(createStamina())).toBe(1);
    expect(readinessOf(null)).toBe(1);
    expect(readinessOf(tired(0.5))).toBeLessThan(readinessOf(tired(0.2)));
    expect(readinessOf(tired(1))).toBeGreaterThanOrEqual(0);
  });

  it('W 가 바닥나면 줄어든다', () => {
    const st = createStamina();
    st.W = ST.wMax / 2;
    expect(readinessOf(st)).toBeCloseTo(0.75, 10);
  });
});

describe('추천 무게', () => {
  it('기록이 없고 온전한 체력이면 Scaled 와 Rx 의 가운데(5 lb 반올림)', () => {
    expect(recommendLb({ exId: 'deadlift', sex: 'male', st: createStamina() })).toBe(190);
    expect(recommendLb({ exId: 'deadlift', sex: 'female' })).toBe(130);
  });

  it('지치면 내려가되 Scaled 의 floorFrac 아래로는 안 간다', () => {
    const a = recommendLb({ exId: 'deadlift', sex: 'male', st: tired(0.3) });
    const b = recommendLb({ exId: 'deadlift', sex: 'male', st: tired(1) });
    expect(a).toBeLessThan(190);
    expect(b).toBeLessThanOrEqual(a);
    expect(b).toBeGreaterThanOrEqual(Math.round((155 * RECOMMEND_TUNE.floorFrac) / 5) * 5);
  });

  it('지난 기록을 해냈으면 올리고 못 했으면 내린다(Rx 가 상한)', () => {
    const h = (lb, done) => [{ ex: 'deadlift', lb, done }];
    expect(recommendLb({ exId: 'deadlift', sex: 'male', history: h(185, true) })).toBe(195);
    expect(recommendLb({ exId: 'deadlift', sex: 'male', history: h(185, false) })).toBe(175);
    expect(recommendLb({ exId: 'deadlift', sex: 'male', history: h(225, true) })).toBe(225);
    expect(recommendLb({ exId: 'deadlift', sex: 'female', history: h(45, false) })).toBe(65);
  });

  it('가장 최근 기록만 보고 다른 운동 기록은 무시한다', () => {
    const history = [
      { ex: 'deadlift', lb: 155, done: true },
      { ex: 'other', lb: 999, done: true },
      { ex: 'deadlift', lb: 205, done: false },
    ];
    expect(recommendLb({ exId: 'deadlift', sex: 'male', history })).toBe(195);
  });

  it('결과는 늘 5 lb 의 배수이고 Rx 이하다', () => {
    for (const f of [0, 0.13, 0.4, 0.8, 1]) {
      for (const lb of [65, 135, 175, 300]) {
        for (const done of [true, false]) {
          const r = recommendLb({
            exId: 'deadlift',
            sex: 'male',
            st: tired(f),
            history: [{ ex: 'deadlift', lb, done }],
          });
          expect(r % 5).toBe(0);
          expect(r).toBeLessThanOrEqual(225);
          expect(r).toBeGreaterThanOrEqual(45);
        }
      }
    }
  });

  it('표에 없는 운동은 null', () => {
    expect(recommendLb({ exId: 'rowing', sex: 'male' })).toBeNull();
  });

  it('추천 무게는 원판으로 만들 수 있다', () => {
    const lb = recommendLb({ exId: 'deadlift', sex: 'male' });
    const p = planForTarget(lb);
    expect(p.exact).toBe(true);
    expect(totalLb(p.state)).toBe(lb);
  });
});

describe('선택지 묶음', () => {
  it('운동마다 Rx, Scaled, 추천 셋이 나오고 글이 만들어진다', () => {
    const goals = goalOptions({ sex: 'female', st: createStamina() });
    expect(goals).toHaveLength(1);
    expect(goals[0]).toMatchObject({ ex: 'deadlift', label: '데드리프트' });
    expect(goals[0].options.map((o) => o.kind)).toEqual(['rx', 'scaled', 'recommend']);
    expect(goals[0].options.map(optionText)).toEqual(["Rx'd 155", 'Scaled 105', '추천 130']);
  });

  it('Rx 와 Scaled 는 지난 기록과 체력에 상관없이 고정이다', () => {
    const a = goalOptions({ sex: 'male' })[0].options;
    const b = goalOptions({
      sex: 'male',
      st: tired(1),
      history: [{ ex: 'deadlift', lb: 65, done: false }],
    })[0].options;
    expect(b[0].lb).toBe(a[0].lb);
    expect(b[1].lb).toBe(a[1].lb);
    expect(b[2].lb).not.toBe(a[2].lb);
  });

  it('모든 선택지 무게는 슬리브 안에서 정확히 만들어진다', () => {
    for (const sex of ['male', 'female']) {
      for (const o of goalOptions({ sex })[0].options) {
        expect(planForTarget(o.lb).exact, `${sex} ${o.kind}`).toBe(true);
      }
    }
  });
});

describe('지난 기록 저장', () => {
  it('깨진 기록은 거르고 개수를 자른다', () => {
    expect(normalizeHistory('x')).toEqual([]);
    expect(
      normalizeHistory([
        { ex: 'deadlift', lb: 135, done: true },
        { ex: 'zzz', lb: 135, done: true },
        { ex: 'deadlift', lb: 'a' },
        null,
        { ex: 'deadlift', lb: -5 },
        { ex: 'deadlift', lb: 95, done: 'yes' },
      ]),
    ).toEqual([
      { ex: 'deadlift', lb: 135, done: true },
      { ex: 'deadlift', lb: 95, done: false },
    ]);
    const many = Array.from({ length: 50 }, (_, i) => ({ ex: 'deadlift', lb: 5 + i, done: true }));
    expect(normalizeHistory(many)).toHaveLength(RECOMMEND_TUNE.historyCap);
    expect(normalizeHistory(many).at(-1).lb).toBe(54);
  });

  it('저장하고 읽으면 같고, 없거나 막혀도 빈 목록이다', () => {
    const st = memoryStorage();
    const h = appendLift([], { ex: 'deadlift', lb: 185, done: true });
    expect(saveLiftHistory(st, h)).toBe(true);
    expect(st.m.has(HISTORY_KEY)).toBe(true);
    expect(loadLiftHistory(st)).toEqual(h);
    expect(loadLiftHistory(memoryStorage())).toEqual([]);
    expect(loadLiftHistory(memoryStorage({ [HISTORY_KEY]: '{깨짐' }))).toEqual([]);
    expect(loadLiftHistory(null)).toEqual([]);
    expect(saveLiftHistory(null, h)).toBe(false);
  });

  it('와드 끝 기록: 라운드를 채워야 해냈다', () => {
    expect(liftEntryOf('deadlift', 185, RECOMMEND_TUNE.doneRounds)).toEqual({
      ex: 'deadlift',
      lb: 185,
      done: true,
    });
    expect(liftEntryOf('deadlift', 185, 0).done).toBe(false);
    expect(liftEntryOf('rowing', 185, 9)).toBeNull();
  });
});
