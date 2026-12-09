import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CHALLENGE_VERSION,
  TEMPLATES,
  TEMPLATE_IDS,
  challengeWindow,
  dailyChallenge,
  hashText,
  seededRng,
  utcDay,
} from '../src/challenge/daily.js';
import {
  createRun,
  judge,
  roundTime,
  overallProgress,
  segmentsFor,
  stepRun,
} from '../src/challenge/engine.js';
import {
  KNOWN_TEMPLATES,
  OFFICIAL_PER_DAY,
  daySummary,
  isStoredChallengeAttempt,
  isStoredChallengeList,
  streak,
  timeBucket,
  upsertAttempt,
} from '../src/challenge/records.js';
import { challengeCard } from '../src/app/home.js';
import { isUsableData } from '../src/storage/rows.js';
import { korean, setLocale } from '../src/i18n/index.js';

const NOW = new Date('2026-12-09T12:00:00Z');
const DT = 1 / 60;

// Plays a challenge with a scripted hold. policy(run, challenge) -> holding. lag: seconds
// between a decision and the hold changing, like a person reacting to the screen.
function play(challenge, policy, limit = 600, lag = 0) {
  const frames = Math.round(lag / DT),
    decisions = [];
  let run = createRun(challenge);
  run = stepRun(run, challenge, { holding: true, dt: DT });
  for (let t = 0; t < limit && !run.end; t += DT) {
    decisions.push(policy(run, challenge));
    const holding = decisions.length > frames ? decisions[decisions.length - 1 - frames] : true;
    run = stepRun(run, challenge, { holding, dt: DT });
  }
  return run;
}
const never = () => false;
const smart = (run) => run.sim.effort < 0.55;
// Saves the push for the second half, for the negative split.
const late = (run, challenge) =>
  run.segment >= challenge.segments.length / 2 && run.sim.effort < 0.6;
const always = () => true;

const days = (from, count) =>
  Array.from({ length: count }, (_, i) =>
    new Date(Date.parse(`${from}T00:00:00Z`) + i * 86400000).toISOString().slice(0, 10),
  );

let n = 0;
const row = (overrides = {}) => ({
  id: `row-${++n}`,
  createdAt: '2026-12-09T10:00:00.000Z',
  updatedAt: '2026-12-09T10:00:00.000Z',
  day: '2026-12-09',
  challengeId: 'daily-2026-12-09',
  version: 1,
  challengeVersion: 1,
  template: 'roxzone-flow',
  status: 'finished',
  time: 40.5,
  blowups: 0,
  success: true,
  ...overrides,
});
const onDay = (day, overrides = {}) =>
  row({ day, challengeId: `daily-${day}`, createdAt: `${day}T10:00:00.000Z`, ...overrides });

describe('seed and rotation', () => {
  it('hashes and draws the same numbers every time', () => {
    expect(hashText('daily-2026-12-09:v1')).toBe(hashText('daily-2026-12-09:v1'));
    expect(hashText('a')).not.toBe(hashText('b'));
    const a = seededRng(42),
      b = seededRng(42);
    const first = Array.from({ length: 5 }, a);
    expect(Array.from({ length: 5 }, b)).toEqual(first);
    expect(first.every((x) => x >= 0 && x < 1)).toBe(true);
  });
  it('builds the same challenge for the same UTC day', () => {
    expect(dailyChallenge('2026-12-09')).toEqual(dailyChallenge('2026-12-09'));
    expect(dailyChallenge('2026-12-09').id).toBe('daily-2026-12-09');
    expect(dailyChallenge('2026-12-09').version).toBe(CHALLENGE_VERSION);
  });
  it('reads the day in UTC, not local time', () => {
    expect(utcDay(new Date('2026-12-09T23:59:59Z'))).toBe('2026-12-09');
    expect(utcDay(new Date('2026-12-10T00:00:00Z'))).toBe('2026-12-10');
    // 08:30 on the 10th in Seoul is still the 9th in UTC.
    expect(utcDay(new Date('2026-12-10T08:30:00+09:00'))).toBe('2026-12-09');
  });
  it('uses every template once in any 7 days in a row', () => {
    for (const start of ['2026-12-09', '2027-02-25', '2028-02-27']) {
      const ids = days(start, 7).map((day) => dailyChallenge(day).template);
      expect(new Set(ids).size).toBe(TEMPLATES.length);
    }
  });
  it('changes the numbers with the version', () => {
    expect(dailyChallenge('2026-12-09', 2).seed).not.toBe(dailyChallenge('2026-12-09', 1).seed);
  });
  it('opens at UTC midnight for one day', () => {
    const { start, end } = challengeWindow('2026-12-09');
    expect(start.toISOString()).toBe('2026-12-09T00:00:00.000Z');
    expect(end.getTime() - start.getTime()).toBe(86400000);
  });
  it('keeps the saved template list in step with the templates', () => {
    expect(KNOWN_TEMPLATES).toEqual(TEMPLATE_IDS);
  });
});

describe('every template over a month', () => {
  const month = days('2026-12-01', 35).map((day) => dailyChallenge(day));
  it('can be cleared with good pacing and is lost by never pushing', () => {
    for (const challenge of month) {
      const good = challenge.rules.negativeSplit ? late : smart;
      expect(judge(play(challenge, good), challenge).success, challenge.id).toBe(true);
      expect(judge(play(challenge, never), challenge).success, challenge.id).toBe(false);
    }
  });
  it('punishes holding the whole way when blowups or the red line count', () => {
    for (const challenge of month.filter((c) => c.rules.failOn || c.rules.maxBlowups !== undefined))
      expect(judge(play(challenge, always), challenge).success, challenge.id).toBe(false);
  });
  it('stays short', () => {
    for (const challenge of month) {
      const run = play(challenge, challenge.rules.negativeSplit ? late : smart);
      expect(run.clock).toBeGreaterThan(10);
      expect(run.clock).toBeLessThan(90);
    }
  });
  it('fills every goal placeholder', () => {
    for (const challenge of month)
      for (const key of challenge.goal.match(/\{(\w+)\}/g) ?? [])
        expect(challenge.values[key.slice(1, -1)], `${challenge.id} ${key}`).toBeDefined();
  });
});

describe('every template over a year', () => {
  const year = days('2026-12-01', 364).map((day) => dailyChallenge(day));
  const wins = (challenge, policy, lag) => judge(play(challenge, policy, 600, lag), challenge);
  it('is lost by holding the whole way and by never holding, every day', () => {
    for (const challenge of year) {
      expect(wins(challenge, always).success, `${challenge.id} always`).toBe(false);
      expect(wins(challenge, never).success, `${challenge.id} never`).toBe(false);
    }
  });
  it('is won every day by pulsing on the heart rate with a 200 ms reaction', () => {
    for (const challenge of year) {
      const good = challenge.rules.negativeSplit ? late : smart;
      expect(wins(challenge, good, 0.2).success, challenge.id).toBe(true);
    }
  });
});

describe('engine', () => {
  const challenge = {
    segments: segmentsFor([
      { mode: 'run', station: 0 },
      { mode: 'run', station: 1 },
    ]),
    rules: {},
    startEffort: 0,
  };
  it('waits for the first hold, then keeps moving', () => {
    let run = createRun(challenge);
    run = stepRun(run, challenge, { holding: false, dt: 0.1 });
    expect(run.started).toBe(false);
    expect(run.clock).toBe(0);
    run = stepRun(run, challenge, { holding: true, dt: 0.1 });
    const after = stepRun(run, challenge, { holding: false, dt: 0.1 });
    expect(after.phaseTime).toBeGreaterThan(run.phaseTime);
    expect(overallProgress(after, challenge)).toBeGreaterThan(0);
  });
  it('splits each segment and finishes', () => {
    const run = play(challenge, never);
    expect(run.end).toBe('finished');
    expect(run.splits).toHaveLength(2);
    expect(overallProgress(run, challenge)).toBe(1);
  });
  it('judges each rule', () => {
    const done = { ...createRun(challenge), end: 'finished', clock: 20, splits: [11, 20] };
    const verdict = (rules, run = done) => judge(run, { ...challenge, rules });
    expect(verdict({ par: 21 }).success).toBe(true);
    expect(verdict({ par: 19 }).reason).toBe('Slower than the target time.');
    expect(verdict({ negativeSplit: 1 }).success).toBe(true);
    expect(verdict({ negativeSplit: 3 }).reason).toBe('The second half was not faster.');
    const blown = { ...done, sim: { ...done.sim, blowups: 2 } };
    expect(verdict({ maxBlowups: 1 }, blown).reason).toBe('Too many blowups.');
    expect(verdict({ failOn: 'redline' }, { ...done, end: 'failed' }).reason).toBe(
      'You touched the red line.',
    );
    expect(verdict({ failOn: 'blowup' }, { ...done, end: 'failed' }).reason).toBe('You blew up.');
    expect(verdict({}, { ...done, end: null }).reason).toBe('You stopped before the end.');
  });
  it('carries progress past a segment end into the next one', () => {
    const short = { ...challenge, segments: challenge.segments.map((s) => ({ ...s, length: 1 })) };
    const base = createRun(short);
    let run = { ...base, started: true, phaseTime: 0.98, sim: { ...base.sim, pace: 0.3 } };
    run = stepRun(run, short, { holding: false, dt: 0.05 });
    expect(run.segment).toBe(1);
    expect(run.phaseTime).toBeGreaterThan(0);
  });
  it('judges the time as shown, in tenths', () => {
    const done = { ...createRun(challenge), end: 'finished', clock: 20.04, splits: [11, 20.04] };
    const verdict = judge(done, { ...challenge, rules: { par: 20 } });
    expect(verdict.time).toBe(20);
    expect(verdict.success).toBe(true);
    expect(roundTime(20.06)).toBe(20.1);
  });
  it('stops at once on the red line when that rule is on', () => {
    const red = { ...challenge, rules: { failOn: 'redline', redline: 0.3 } };
    const run = play(red, always);
    expect(run.end).toBe('failed');
    expect(run.sim.effort).toBeGreaterThanOrEqual(0.3);
  });
});

describe('saved attempts', () => {
  it('accepts good rows', () => {
    expect(isStoredChallengeAttempt(row(), NOW)).toBe(true);
    expect(
      isStoredChallengeAttempt(
        row({ status: 'started', time: undefined, blowups: undefined, success: undefined }),
        NOW,
      ),
    ).toBe(true);
    expect(isStoredChallengeAttempt(row({ status: 'failed', success: false }), NOW)).toBe(true);
    expect(isStoredChallengeAttempt(row({ status: 'finished', success: false }), NOW)).toBe(true);
  });
  it.each([
    ['not an object', null],
    ['a bad day', row({ day: '2026-13-01', challengeId: 'daily-2026-13-01' })],
    ['an id for another day', row({ challengeId: 'daily-2026-12-08' })],
    ['a newer version', row({ version: 2 })],
    ['an unknown template', row({ template: 'moon-walk' })],
    ['an unknown status', row({ status: 'paused' })],
    ['a future date', row({ createdAt: '2027-01-01T00:00:00.000Z' })],
    ['a started row with a time', row({ status: 'started' })],
    ['a failed row marked a success', row({ status: 'failed', success: true })],
    ['a negative time', row({ time: -1 })],
    ['a huge time', row({ time: 99999 })],
    ['a missing result', row({ success: undefined })],
    ['a fractional blowup count', row({ blowups: 0.5 })],
  ])('rejects %s', (_, bad) => expect(isStoredChallengeAttempt(bad, NOW)).toBe(false));

  it('counts three official tries a day and keeps the best success', () => {
    const list = [
      row({ time: 50, createdAt: '2026-12-09T01:00:00.000Z' }),
      row({ time: 44, createdAt: '2026-12-09T02:00:00.000Z' }),
      row({ time: 30, success: false, createdAt: '2026-12-09T03:00:00.000Z' }),
      onDay('2026-12-08', { time: 20 }),
      row({ version: 9 }),
    ];
    expect(daySummary(list, '2026-12-09', NOW)).toEqual({
      used: 3,
      left: 0,
      unfinished: 0,
      best: 44,
      cleared: true,
      played: true,
    });
    expect(OFFICIAL_PER_DAY).toBe(3);
  });
  it('counts a started try as used but not played', () => {
    const started = row({
      status: 'started',
      time: undefined,
      blowups: undefined,
      success: undefined,
    });
    expect(daySummary([started], '2026-12-09', NOW)).toEqual({
      used: 1,
      left: 2,
      unfinished: 1,
      best: null,
      cleared: false,
      played: false,
    });
  });
  it('keeps bests of another challenge version out of today', () => {
    const list = [row({ time: 20, challengeVersion: 2 }), row({ time: 40 })];
    expect(daySummary(list, '2026-12-09', NOW)).toMatchObject({ used: 2, best: 40 });
    expect(isStoredChallengeAttempt(row({ challengeVersion: undefined }), NOW)).toBe(false);
    expect(CHALLENGE_VERSION).toBe(1);
  });
  it('replaces a row by id, so a finish is saved once', () => {
    const first = row({ status: 'started', time: undefined, success: undefined });
    const done = { ...first, status: 'finished', time: 40, success: true };
    let list = upsertAttempt([], first);
    list = upsertAttempt(list, done);
    list = upsertAttempt(list, done);
    expect(list).toEqual([done]);
  });
  it('keeps only the newest rows', () => {
    let list = [];
    for (let i = 0; i < 1005; i++)
      list = upsertAttempt(list, row({ createdAt: new Date(i * 1000).toISOString() }));
    expect(list).toHaveLength(1000);
    expect(list[0].createdAt).toBe(new Date(5000).toISOString());
  });
  it('sends only a rough time to analytics', () => {
    expect(timeBucket(0)).toBe(0);
    expect(timeBucket(39.9)).toBe(30);
    expect(timeBucket(40)).toBe(40);
  });
});

describe('streak', () => {
  it('counts days in a row by UTC date', () => {
    const list = days('2026-12-05', 5).map((day) => onDay(day));
    expect(streak(list, '2026-12-09', NOW)).toBe(5);
  });
  it('stays alive until today is played, then breaks on a missed day', () => {
    const list = days('2026-12-06', 3).map((day) => onDay(day));
    expect(streak(list, '2026-12-09', NOW)).toBe(3);
    expect(streak(list, '2026-12-10', new Date('2026-12-10T12:00:00Z'))).toBe(0);
  });
  it('breaks on a gap', () => {
    const list = ['2026-12-05', '2026-12-06', '2026-12-08', '2026-12-09'].map((day) => onDay(day));
    expect(streak(list, '2026-12-09', NOW)).toBe(2);
  });
  it('counts failed tries but not started ones', () => {
    const list = [
      onDay('2026-12-08', { status: 'failed', success: false }),
      onDay('2026-12-09', {
        status: 'started',
        time: undefined,
        blowups: undefined,
        success: undefined,
      }),
    ];
    expect(streak(list, '2026-12-09', NOW)).toBe(1);
  });
  it('counts one day once however many tries it has', () => {
    const list = [onDay('2026-12-09'), onDay('2026-12-09'), onDay('2026-12-08')];
    expect(streak(list, '2026-12-09', NOW)).toBe(2);
  });
  it('follows the UTC day across midnight', () => {
    // Played at 23:50 UTC on the 8th and 00:10 UTC on the 9th: two days.
    const list = [
      onDay('2026-12-08', { createdAt: '2026-12-08T23:50:00.000Z' }),
      onDay('2026-12-09', { createdAt: '2026-12-09T00:10:00.000Z' }),
    ];
    expect(streak(list, utcDay(new Date('2026-12-09T00:20:00Z')), NOW)).toBe(2);
  });
});

describe('import and home card', () => {
  const data = (attempts) => ({
    raceGoals: [],
    trainingEntries: [],
    predictions: [],
    quizProgress: null,
    challengeAttempts: attempts,
  });
  it('checks attempts before an import replaces everything', () => {
    expect(isUsableData(data([row()]))).toBe(true);
    expect(isUsableData(data([row({ status: 'paused' })]))).toBe(false);
    expect(isUsableData({ ...data([]), challengeAttempts: undefined })).toBe(true);
  });
  it('refuses repeated ids, too many rows and rows started far from their day', () => {
    const one = row();
    expect(isStoredChallengeList([one, { ...one }], NOW)).toBe(false);
    expect(
      isStoredChallengeList(
        Array.from({ length: 1001 }, () => row()),
        NOW,
      ),
    ).toBe(false);
    expect(isStoredChallengeList([row({ createdAt: '2026-12-08T23:00:00.000Z' })], NOW)).toBe(
      false,
    );
    // Started just after UTC midnight while the page still showed the day: kept.
    expect(isStoredChallengeList([row({ createdAt: '2026-12-10T00:01:00.000Z' })], NOW)).toBe(true);
    expect(isStoredChallengeList(undefined, NOW)).toBe(true);
  });
  it('shows today on the home card', () => {
    const today = dailyChallenge('2026-12-09');
    expect(challengeCard([], NOW)).toEqual({
      title: today.title,
      cleared: false,
      best: null,
      left: 3,
      streak: 0,
    });
    expect(challengeCard([row({ time: 33 })], NOW)).toMatchObject({
      cleared: true,
      best: 33,
      left: 2,
      streak: 1,
    });
  });
});

describe('Korean', () => {
  afterEach(() => setLocale('en'));
  const quoted = (file) =>
    [...readFileSync(new URL(file, import.meta.url), 'utf8').matchAll(/(['"])((?:(?!\1).)+)\1/g)]
      .map((m) => m[2])
      // Text for people starts with a capital or a placeholder; class names, modes and keys don't.
      .filter((text) => /^[A-Z{]/.test(text) && text !== 'Space');
  it('covers every template', () => {
    for (const template of TEMPLATES) {
      expect(korean[template.title], template.title).toBeTruthy();
      expect(korean[template.goal], template.goal).toBeTruthy();
    }
  });
  it('keeps the same placeholders in Korean', () => {
    const keys = (text) => (text.match(/\{\w+\}/g) ?? []).sort();
    for (const template of TEMPLATES)
      expect(keys(korean[template.goal]), template.id).toEqual(keys(template.goal));
  });
  it('covers every string on the page', () => {
    for (const text of quoted('../src/app/challenge.js')) expect(korean[text], text).toBeTruthy();
  });
  it('covers the reasons a try fails', () => {
    for (const text of quoted('../src/challenge/engine.js').filter((t) => t.endsWith('.')))
      expect(korean[text], text).toBeTruthy();
  });
});
