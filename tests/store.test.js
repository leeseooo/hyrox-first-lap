import { describe, expect, it } from 'vitest';
import {
  SCHEMA_VERSION,
  STORE_KEY,
  createStore,
  emptyData,
  migrate,
} from '../src/storage/store.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}
const now = () => new Date('2026-12-09T03:00:00Z');
const raceKeys = {
  'first-lap-best': '{"men-single":{"rules":3,"time":150}}',
  'first-lap-language': 'ko',
  'first-lap-analytics': 'granted',
  'first-lap-internal': '1',
};

describe('migrate', () => {
  it('accepts current data and fills missing lists', () => {
    const data = migrate({ schemaVersion: SCHEMA_VERSION, raceGoals: [{ id: 'a' }] });
    expect(data.raceGoals).toEqual([{ id: 'a' }]);
    expect(data.trainingEntries).toEqual([]);
  });
  it.each([
    ['null', null],
    ['an array', []],
    ['no version', { raceGoals: [] }],
    ['a future version', { schemaVersion: SCHEMA_VERSION + 1 }],
    ['a list that is not a list', { schemaVersion: 1, raceGoals: {} }],
    ['a list of non-objects', { schemaVersion: 1, raceGoals: [1] }],
    ['a broken profile', { schemaVersion: 1, athleteProfile: 'me' }],
  ])('rejects %s', (_, raw) => expect(migrate(raw)).toBeNull());
});

describe('createStore', () => {
  it('starts empty and saves under its own key', () => {
    const storage = memoryStorage(),
      store = createStore(storage, { now });
    expect(store.load()).toEqual(emptyData());
    const goal = store.stamp({ name: 'Seoul' });
    expect(store.update((d) => ({ ...d, raceGoals: [goal] }))).toEqual({ ok: true });
    expect(JSON.parse(storage.getItem(STORE_KEY)).raceGoals[0]).toMatchObject({
      name: 'Seoul',
      createdAt: '2026-12-09T03:00:00.000Z',
    });
    expect(createStore(storage).load().raceGoals).toHaveLength(1);
  });

  it('never touches the race keys', () => {
    const storage = memoryStorage(raceKeys),
      store = createStore(storage, { now });
    store.update((d) => ({ ...d, quizProgress: { answered: 3 } }));
    store.clear();
    store.importJson(JSON.stringify(emptyData()));
    for (const [key, value] of Object.entries(raceKeys)) expect(storage.getItem(key)).toBe(value);
  });

  it('backs up damaged data and starts clean', () => {
    const storage = memoryStorage({ [STORE_KEY]: '{not json' }),
      store = createStore(storage, { now });
    expect(store.load()).toEqual(emptyData());
    expect(storage.getItem(`${STORE_KEY}.backup-2026-12-09T03:00:00.000Z`)).toBe('{not json');
    expect(storage.getItem(STORE_KEY)).toBeNull();
  });

  it('reports a full storage and keeps working in memory', () => {
    const storage = memoryStorage();
    storage.setItem = () => {
      throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    };
    const store = createStore(storage, { now });
    expect(store.update((d) => ({ ...d, raceGoals: [{ id: 'a' }] }))).toEqual({
      ok: false,
      error: 'quota',
    });
    expect(store.load().raceGoals).toHaveLength(1);
  });

  it('does not lose an unsaved change on the next update', () => {
    const storage = memoryStorage(),
      setItem = storage.setItem,
      store = createStore(storage, { now });
    storage.setItem = () => {
      throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    };
    store.update((d) => ({ ...d, raceGoals: [{ id: 'first' }] }));
    store.update((d) => ({ ...d, raceGoals: [...d.raceGoals, { id: 'second' }] }));
    expect(store.load().raceGoals.map((g) => g.id)).toEqual(['first', 'second']);
    storage.setItem = setItem;
    expect(store.update((d) => d)).toEqual({ ok: true });
    expect(JSON.parse(storage.getItem(STORE_KEY)).raceGoals).toHaveLength(2);
  });

  it('works without storage at all', () => {
    const store = createStore(null, { now });
    expect(store.load()).toEqual(emptyData());
    expect(store.clear()).toEqual({ ok: false, error: 'unavailable' });
  });

  it('survives a storage that throws on read', () => {
    const store = createStore({
      getItem() {
        throw new Error('denied');
      },
    });
    expect(store.load()).toEqual(emptyData());
  });

  it('refuses an update that breaks the shape', () => {
    const storage = memoryStorage(),
      store = createStore(storage, { now });
    expect(store.update((d) => ({ ...d, raceGoals: 'x' }))).toEqual({
      ok: false,
      error: 'invalid',
    });
    expect(storage.getItem(STORE_KEY)).toBeNull();
  });

  it('does not let an update change the loaded data in place', () => {
    const store = createStore(memoryStorage(), { now });
    const before = store.load();
    store.update((d) => {
      d.raceGoals.push({ id: 'a' });
      return { ...d, schemaVersion: 1 };
    });
    expect(before.raceGoals).toEqual([]);
  });

  it('exports and imports a round trip, and rejects a bad file', () => {
    const a = createStore(memoryStorage(), { now });
    a.update((d) => ({ ...d, trainingEntries: [{ id: 't1', meters: 1000 }] }));
    const file = a.exportJson(),
      b = createStore(memoryStorage(), { now });
    expect(b.importJson(file)).toEqual({ ok: true });
    expect(b.load()).toEqual(a.load());
    expect(b.importJson('{"hello":1}')).toEqual({ ok: false, error: 'invalid' });
    expect(b.importJson('nope')).toEqual({ ok: false, error: 'invalid' });
    expect(b.load().trainingEntries).toHaveLength(1);
  });

  it('rejects a file that fails the caller check, and reads one without saving', () => {
    const storage = memoryStorage(),
      store = createStore(storage, { now }),
      file = JSON.stringify({ ...emptyData(), raceGoals: [{ id: 'g' }] });
    expect(store.parseImport(file).raceGoals).toEqual([{ id: 'g' }]);
    expect(storage.getItem(STORE_KEY)).toBeNull();
    expect(store.importJson(file, () => false)).toEqual({ ok: false, error: 'invalid' });
    expect(store.load().raceGoals).toEqual([]);
  });

  it('gives every stamped item its own id', () => {
    const store = createStore(memoryStorage(), { now });
    expect(store.stamp({}).id).not.toBe(store.stamp({}).id);
  });

  it('turns read-only on data from a newer version and leaves it alone', () => {
    const saved = JSON.stringify({ schemaVersion: SCHEMA_VERSION + 1, raceGoals: [{ id: 'v2' }] }),
      storage = memoryStorage({ [STORE_KEY]: saved }),
      store = createStore(storage, { now });
    expect(store.isReadOnly()).toBe(true);
    expect(store.update((d) => d)).toEqual({ ok: false, error: 'readonly' });
    expect(store.clear()).toEqual({ ok: false, error: 'readonly' });
    expect(storage.getItem(STORE_KEY)).toBe(saved);
  });

  it('keeps damaged data in place when the backup cannot be written', () => {
    const storage = memoryStorage({ [STORE_KEY]: '{not json' });
    storage.setItem = () => {
      throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    };
    const store = createStore(storage, { now });
    expect(store.update((d) => d)).toEqual({ ok: false, error: 'readonly' });
    expect(storage.getItem(STORE_KEY)).toBe('{not json');
  });

  it('does not drop what another tab saved', () => {
    const storage = memoryStorage(),
      a = createStore(storage, { now }),
      b = createStore(storage, { now });
    a.load();
    b.update((d) => ({ ...d, raceGoals: [{ id: 'goal' }] }));
    a.update((d) => ({ ...d, trainingEntries: [{ id: 'run' }] }));
    const saved = JSON.parse(storage.getItem(STORE_KEY));
    expect(saved.raceGoals).toEqual([{ id: 'goal' }]);
    expect(saved.trainingEntries).toEqual([{ id: 'run' }]);
  });

  it('keeps the current data when an import cannot be saved', () => {
    const storage = memoryStorage(),
      store = createStore(storage, { now });
    store.update((d) => ({ ...d, raceGoals: [{ id: 'mine' }] }));
    storage.setItem = () => {
      throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    };
    expect(store.importJson(JSON.stringify(emptyData()))).toEqual({ ok: false, error: 'quota' });
    expect(store.load().raceGoals).toEqual([{ id: 'mine' }]);
  });
});
