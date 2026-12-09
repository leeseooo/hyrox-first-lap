import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ASSUMPTIONS,
  PREDICT_DIVISIONS,
  SCENARIOS,
  STATION_IDS,
  isStoredPrediction,
  latestFiveKm,
  latestKmRun,
  matchingEntry,
  predict,
  prefill,
  raceStations,
  shareCut,
  shareParts,
  snapshot,
  validateInputs,
} from '../src/predictor/model.js';
import { isUsableData } from '../src/storage/rows.js';

const assumptionFields = Object.fromEntries(
  Object.entries(DEFAULT_ASSUMPTIONS).flatMap(([name, row]) =>
    SCENARIOS.map((scenario, i) => [
      `${name}-${scenario}`,
      name === 'roxzone' ? `${Math.floor(row[i] / 60)}:00` : String(row[i]),
    ]),
  ),
);
const stationFields = Object.fromEntries(STATION_IDS.map((id) => [`station-${id}`, '5:00']));
const form = (over = {}) => ({
  division: 'women-single',
  goal: '1:29:00',
  run: '5:00',
  penalty: '',
  ...assumptionFields,
  ...stationFields,
  ...over,
});
const inputs = (over) => validateInputs(form(over)).value;

describe('validateInputs', () => {
  it('reads m:ss and h:mm:ss into whole seconds', () => {
    const value = inputs();
    expect(value.goal).toBe(5340);
    expect(value.run).toBe(300);
    expect(value.penalty).toBe(0);
    expect(value.stations.skierg).toBe(300);
    expect(value.assumptions).toEqual(DEFAULT_ASSUMPTIONS);
  });
  it('leaves blank stations, run and goal out', () => {
    const value = inputs({ goal: '', run: ' ', 'station-rowing': '' });
    expect(value).not.toHaveProperty('goal');
    expect(value).not.toHaveProperty('run');
    expect(value.stations).not.toHaveProperty('rowing');
  });
  it('rejects zero, negative and abnormal values', () => {
    const { ok, errors } = validateInputs(
      form({
        division: 'mixed-doubles',
        goal: '0',
        run: '1:00',
        penalty: '-5',
        'station-skierg': '0',
        'station-rowing': '61:00',
        'station-wall-balls': 'abc',
      }),
    );
    expect(ok).toBe(false);
    expect(Object.keys(errors).sort()).toEqual(
      [
        'division',
        'goal',
        'run',
        'penalty',
        'station-skierg',
        'station-rowing',
        'station-wall-balls',
      ].sort(),
    );
  });
  it('needs each assumption row filled and smallest first', () => {
    expect(validateInputs(form({ 'fatigue-base': '' })).errors['fatigue-base']).toBeTruthy();
    expect(validateInputs(form({ 'fatigue-optimistic': '9' })).errors['fatigue-base']).toBeTruthy();
    expect(
      validateInputs(form({ 'stationSlow-conservative': '80' })).errors['stationSlow-base'],
    ).toBeTruthy();
    expect(
      validateInputs(form({ 'roxzone-conservative': '1:00' })).errors['roxzone-base'],
    ).toBeTruthy();
  });
  it('offers singles divisions only', () => {
    expect(PREDICT_DIVISIONS.map((d) => d.id)).toEqual(['men-single', 'women-single']);
  });
});

describe('time and percent input', () => {
  it('refuses bare numbers so minutes are never read as seconds', () => {
    const { errors } = validateInputs(form({ goal: '89', run: '300', 'station-skierg': '5' }));
    expect(Object.keys(errors).sort()).toEqual(['goal', 'run', 'station-skierg']);
  });
  it('sets a floor for goal and stations', () => {
    const { errors } = validateInputs(form({ goal: '1:29', 'station-rowing': '0:29' }));
    expect(Object.keys(errors).sort()).toEqual(['goal', 'station-rowing']);
    expect(validateInputs(form({ goal: '30:00', 'station-rowing': '0:30' })).ok).toBe(true);
  });
  it('reads a comma as the decimal mark', () => {
    expect(inputs({ 'fatigue-base': '2,5' }).assumptions.fatigue).toEqual([1, 2.5, 5]);
    expect(validateInputs(form({ 'fatigue-base': '2,5,1' })).ok).toBe(false);
  });
});

describe('predict', () => {
  it('adds runs, stations, Roxzone and penalty', () => {
    const value = inputs({ penalty: '0:30' }),
      { scenarios, complete, missing } = predict(value);
    expect(complete).toBe(true);
    expect(missing).toEqual([]);
    // Optimistic: runs 300 * (1 + 0.01 i), stations 300, Roxzone 240, penalty 30.
    const runs = Array.from({ length: 8 }, (_, i) => Math.round(300 * (1 + 0.01 * i)));
    expect(scenarios.optimistic.runs).toEqual(runs);
    expect(scenarios.optimistic.total).toBe(runs.reduce((a, b) => a + b, 0) + 8 * 300 + 240 + 30);
    const base = scenarios.base;
    expect(base.total).toBe(
      [...base.runs, ...base.stations].reduce((a, b) => a + b, 0) + base.roxzone + base.penalty,
    );
  });
  it('keeps optimistic <= base <= conservative', () => {
    for (const over of [{}, { run: '9:00' }, { 'station-wall-balls': '' }, { run: '' }]) {
      const { optimistic, base, conservative } = predict(inputs(over)).scenarios;
      expect(optimistic.total).toBeLessThanOrEqual(base.total);
      expect(base.total).toBeLessThanOrEqual(conservative.total);
    }
  });
  it('is deterministic', () => {
    expect(predict(inputs())).toEqual(predict(inputs()));
  });
  it('gives a partial total and no goal plan when parts are missing', () => {
    const result = predict(inputs({ 'station-rowing': '', run: '' }));
    expect(result.complete).toBe(false);
    expect(result.missing).toEqual(['run', 'rowing']);
    expect(result.goalDiff).toBeNull();
    expect(result.cut).toEqual([]);
    expect(result.scenarios.base.total).toBe(7 * Math.round(300 * 1.05) + 360);
  });
  it('shares the cut to the goal so it adds up exactly', () => {
    const result = predict(inputs({ goal: '1:00:00' }));
    expect(result.goalDiff).toBeGreaterThan(0);
    expect(result.cut.reduce((sum, s) => sum + s.cut, 0)).toBe(result.goalDiff);
    expect(result.cutPercent).toBeGreaterThan(0);
    expect(result.segments).toHaveLength(17);
  });
  it('makes no cut plan when the goal is reached', () => {
    const result = predict(inputs({ goal: '3:00:00' }));
    expect(result.goalDiff).toBeLessThan(0);
    expect(result.cut).toEqual([]);
  });
});

describe('goal and penalty', () => {
  it('bases the cut on the segments, not the penalty', () => {
    const result = predict(inputs({ goal: '1:00:00', penalty: '1:00' })),
      segments = result.segments.reduce((sum, seg) => sum + seg.seconds, 0);
    expect(result.scenarios.base.total).toBe(segments + 60);
    expect(result.cut.reduce((sum, c) => sum + c.cut, 0)).toBe(result.goalDiff);
    expect(result.cutPercent).toBe(Math.round((result.goalDiff / segments) * 1000) / 10);
  });
  it('says when cutting segments cannot reach the goal', () => {
    const result = predict(inputs({ goal: '30:00', penalty: '40:00' }));
    expect(result.reachable).toBe(false);
    expect(result.cut).toEqual([]);
    expect(result.cutPercent).toBe(0);
  });
  it('keeps the signed difference when the goal is reached', () => {
    const result = predict(inputs({ goal: '3:00:00' }));
    expect(result.goalDiff).toBe(result.scenarios.base.total - 10800);
    expect(result.reachable).toBe(true);
  });
});

describe('shareCut', () => {
  it('splits whole seconds in proportion and adds up to the gap', () => {
    const segments = [
      { id: 'a', kind: 'run', seconds: 100 },
      { id: 'b', kind: 'run', seconds: 100 },
      { id: 'c', kind: 'run', seconds: 100 },
    ];
    const cut = shareCut(segments, 10);
    expect(cut.reduce((sum, s) => sum + s.cut, 0)).toBe(10);
    expect(cut.map((s) => s.cut)).toEqual([4, 3, 3]);
    expect(cut[0].id).toBe('a');
  });
  it('returns nothing for no gap', () => {
    expect(shareCut([{ id: 'a', seconds: 10 }], 0)).toEqual([]);
    expect(shareCut([{ id: 'a', seconds: 10 }], -5)).toEqual([]);
  });
});

const log = (over) => ({
  id: Math.random().toString(36),
  date: '2026-12-01',
  sessionType: 'single',
  time: 300,
  ...over,
});

describe('prefill from the training log', () => {
  it('lists the race condition for each division', () => {
    const women = raceStations('women-single'),
      men = raceStations('men-single');
    expect(women.find((s) => s.id === 'sled-push').load).toBe(102);
    expect(men.find((s) => s.id === 'sled-push').load).toBe(152);
    expect(women.find((s) => s.id === 'skierg').load).toBeNull();
  });
  it('uses only entries with the exact race condition', () => {
    const entries = [
      log({ exercise: 'sled-push', distance: 50, weight: 102, time: 200 }),
      log({ exercise: 'sled-push', distance: 50, weight: 152, time: 250 }),
      log({ exercise: 'sled-push', distance: 25, weight: 102, time: 90 }),
      log({ exercise: 'skierg', distance: 1000, weight: 10, time: 240 }),
      log({ exercise: 'skierg', distance: 1000, time: 250 }),
    ];
    expect(matchingEntry(entries, 'sled-push', 'women-single').time).toBe(200);
    expect(matchingEntry(entries, 'sled-push', 'men-single').time).toBe(250);
    expect(matchingEntry(entries, 'skierg', 'women-single').time).toBe(250);
    expect(matchingEntry(entries, 'rowing', 'women-single')).toBeNull();
  });
  it('picks the newest match', () => {
    const entries = [
      log({ exercise: 'wall-balls', reps: 100, weight: 4, time: 400, date: '2026-11-01' }),
      log({ exercise: 'wall-balls', reps: 100, weight: 4, time: 420, date: '2026-12-05' }),
    ];
    expect(matchingEntry(entries, 'wall-balls', 'women-single').time).toBe(420);
  });
  it('uses a 1 km run only, and shows a 5 km run as a hint', () => {
    const entries = [
      log({ exercise: 'run', distance: 5000, time: 1500 }),
      log({ exercise: 'run', distance: 1000, time: 280, date: '2026-11-01' }),
    ];
    expect(latestKmRun(entries).time).toBe(280);
    expect(latestFiveKm(entries).pace).toBe(300);
    expect(latestKmRun([entries[0]])).toBeNull();
    const filled = prefill(entries, 'women-single');
    expect(filled.run.time).toBe(280);
    expect(Object.keys(filled.stations)).toEqual(STATION_IDS);
  });
});

describe('saved estimates', () => {
  const value = inputs(),
    row = { id: 'p1', createdAt: '2026-12-09T00:00:00Z', ...snapshot(value, predict(value)) };
  it('keeps the inputs and the range', () => {
    expect(row.result.optimistic).toBeLessThanOrEqual(row.result.base);
    expect(row.result.goal).toBe(5340);
    expect(isStoredPrediction(row)).toBe(true);
    expect(shareParts(row).division).toBe('Women Single');
  });
  it('rejects broken rows', () => {
    expect(isStoredPrediction({ ...row, id: '' })).toBe(false);
    expect(isStoredPrediction({ ...row, division: 'mixed-doubles' })).toBe(false);
    expect(isStoredPrediction({ ...row, result: { ...row.result, base: -1 } })).toBe(false);
    expect(
      isStoredPrediction({ ...row, result: { ...row.result, optimistic: row.result.base + 1 } }),
    ).toBe(false);
    expect(isStoredPrediction(null)).toBe(false);
    expect(isStoredPrediction({ ...row, createdAt: undefined })).toBe(false);
  });
  it('lets a bad prediction fail the whole file check', () => {
    const data = { raceGoals: [], trainingEntries: [], predictions: [row] };
    expect(isUsableData(data)).toBe(true);
    expect(isUsableData({ ...data, predictions: [{ id: 'x' }] })).toBe(false);
  });
});
