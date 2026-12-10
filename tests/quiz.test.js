import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CATEGORIES,
  CURRENT_SEASON,
  DEFAULT_FILTERS,
  DIVISIONS,
  QUESTIONS,
  SOURCES,
  answerCurrent,
  applyRound,
  buildRound,
  isOver,
  isRight,
  matching,
  nextQuestion,
  optionOrder,
  progressSummary,
  questionById,
  retryRound,
  score,
  seededRng,
  shuffle,
  sourceOf,
  wrongIds,
} from '../src/quiz/model.js';
import {
  CURRENT_IDS,
  CURRENT_SEASON as HOME_SEASON,
  QUIZ_VERSION,
  isStoredQuizProgress,
  progressCounts,
} from '../src/quiz/progress.js';
import { isUsableData } from '../src/storage/rows.js';
import { quizCard } from '../src/app/home.js';
import { setLocale } from '../src/i18n/index.js';

const NOW = new Date('2026-12-09T12:00:00Z');
const right = (q) => q.correctOptionIds[0];
const wrong = (q) => q.options.find((o) => !q.correctOptionIds.includes(o.id)).id;

// Plays a round, answering right for ids in `good` and wrong for the rest.
function play(round, good = () => true) {
  let r = round;
  while (!isOver(r)) {
    const q = questionById(r.ids[r.index]);
    r = nextQuestion(answerCurrent(r, good(q) ? right(q) : wrong(q)));
  }
  return r;
}

describe('question bank', () => {
  it('has at least 30 checked questions with unique ids', () => {
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(30);
    expect(new Set(QUESTIONS.map((q) => q.id)).size).toBe(QUESTIONS.length);
  });
  it('never repeats a question', () => {
    const texts = QUESTIONS.map((q) => q.question.en.toLowerCase());
    expect(new Set(texts).size).toBe(texts.length);
  });
  it('points every answer at a real option', () => {
    for (const q of QUESTIONS) {
      const ids = q.options.map((o) => o.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(q.correctOptionIds).toHaveLength(1);
      expect(ids).toContain(q.correctOptionIds[0]);
      expect(q.type === 'ox' ? 2 : 3).toBeLessThanOrEqual(ids.length);
    }
  });
  it('carries a season, a known rulebook, a section, a page and a check date', () => {
    for (const q of QUESTIONS) {
      expect(q.season).toMatch(/^\d{2}\/\d{2}$/);
      expect(Object.keys(SOURCES)).toContain(q.sourceUrl);
      expect(q.section).toBeTruthy();
      expect(Number.isInteger(q.page) && q.page > 0).toBe(true);
      expect(q.verifiedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
  it('has English and Korean for every question, option and reason', () => {
    for (const q of QUESTIONS)
      for (const text of [q.question, q.explanation, ...q.options.map((o) => o.text)]) {
        expect(text.en.trim()).not.toBe('');
        expect(text.ko.trim()).not.toBe('');
        expect(text.ko).not.toMatch(/[·—]/);
      }
  });
  it('uses only known topics and divisions', () => {
    const topics = CATEGORIES.map((c) => c.id),
      divisions = [...DIVISIONS.map((d) => d.id), 'all'];
    for (const q of QUESTIONS) {
      expect(topics).toContain(q.category);
      expect(divisions).toContain(q.division);
    }
  });
  it('gives the home page the same current season and ids as the bank', () => {
    expect(HOME_SEASON).toBe(CURRENT_SEASON);
    expect(CURRENT_IDS).toEqual(
      QUESTIONS.filter((q) => q.season === CURRENT_SEASON).map((q) => q.id),
    );
  });
  it('has enough questions in every topic for a round of five', () => {
    for (const { id } of CATEGORIES)
      expect(matching({ ...DEFAULT_FILTERS, category: id }).length).toBeGreaterThanOrEqual(5);
  });
});

describe('filters', () => {
  it('keeps questions for every division in any division', () => {
    const relay = matching({ ...DEFAULT_FILTERS, division: 'relay' });
    expect(relay.every((q) => q.division === 'relay' || q.division === 'all')).toBe(true);
    expect(relay.some((q) => q.division === 'relay')).toBe(true);
    expect(relay.some((q) => q.division === 'singles')).toBe(false);
  });
  it('filters by topic and season', () => {
    expect(
      matching({ ...DEFAULT_FILTERS, category: 'penalties' }).every(
        (q) => q.category === 'penalties',
      ),
    ).toBe(true);
    expect(matching({ ...DEFAULT_FILTERS, season: '25/26' })).toEqual([]);
    expect(CURRENT_SEASON).toBe('26/27');
  });
});

describe('shuffling', () => {
  it('is repeatable with a seed and keeps every item', () => {
    const list = [1, 2, 3, 4, 5, 6];
    expect(shuffle(list, seededRng(7))).toEqual(shuffle(list, seededRng(7)));
    expect([...shuffle(list, seededRng(7))].sort()).toEqual(list);
  });
  it('moves the right answer around but keeps it right', () => {
    const rng = seededRng(42),
      places = new Set();
    for (const q of QUESTIONS.filter((item) => item.type === 'choice')) {
      const order = optionOrder(q, rng);
      expect([...order].sort()).toEqual(q.options.map((o) => o.id).sort());
      places.add(order.indexOf(right(q)));
      expect(isRight(q, right(q))).toBe(true);
    }
    expect(places.size).toBeGreaterThan(2);
  });
  it('keeps True before False', () => {
    const ox = QUESTIONS.find((q) => q.type === 'ox');
    expect(optionOrder(ox, seededRng(1))).toEqual(ox.options.map((o) => o.id));
  });
});

describe('rounds', () => {
  it('builds 5 or 10 questions from the filters, no repeats', () => {
    const ten = buildRound({ ...DEFAULT_FILTERS, size: 10 }, { rng: seededRng(1) }),
      five = buildRound(
        { ...DEFAULT_FILTERS, size: 5, category: 'stations' },
        { rng: seededRng(1) },
      );
    expect(ten.ids).toHaveLength(10);
    expect(new Set(ten.ids).size).toBe(10);
    expect(five.ids).toHaveLength(5);
    expect(five.ids.every((id) => questionById(id).category === 'stations')).toBe(true);
    expect(buildRound({ ...DEFAULT_FILTERS, size: 99 }, { rng: seededRng(1) }).ids).toHaveLength(
      DEFAULT_FILTERS.size,
    );
  });
  it('defaults to the short round the home card promises', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(DEFAULT_FILTERS.size).toBe(5);
    expect(html).toContain(`data-i18n="${DEFAULT_FILTERS.size} questions"`);
  });
  it('gives a smaller round when fewer questions match', () => {
    const filters = { ...DEFAULT_FILTERS, category: 'stations', division: 'doubles' },
      pool = matching(filters);
    expect(pool.length).toBeLessThan(10);
    expect(buildRound(filters, { rng: seededRng(1) }).ids).toHaveLength(pool.length);
  });
  it('puts questions missed last time first, then new ones', () => {
    const pool = matching({ ...DEFAULT_FILTERS, category: 'basics' }),
      progress = {
        questions: {
          [pool[0].id]: { seen: 1, correct: 1, last: 'right', at: NOW.toISOString() },
          [pool[1].id]: { seen: 1, correct: 0, last: 'wrong', at: NOW.toISOString() },
        },
      },
      round = buildRound(
        { ...DEFAULT_FILTERS, category: 'basics', size: 10 },
        { rng: seededRng(3), progress },
      );
    expect(round.ids[0]).toBe(pool[1].id);
    expect(round.ids.at(-1)).toBe(pool[0].id);
  });
  it('scores, lists the missed ones and retries only those', () => {
    const round = buildRound({ ...DEFAULT_FILTERS, size: 10 }, { rng: seededRng(5) }),
      missed = new Set(round.ids.slice(0, 3)),
      done = play(round, (q) => !missed.has(q.id));
    expect(score(done)).toEqual({ correct: 7, total: 10 });
    expect(new Set(wrongIds(done))).toEqual(missed);
    const again = retryRound(done, { rng: seededRng(5) });
    expect(new Set(again.ids)).toEqual(missed);
    expect(again.answers).toEqual({});
    expect(score(play(again))).toEqual({ correct: 3, total: 3 });
  });
  it('takes one final answer per question and ignores unknown options', () => {
    const round = buildRound(DEFAULT_FILTERS, { rng: seededRng(9) }),
      q = questionById(round.ids[0]),
      once = answerCurrent(round, wrong(q));
    expect(answerCurrent(once, right(q))).toBe(once);
    expect(answerCurrent(round, 'zz')).toBe(round);
  });
});

describe('progress', () => {
  const round = play(buildRound({ ...DEFAULT_FILTERS, size: 5 }, { rng: seededRng(2) }));
  it('counts tries and right answers per question', () => {
    const first = applyRound(null, round, NOW),
      second = applyRound(first, round, NOW);
    expect(second.rounds).toBe(2);
    const id = round.ids[0];
    expect(second.questions[id]).toMatchObject({ seen: 2, correct: 2, last: 'right' });
    expect(isStoredQuizProgress(second, NOW)).toBe(true);
    expect(progressSummary(second)).toEqual({ total: QUESTIONS.length, tried: 5, right: 5 });
    expect(progressCounts(second)).toEqual({ tried: 5, right: 5 });
  });
  it('drops questions that left the bank', () => {
    const old = {
      version: 1,
      rounds: 1,
      updatedAt: NOW.toISOString(),
      questions: { 'gone-question': { seen: 1, correct: 1, last: 'right', at: NOW.toISOString() } },
    };
    expect(applyRound(old, round, NOW).questions).not.toHaveProperty('gone-question');
  });
  it('rejects broken or future saved progress', () => {
    const good = applyRound(null, round, NOW),
      id = round.ids[0],
      row = good.questions[id];
    expect(isStoredQuizProgress(null)).toBe(true);
    expect(isStoredQuizProgress([], NOW)).toBe(false);
    expect(isStoredQuizProgress({ ...good, rounds: -1 }, NOW)).toBe(false);
    expect(isStoredQuizProgress({ ...good, questions: [] }, NOW)).toBe(false);
    const withRow = (r) => ({ ...good, questions: { [id]: r } });
    expect(isStoredQuizProgress(withRow({ ...row, correct: 9 }), NOW)).toBe(false);
    expect(isStoredQuizProgress(withRow({ ...row, last: 'maybe' }), NOW)).toBe(false);
    expect(isStoredQuizProgress(withRow({ ...row, at: '2099-01-01T00:00:00Z' }), NOW)).toBe(false);
    expect(isStoredQuizProgress({ ...good, questions: { 'Bad Id': row } }, NOW)).toBe(false);
  });
  it('does not trust progress saved by a newer version', () => {
    const good = applyRound(null, round, NOW);
    expect(isStoredQuizProgress({ ...good, version: QUIZ_VERSION + 1 }, NOW)).toBe(false);
  });
  it('counts only questions of the current season that are still in the bank', () => {
    const good = applyRound(null, round, NOW),
      row = { seen: 1, correct: 1, last: 'right', at: NOW.toISOString() },
      extra = { ...good, questions: { ...good.questions, 'gone-question': row } };
    expect(progressCounts(extra)).toEqual({ tried: 5, right: 5 });
    expect(quizCard(extra, NOW)).toEqual({ tried: 5, right: 5 });
    expect(quizCard({ ...good, questions: { 'gone-question': row } }, NOW)).toBeNull();
  });
  it('is checked before an import replaces everything', () => {
    const data = {
      raceGoals: [],
      trainingEntries: [],
      predictions: [],
      quizProgress: applyRound(null, round, new Date()),
    };
    expect(isUsableData(data)).toBe(true);
    expect(isUsableData({ ...data, quizProgress: { version: 1 } })).toBe(false);
    expect(isUsableData({ ...data, quizProgress: null })).toBe(true);
  });
  it('feeds the home card', () => {
    expect(quizCard(null)).toBeNull();
    expect(quizCard(applyRound(null, round, NOW), NOW)).toEqual({ tried: 5, right: 5 });
    expect(quizCard({ version: 1 }, NOW)).toBeNull();
  });
});

describe('sources', () => {
  afterEach(() => setLocale('en'));
  it('names the rulebook, season, section and page', () => {
    const q = QUESTIONS.find((item) => item.id === 'basics-total-run-distance');
    expect(sourceOf(q)).toEqual({
      name: 'HYROX Single Rulebook',
      season: '26/27',
      section: '1 Concept',
      page: 4,
      url: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    });
  });
});

// Native replaceChildren and append print `false` for `cond && el(...)`; only el() skips it.
describe('page DOM building', () => {
  const topLevelAnd = (source, start) => {
    let depth = 0;
    for (let i = start; i < source.length; i += 1) {
      const c = source[i];
      if (c === '(' || c === '[' || c === '{') depth += 1;
      else if (c === ')' || c === ']' || c === '}') {
        depth -= 1;
        if (depth === 0) return false;
      } else if (depth === 1 && source.startsWith('&&', i)) return true;
    }
    return false;
  };
  it('never passes a maybe-false child straight to replaceChildren or append', () => {
    const dir = new URL('../src/app/', import.meta.url);
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.js'))) {
      const source = readFileSync(new URL(file, dir), 'utf8');
      for (const match of source.matchAll(/\.(replaceChildren|append)\(/g)) {
        const open = match.index + match[0].length - 1;
        expect(topLevelAnd(source, open), `${file} at ${match.index}`).toBe(false);
      }
    }
  });
});
