// Home page: race entry and the personal bests already saved on this device.
import { divisions } from '../data/divisions.js';
import { tr } from '../i18n/index.js';
import { formatRaceClock, loadBest } from '../race/record.js';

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

export function renderHome(root, storage) {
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
