// Race goals and training entries: validation and the numbers the training page shows.
// Everything is stored in base units (seconds, metres, kilograms, whole reps) and only turned
// into text for display. Real race results live here; game times stay in the race's own key.
import { divisions } from '../data/divisions.js';
import { stations } from '../data/stations.js';
import { addDays, countdown, isValidDate, isValidTimeZone, weekStart } from './dates.js';

const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');

// The run, the eight stations in race order, and a whole HYROX (simulation or real race).
export const EXERCISES = [
  { id: 'run', label: 'Running', fields: ['distance', 'time'] },
  ...stations.map((station) => ({
    id: slug(station.name),
    label: station.name,
    fields: station.unit === 'reps' ? ['reps', 'weight', 'time'] : ['distance', 'weight', 'time'],
  })),
  { id: 'hyrox', label: 'Full HYROX', fields: ['time'] },
];

export const SESSION_TYPES = [
  { id: 'single', label: 'Single exercise' },
  { id: 'combo', label: 'Combo workout' },
  { id: 'full-sim', label: 'Full simulation' },
  { id: 'half-sim', label: 'Half simulation' },
  { id: 'race', label: 'Real race' },
];

export const NOTE_LIMIT = 500;
export const NAME_LIMIT = 80;
const DAY_SECONDS = 86400;

// "4:30", "1:05:00" or "90" (seconds) into whole seconds. null when it cannot be read.
export function parseDuration(text) {
  const value = String(text ?? '').trim();
  if (!/^\d+(:\d{1,2}){0,2}$/.test(value)) return null;
  const parts = value.split(':').map(Number);
  if (parts.slice(1).some((part) => part > 59)) return null;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

// 270 -> "4:30", 3900 -> "1:05:00".
export function formatDuration(seconds) {
  const total = Math.max(0, Math.round(seconds)),
    h = Math.floor(total / 3600),
    m = Math.floor((total % 3600) / 60),
    s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

const blank = (value) => value === undefined || value === null || String(value).trim() === '';

// A number from a form field: undefined when empty, NaN when it is not a valid number.
function readNumber(value, { integer = false, min = 0, max = Infinity } = {}) {
  if (blank(value)) return undefined;
  const number = Number(value);
  if (!Number.isFinite(number) || number < min || number > max) return NaN;
  if (integer && !Number.isInteger(number)) return NaN;
  return number;
}

function readTime(value, max = DAY_SECONDS) {
  if (blank(value)) return undefined;
  if (typeof value === 'number')
    return Number.isInteger(value) && value > 0 && value <= max ? value : NaN;
  const seconds = parseDuration(value);
  return seconds && seconds <= max ? seconds : NaN;
}

const result = (errors, value) =>
  Object.keys(errors).length ? { ok: false, errors } : { ok: true, value };

// Checks a race goal from the form (or a stored one). Returns { ok, value } or { ok, errors }
// where errors maps a field name to a short message key.
export function validateGoal(input = {}) {
  const errors = {},
    name = String(input.name ?? '').trim(),
    goalTime = readTime(input.goalTime);
  if (!name) errors.name = 'Enter the race name.';
  else if (name.length > NAME_LIMIT) errors.name = 'Use 80 characters or fewer.';
  if (!isValidDate(input.date)) errors.date = 'Choose the race date.';
  if (!isValidTimeZone(input.timeZone)) errors.timeZone = 'Choose a time zone.';
  if (!divisions.some((division) => division.id === input.division))
    errors.division = 'Choose a division.';
  if (Number.isNaN(goalTime)) errors.goalTime = 'Use h:mm:ss, for example 1:29:00.';
  // An official race from the list (src/data/races.js). Optional: typed-in races have none, and
  // a race that later leaves the list keeps its id and still counts down.
  const raceId = blank(input.raceId) ? undefined : String(input.raceId);
  if (raceId !== undefined && !/^[a-z0-9-]{1,64}$/.test(raceId)) errors.raceId = 'Choose a race.';
  return result(errors, {
    ...(raceId === undefined ? {} : { raceId }),
    name,
    date: input.date,
    timeZone: input.timeZone,
    division: input.division,
    ...(goalTime === undefined ? {} : { goalTime }),
    active: Boolean(input.active),
  });
}

export function validateEntry(input = {}) {
  const errors = {},
    exercise = EXERCISES.find((item) => item.id === input.exercise),
    distance = readNumber(input.distance, { max: 100000 }),
    reps = readNumber(input.reps, { integer: true, max: 10000 }),
    weight = readNumber(input.weight, { max: 500 }),
    rpe = readNumber(input.rpe, { integer: true, min: 1, max: 10 }),
    time = readTime(input.time),
    note = String(input.note ?? '').trim();
  if (!isValidDate(input.date)) errors.date = 'Choose a date.';
  if (!exercise) errors.exercise = 'Choose an exercise.';
  if (!SESSION_TYPES.some((type) => type.id === input.sessionType))
    errors.sessionType = 'Choose a session type.';
  if (Number.isNaN(distance)) errors.distance = 'Enter metres, 0 to 100000.';
  if (Number.isNaN(reps)) errors.reps = 'Enter whole reps.';
  if (Number.isNaN(weight)) errors.weight = 'Enter kilograms, 0 to 500.';
  if (Number.isNaN(time)) errors.time = 'Use m:ss or h:mm:ss.';
  if (Number.isNaN(rpe)) errors.rpe = 'RPE is 1 to 10.';
  if (note.length > NOTE_LIMIT) errors.note = 'Use 500 characters or fewer.';
  if (
    !errors.distance &&
    !errors.reps &&
    !errors.time &&
    [distance, reps, time].every((v) => v === undefined)
  )
    errors.time = 'Add a distance, reps or time.';
  const optional = { distance, reps, weight, time, rpe };
  return result(errors, {
    date: input.date,
    exercise: input.exercise,
    sessionType: input.sessionType,
    ...Object.fromEntries(Object.entries(optional).filter(([, value]) => value !== undefined)),
    ...(note ? { note } : {}),
  });
}

const hasId = (item) => typeof item?.id === 'string' && item.id !== '';

// Saved rows the page can trust: an id plus fields that pass the same checks as the form.
// Rows from a hand-edited or damaged file fail here and are left out.
export const isStoredGoal = (goal) => hasId(goal) && validateGoal(goal).ok;
export const isStoredEntry = (entry) => hasId(entry) && validateEntry(entry).ok;

const byNewest = (a, b) =>
  b.date.localeCompare(a.date) ||
  String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''));

export function recentEntries(entries, count = 10) {
  return [...entries].sort(byNewest).slice(0, count);
}

// The goal the countdown follows: the one marked active, otherwise the next race to come,
// otherwise the most recent past race. null when there are no goals. "To come" is judged in
// each race's own time zone, the same way the countdown counts.
export function activeGoal(goals, now = new Date()) {
  if (!goals.length) return null;
  const marked = goals.find((goal) => goal.active);
  if (marked) return marked;
  const sorted = [...goals].sort((a, b) => a.date.localeCompare(b.date));
  return sorted.find((goal) => countdown(goal, now).days >= 0) ?? sorted.at(-1);
}

// Marks one goal active and clears the others.
export function setActive(goals, id) {
  return goals.map((goal) => ({ ...goal, active: goal.id === id }));
}

// The conditions two efforts must share to be compared: same exercise, distance, reps and
// weight, and the same kind of session (a half simulation never beats a full one).
export function conditionKey(entry) {
  return [
    entry.exercise,
    entry.distance ?? '-',
    entry.reps ?? '-',
    entry.weight ?? '-',
    entry.sessionType,
  ].join('|');
}

// Fastest timed effort for each set of conditions, newest condition first.
export function personalBests(entries) {
  const best = new Map();
  for (const entry of entries) {
    if (entry.time === undefined) continue;
    const key = conditionKey(entry),
      current = best.get(key);
    if (
      !current ||
      entry.time < current.time ||
      (entry.time === current.time && entry.date < current.date)
    )
      best.set(key, entry);
  }
  return [...best.values()].sort(byNewest);
}

// Sessions, run distance and timed minutes for the week of `today` and the week before.
export function weeklySummary(entries, today) {
  const start = weekStart(today),
    previous = addDays(start, -7),
    end = addDays(start, 7);
  const sum = (from, to) => {
    const week = entries.filter((entry) => entry.date >= from && entry.date < to);
    return {
      entries: week.length,
      days: new Set(week.map((entry) => entry.date)).size,
      runMetres: week
        .filter((entry) => entry.exercise === 'run')
        .reduce((total, entry) => total + (entry.distance ?? 0), 0),
      seconds: week.reduce((total, entry) => total + (entry.time ?? 0), 0),
    };
  };
  return { start, thisWeek: sum(start, end), lastWeek: sum(previous, start) };
}

export const exerciseLabel = (id) => EXERCISES.find((item) => item.id === id)?.label ?? id;
export const sessionLabel = (id) => SESSION_TYPES.find((item) => item.id === id)?.label ?? id;
export const divisionLabel = (id) => divisions.find((item) => item.id === id)?.label ?? id;
