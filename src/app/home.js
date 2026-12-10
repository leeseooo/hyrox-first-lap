// Home page: race entry and the personal bests already saved on this device.
import { dailyChallenge, utcDay } from '../challenge/daily.js';
import { OFFICIAL_PER_DAY, daySummary, streak } from '../challenge/records.js';
import { divisions } from '../data/divisions.js';
import { tr } from '../i18n/index.js';
import { formatRaceClock, formatRaceTime, loadBest } from '../race/record.js';
import { countdown, dDayLabel } from '../training/dates.js';
import { isStoredDoublesPlan, shareParts as doublesParts } from '../doubles/model.js';
import { latestResult, localDate } from '../type-test/model.js';
import { isStoredQuizProgress, progressCounts } from '../quiz/progress.js';
import { isStoredPrediction, shareParts } from '../predictor/model.js';
import { activeGoal, divisionLabel, formatDuration, isStoredGoal } from '../training/model.js';

// [{ division, label, clock }] for every division with a best on this device.
export function bestRows(storage) {
  return divisions
    .map((division) => ({ division, best: loadBest(storage, division.id) }))
    .filter(({ best }) => best)
    .map(({ division, best }) => ({
      division: division.id,
      label: division.label,
      clock: formatRaceClock(best.time),
    }));
}

// The race the countdown follows, as display text. null when no race is saved. Rows that
// fail the stored-goal check (a damaged import) are skipped.
export function raceCard(goals, now = new Date()) {
  const goal = activeGoal(goals.filter(isStoredGoal), now);
  if (!goal) return null;
  const count = countdown(goal, now);
  return {
    dDay: dDayLabel(count),
    past: count.status === 'past',
    name: goal.name,
    meta: [goal.date, tr(divisionLabel(goal.division))],
    goalTime: goal.goalTime ? formatDuration(goal.goalTime) : null,
  };
}

// A prep tool tile: one big value and one short line under it, or a short invitation.
function tile(body, value, label) {
  const line = (className, text) => {
    const node = document.createElement('span');
    node.className = className;
    node.textContent = text;
    return node;
  };
  body.replaceChildren(
    ...(value === null
      ? [line('countdown-name', label)]
      : [line('countdown-days', value), line('countdown-meta', label)]),
  );
}

function renderRaceCard(root, data, now) {
  const card = root.querySelector('#homeRaceCard');
  if (!card) return;
  card.hidden = !data;
  if (!data) return;
  const info = raceCard(data.raceGoals, now);
  tile(
    root.querySelector('#homeRaceBody'),
    info ? info.dDay : null,
    info ? info.name : tr('Add your race'),
  );
}

// The newest saved estimate as display text. null when there is none.
export function predictCard(predictions) {
  const row = predictions
    .filter(isStoredPrediction)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
  if (!row) return null;
  const parts = shareParts(row);
  return {
    total: parts.base,
    meta: [
      String(row.createdAt).slice(0, 10),
      tr(parts.division),
      `${tr('Range')} ${parts.low} - ${parts.high}`,
    ],
    partial: !parts.complete,
  };
}

function renderPredictCard(root, data, show) {
  const card = root.querySelector('#homePredictCard');
  if (!card) return;
  card.hidden = !show || !data;
  if (card.hidden) return;
  const info = predictCard(data.predictions);
  tile(
    root.querySelector('#homePredictBody'),
    info ? info.total : null,
    tr(info ? 'Estimated finish' : 'No estimate yet'),
  );
}

// The newest saved doubles plan as display text, without nicknames. null when there is none.
export function doublesCard(plans) {
  const row = plans
    .filter(isStoredDoublesPlan)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
  if (!row) return null;
  const parts = doublesParts(row);
  return {
    total: parts.best,
    meta: [
      String(row.createdAt).slice(0, 10),
      tr(parts.division),
      `${tr('Faster than 50:50 by')} ${parts.gain} (${tr('max share')} ${parts.maxShare}%)`,
      parts.split && `A ${parts.split.a}% / B ${parts.split.b}% ${tr('avg')}`,
    ].filter(Boolean),
    partial: !parts.complete,
  };
}

function renderDoublesCard(root, data, show) {
  const card = root.querySelector('#homeDoublesCard');
  if (!card) return;
  card.hidden = !show || !data;
  if (card.hidden) return;
  const info = doublesCard(data.doublesPlans ?? []);
  tile(
    root.querySelector('#homeDoublesBody'),
    info ? info.total : null,
    tr(info ? 'Estimated finish' : 'No plan yet'),
  );
}

// The newest saved type test result as display text. null when there is none.
export function typeTestCard(results) {
  const row = latestResult(results);
  return row ? { type: row.type, date: localDate(row.createdAt) } : null;
}

function renderTypeTestCard(root, data, show) {
  const card = root.querySelector('#homeTypeTestCard');
  if (!card) return;
  card.hidden = !show || !data;
  if (card.hidden) return;
  const body = root.querySelector('#homeTypeTestBody'),
    info = typeTestCard(data.typeTestResults ?? []),
    line = (className, text) => {
      const node = document.createElement('span');
      node.className = className;
      node.textContent = text;
      return node;
    };
  if (!info)
    return body.replaceChildren(
      line('countdown-name', tr('Find your HYROX type in about a minute.')),
    );
  body.replaceChildren(
    line('countdown-days', tr(info.type)),
    line('countdown-meta', `${tr('Last result')}: ${info.date}`),
    line('countdown-meta', tr('Just for fun.')),
  );
}

// Quiz progress as display numbers. null when no round was played or the saved data is bad.
export function quizCard(progress, now = new Date()) {
  if (!progress || !isStoredQuizProgress(progress, now)) return null;
  const counts = progressCounts(progress);
  return counts.tried ? counts : null;
}

function renderQuizCard(root, data, show) {
  const card = root.querySelector('#homeQuizCard');
  if (!card) return;
  card.hidden = !show || !data;
  if (card.hidden) return;
  const body = root.querySelector('#homeQuizBody'),
    info = quizCard(data.quizProgress ?? null),
    line = (className, text) => {
      const node = document.createElement('span');
      node.className = className;
      node.textContent = text;
      return node;
    };
  if (!info)
    return body.replaceChildren(
      line('countdown-name', tr('Check what you know about HYROX rules.')),
    );
  body.replaceChildren(
    line('countdown-days', `${info.right} / ${info.tried}`),
    line('countdown-meta', tr('Right on the last try, out of questions tried')),
  );
}

// Today's challenge with this device's results for it: { title, cleared, best, left, streak }.
export function challengeCard(attempts, now = new Date()) {
  const day = utcDay(now),
    summary = daySummary(attempts, day, now);
  return {
    title: dailyChallenge(day).title,
    cleared: summary.cleared,
    best: summary.best,
    left: summary.left,
    streak: streak(attempts, day, now),
  };
}

function renderChallengeCard(root, data, show, now) {
  const card = root.querySelector('#homeChallengeCard');
  if (!card) return;
  card.hidden = !show || !data;
  if (card.hidden) return;
  const info = challengeCard(data.challengeAttempts ?? [], now);
  tile(
    root.querySelector('#homeChallengeBody'),
    tr(info.title),
    info.cleared
      ? `${tr('Cleared in')} ${formatRaceTime(info.best)}`
      : `${tr('Official tries left')}: ${info.left} / ${OFFICIAL_PER_DAY}`,
  );
}

// data: the store data, or null when no page that uses it is on. cards: which cards to show.
export function renderHome(
  root,
  storage,
  { data = null, now = new Date(), cards = { race: Boolean(data), predict: false } } = {},
) {
  renderRaceCard(root, cards.race ? data : null, now);
  renderPredictCard(root, data, cards.predict);
  renderDoublesCard(root, data, cards.doubles);
  renderTypeTestCard(root, data, cards.typeTest);
  renderChallengeCard(root, data, cards.challenge, now);
  renderQuizCard(root, data, cards.quiz);
  // The two feature cards and the prep row disappear as a whole when none of theirs is on.
  const features = root.querySelector('.home-features'),
    tools = root.querySelector('#homeTools');
  if (features) features.hidden = !data || !(cards.typeTest || cards.quiz);
  if (tools)
    tools.hidden = !data || !(cards.race || cards.predict || cards.doubles || cards.challenge);
  const rows = bestRows(storage),
    list = root.querySelector('#homeBestList');
  root.querySelector('#homeBestEmpty').hidden = rows.length > 0;
  list.hidden = rows.length === 0;
  list.replaceChildren(
    ...rows.map((row) => {
      const item = document.createElement('li'),
        name = document.createElement('span'),
        clock = document.createElement('strong');
      name.textContent = tr(row.label);
      clock.textContent = row.clock;
      item.append(name, clock);
      return item;
    }),
  );
}
