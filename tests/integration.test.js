import { describe, expect, it } from 'vitest';
import { daySummary } from '../src/challenge/records.js';
import { progressCounts } from '../src/quiz/progress.js';
import { isUsableData } from '../src/storage/rows.js';
import { createStore, emptyData, migrate } from '../src/storage/store.js';
import { latestResult } from '../src/type-test/model.js';
import { fullData, step02Data } from './support/full-data.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

const now = () => new Date('2026-12-09T05:00:00Z');
const LISTS = [
  'raceGoals',
  'trainingEntries',
  'predictions',
  'doublesPlans',
  'challengeAttempts',
  'typeTestResults',
];

describe('a file with every kind of saved data', () => {
  const data = fullData();
  it('holds one valid row in every list and quiz progress', () => {
    for (const name of LISTS) expect(data[name]).toHaveLength(1);
    expect(data.quizProgress.rounds).toBe(1);
    expect(isUsableData(migrate(data))).toBe(true);
  });
  it('survives export then import into an empty device', () => {
    const from = createStore(memoryStorage(), { now });
    expect(from.importJson(JSON.stringify(data), isUsableData)).toEqual({ ok: true });
    const text = from.exportJson(),
      to = createStore(memoryStorage(), { now });
    expect(to.importJson(text, isUsableData)).toEqual({ ok: true });
    expect(to.load()).toEqual({ ...emptyData(), ...data });
  });
  it('shows on the pages that read it', () => {
    const loaded = migrate(data);
    expect(latestResult(loaded.typeTestResults).id).toBe('type-1');
    expect(daySummary(loaded.challengeAttempts, '2026-12-09', now()).cleared).toBe(true);
    expect(progressCounts(loaded.quizProgress).tried).toBeGreaterThan(0);
  });
});

describe('a file exported by Step 2', () => {
  it('imports with the newer lists empty', () => {
    const store = createStore(memoryStorage(), { now });
    expect(store.importJson(JSON.stringify(step02Data()), isUsableData)).toEqual({ ok: true });
    const loaded = store.load();
    expect(loaded.raceGoals).toHaveLength(1);
    expect(loaded.trainingEntries).toHaveLength(1);
    for (const name of ['predictions', 'doublesPlans', 'challengeAttempts', 'typeTestResults'])
      expect(loaded[name]).toEqual([]);
    expect(loaded.quizProgress).toBeNull();
  });
});
