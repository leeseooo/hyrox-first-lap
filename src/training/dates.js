// Calendar dates for race goals and training entries. A race day is a calendar date in the
// race's own time zone ("2027-03-14" in Asia/Seoul), never a timestamp, so the countdown
// does not shift with the device's time zone or daylight saving.

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidDate(text) {
  const m = DATE.exec(String(text ?? ''));
  if (!m) return false;
  const [y, mo, d] = m.slice(1).map(Number),
    date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

export function isValidTimeZone(zone) {
  if (typeof zone !== 'string' || !zone) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

export function deviceTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

// "YYYY-MM-DD" for the instant `now` as seen in `zone`.
export function dateIn(zone, now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: isValidTimeZone(zone) ? zone : 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type) => parts.find((part) => part.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

const dayNumber = (text) => {
  const [y, m, d] = text.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
};

// Whole calendar days from a to b (both "YYYY-MM-DD"). Negative when b is earlier.
export function daysBetween(a, b) {
  return dayNumber(b) - dayNumber(a);
}

export function addDays(text, days) {
  return new Date((dayNumber(text) + days) * 86400000).toISOString().slice(0, 10);
}

// Monday of the week that contains the date.
export function weekStart(text) {
  const weekday = (new Date(dayNumber(text) * 86400000).getUTCDay() + 6) % 7;
  return addDays(text, -weekday);
}

// { days, status } for a race goal: days is how many calendar days remain in the race's time
// zone, status is 'upcoming', 'today' or 'past'.
export function countdown(goal, now = new Date()) {
  const days = daysBetween(dateIn(goal.timeZone, now), goal.date);
  return { days, status: days > 0 ? 'upcoming' : days === 0 ? 'today' : 'past' };
}

// "D-12", "D-DAY", "D+3".
export function dDayLabel({ days }) {
  return days === 0 ? 'D-DAY' : days > 0 ? `D-${days}` : `D+${-days}`;
}
