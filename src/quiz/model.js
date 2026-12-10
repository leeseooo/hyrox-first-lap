// HYROX rules quiz: filters, rounds, grading and the progress kept on this device.
// Pure functions only: no DOM, no storage. Randomness comes in as `rng` (a function returning
// 0 <= x < 1) so tests can fix it.
import { COUNT_LIMIT, QUIZ_VERSION, isStoredQuizProgress, progressCounts } from './progress.js';
import { QUESTIONS, SOURCES } from './questions.js';

export { QUESTIONS, QUIZ_VERSION, SOURCES, isStoredQuizProgress, progressCounts };

export const CATEGORIES = [
  { id: 'all', label: 'All topics' },
  { id: 'basics', label: 'Basics' },
  { id: 'stations', label: 'Stations' },
  { id: 'doubles', label: 'Doubles and relay' },
  { id: 'penalties', label: 'Penalties' },
];

export const DIVISIONS = [
  { id: 'any', label: 'Any division' },
  { id: 'singles', label: 'Singles' },
  { id: 'doubles', label: 'Doubles' },
  { id: 'relay', label: 'Relay' },
  { id: 'pro', label: 'Pro' },
];

export const ROUND_SIZES = [5, 10];
export const SEASONS = [...new Set(QUESTIONS.map((q) => q.season))].sort().reverse();
export const CURRENT_SEASON = SEASONS[0];

// A short round by default: the home card promises it ("5 questions") and the quiz opens
// with a one-tap start on these settings.
export const DEFAULT_FILTERS = {
  category: 'all',
  division: 'any',
  season: CURRENT_SEASON,
  size: 5,
};

// Mulberry32: a small seeded generator for tests and repeatable rounds.
export function seededRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(list, rng = Math.random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const byId = new Map(QUESTIONS.map((q) => [q.id, q]));
export const questionById = (id, questions = QUESTIONS) =>
  questions === QUESTIONS ? byId.get(id) : questions.find((q) => q.id === id);

// Questions that match the filters. A question for every division ("all") matches any
// division; "doubles" as a topic covers the relay too.
export function matching(filters = DEFAULT_FILTERS, questions = QUESTIONS) {
  const { category = 'all', division = 'any', season = CURRENT_SEASON } = filters;
  return questions.filter(
    (q) =>
      q.season === season &&
      (category === 'all' || q.category === category) &&
      (division === 'any' || q.division === 'all' || q.division === division),
  );
}

// Option order on screen. True/False keeps True first; other questions are shuffled so the
// right answer is not always in the same place. Only the order changes: ids stay, so the
// answer key keeps working.
export function optionOrder(question, rng = Math.random) {
  const ids = question.options.map((option) => option.id);
  return question.type === 'ox' ? ids : shuffle(ids, rng);
}

// A round: question ids in play order and the option order for each. Questions missed last
// time come first, then ones never seen, then ones already right, each group shuffled.
export function buildRound(
  filters = DEFAULT_FILTERS,
  { rng = Math.random, progress = null, questions = QUESTIONS } = {},
) {
  const size = ROUND_SIZES.includes(filters.size) ? filters.size : DEFAULT_FILTERS.size,
    pool = matching(filters, questions),
    seen = progress?.questions ?? {},
    group = (q) => (seen[q.id]?.last === 'wrong' ? 0 : seen[q.id] ? 2 : 1),
    picked = [0, 1, 2]
      .flatMap((g) =>
        shuffle(
          pool.filter((q) => group(q) === g),
          rng,
        ),
      )
      .slice(0, size);
  return startRound(picked, rng);
}

function startRound(list, rng) {
  return {
    ids: list.map((q) => q.id),
    order: Object.fromEntries(list.map((q) => [q.id, optionOrder(q, rng)])),
    index: 0,
    answers: {},
  };
}

// The same filters again, but only the questions answered wrong this round.
export function retryRound(round, { rng = Math.random, questions = QUESTIONS } = {}) {
  const wrong = wrongIds(round, questions);
  return startRound(
    shuffle(wrong, rng).map((id) => questionById(id, questions)),
    rng,
  );
}

export const isRight = (question, optionId) =>
  question.correctOptionIds.length === 1 && question.correctOptionIds[0] === optionId;

// Records the answer for the question on screen. The answer is final: the next screen shows
// whether it was right, with the reason and the source.
export function answerCurrent(round, optionId, questions = QUESTIONS) {
  const id = round.ids[round.index],
    question = questionById(id, questions);
  if (!question || round.answers[id] !== undefined) return round;
  if (!question.options.some((option) => option.id === optionId)) return round;
  return { ...round, answers: { ...round.answers, [id]: optionId } };
}

export const nextQuestion = (round) => ({
  ...round,
  index: Math.min(round.ids.length, round.index + 1),
});

export const isOver = (round) => round.index >= round.ids.length;

export function wrongIds(round, questions = QUESTIONS) {
  return round.ids.filter((id) => !isRight(questionById(id, questions), round.answers[id]));
}

export function score(round, questions = QUESTIONS) {
  const total = round.ids.length,
    wrong = wrongIds(round, questions).length;
  return { correct: total - wrong, total };
}

// Saved progress: per question, how often it was answered, how often right, and whether the
// last try was right. Only questions in the bank are kept, so it never grows past the bank.

export function applyRound(progress, round, now = new Date(), questions = QUESTIONS) {
  const at = now.toISOString(),
    known = new Set(questions.map((q) => q.id)),
    current = Object.fromEntries(
      Object.entries(progress?.questions ?? {}).filter(([id]) => known.has(id)),
    );
  for (const id of round.ids) {
    const answer = round.answers[id];
    if (answer === undefined) continue;
    const right = isRight(questionById(id, questions), answer),
      old = current[id] ?? { seen: 0, correct: 0 };
    current[id] = {
      seen: Math.min(COUNT_LIMIT, old.seen + 1),
      correct: Math.min(COUNT_LIMIT, old.correct + (right ? 1 : 0)),
      last: right ? 'right' : 'wrong',
      at,
    };
  }
  return {
    version: QUIZ_VERSION,
    rounds: Math.min(COUNT_LIMIT, (progress?.rounds ?? 0) + 1),
    questions: current,
    updatedAt: at,
  };
}

// How far through the bank: questions tried at least once, and questions whose last try was
// right, out of every question for the season.
export function progressSummary(progress, season = CURRENT_SEASON, questions = QUESTIONS) {
  const ids = questions.filter((q) => q.season === season).map((q) => q.id),
    rows = progress?.questions ?? {};
  return {
    total: ids.length,
    tried: ids.filter((id) => rows[id]).length,
    right: ids.filter((id) => rows[id]?.last === 'right').length,
  };
}

// "HYROX Single Rulebook 26/27, 1 Concept, p. 4" parts for the source line.
export function sourceOf(question) {
  return {
    name: SOURCES[question.sourceUrl] ?? 'HYROX Rulebook',
    season: question.season,
    section: question.section,
    page: question.page,
    url: question.sourceUrl,
  };
}
