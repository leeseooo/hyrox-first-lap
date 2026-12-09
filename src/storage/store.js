// Everything the new pages keep on this device, under one versioned key. The race's own
// keys (first-lap-best, first-lap-language, first-lap-analytics, first-lap-internal) are
// never read, written or removed here.
export const STORE_KEY = 'first-lap-data';
export const SCHEMA_VERSION = 1;

const LISTS = [
  'raceGoals',
  'trainingEntries',
  'predictions',
  'doublesPlans',
  'challengeAttempts',
  'typeTestResults',
];

export function emptyData() {
  return {
    schemaVersion: SCHEMA_VERSION,
    athleteProfile: null,
    quizProgress: null,
    ...Object.fromEntries(LISTS.map((name) => [name, []])),
  };
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Upgrades older saved data to SCHEMA_VERSION. Returns null when the data cannot be trusted.
// Each future version adds one step here, e.g. `if (data.schemaVersion === 1) { ...; = 2 }`.
export function migrate(raw) {
  if (!isObject(raw) || !Number.isInteger(raw.schemaVersion)) return null;
  if (raw.schemaVersion < 1 || raw.schemaVersion > SCHEMA_VERSION) return null;
  const data = { ...emptyData(), ...raw, schemaVersion: SCHEMA_VERSION };
  for (const name of LISTS)
    if (!Array.isArray(data[name]) || !data[name].every(isObject)) return null;
  for (const name of ['athleteProfile', 'quizProgress'])
    if (data[name] !== null && !isObject(data[name])) return null;
  return data;
}

export function newId() {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function errorKind(error) {
  const name = error?.name ?? '';
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED'
    ? 'quota'
    : 'unavailable';
}

// storage: localStorage or anything with getItem/setItem. It may be null or throw (private
// browsing, blocked cookies); the store then works in memory and saves report the failure.
// Data from a newer version (a rollback, or an old tab left open) is never overwritten: the
// store turns read-only. Damaged data is copied to a backup key before it is replaced, and
// when that copy fails the store also turns read-only.
export function createStore(storage, { now = () => new Date() } = {}) {
  let data = null,
    readOnly = false,
    // True while memory holds a change that the last write could not save.
    unsaved = false;

  // Returns the saved data, or null when storage cannot be read at all.
  function read() {
    let text;
    try {
      if (!storage) return null;
      text = storage.getItem(STORE_KEY);
    } catch {
      return null;
    }
    if (text === null) return emptyData();
    let raw;
    try {
      raw = JSON.parse(text);
    } catch {}
    if (Number.isInteger(raw?.schemaVersion) && raw.schemaVersion > SCHEMA_VERSION) {
      readOnly = true;
      return emptyData();
    }
    const parsed = migrate(raw);
    if (parsed) return parsed;
    try {
      storage.setItem(`${STORE_KEY}.backup-${now().toISOString()}`, text);
      storage.removeItem(STORE_KEY);
    } catch {
      readOnly = true;
    }
    return emptyData();
  }

  function write(next) {
    if (readOnly) return { ok: false, error: 'readonly' };
    try {
      if (!storage) throw new Error('unavailable');
      storage.setItem(STORE_KEY, JSON.stringify(next));
      return { ok: true };
    } catch (error) {
      return { ok: false, error: errorKind(error) };
    }
  }

  const load = () => (data ??= read() ?? emptyData());
  // Another tab may have saved since this one loaded, so start every change from storage.
  // After a failed save, memory is newer than storage and stays the starting point.
  const fresh = () => (unsaved ? load() : (data = read() ?? load()));
  const keep = (next, result) => {
    if (result.ok || result.error !== 'readonly') data = next;
    unsaved = !result.ok && result.error !== 'readonly';
  };

  // Reads an exported file without saving it. Returns the data, or null when it is not
  // FIRST LAP data or `check(data)` rejects it.
  function parseImport(text, check = () => true) {
    let next = null;
    try {
      next = migrate(JSON.parse(text));
    } catch {}
    return next && check(next) ? next : null;
  }

  return {
    load,
    // Reads storage again, for data another tab or page may have saved since. Keeps memory
    // when it holds a change that could not be saved yet.
    reload: () => fresh(),
    isReadOnly: () => (load(), readOnly),
    // fn gets a copy of the data and returns the next data. Returns { ok, error? }. When the
    // save fails because storage is full or blocked, the change still lives in memory for
    // this visit so nothing typed is lost.
    update(fn) {
      const next = migrate(fn(structuredClone(fresh())));
      if (!next) return { ok: false, error: 'invalid' };
      const result = write(next);
      keep(next, result);
      return result;
    },
    exportJson() {
      return JSON.stringify(load(), null, 2);
    },
    parseImport,
    // Replaces everything with an exported file. Returns { ok, error? }; on any failure the
    // current data stays as it was, in memory and in storage.
    importJson(text, check) {
      const next = parseImport(text, check);
      if (!next) return { ok: false, error: 'invalid' };
      load();
      const result = write(next);
      if (result.ok) ((data = next), (unsaved = false));
      return result;
    },
    clear() {
      load();
      const next = emptyData(),
        result = write(next);
      if (result.ok) ((data = next), (unsaved = false));
      return result;
    },
    // Adds id and timestamps to a new list item.
    stamp(item) {
      const time = now().toISOString();
      return { id: newId(), createdAt: time, updatedAt: time, ...item };
    },
  };
}
