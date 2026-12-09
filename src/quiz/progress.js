// Checks and counts for the saved quiz progress. Kept apart from the question bank so the home
// page and the import check can use them without downloading every question.
export const COUNT_LIMIT = 100000;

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
  if (!Number.isInteger(progress.version) || progress.version < 1) return false;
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

// Questions tried at least once and questions whose last try was right, from saved progress.
export function progressCounts(progress) {
  const rows = Object.values(progress?.questions ?? {});
  return { tried: rows.length, right: rows.filter((row) => row.last === 'right').length };
}
