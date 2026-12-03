import { describe, expect, it } from 'vitest';
import { BARS, KG_PER_LB, PLATES, barById, plateById } from '../data/plates.js';
import {
  addPlate,
  clearPlates,
  createBarbell,
  describeWarning,
  fitsSleeve,
  formatSide,
  formatTotal,
  parseBarbell,
  planForTarget,
  recommendedOrder,
  sortPlates,
  removePlate,
  serializeBarbell,
  setBar,
  sideLb,
  sleeveRemainingMm,
  toSaveData,
  totalKg,
  totalLb,
  usedSleeveMm,
  validateStack,
  weightOf,
} from './plates.js';

const build = (plates, barId) => createBarbell({ barId, plates });
// 정렬을 거치지 않은 상태(밖에서 온 목록을 경고 점검에 쓸 때)
const raw = (plates, barId = 'bar45') => ({ barId, plates });

// 시험용 기준 풀이: 개수 최소를 완전탐색에 가깝게(재귀 + 메모) 구한다. 슬리브는 보지 않는다.
function minCountOracle(perSideLb) {
  const memo = new Map();
  const go = (rest) => {
    if (rest === 0) return 0;
    if (memo.has(rest)) return memo.get(rest);
    let best = Infinity;
    for (const p of PLATES) {
      if (p.lb * 2 <= rest * 2 && p.lb <= rest) best = Math.min(best, 1 + go(rest - p.lb));
    }
    memo.set(rest, best);
    return best;
  };
  return go(perSideLb);
}

function greedyCount(perSideLb) {
  let rest = perSideLb;
  let n = 0;
  for (const p of PLATES) {
    while (rest >= p.lb) {
      rest -= p.lb;
      n += 1;
    }
  }
  return rest === 0 ? n : Infinity;
}

describe('카탈로그', () => {
  it('원판 7종이고 id 가 겹치지 않는다', () => {
    expect(PLATES).toHaveLength(7);
    expect(new Set(PLATES.map((p) => p.id)).size).toBe(7);
    expect(PLATES.map((p) => p.lb)).toEqual([45, 35, 25, 15, 10, 5, 2.5]);
  });

  it('kg 은 lb 에서 정확히 환산한다', () => {
    for (const p of PLATES) expect(p.kg).toBeCloseTo(p.lb * 0.45359237, 12);
    expect(plateById('p45').kg).toBeCloseTo(20.41165665, 6);
    expect(KG_PER_LB).toBe(0.45359237);
  });

  it('무거울수록 지름과 두께가 크다(단조)', () => {
    const sorted = [...PLATES].sort((a, b) => a.lb - b.lb);
    for (let i = 1; i < sorted.length; i += 1) {
      expect(sorted[i].diameterCm).toBeGreaterThan(sorted[i - 1].diameterCm);
      expect(sorted[i].thicknessMm).toBeGreaterThan(sorted[i - 1].thicknessMm);
    }
    expect(plateById('p45').diameterCm).toBe(45);
    expect(plateById('p45').thicknessMm).toBe(30);
  });

  it('색이 같은 원판은 지름과 글자로 구분된다', () => {
    expect(plateById('p5').color).toBe(plateById('p45').color);
    expect(plateById('p2_5').color).toBe(plateById('p25').color);
    const keys = PLATES.map((p) => `${p.color}/${p.diameterCm}`);
    expect(new Set(keys).size).toBe(PLATES.length);
    expect(new Set(PLATES.map((p) => p.label)).size).toBe(PLATES.length);
    for (const p of PLATES) expect(p.color).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('봉은 45lb(20kg)와 35lb(15kg), 슬리브는 약 41cm', () => {
    expect(BARS.map((b) => [b.id, b.lb, b.nominalKg])).toEqual([
      ['bar45', 45, 20],
      ['bar35', 35, 15],
    ]);
    expect(barById('bar45').sleeveMm).toBe(410);
    for (const b of BARS) expect(b.sleeveMm).toBeGreaterThan(380);
  });
});

describe('무게 계산', () => {
  it('빈 봉은 45lb', () => {
    const s = build([]);
    expect(totalLb(s)).toBe(45);
    expect(totalKg(s)).toBeCloseTo(20.41, 2);
  });

  it('양쪽 대칭: 한쪽 합의 두 배에 봉을 더한다', () => {
    const s = build(['p45', 'p25', 'p10']);
    expect(sideLb(s.plates)).toBe(80);
    expect(totalLb(s)).toBe(45 + 160);
    expect(weightOf(s).plateCount).toBe(6);
  });

  it('45 한 장씩은 135lb, 61.2kg', () => {
    const s = build(['p45']);
    expect(totalLb(s)).toBe(135);
    expect(totalKg(s)).toBeCloseTo(61.23, 2);
  });

  it('35lb 봉은 45lb 봉보다 10lb 가볍다', () => {
    const a = build(['p25'], 'bar45');
    const b = build(['p25'], 'bar35');
    expect(totalLb(a) - totalLb(b)).toBe(10);
  });

  it('작은 원판 2.5 는 양쪽 합쳐 5lb', () => {
    expect(totalLb(build(['p2_5']))).toBe(50);
  });

  it('원판 순서는 무게에 영향이 없다', () => {
    expect(totalLb(build(['p10', 'p45', 'p5']))).toBe(totalLb(build(['p45', 'p10', 'p5'])));
  });

  it('weightOf 가 kg 과 길이를 함께 준다', () => {
    const w = weightOf(build(['p45', 'p45']));
    expect(w.totalLb).toBe(225);
    expect(w.sideKg).toBeCloseTo(90 * KG_PER_LB, 10);
    expect(w.sleeveUsedMm).toBe(60);
    expect(w.sleeveRemainingMm).toBe(350);
  });

  it('알 수 없는 id 는 만들 때 걸러진다', () => {
    expect(createBarbell({ plates: ['p45', 'zzz'] }).plates).toEqual(['p45']);
    expect(createBarbell({ barId: 'nope' }).barId).toBe('bar45');
  });
});

describe('불변 편집', () => {
  it('addPlate 는 새 상태를 돌려주고 원본을 안 바꾼다', () => {
    const s0 = build(['p45']);
    const r = addPlate(s0, 'p25');
    expect(r.ok).toBe(true);
    expect(r.state.plates).toEqual(['p45', 'p25']);
    expect(s0.plates).toEqual(['p45']);
    expect(r.state).not.toBe(s0);
  });

  it('상태는 얼려 있어 직접 고치면 막힌다', () => {
    const s = build(['p45']);
    expect(() => s.plates.push('p5')).toThrow();
  });

  it('끼운 자리는 무게가 정한다: 무거운 것이 안쪽, 가벼운 것이 바깥', () => {
    expect(addPlate(build(['p45', 'p10']), 'p25').state.plates).toEqual(['p45', 'p25', 'p10']);
    expect(addPlate(build(['p45']), 'p5').state.plates).toEqual(['p45', 'p5']);
    expect(addPlate(build(['p5']), 'p45').state.plates).toEqual(['p45', 'p5']);
  });

  it('없는 원판은 거절한다', () => {
    const s = build(['p45']);
    expect(addPlate(s, 'p99')).toMatchObject({ ok: false, reason: 'unknown-plate', state: s });
  });

  it('removePlate 는 기본으로 가장 바깥을 뺀다', () => {
    const r = removePlate(build(['p45', 'p25', 'p10']));
    expect(r.state.plates).toEqual(['p45', 'p25']);
    expect(r.removed).toBe('p10');
    expect(removePlate(build(['p45', 'p25', 'p10']), 0).state.plates).toEqual(['p25', 'p10']);
  });

  it('빈 봉에서 빼면 거절한다', () => {
    expect(removePlate(build([]))).toMatchObject({ ok: false, reason: 'empty' });
    expect(removePlate(build(['p5']), 3).ok).toBe(false);
  });

  it('clearPlates 는 봉은 두고 원판만 비운다', () => {
    const s0 = build(['p45', 'p25'], 'bar35');
    const r = clearPlates(s0);
    expect(r.state).toMatchObject({ barId: 'bar35', plates: [] });
    expect(s0.plates).toHaveLength(2);
  });

  it('setBar 로 봉을 바꾼다', () => {
    const r = setBar(build(['p45']), 'bar35');
    expect(r.state.barId).toBe('bar35');
    expect(totalLb(r.state)).toBe(35 + 90);
    expect(setBar(build([]), 'x').reason).toBe('unknown-bar');
  });
});

describe('슬리브 한도', () => {
  it('45lb 원판은 13장까지(13 x 30 = 390mm), 14장째는 못 낀다', () => {
    let s = build([]);
    for (let i = 0; i < 13; i += 1) {
      const r = addPlate(s, 'p45');
      expect(r.ok).toBe(true);
      s = r.state;
    }
    expect(usedSleeveMm(s.plates)).toBe(390);
    expect(sleeveRemainingMm(s)).toBe(20);
    const over = addPlate(s, 'p45');
    expect(over).toMatchObject({ ok: false, reason: 'sleeve-full' });
    expect(over.state).toBe(s);
    // 남은 20mm 에는 더 얇은 원판이 들어간다
    expect(addPlate(s, 'p10').ok).toBe(true);
    expect(addPlate(s, 'p15').ok).toBe(true);
    expect(addPlate(s, 'p25').ok).toBe(false);
  });

  it('정확히 슬리브 길이까지는 낀다', () => {
    const plates = [...Array(12).fill('p45'), 'p35', 'p10', 'p5']; // 360 + 26 + 14 + 10 = 410
    expect(usedSleeveMm(plates)).toBe(410);
    expect(fitsSleeve('bar45', plates)).toBe(true);
    expect(fitsSleeve('bar45', [...plates, 'p2_5'])).toBe(false);
    expect(fitsSleeve('bar35', plates)).toBe(false); // 슬리브 400
  });

  it('35lb 봉은 슬리브가 더 짧아 새 봉에 안 맞으면 바꾸지 못한다', () => {
    // 45 x 13 = 390 은 410 에는 맞고 400 에는 맞는다. 13 x 30 + 14 = 404 는 410 에만 맞는다
    const plates = [...Array(13).fill('p45'), 'p10'];
    const s = build(plates, 'bar45');
    expect(usedSleeveMm(plates)).toBe(404);
    expect(setBar(s, 'bar35')).toMatchObject({ ok: false, reason: 'sleeve-full' });
  });

  it('저장값을 읽을 때 슬리브를 넘는 바깥 원판은 버린다', () => {
    const raw = { v: 1, bar: 'bar45', plates: Array(20).fill('p45') };
    const { state, dropped } = parseBarbell(raw);
    expect(state.plates).toHaveLength(13);
    expect(dropped).toBe(7);
  });
});

describe('자동 정렬', () => {
  it('sortPlates 는 무거운 것부터 놓고 입력을 바꾸지 않는다', () => {
    const src = ['p5', 'p45', 'p2_5', 'p10', 'p25', 'p35', 'p15'];
    expect(sortPlates(src)).toEqual(['p45', 'p35', 'p25', 'p15', 'p10', 'p5', 'p2_5']);
    expect(src[0]).toBe('p5');
  });

  it('같은 원판끼리는 그대로 두고 알 수 없는 id 는 맨 뒤다', () => {
    expect(sortPlates(['p10', 'p25', 'p10', 'p25'])).toEqual(['p25', 'p25', 'p10', 'p10']);
  });

  it('createBarbell 은 순서가 뒤섞여 와도 정렬한다', () => {
    expect(build(['p5', 'p45', 'p10']).plates).toEqual(['p45', 'p10', 'p5']);
  });

  it('빼고 다시 끼워도 같은 순서다', () => {
    const s0 = build(['p45', 'p25', 'p10']);
    const removed = removePlate(s0, 1);
    expect(removed.state.plates).toEqual(['p45', 'p10']);
    expect(addPlate(removed.state, removed.removed).state.plates).toEqual(s0.plates);
    // 안쪽을 빼고 바깥에서 다시 끼워도 안쪽으로 돌아간다
    const r2 = removePlate(s0, 0);
    expect(addPlate(r2.state, r2.removed).state.plates).toEqual(['p45', 'p25', 'p10']);
  });

  it('저장해 둔 값이 뒤섞여 있어도 불러올 때 정렬한다', () => {
    const r = parseBarbell(JSON.stringify({ v: 1, bar: 'bar45', plates: ['p5', 'p45', 'p25'] }));
    expect(r.state.plates).toEqual(['p45', 'p25', 'p5']);
    expect(validateStack(r.state).ok).toBe(true);
  });

  it('자동 구성 결과도 정렬되어 있다', () => {
    for (const lb of [95, 135, 185, 225, 315]) {
      const { state } = planForTarget(lb);
      expect(state.plates).toEqual(sortPlates(state.plates));
    }
  });
});

describe('순서 경고', () => {
  it('큰 것이 안쪽이면 경고가 없다', () => {
    expect(validateStack(build(['p45', 'p25', 'p10', 'p5']))).toEqual({ ok: true, warnings: [] });
    expect(validateStack(build([])).ok).toBe(true);
    expect(validateStack(build(['p25', 'p25'])).ok).toBe(true);
  });

  it('큰 것이 바깥이면 경고하되 막지 않는다', () => {
    const s = raw(['p10', 'p45']);
    const v = validateStack(s);
    expect(v.ok).toBe(false);
    expect(v.warnings).toEqual([{ code: 'big-outside', index: 1, inner: 'p10', outer: 'p45' }]);
    expect(totalLb(s)).toBe(45 + 110);
    // 끼우는 것은 막지 않는다
    expect(addPlate(build(['p10']), 'p45').ok).toBe(true);
  });

  it('이웃한 쌍마다 하나씩 경고한다', () => {
    const v = validateStack(raw(['p5', 'p10', 'p25']));
    expect(v.warnings.map((w) => w.index)).toEqual([1, 2]);
  });

  it('작은 원판 사이에 큰 것이 끼면 그 자리를 짚는다', () => {
    const v = validateStack(raw(['p45', 'p5', 'p25', 'p10']));
    expect(v.warnings).toHaveLength(1);
    expect(v.warnings[0]).toMatchObject({ index: 2, inner: 'p5', outer: 'p25' });
  });

  it('경고 글을 만든다', () => {
    const [w] = validateStack(raw(['p10', 'p45'])).warnings;
    expect(describeWarning(w)).toContain('45');
    expect(describeWarning(w)).toContain('바깥');
    expect(describeWarning({ code: 'x' })).toBe('');
  });

  it('권장 순서는 큰 것부터이고 입력을 바꾸지 않는다', () => {
    const src = ['p5', 'p45', 'p10', 'p25'];
    expect(recommendedOrder(src)).toEqual(['p45', 'p25', 'p10', 'p5']);
    expect(src).toEqual(['p5', 'p45', 'p10', 'p25']);
    expect(validateStack(build(recommendedOrder(src))).ok).toBe(true);
  });
});

describe('목표 무게 자동 구성', () => {
  it('135lb 는 45 한 장씩', () => {
    const r = planForTarget(135);
    expect(r).toMatchObject({ exact: true, reason: null, achievedLb: 135 });
    expect(r.state.plates).toEqual(['p45']);
  });

  it('여러 무게의 표(45lb 봉)', () => {
    const table = {
      45: [],
      50: ['p2_5'],
      55: ['p5'],
      65: ['p10'],
      75: ['p15'],
      95: ['p25'],
      115: ['p35'],
      135: ['p45'],
      155: ['p45', 'p10'],
      185: ['p45', 'p25'],
      205: ['p45', 'p35'],
      225: ['p45', 'p45'],
      245: ['p45', 'p45', 'p10'],
      275: ['p45', 'p45', 'p25'],
      315: ['p45', 'p45', 'p45'],
      405: ['p45', 'p45', 'p45', 'p45'],
    };
    for (const [lb, plates] of Object.entries(table)) {
      const r = planForTarget(Number(lb));
      expect(r.exact, `${lb}`).toBe(true);
      expect(r.state.plates, `${lb}`).toEqual(plates);
      expect(totalLb(r.state)).toBe(Number(lb));
    }
  });

  it('35lb 봉 기준', () => {
    expect(planForTarget(95, { barId: 'bar35' }).state.plates).toEqual(['p25', 'p5']);
    expect(planForTarget(35, { barId: 'bar35' }).state.plates).toEqual([]);
    expect(planForTarget(135, { barId: 'bar35' }).exact).toBe(true);
  });

  it('결과는 큰 것이 안쪽인 권장 순서라 경고가 없다', () => {
    for (let lb = 45; lb <= 400; lb += 5) {
      const r = planForTarget(lb);
      expect(validateStack(r.state).ok, `${lb}`).toBe(true);
    }
  });

  it('5lb 단위로 만든 목표는 모두 정확히 만들고 한쪽이 슬리브에 든다', () => {
    for (const barId of ['bar45', 'bar35']) {
      const bar = barById(barId);
      for (let lb = bar.lb; lb <= 600; lb += 5) {
        const r = planForTarget(lb, { barId });
        expect(r.exact, `${barId} ${lb}`).toBe(true);
        expect(totalLb(r.state)).toBe(lb);
        expect(fitsSleeve(barId, r.state.plates)).toBe(true);
      }
    }
  });

  it('원판 개수가 완전탐색 최소와 같다', () => {
    for (let side = 0; side <= 300; side += 2.5) {
      const r = planForTarget(45 + side * 2);
      expect(r.state.plates.length, `한쪽 ${side}`).toBe(minCountOracle(side));
    }
  });

  it('큰 것부터 끼우는 욕심쟁이 방식도 이 원판 구성에서는 늘 최소다', () => {
    // 2.5 5 10 15 25 35 45 는 한쪽 0 ~ 600lb 에서 욕심쟁이가 최소와 같다(이 시험이 확인한다).
    // 원판 구성을 바꾸면 이 시험이 깨지니, 그때는 욕심쟁이 대신 자동 구성의 최소 풀이를 믿는다.
    for (let side = 0; side <= 600; side += 2.5) {
      expect(greedyCount(side), `한쪽 ${side}`).toBe(minCountOracle(side));
    }
  });

  it('5lb 단위가 아니면 가장 가까운 아래 무게와 이유', () => {
    const r = planForTarget(138);
    expect(r).toMatchObject({ exact: false, reason: 'not-multiple', achievedLb: 135 });
    expect(r.targetLb).toBe(138);
    const r2 = planForTarget(134.9);
    expect(r2.achievedLb).toBe(130);
    expect(r2.exact).toBe(false);
    // 한쪽이 2.5 의 배수가 아닌 경우: 47 -> 45
    expect(planForTarget(47)).toMatchObject({
      exact: false,
      reason: 'not-multiple',
      achievedLb: 45,
    });
  });

  it('봉보다 가벼우면 빈 봉과 이유', () => {
    const r = planForTarget(30);
    expect(r).toMatchObject({ exact: false, reason: 'below-bar', achievedLb: 45 });
    expect(r.state.plates).toEqual([]);
    expect(planForTarget(40, { barId: 'bar35' })).toMatchObject({
      exact: true,
      achievedLb: 40,
    });
    expect(planForTarget(-10).reason).toBe('below-bar');
  });

  it('봉과 같으면 정확', () => {
    expect(planForTarget(45)).toMatchObject({ exact: true, reason: null });
  });

  it('숫자가 아니면 거절한다', () => {
    for (const bad of [NaN, Infinity, '135', null, undefined]) {
      const r = planForTarget(bad);
      expect(r.exact).toBe(false);
      expect(r.reason).toBe('invalid');
      expect(r.state.plates).toEqual([]);
    }
  });

  it('슬리브를 넘는 무게는 들어가는 가장 큰 무게로 내리고 이유를 준다', () => {
    const r = planForTarget(5000);
    expect(r.exact).toBe(false);
    expect(r.reason).toBe('over-sleeve');
    expect(r.achievedLb).toBeLessThan(5000);
    expect(fitsSleeve('bar45', r.state.plates)).toBe(true);
    // 들어가는 가장 큰 무게이므로 그보다 5lb 더 무거운 무게는 못 만든다
    expect(planForTarget(r.achievedLb).exact).toBe(true);
    expect(planForTarget(r.achievedLb + 5).exact).toBe(false);
  });

  it('아주 큰 수도 빠르게 끝난다', () => {
    const t = Date.now();
    const r = planForTarget(1e12);
    expect(r.reason).toBe('over-sleeve');
    expect(Date.now() - t).toBeLessThan(500);
  });

  it('없는 봉 id 는 기본 봉으로 본다', () => {
    expect(planForTarget(135, { barId: 'nope' }).state.barId).toBe('bar45');
  });
});

describe('표시 문자열', () => {
  it('총 135 lb / 61.2 kg', () => {
    expect(formatTotal(build(['p45']))).toBe('총 135 lb / 61.2 kg');
    expect(formatTotal(build([]))).toBe('총 45 lb / 20.4 kg');
    expect(formatTotal(build(['p2_5']))).toBe('총 50 lb / 22.7 kg');
  });

  it('한쪽은 안쪽부터 바깥 순서로 잇는다', () => {
    expect(formatSide(build(['p45', 'p25', 'p10']))).toBe('45 + 25 + 10');
    expect(formatSide(build(['p5', 'p2_5']))).toBe('5 + 2.5');
    expect(formatSide(build([]))).toBe('원판 없음');
  });
});

describe('직렬화', () => {
  it('JSON 글자로 왕복한다', () => {
    const s = build(['p45', 'p25', 'p2_5'], 'bar35');
    const text = serializeBarbell(s);
    expect(typeof text).toBe('string');
    const r = parseBarbell(text);
    expect(r.state).toEqual(s);
    expect(r).toMatchObject({ dropped: 0, invalid: false });
  });

  it('객체로도 왕복한다', () => {
    const s = build(['p10', 'p45']);
    expect(parseBarbell(toSaveData(s)).state).toEqual(s);
    expect(toSaveData(s)).toEqual({ v: 1, bar: 'bar45', plates: ['p45', 'p10'] });
  });

  it('모든 봉과 원판을 왕복해도 같은 무게', () => {
    for (const b of BARS) {
      for (const p of PLATES) {
        const s = build([p.id, p.id], b.id);
        expect(totalLb(parseBarbell(serializeBarbell(s)).state)).toBe(totalLb(s));
      }
    }
  });

  it('모르는 원판 id 는 무시하고 센다', () => {
    const r = parseBarbell({ bar: 'bar45', plates: ['p45', 'p99', 7, null, 'p10'] });
    expect(r.state.plates).toEqual(['p45', 'p10']);
    expect(r.dropped).toBe(3);
  });

  it('모르는 봉은 기본 봉', () => {
    expect(parseBarbell({ bar: 'bar99', plates: [] }).state.barId).toBe('bar45');
  });

  it('깨진 입력은 빈 기본 상태', () => {
    for (const bad of ['{not json', null, undefined, 42, '[]', [], 'null']) {
      const r = parseBarbell(bad);
      expect(r.invalid, String(bad)).toBe(true);
      expect(r.state).toEqual(build([]));
    }
  });

  it('plates 가 배열이 아니면 빈 원판으로 읽는다', () => {
    const r = parseBarbell({ bar: 'bar35', plates: 'p45' });
    expect(r.state).toEqual(build([], 'bar35'));
    expect(r.invalid).toBe(false);
  });

  it('읽은 상태는 얼려 있다', () => {
    const { state } = parseBarbell({ plates: ['p5'] });
    expect(() => state.plates.push('p10')).toThrow();
  });
});
