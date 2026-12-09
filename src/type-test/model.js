// Scoring for the HYROX type test, plus the small state machine the page walks through.
// Pure functions only: no DOM, no storage.
import { QUESTIONS, QUESTIONS_VERSION, TYPES, TYPE_IDS } from './questions.js';

export { QUESTIONS, QUESTIONS_VERSION, TYPES, TYPE_IDS };

const zero = () => Object.fromEntries(TYPE_IDS.map((id) => [id, 0]));

const optionOf = (question, optionId) => question.options.find((o) => o.id === optionId);

// Points per type for the given answers (answers[i] is the option id chosen for question i).
// Unanswered or unknown answers count for nothing.
export function scoreAnswers(answers, questions = QUESTIONS) {
  const scores = zero();
  questions.forEach((question, index) => {
    const option = optionOf(question, answers[index]);
    for (const [type, points] of Object.entries(option?.scores ?? {})) scores[type] += points;
  });
  return scores;
}

// The type for a set of scores. Ties are settled in a fixed order, so the same answers always
// give the same type:
//   1. the highest total wins;
//   2. among the tied types, the one that got more points on the last answered question wins;
//      still tied, look at the question before it, and so on back to the first;
//   3. still tied after every question, the first in TYPE_IDS wins.
export function pickType(scores, answers = [], questions = QUESTIONS) {
  const top = Math.max(...TYPE_IDS.map((id) => scores[id] ?? 0));
  let tied = TYPE_IDS.filter((id) => (scores[id] ?? 0) === top);
  for (let index = questions.length - 1; index >= 0 && tied.length > 1; index -= 1) {
    const points = optionOf(questions[index], answers[index])?.scores ?? {},
      best = Math.max(...tied.map((id) => points[id] ?? 0));
    tied = tied.filter((id) => (points[id] ?? 0) === best);
  }
  return tied[0];
}

export function resultFor(answers, questions = QUESTIONS) {
  const scores = scoreAnswers(answers, questions);
  return { type: pickType(scores, answers, questions), scores };
}

// Test progress: `index` is the question on screen (questions.length once every question is
// answered) and `answers` keeps every choice, so going back shows the earlier pick.
export const startState = () => ({ index: 0, answers: [] });

export function answer(state, optionId, questions = QUESTIONS) {
  const question = questions[state.index];
  if (!question || !optionOf(question, optionId)) return state;
  const answers = [...state.answers];
  answers[state.index] = optionId;
  return { index: state.index + 1, answers };
}

export const back = (state) => ({ ...state, index: Math.max(0, state.index - 1) });

export const isFinished = (state, questions = QUESTIONS) =>
  state.index >= questions.length &&
  questions.every((question, index) => optionOf(question, state.answers[index]));

// Where a type's "you might like" links go: its liked pages that are switched on. The race is
// always on, so when nothing else is, the race is the one link.
export function likedPages(type, enabled = () => false) {
  const pages = (TYPES[type]?.likes ?? []).filter((id) => id === 'race' || enabled(id));
  return pages.length ? pages : ['race'];
}

const SCORE_LIMIT = 100,
  DAY_MS = 86400000;

// "YYYY-MM-DD" of a stored time in the device's own time zone.
export function localDate(iso) {
  const date = new Date(iso),
    pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// A saved result the page can trust: an id, a creation time, the questions version, a known
// type and one whole-number score per type, with the type among the top scores. A creation
// time more than a day ahead (a hand-edited file) is refused so it cannot hide newer results.
export function isStoredTypeTestResult(row, now = Date.now()) {
  if (typeof row?.id !== 'string' || !row.id) return false;
  if (typeof row.createdAt !== 'string') return false;
  const created = Date.parse(row.createdAt);
  if (Number.isNaN(created) || created > now + DAY_MS) return false;
  if (!Number.isInteger(row.questionsVersion) || row.questionsVersion < 1) return false;
  if (!TYPE_IDS.includes(row.type)) return false;
  const scores = row.scores;
  if (!scores || typeof scores !== 'object' || Array.isArray(scores)) return false;
  const keys = Object.keys(scores);
  if (keys.length !== TYPE_IDS.length || !TYPE_IDS.every((id) => keys.includes(id))) return false;
  if (
    !TYPE_IDS.every(
      (id) => Number.isInteger(scores[id]) && scores[id] >= 0 && scores[id] <= SCORE_LIMIT,
    )
  )
    return false;
  return scores[row.type] === Math.max(...TYPE_IDS.map((id) => scores[id]));
}

// The newest valid saved result, or null.
export function latestResult(rows = []) {
  return (
    rows
      .filter((row) => isStoredTypeTestResult(row))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null
  );
}

// What a saved row holds. No answers: only the type and its scores.
export const resultRow = (result) => ({
  questionsVersion: QUESTIONS_VERSION,
  type: result.type,
  scores: { ...result.scores },
});

export const KEEP_RESULTS = 20;
