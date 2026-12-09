import { describe, expect, it } from 'vitest';
import {
  addDays,
  countdown,
  dDayLabel,
  dateIn,
  daysBetween,
  isValidDate,
  isValidTimeZone,
  weekStart,
} from '../src/training/dates.js';
import {
  EXERCISES,
  activeGoal,
  conditionKey,
  formatDuration,
  isStoredEntry,
  isStoredGoal,
  parseDuration,
  personalBests,
  recentEntries,
  setActive,
  validateEntry,
  validateGoal,
  weeklySummary,
} from '../src/training/model.js';
import { isUsableData } from '../src/storage/rows.js';

describe('dates', () => {
  it('accepts real calendar dates only, leap days included', () => {
    expect(isValidDate('2028-02-29')).toBe(true);
    expect(isValidDate('2027-02-29')).toBe(false);
    expect(isValidDate('2027-13-01')).toBe(false);
    expect(isValidDate('2027-1-01')).toBe(false);
    expect(isValidDate(null)).toBe(false);
  });
  it('checks time zones', () => {
    expect(isValidTimeZone('Asia/Seoul')).toBe(true);
    expect(isValidTimeZone('Mars/Base')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
  });
  it('reads the calendar date in a given zone', () => {
    const instant = new Date('2026-12-09T20:00:00Z');
    expect(dateIn('Asia/Seoul', instant)).toBe('2026-12-10');
    expect(dateIn('America/Los_Angeles', instant)).toBe('2026-12-09');
  });
  it('counts days across a leap year and a year end', () => {
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2027-01-01', '2026-12-31')).toBe(-1);
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  });
  it('starts weeks on Monday', () => {
    expect(weekStart('2026-12-09')).toBe('2026-12-07'); // Wednesday
    expect(weekStart('2026-12-13')).toBe('2026-12-07'); // Sunday
    expect(weekStart('2026-12-07')).toBe('2026-12-07');
  });
  it('counts down in the race time zone, not the device zone', () => {
    // 23:30 on 13 March in Seoul is still 13 March: race day is tomorrow there.
    const now = new Date('2027-03-13T14:30:00Z'),
      goal = { date: '2027-03-14', timeZone: 'Asia/Seoul' };
    expect(countdown(goal, now)).toEqual({ days: 1, status: 'upcoming' });
    expect(countdown(goal, new Date('2027-03-13T15:30:00Z'))).toEqual({ days: 0, status: 'today' });
    expect(countdown(goal, new Date('2027-03-16T00:00:00Z'))).toEqual({ days: -2, status: 'past' });
  });
  it('labels the countdown', () => {
    expect(dDayLabel({ days: 12 })).toBe('D-12');
    expect(dDayLabel({ days: 0 })).toBe('D-DAY');
    expect(dDayLabel({ days: -3 })).toBe('D+3');
  });
});

describe('durations', () => {
  it('parses and formats', () => {
    expect(parseDuration('4:30')).toBe(270);
    expect(parseDuration('1:05:00')).toBe(3900);
    expect(parseDuration('90')).toBe(90);
    expect(parseDuration('4:75')).toBeNull();
    expect(parseDuration('abc')).toBeNull();
    expect(formatDuration(270)).toBe('4:30');
    expect(formatDuration(3900)).toBe('1:05:00');
  });
});

const goalInput = {
  name: 'HYROX Seoul',
  date: '2027-03-14',
  timeZone: 'Asia/Seoul',
  division: 'women-single',
  goalTime: '1:29:00',
};

describe('validateGoal', () => {
  it('turns form text into stored values', () => {
    expect(validateGoal(goalInput)).toEqual({
      ok: true,
      value: { ...goalInput, goalTime: 5340, active: false },
    });
  });
  it('leaves the goal time optional', () => {
    const { value } = validateGoal({ ...goalInput, goalTime: '' });
    expect(value).not.toHaveProperty('goalTime');
  });
  it('reports every bad field', () => {
    const { ok, errors } = validateGoal({
      name: ' ',
      date: '2027-02-30',
      timeZone: 'X',
      division: 'pro',
      goalTime: '1:99',
    });
    expect(ok).toBe(false);
    expect(Object.keys(errors).sort()).toEqual([
      'date',
      'division',
      'goalTime',
      'name',
      'timeZone',
    ]);
  });
  it('limits the name', () => {
    expect(validateGoal({ ...goalInput, name: 'x'.repeat(81) }).errors.name).toBeTruthy();
  });
});

const entryInput = {
  date: '2026-12-09',
  exercise: 'run',
  sessionType: 'single',
  distance: '1000',
  time: '4:30',
};

describe('validateEntry', () => {
  it('stores base units and drops empty fields', () => {
    expect(validateEntry({ ...entryInput, weight: '', rpe: '7', note: '  easy  ' })).toEqual({
      ok: true,
      value: { ...entryInput, distance: 1000, time: 270, rpe: 7, note: 'easy' },
    });
  });
  it('needs a distance, reps or time', () => {
    const { errors } = validateEntry({ ...entryInput, distance: '', time: '' });
    expect(errors.time).toBeTruthy();
  });
  it('rejects bad numbers', () => {
    const { errors } = validateEntry({
      ...entryInput,
      distance: '-1',
      reps: '2.5',
      weight: '600',
      rpe: '11',
      time: 'x',
      exercise: 'swim',
      sessionType: 'nap',
      note: 'x'.repeat(501),
    });
    expect(Object.keys(errors).sort()).toEqual(
      ['distance', 'exercise', 'note', 'reps', 'rpe', 'sessionType', 'time', 'weight'].sort(),
    );
  });
  it('knows the run, all eight stations and a full race', () => {
    expect(EXERCISES.map((e) => e.id)).toEqual([
      'run',
      'skierg',
      'sled-push',
      'sled-pull',
      'burpee-broad-jumps',
      'rowing',
      'farmers-carry',
      'sandbag-lunges',
      'wall-balls',
      'hyrox',
    ]);
  });
});

const entry = (over) => ({ ...entryInput, distance: 1000, time: 270, ...over });

describe('stored rows', () => {
  const goal = { id: 'g', ...goalInput, goalTime: 5340, active: false },
    saved = entry({ id: 'e' });
  it('accepts rows the page saved', () => {
    expect(isStoredGoal(goal)).toBe(true);
    expect(isStoredEntry(saved)).toBe(true);
  });
  it('rejects rows without an id or with broken fields', () => {
    expect(isStoredGoal({ ...goal, id: undefined })).toBe(false);
    expect(isStoredGoal({ id: 'g', name: 'x' })).toBe(false);
    expect(isStoredEntry({ ...saved, date: 12 })).toBe(false);
    expect(isStoredEntry({ id: 'e', exercise: 'run' })).toBe(false);
  });
  it('checks a whole file', () => {
    const data = { raceGoals: [goal], trainingEntries: [saved], predictions: [] };
    expect(isUsableData(data)).toBe(true);
    expect(isUsableData({ ...data, raceGoals: [{ id: 'g' }] })).toBe(false);
  });
});

describe('lists and summaries', () => {
  it('sorts newest first', () => {
    const list = [
      entry({ id: 'a', date: '2026-12-01' }),
      entry({ id: 'b', date: '2026-12-09', createdAt: '1' }),
      entry({ id: 'c', date: '2026-12-09', createdAt: '2' }),
    ];
    expect(recentEntries(list, 2).map((e) => e.id)).toEqual(['c', 'b']);
  });
  it('compares bests only under the same conditions', () => {
    const list = [
      entry({ id: 'slow', time: 280 }),
      entry({ id: 'fast', time: 260 }),
      entry({ id: 'longer', distance: 2000, time: 600 }),
      entry({ id: 'race', sessionType: 'race', time: 300 }),
      entry({ id: 'half', sessionType: 'half-sim', time: 200 }),
      entry({ id: 'untimed', time: undefined }),
    ];
    expect(
      personalBests(list)
        .map((e) => e.id)
        .sort(),
    ).toEqual(['fast', 'half', 'longer', 'race']);
  });
  it('keeps each session type in its own bucket', () => {
    expect(conditionKey(entry({ sessionType: 'half-sim' }))).not.toBe(
      conditionKey(entry({ sessionType: 'full-sim' })),
    );
    expect(conditionKey(entry({ sessionType: 'single' }))).not.toBe(
      conditionKey(entry({ sessionType: 'combo' })),
    );
  });
  it('picks the active goal, else the next race, else the last one', () => {
    const zone = 'Asia/Seoul',
      goals = [
        { id: 'past', date: '2026-10-01', timeZone: zone },
        { id: 'next', date: '2027-03-14', timeZone: zone },
        { id: 'later', date: '2027-06-01', timeZone: zone },
      ],
      now = new Date('2026-12-09T03:00:00Z');
    expect(activeGoal(goals, now).id).toBe('next');
    expect(activeGoal(setActive(goals, 'later'), now).id).toBe('later');
    expect(activeGoal([goals[0]], now).id).toBe('past');
    expect(activeGoal([], now)).toBeNull();
    expect(setActive(goals, 'later').filter((g) => g.active)).toHaveLength(1);
  });
  it('still follows a race on its day in the race time zone', () => {
    // 10:00 UTC on 14 March: race day in Los Angeles is still to come (it is 03:00 there).
    const goals = [
      { id: 'la', date: '2027-03-14', timeZone: 'America/Los_Angeles' },
      { id: 'later', date: '2027-06-01', timeZone: 'America/Los_Angeles' },
    ];
    expect(activeGoal(goals, new Date('2027-03-14T10:00:00Z')).id).toBe('la');
  });
  it('sums this week and last week', () => {
    const list = [
      entry({ date: '2026-12-07' }),
      entry({ date: '2026-12-09', exercise: 'skierg', distance: 1000, time: 240 }),
      entry({ date: '2026-12-09' }),
      entry({ date: '2026-12-02' }),
      entry({ date: '2026-11-20' }),
    ];
    const summary = weeklySummary(list, '2026-12-09');
    expect(summary.start).toBe('2026-12-07');
    expect(summary.thisWeek).toEqual({ entries: 3, days: 2, runMetres: 2000, seconds: 780 });
    expect(summary.lastWeek).toEqual({ entries: 1, days: 1, runMetres: 1000, seconds: 270 });
  });
});
