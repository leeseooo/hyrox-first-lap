// Home page: race entry and the personal bests already saved on this device.
import { divisions } from '../data/divisions.js';
import { tr } from '../i18n/index.js';
import { formatRaceClock, loadBest } from '../race/record.js';
import { countdown, dDayLabel } from '../training/dates.js';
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

function renderRaceCard(root, data, now) {
  const card = root.querySelector('#homeRaceCard');
  if (!card) return;
  card.hidden = !data;
  if (!data) return;
  const body = root.querySelector('#homeRaceBody'),
    days = document.createElement('strong'),
    name = document.createElement('span'),
    meta = document.createElement('span');
  const info = raceCard(data.raceGoals, now);
  days.className = 'countdown-days';
  name.className = 'countdown-name';
  meta.className = 'countdown-meta';
  if (info) {
    days.textContent = info.dDay;
    name.textContent = info.name;
    meta.textContent = [...info.meta, info.goalTime && `${tr('Goal')} ${info.goalTime}`]
      .filter(Boolean)
      .join(', ');
    body.replaceChildren(days, name, meta);
    if (info.past) {
      const note = document.createElement('span');
      note.className = 'countdown-meta';
      note.textContent = tr('This race is over. Add your next one.');
      body.append(note);
    }
  } else {
    name.textContent = tr('Add your race to start the countdown.');
    body.replaceChildren(name);
  }
}

// data: the training store data, or null when the training page is off.
export function renderHome(root, storage, { data = null, now = new Date() } = {}) {
  renderRaceCard(root, data, now);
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
