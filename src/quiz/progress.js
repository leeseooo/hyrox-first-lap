// Checks and counts for the saved quiz progress. Kept apart from the question bank so the home
// page and the import check can use them without downloading every question.
export const COUNT_LIMIT = 100000;

// Bumped when the saved shape changes. Progress from a newer version is not trusted here, the
// same way the store turns read-only for data from a newer FIRST LAP.
export const QUIZ_VERSION = 1;

// The current season and its question ids, so the home card counts the same questions as the
// quiz page without downloading the bank. tests/quiz.test.js checks this matches questions.js.
export const CURRENT_SEASON = '26/27';
export const CURRENT_IDS = [
  'basics-total-run-distance',
  'basics-min-age',
  'basics-singles-division-count',
  'basics-fast-lane-pace',
  'basics-last-station',
  'basics-timing-chip-location',
  'basics-headphones',
  'basics-permitted-item',
  'basics-penalty-window',
  'stations-full-order',
  'stations-sled-push-women-open',
  'stations-sled-pull-men-open',
  'stations-sled-push-women-pro',
  'stations-farmers-men-pro',
  'stations-lunge-men-open',
  'stations-wall-ball-target-women',
  'stations-wall-ball-men-open',
  'stations-wall-ball-women-pro',
  'stations-bbj-foot-stagger',
  'stations-bbj-hand-position',
  'stations-sled-pull-standing',
  'stations-wall-ball-bounce-catch',
  'stations-bbj-distance',
  'doubles-division-count',
  'doubles-you-go-i-go',
  'doubles-enter-station-together',
  'doubles-finish-time',
  'doubles-resting-partner-stance',
  'doubles-bbj-handover',
  'doubles-no-forward-pass',
  'doubles-wall-ball-flying-transition',
  'relay-member-split',
  'relay-transition-handover',
  'relay-back-to-back-tz',
  'relay-wall-ball-reunion',
  'penalties-roxzone-arch',
  'penalties-missed-lap',
  'penalties-wrong-station-order',
  'penalties-missed-station',
  'penalties-warning-then-15s',
  'penalties-kettlebell-return',
  'penalties-sandbag-shoulders',
  'penalties-wall-ball-warning',
  'penalties-doubles-run-ahead',
  'penalties-who-can-dq',
];

const DAY_MS = 86400000,
  ID = /^[a-z0-9-]{1,80}$/,
  isCount = (n) => Number.isInteger(n) && n >= 0 && n <= COUNT_LIMIT;

const isPastTime = (text, now) => {
  const time = Date.parse(text);
  return typeof text === 'string' && Number.isFinite(time) && time <= now.getTime() + DAY_MS;
};

// Saved progress the page can trust. null (no quiz played yet) is fine. Rows for questions no
// longer in the bank are allowed and ignored, but the whole thing stays small.
export function isStoredQuizProgress(progress, now = new Date()) {
  if (progress === null || progress === undefined) return true;
  if (typeof progress !== 'object' || Array.isArray(progress)) return false;
  if (
    !Number.isInteger(progress.version) ||
    progress.version < 1 ||
    progress.version > QUIZ_VERSION
  )
    return false;
  if (!isCount(progress.rounds) || !isPastTime(progress.updatedAt, now)) return false;
  const rows = progress.questions;
  if (!rows || typeof rows !== 'object' || Array.isArray(rows)) return false;
  const entries = Object.entries(rows);
  if (entries.length > 500) return false;
  return entries.every(
    ([id, row]) =>
      ID.test(id) &&
      row &&
      typeof row === 'object' &&
      isCount(row.seen) &&
      isCount(row.correct) &&
      row.correct <= row.seen &&
      row.seen > 0 &&
      (row.last === 'right' || row.last === 'wrong') &&
      isPastTime(row.at, now),
  );
}

// Questions tried at least once and questions whose last try was right, out of `ids` (the
// current season by default). Rows for other seasons or for questions dropped from the bank are
// left out, so the home card and the quiz page agree.
export function progressCounts(progress, ids = CURRENT_IDS) {
  const rows = progress?.questions ?? {},
    tried = ids.filter((id) => rows[id]);
  return { tried: tried.length, right: tried.filter((id) => rows[id].last === 'right').length };
}
