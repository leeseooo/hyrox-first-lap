// Daily challenge results saved on this device (challengeAttempts in the store). Only official
// attempts are saved; practice runs never are. Kept apart from the engine so the import check
// and the home page can read results without the templates.
import { isValidDate } from '../training/dates.js';

export const OFFICIAL_PER_DAY = 3;
// Bump when a template or its numbers change. Rows keep the version they were played on, and
// only rows of the current version count for today's best.
export const CHALLENGE_VERSION = 1;
// Oldest rows go first past this many (three a day is close to a year).
export const ATTEMPT_LIMIT = 1000;
export const RECORD_VERSION = 1;
export const STATUSES = ['started', 'finished', 'failed'];
// Kept in step with TEMPLATE_IDS in daily.js (tests/challenge.test.js checks it).
export const KNOWN_TEMPLATES = [
  'steady-engine',
  'station-sprint',
  'negative-split',
  'stay-green',
  'final-kick',
  'tired-legs',
  'roxzone-flow',
];

const DAY_MS = 86400000;
const isCount = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
const isTime = (t) => typeof t === 'number' && Number.isFinite(t) && t >= 0 && t <= 3600;
const isPastTime = (text, now) => {
  const time = Date.parse(text);
  return typeof text === 'string' && Number.isFinite(time) && time <= now.getTime() + DAY_MS;
};
// A try starts on its challenge day, or just after UTC midnight when the page still showed it.
const startsOnDay = (createdAt, day) => {
  const lag = Date.parse(createdAt) - Date.parse(`${day}T00:00:00Z`);
  return lag >= 0 && lag < 2 * DAY_MS;
};

// A saved attempt the pages can trust. 'started' is an official attempt that never reached an
// end (the page was closed or reloaded): it uses up a try but has no time.
export function isStoredChallengeAttempt(row, now = new Date()) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
  if (typeof row.id !== 'string' || !row.id || row.id.length > 80) return false;
  if (!isValidDate(row.day) || row.challengeId !== `daily-${row.day}`) return false;
  if (!Number.isInteger(row.version) || row.version < 1 || row.version > RECORD_VERSION)
    return false;
  if (!Number.isInteger(row.challengeVersion) || row.challengeVersion < 1) return false;
  if (!KNOWN_TEMPLATES.includes(row.template) || !STATUSES.includes(row.status)) return false;
  if (!isPastTime(row.createdAt, now) || !startsOnDay(row.createdAt, row.day)) return false;
  if (row.status === 'started') return row.time === undefined && row.success === undefined;
  return (
    isTime(row.time) &&
    isCount(row.blowups, 1000) &&
    typeof row.success === 'boolean' &&
    (row.status === 'finished' || row.success === false)
  );
}

// A whole saved list: valid rows, no repeated id, at most ATTEMPT_LIMIT. The import check uses
// it and, like the other lists, refuses the file rather than keep part of it.
export function isStoredChallengeList(list, now = new Date()) {
  if (list === undefined) return true;
  if (!Array.isArray(list) || list.length > ATTEMPT_LIMIT) return false;
  const ids = new Set(list.map((row) => row?.id));
  return ids.size === list.length && list.every((row) => isStoredChallengeAttempt(row, now));
}

// The rows of one UTC day that the page can trust, oldest first.
const rowsOf = (attempts, day, now) =>
  attempts
    .filter((row) => row.day === day && isStoredChallengeAttempt(row, now))
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));

// { used, left, unfinished, best, cleared, played } for a day. unfinished: tries started and
// never ended (page left or reloaded). best: the fastest successful time on the current
// CHALLENGE_VERSION, or null.
export function daySummary(attempts, day, now = new Date()) {
  const rows = rowsOf(attempts, day, now),
    wins = rows.filter((row) => row.success && row.challengeVersion === CHALLENGE_VERSION);
  return {
    used: rows.length,
    left: Math.max(0, OFFICIAL_PER_DAY - rows.length),
    unfinished: rows.filter((row) => row.status === 'started').length,
    best: wins.length ? Math.min(...wins.map((row) => row.time)) : null,
    cleared: wins.length > 0,
    played: rows.some((row) => row.status !== 'started'),
  };
}

const addDay = (day, n) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

// Days in a row with an official attempt played to an end, cleared or not (it counts showing
// up, not winning). The streak is still
// alive when today has none yet but yesterday does.
export function streak(attempts, today, now = new Date()) {
  const days = new Set(
    attempts
      .filter((row) => row.status !== 'started' && isStoredChallengeAttempt(row, now))
      .map((row) => row.day),
  );
  let day = days.has(today) ? today : addDay(today, -1),
    count = 0;
  while (days.has(day)) {
    count++;
    day = addDay(day, -1);
  }
  return count;
}

// The list with `row` added or replaced (same id), newest ATTEMPT_LIMIT kept.
export function upsertAttempt(attempts, row) {
  const rest = attempts.filter((item) => item.id !== row.id);
  return [...rest, row]
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
    .slice(-ATTEMPT_LIMIT);
}

// A rough size of a time for analytics: 10-second steps, never the exact time.
export const timeBucket = (seconds) => Math.floor(seconds / 10) * 10;
