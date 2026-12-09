import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stations } from '../src/data/stations.js';
import {
  DEFAULT_RULES,
  STATION_IDS,
  boutCounts,
  isStoredDoublesPlan,
  planRace,
  prefillA,
  shareParts,
  singlesFor,
  snapshot,
  validateInputs,
} from '../src/doubles/model.js';
import { RULES_SOURCE, SPLIT_RULES, unitsOf } from '../src/doubles/rules.js';
import { isUsableData } from '../src/storage/rows.js';

// Full-volume station times for two different partners.
const TIMES_A = ['4:00', '3:00', '4:30', '5:00', '4:10', '2:00', '4:30', '5:00'],
  TIMES_B = ['4:40', '2:30', '4:00', '6:00', '4:50', '1:50', '5:00', '6:30'];

function form(over = {}) {
  const values = {
    division: 'mixed-doubles',
    handoff: '5',
    roxzone: '6:00',
    slow: '0',
    maxShare: '60',
    'run-a': '4:30',
    'run-b': '4:50',
  };
  STATION_IDS.forEach((id, i) => {
    values[`station-a-${id}`] = TIMES_A[i];
    values[`station-b-${id}`] = TIMES_B[i];
  });
  return { ...values, ...over };
}

const inputs = (over, rules) => {
  const checked = validateInputs(form(over), rules);
  if (!checked.ok) throw new Error(JSON.stringify(checked.errors));
  return checked.value;
};

// The same form with partner A and partner B exchanged.
function swapped(values) {
  const out = {};
  for (const [key, value] of Object.entries(values)) {
    const m = key.match(/^(.*)-(a|b)(-.*)?$/);
    if (key.startsWith('station-') || key.startsWith('max-')) {
      const [, kind, who, id] = key.match(/^(station|max)-(a|b)-(.+)$/);
      out[`${kind}-${who === 'a' ? 'b' : 'a'}-${id}`] = value;
    } else if (m && !m[3]) out[`${m[1]}-${m[2] === 'a' ? 'b' : 'a'}`] = value;
    else out[key] = value;
  }
  return out;
}

describe('rules data', () => {
  it('names its source, season and check date', () => {
    expect(RULES_SOURCE).toMatchObject({
      url: 'https://hyrox.com/rulebook/',
      season: '26/27',
      published: '2026-09-14',
      checked: '2026-12-09',
    });
  });
  it('matches the official station totals and splits into whole steps', () => {
    expect(SPLIT_RULES.map((r) => r.total)).toEqual(stations.map((s) => s.target));
    for (const rule of SPLIT_RULES) {
      expect(Number.isInteger(unitsOf(rule))).toBe(true);
      expect(unitsOf(rule) * rule.step).toBe(rule.total);
      expect(Number.isInteger(rule.short / rule.step)).toBe(true);
    }
  });
  it('plans sled switches at the 12.5 m lane ends as a planning step, not a rule', () => {
    for (const id of ['sled-push', 'sled-pull']) {
      const rule = SPLIT_RULES.find((r) => r.id === id);
      expect(rule).toMatchObject({ step: 12.5, official: false });
      expect(rule.note).toMatch(/12\.5 m mark/);
    }
    expect(SPLIT_RULES.every((r) => r.official === false)).toBe(true);
  });
});

describe('validateInputs', () => {
  it('turns the form into stored values', () => {
    const value = inputs({
      'nick-a': ' Jun ',
      'max-a-wall-balls': '30',
      'custom-sled-push': '37.5',
    });
    expect(value.handoff).toBe(5);
    expect(value.roxzone).toBe(360);
    expect(value.partners.a).toMatchObject({ nick: 'Jun', run: 270 });
    expect(value.partners.a.times.skierg).toBe(240);
    expect(value.partners.a.max).toEqual({ 'wall-balls': 30 });
    expect(value.custom).toEqual({ 'sled-push': 37.5 });
    expect(value.partners.b).not.toHaveProperty('nick');
  });
  it('reports every bad field', () => {
    const { ok, errors } = validateInputs(
      form({
        division: 'men-single',
        handoff: '61',
        roxzone: '6',
        slow: '31',
        maxShare: '40',
        runJoint: '1:00',
        'nick-a': 'x'.repeat(21),
        'run-b': '270',
        'station-a-skierg': '4',
        'max-b-rowing': '20',
        'custom-sled-pull': '20',
        'custom-wall-balls': '100.5',
      }),
    );
    expect(ok).toBe(false);
    expect(Object.keys(errors).sort()).toEqual(
      [
        'custom-sled-pull',
        'custom-wall-balls',
        'division',
        'handoff',
        'max-b-rowing',
        'maxShare',
        'nick-a',
        'roxzone',
        'run-b',
        'runJoint',
        'slow',
        'station-a-skierg',
      ].sort(),
    );
  });
  it('needs the handoff, Roxzone and slowdown', () => {
    const { errors } = validateInputs(form({ handoff: '', roxzone: '', slow: '', maxShare: '' }));
    expect(Object.keys(errors).sort()).toEqual(['handoff', 'maxShare', 'roxzone', 'slow']);
  });
  it('takes the max share from 50 to 100 %', () => {
    expect(inputs({ maxShare: '50' }).maxShare).toBe(50);
    expect(inputs({ maxShare: '100' }).maxShare).toBe(100);
    expect(inputs({ maxShare: '62,5' }).maxShare).toBe(62.5);
    for (const bad of ['49', '101', 'x'])
      expect(validateInputs(form({ maxShare: bad })).errors.maxShare).toBeTruthy();
  });
  it('refuses times without two-digit seconds', () => {
    expect(
      validateInputs(form({ 'station-a-skierg': '4:5' })).errors['station-a-skierg'],
    ).toBeTruthy();
    expect(validateInputs(form({ 'run-a': '4:5' })).errors['run-a']).toBeTruthy();
    expect(inputs({ 'station-a-skierg': '4:05' }).partners.a.times.skierg).toBe(245);
  });
  it('refuses a form with nothing to plan', () => {
    const blank = Object.fromEntries(
      Object.keys(form())
        .filter((key) => key.startsWith('station-') || key.startsWith('run-'))
        .map((key) => [key, '']),
    );
    const { ok, errors } = validateInputs(form(blank));
    expect(ok).toBe(false);
    expect(Object.keys(errors)).toEqual(['form']);
    // One station from both partners is enough, and so is the run.
    expect(
      validateInputs(form({ ...blank, 'station-a-skierg': '4:00', 'station-b-skierg': '4:40' })).ok,
    ).toBe(true);
    expect(validateInputs(form({ ...blank, runJoint: '4:40' })).ok).toBe(true);
    expect(validateInputs(form({ ...blank, 'station-a-skierg': '4:00' })).ok).toBe(false);
  });
  it('accepts a comma as the decimal mark', () => {
    expect(inputs({ slow: '2,5' }).slow).toBe(2.5);
  });
});

describe('boutCounts', () => {
  it('uses the fewest alternating bouts', () => {
    expect(boutCounts(10, 10)).toEqual({ a: 1, b: 1 });
    expect(boutCounts(20, 0)).toEqual({ a: 1, b: 0 });
    expect(boutCounts(60, 40, 30, 25)).toEqual({ a: 2, b: 2 });
    expect(boutCounts(90, 10, 30, 30)).toEqual({ a: 3, b: 2 });
  });
  it('refuses splits the bout limits cannot reach', () => {
    expect(boutCounts(20, 0, 10)).toBeNull();
    expect(boutCounts(90, 10, 5, 10)).toBeNull();
    expect(boutCounts(0, 0)).toBeNull();
  });
});

describe('planRace', () => {
  const result = planRace(inputs());

  it('keeps every split equal to the official total in whole steps', () => {
    for (const plan of Object.values(result.strategies))
      plan.stations.forEach((station, i) => {
        const rule = SPLIT_RULES[i];
        expect(station.amountA + station.amountB).toBe(rule.total);
        expect(Number.isInteger(station.unitsA)).toBe(true);
        expect(station.unitsA * rule.step).toBeCloseTo(station.amountA, 9);
        const by = (who) =>
          station.bouts.filter((b) => b.who === who).reduce((sum, b) => sum + b.amount, 0);
        expect(by('a')).toBeCloseTo(station.amountA, 9);
        expect(by('b')).toBeCloseTo(station.amountB, 9);
        for (const bout of station.bouts) {
          expect(bout.amount).toBeGreaterThan(0);
          expect(Number.isInteger(Math.round((bout.amount / rule.step) * 1e6) / 1e6)).toBe(true);
        }
        station.bouts.slice(1).forEach((b, j) => expect(b.who).not.toBe(station.bouts[j].who));
        expect(station.transitions).toBe(station.bouts.length - 1);
      });
  });

  it('computes the 50:50 baseline exactly', () => {
    const ski = result.strategies.even.stations[0];
    // 500 m at 0.24 s/m + 500 m at 0.28 s/m + one switch of 5 s.
    expect(ski).toMatchObject({ amountA: 500, amountB: 500, transitions: 1, seconds: 265 });
    for (const [i, station] of result.strategies.even.stations.entries())
      expect(station.amountA).toBe(SPLIT_RULES[i].total / 2);
    expect(result.diffs.even).toBe(0);
  });

  it('never makes the best plan slower than 50:50 or any other strategy', () => {
    const best = result.strategies.best.total;
    for (const name of ['even', 'strength', 'short', 'custom'])
      expect(best).toBeLessThanOrEqual(result.strategies[name].total);
    expect(result.diffs.best).toBeLessThanOrEqual(0);
  });

  it('adds runs at the slower pace, or the joint pace when given', () => {
    expect(result).toMatchObject({ runPace: 290, runSource: 'slower', runs: 2320, complete: true });
    expect(planRace(inputs({ runJoint: '4:40' }))).toMatchObject({
      runPace: 280,
      runSource: 'joint',
    });
    const even = result.strategies.even;
    expect(even.total).toBe(
      2320 + 360 + even.stations.reduce((sum, station) => sum + station.seconds, 0),
    );
  });

  it('is the same for A and B swapped', () => {
    const values = form({ 'max-a-wall-balls': '30', 'max-b-skierg': '400', handoff: '7' }),
      one = planRace(validateInputs(values).value),
      two = planRace(validateInputs(swapped(values)).value);
    for (const name of ['best', 'even', 'strength', 'short']) {
      expect(two.strategies[name].total).toBe(one.strategies[name].total);
      two.strategies[name].stations.forEach((station, i) => {
        const mirror = one.strategies[name].stations[i];
        expect(station.amountA).toBe(mirror.amountB);
        expect(station.transitions).toBe(mirror.transitions);
      });
    }
  });

  it('is deterministic and gives identical partners 50:50', () => {
    expect(planRace(inputs())).toEqual(planRace(inputs()));
    const same = Object.fromEntries(
      STATION_IDS.map((id) => [`station-b-${id}`, form()[`station-a-${id}`]]),
    );
    // Equal speed: every one-switch split inside the cap takes the same time, so ties go to 50:50.
    planRace(inputs(same)).strategies.best.stations.forEach((station, i) => {
      expect(station.amountA).toBe(SPLIT_RULES[i].total / 2);
      expect(station.heavy).toBe(false);
    });
    // At 100 % the old answer comes back: doing it all saves the one switch, A by label.
    planRace(inputs({ ...same, maxShare: '100' })).strategies.best.stations.forEach((station) =>
      expect(station).toMatchObject({ amountB: 0, transitions: 0, heavy: true }),
    );
    // With a limit of half the station each, the only one-switch plan is 50:50.
    const half = Object.fromEntries(
      SPLIT_RULES.flatMap((r) => [
        [`max-a-${r.id}`, String(r.total / 2)],
        [`max-b-${r.id}`, String(r.total / 2)],
      ]),
    );
    planRace(inputs({ ...same, ...half })).strategies.best.stations.forEach((station, i) =>
      expect(station.amountA).toBe(SPLIT_RULES[i].total / 2),
    );
  });

  it('keeps every planned strategy within the max share', () => {
    for (const maxShare of [50, 60, 75]) {
      const plan = planRace(inputs({ maxShare: String(maxShare) }));
      for (const name of ['best', 'even', 'strength', 'short'])
        plan.strategies[name].stations.forEach((station, i) => {
          const most = Math.max(station.amountA, station.amountB) / SPLIT_RULES[i].total;
          // Never above the cap, except when half the station is already more (odd steps).
          expect(
            most <= maxShare / 100 + 1e-9 ||
              station.amountA === station.amountB ||
              most <= 0.5 + 0.5 / (SPLIT_RULES[i].total / SPLIT_RULES[i].step),
          ).toBe(true);
          expect(station.overCap).toBe(false);
        });
    }
    // 50 % leaves only the even split.
    expect(planRace(inputs({ maxShare: '50' })).diffs.best).toBe(0);
  });

  it('reproduces the uncapped plan at 100 %', () => {
    const open = planRace(inputs({ maxShare: '100' })),
      capped = planRace(inputs());
    expect(open.strategies.best.total).toBeLessThanOrEqual(capped.strategies.best.total);
    // A is faster on SkiErg and nothing limits a bout: A takes the whole station, as before.
    expect(open.strategies.best.stations[0]).toMatchObject({ amountA: 1000, transitions: 0 });
    expect(open.strategies.best.heavy).toContain('skierg');
    expect(capped.strategies.best.stations[0].amountA).toBe(600);
    expect(capped.strategies.best.heavy).toEqual([]);
  });

  it('flags a custom split over the cap and a partner at 80 % or more', () => {
    const plan = planRace(inputs({ 'custom-sled-push': '37.5', 'custom-wall-balls': '85' }))
      .strategies.custom;
    expect(plan.overCap).toEqual(['sled-push', 'wall-balls']);
    expect(plan.heavy).toEqual(['wall-balls']);
    expect(plan.stations[7]).toMatchObject({ amountA: 85, feasible: true });
  });

  it('gives the faster partner more work in the strength split', () => {
    const ski = result.strategies.strength.stations[0];
    // A 0.24 s/m, B 0.28 s/m: equal work time puts 539 m on A, rounded to 550 m.
    expect(ski).toMatchObject({ amountA: 550, amountB: 450 });
  });

  it('switches every short bout in short alternation', () => {
    const wall = result.strategies.short.stations[7];
    expect(wall.amountA).toBe(50);
    expect(wall.bouts.every((b) => b.amount === 10)).toBe(true);
    expect(wall.transitions).toBe(9);
  });

  it('respects the per-bout limit and reports a custom split it cannot meet', () => {
    const limited = planRace(inputs({ 'max-a-wall-balls': '25', 'max-b-wall-balls': '25' }));
    for (const plan of Object.values(limited.strategies))
      for (const bout of plan.stations[7].bouts ?? []) expect(bout.amount).toBeLessThanOrEqual(25);
    const stuck = planRace(
      inputs({ 'max-a-wall-balls': '10', 'max-b-wall-balls': '10', 'custom-wall-balls': '95' }),
    );
    expect(stuck.strategies.custom.feasible).toBe(false);
    expect(stuck.strategies.custom.total).toBeNull();
    expect(stuck.diffs.custom).toBeNull();
  });

  it('uses a custom split and keeps 50:50 where none is given', () => {
    const custom = planRace(inputs({ 'custom-sled-push': '37.5' })).strategies.custom.stations;
    expect(custom[1]).toMatchObject({ amountA: 37.5, amountB: 12.5 });
    expect(custom[0]).toMatchObject({ amountA: 500 });
  });

  it('keeps both partners in every station when the rules ask for it', () => {
    const strict = { ...DEFAULT_RULES, allowFullShare: false },
      value = inputs({}, strict);
    const same = Object.fromEntries(
      STATION_IDS.map((id) => [`station-b-${id}`, form()[`station-a-${id}`]]),
    );
    for (const plan of Object.values(planRace(inputs(same, strict), strict).strategies))
      plan.stations.forEach((station) => {
        expect(station.amountA).toBeGreaterThan(0);
        expect(station.amountB).toBeGreaterThan(0);
      });
    expect(planRace(value, strict).strategies.best.feasible).toBe(true);
    expect(
      validateInputs(form({ 'custom-skierg': '0' }), strict).errors['custom-skierg'],
    ).toBeTruthy();
    expect(validateInputs(form({ 'custom-skierg': '0' })).ok).toBe(true);
  });

  it('gives a partial total when a partner has no time for a station', () => {
    const partial = planRace(inputs({ 'station-b-rowing': '', 'run-a': '' }));
    expect(partial.complete).toBe(false);
    expect(partial.missing).toEqual(['run', 'rowing']);
    expect(partial.strategies.best.stations[4]).toBeNull();
    expect(partial.runs).toBeNull();
  });

  it('applies the station slowdown as a visible assumption', () => {
    const slow = planRace(inputs({ slow: '10' })).strategies.even.stations[0];
    // (120 + 140) x 1.1 + 5.
    expect(slow.seconds).toBe(291);
  });
});

describe('prefill and saved plans', () => {
  const entry = (over) => ({
    id: 'e',
    date: '2026-12-01',
    exercise: 'run',
    sessionType: 'single',
    distance: 1000,
    time: 270,
    ...over,
  });

  it('maps each doubles division to the singles loads it uses', () => {
    expect(singlesFor('mixed-doubles').id).toBe('men-single');
    expect(singlesFor('men-doubles').id).toBe('men-single');
    expect(singlesFor('women-doubles').id).toBe('women-single');
    expect(singlesFor('men-single')).toBeNull();
  });

  it('fills partner A from the log first, then from a saved estimate with the same loads', () => {
    const entries = [
      entry({ id: 'r' }),
      entry({
        id: 'w',
        exercise: 'wall-balls',
        distance: undefined,
        reps: 100,
        weight: 6,
        time: 300,
      }),
      entry({
        id: 'wf',
        exercise: 'wall-balls',
        distance: undefined,
        reps: 100,
        weight: 4,
        time: 250,
      }),
    ];
    const estimate = {
      id: 'p',
      createdAt: '2026-12-05T00:00:00.000Z',
      modelVersion: 1,
      division: 'men-single',
      inputs: { run: 260, stations: { skierg: 250, 'wall-balls': 999 } },
      result: { complete: false, missing: [], optimistic: 1, base: 2, conservative: 3 },
    };
    const found = prefillA(entries, [estimate], 'mixed-doubles');
    expect(found.run).toEqual({ seconds: 270, from: 'log', date: '2026-12-01' });
    expect(found.stations['wall-balls']).toEqual({ seconds: 300, from: 'log', date: '2026-12-01' });
    expect(found.stations.skierg).toEqual({ seconds: 250, from: 'estimate', date: '2026-12-05' });
    // Women's loads never fill a mixed plan, and the men's estimate never fills a women's plan.
    const women = prefillA(entries, [estimate], 'women-doubles');
    expect(women.stations['wall-balls'].seconds).toBe(250);
    expect(women.stations.skierg).toBeUndefined();
  });

  const value = inputs({ 'nick-a': 'Jun', 'nick-b': 'Min' }),
    result = planRace(value),
    row = { id: 'd', createdAt: '2026-12-09T00:00:00.000Z', ...snapshot(value, result) };

  it('saves a snapshot the page can trust', () => {
    expect(row).toMatchObject({ modelVersion: 1, rulesVersion: 1 });
    expect(row.inputs.maxShare).toBe(60);
    expect(row.result.shareA).toBeGreaterThanOrEqual(40);
    expect(row.result.shareA).toBeLessThanOrEqual(60);
    expect(row.result.best).toBe(result.strategies.best.total);
    expect(row.result.diff).toBe(row.result.best - row.result.even);
    expect(Object.keys(row.result.splits)).toEqual(STATION_IDS);
    expect(isStoredDoublesPlan(row)).toBe(true);
  });

  it('rejects broken rows and checks them in a whole file', () => {
    expect(isStoredDoublesPlan({ ...row, id: '' })).toBe(false);
    expect(isStoredDoublesPlan({ ...row, rulesVersion: '1' })).toBe(false);
    expect(isStoredDoublesPlan({ ...row, result: { ...row.result, diff: 5 } })).toBe(false);
    expect(isStoredDoublesPlan({ ...row, inputs: { division: 'men-single' } })).toBe(false);
    expect(isStoredDoublesPlan({ ...row, inputs: { ...row.inputs, maxShare: 40 } })).toBe(false);
    expect(isStoredDoublesPlan({ ...row, result: { ...row.result, shareA: 101 } })).toBe(false);
    const data = { raceGoals: [], trainingEntries: [], predictions: [], doublesPlans: [row] };
    expect(isUsableData(data)).toBe(true);
    expect(isUsableData({ ...data, doublesPlans: [{ id: 'x' }] })).toBe(false);
  });

  it('shares no names and no station splits, with the cap and the average split', () => {
    const parts = shareParts(row);
    expect(parts.division).toBe('Mixed Doubles');
    expect(JSON.stringify(parts)).not.toMatch(/Jun|Min/);
    expect(Object.keys(parts).sort()).toEqual([
      'best',
      'complete',
      'division',
      'gain',
      'maxShare',
      'split',
    ]);
    expect(parts.maxShare).toBe(60);
    expect(parts.split.a + parts.split.b).toBe(100);
  });
});

describe('race game', () => {
  it('still splits doubles work 50:50', () => {
    const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
    expect(main).toContain('const half = (q) => (doubles ? q * 0.5 : q)');
  });
});
