import { describe, expect, it } from 'vitest';
import {
  QUESTIONS,
  QUESTIONS_VERSION,
  TYPES,
  TYPE_IDS,
  answer,
  back,
  isFinished,
  isStoredTypeTestResult,
  localDate,
  latestResult,
  likedPages,
  pickType,
  resultFor,
  resultRow,
  scoreAnswers,
  startState,
} from '../src/type-test/model.js';
import { isUsableData } from '../src/storage/rows.js';

const firstAnswers = () => QUESTIONS.map((q) => q.options[0].id);

describe('question data', () => {
  it('has 8 to 12 questions with unique ids', () => {
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(8);
    expect(QUESTIONS.length).toBeLessThanOrEqual(12);
    const ids = QUESTIONS.map((q) => q.id),
      optionIds = QUESTIONS.flatMap((q) => q.options.map((o) => o.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(optionIds).size).toBe(optionIds.length);
  });
  it('scores only known types with positive whole points', () => {
    for (const question of QUESTIONS) {
      expect(question.options.length).toBeGreaterThanOrEqual(2);
      for (const option of question.options) {
        const entries = Object.entries(option.scores);
        expect(entries.length).toBeGreaterThan(0);
        for (const [type, points] of entries) {
          expect(TYPE_IDS).toContain(type);
          expect(Number.isInteger(points) && points > 0).toBe(true);
        }
      }
    }
  });
  it('describes all six types and links each to known pages', () => {
    expect(TYPE_IDS).toEqual(['RUNNER', 'BEAST', 'ENGINE', 'STRATEGIST', 'TECHNICIAN', 'SURVIVOR']);
    expect(Object.keys(TYPES).sort()).toEqual([...TYPE_IDS].sort());
    for (const id of TYPE_IDS) {
      expect(TYPES[id].description.length).toBeGreaterThan(20);
      for (const page of TYPES[id].likes)
        expect(['race', 'training', 'predict', 'doubles', 'quiz']).toContain(page);
    }
  });
  it('has a version', () => {
    expect(Number.isInteger(QUESTIONS_VERSION) && QUESTIONS_VERSION >= 1).toBe(true);
  });
});

describe('scoring', () => {
  it('adds up the points the data gives', () => {
    const answers = firstAnswers(),
      expected = Object.fromEntries(TYPE_IDS.map((id) => [id, 0]));
    QUESTIONS.forEach((q) => {
      for (const [type, points] of Object.entries(q.options[0].scores)) expected[type] += points;
    });
    expect(scoreAnswers(answers)).toEqual(expected);
  });
  it('ignores unknown and missing answers', () => {
    const scores = scoreAnswers(['nope']);
    expect(Object.values(scores).every((v) => v === 0)).toBe(true);
  });
  it('reaches every type through some answers', () => {
    for (const type of TYPE_IDS) {
      // Pick the option that gives this type the most points on every question.
      const answers = QUESTIONS.map(
        (q) => [...q.options].sort((a, b) => (b.scores[type] ?? 0) - (a.scores[type] ?? 0))[0].id,
      );
      expect(resultFor(answers).type).toBe(type);
    }
  });
});

describe('tie-break', () => {
  // Two questions where every option gives one type 1 point.
  const questions = [
    { id: 'a', options: TYPE_IDS.map((t) => ({ id: `a-${t}`, scores: { [t]: 1 } })) },
    { id: 'b', options: TYPE_IDS.map((t) => ({ id: `b-${t}`, scores: { [t]: 1 } })) },
  ];
  it('gives the highest total', () => {
    const answers = ['a-ENGINE', 'b-ENGINE'];
    expect(resultFor(answers, questions).type).toBe('ENGINE');
  });
  it('settles a tie by the last answered question', () => {
    expect(resultFor(['a-SURVIVOR', 'b-BEAST'], questions).type).toBe('BEAST');
    expect(resultFor(['a-BEAST', 'b-SURVIVOR'], questions).type).toBe('SURVIVOR');
  });
  it('falls back to the fixed type order', () => {
    const scores = Object.fromEntries(TYPE_IDS.map((id) => [id, 3]));
    expect(pickType(scores, [], questions)).toBe('RUNNER');
    expect(pickType({ ...scores, RUNNER: 0 }, [], questions)).toBe('BEAST');
  });
  it('gives the same type every time for the same answers', () => {
    const answers = firstAnswers(),
      first = resultFor(answers);
    for (let i = 0; i < 20; i += 1) expect(resultFor(answers)).toEqual(first);
  });
  it('looks further back when the last question does not settle it', () => {
    const three = [
      ...questions,
      { id: 'c', options: [{ id: 'c-both', scores: { ENGINE: 1, STRATEGIST: 1 } }] },
    ];
    // ENGINE and STRATEGIST tie on totals and on the last question; question b decides.
    expect(resultFor(['a-ENGINE', 'b-STRATEGIST', 'c-both'], three).type).toBe('STRATEGIST');
  });
});

describe('progress', () => {
  it('moves forward, back and starts again', () => {
    let state = startState();
    state = answer(state, QUESTIONS[0].options[1].id);
    state = answer(state, QUESTIONS[1].options[2].id);
    expect(state.index).toBe(2);
    state = back(state);
    expect(state.index).toBe(1);
    expect(state.answers[1]).toBe(QUESTIONS[1].options[2].id);
    state = answer(state, QUESTIONS[1].options[0].id);
    expect(state.answers).toEqual([QUESTIONS[0].options[1].id, QUESTIONS[1].options[0].id]);
    expect(back(startState()).index).toBe(0);
    expect(startState()).toEqual({ index: 0, answers: [] });
  });
  it('ignores an option from another question', () => {
    const state = startState();
    expect(answer(state, QUESTIONS[1].options[0].id)).toBe(state);
  });
  it('finishes only when every question is answered', () => {
    let state = startState();
    for (const q of QUESTIONS) {
      expect(isFinished(state)).toBe(false);
      state = answer(state, q.options[0].id);
    }
    expect(isFinished(state)).toBe(true);
    expect(answer(state, 'x')).toBe(state);
  });
});

describe('links', () => {
  it('keeps only pages that are on, and falls back to the race', () => {
    expect(likedPages('STRATEGIST', () => false)).toEqual(['race']);
    expect(likedPages('STRATEGIST', (id) => id === 'doubles')).toEqual(['doubles']);
    expect(likedPages('RUNNER', () => true)).toEqual(['race', 'predict', 'training']);
    expect(likedPages('RUNNER', () => false)).toEqual(['race']);
  });
});

describe('stored rows', () => {
  const row = {
    id: 'r',
    createdAt: '2026-12-09T03:00:00.000Z',
    updatedAt: '2026-12-09T03:00:00.000Z',
    ...resultRow(resultFor(firstAnswers())),
  };
  it('saves the type and scores, never the answers', () => {
    expect(Object.keys(resultRow(resultFor(firstAnswers()))).sort()).toEqual([
      'questionsVersion',
      'scores',
      'type',
    ]);
    expect(isStoredTypeTestResult(row)).toBe(true);
  });
  it('rejects broken rows', () => {
    const bad = [
      { ...row, id: '' },
      { ...row, createdAt: 12 },
      { ...row, createdAt: 'yesterday' },
      { ...row, questionsVersion: 0 },
      { ...row, type: 'WIZARD' },
      { ...row, scores: null },
      { ...row, scores: [] },
      { ...row, scores: { RUNNER: 1 } },
      { ...row, scores: { ...row.scores, RUNNER: -1 } },
      { ...row, scores: { ...row.scores, RUNNER: 1.5 } },
      { ...row, scores: { ...row.scores, WIZARD: 1 } },
      {
        ...row,
        type: TYPE_IDS.find((id) => row.scores[id] < Math.max(...Object.values(row.scores))),
      },
      null,
    ];
    for (const item of bad) expect(isStoredTypeTestResult(item)).toBe(false);
  });
  it('rejects a creation time more than a day ahead', () => {
    const now = Date.parse(row.createdAt);
    expect(isStoredTypeTestResult(row, now)).toBe(true);
    expect(isStoredTypeTestResult({ ...row, createdAt: '2026-12-10T02:00:00.000Z' }, now)).toBe(
      true,
    );
    expect(isStoredTypeTestResult({ ...row, createdAt: '2026-12-10T04:00:00.000Z' }, now)).toBe(
      false,
    );
    expect(latestResult([{ ...row, id: 'f', createdAt: '2099-01-01T00:00:00.000Z' }, row]).id).toBe(
      'r',
    );
  });
  it('shows the date in the local time zone', () => {
    const date = new Date(2026, 11, 9, 23, 30);
    expect(localDate(date.toISOString())).toBe('2026-12-09');
  });
  it('picks the newest valid result', () => {
    const older = { ...row, id: 'old', createdAt: '2026-12-01T00:00:00.000Z' },
      broken = { ...row, id: 'x', createdAt: '2027-01-01T00:00:00.000Z', type: 'WIZARD' };
    expect(latestResult([older, row, broken]).id).toBe('r');
    expect(latestResult([])).toBeNull();
  });
  it('checks a whole file', () => {
    const data = { raceGoals: [], trainingEntries: [], predictions: [], typeTestResults: [row] };
    expect(isUsableData(data)).toBe(true);
    expect(isUsableData({ ...data, typeTestResults: [{ id: 'r' }] })).toBe(false);
  });
});
