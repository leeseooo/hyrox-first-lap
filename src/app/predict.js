// Race estimate page: the person's run and station times, visible assumptions, three
// scenarios, a cut-to-goal plan and saved snapshots. Data stays in the store on this device.
import { tr } from '../i18n/index.js';
import {
  DEFAULT_ASSUMPTIONS,
  PREDICT_DIVISIONS,
  SCENARIOS,
  STATION_IDS,
  isStoredPrediction,
  latestFiveKm,
  matchingEntry,
  predict,
  prefill,
  raceStations,
  shareParts,
  snapshot,
  stationLabel,
  validateInputs,
} from '../predictor/model.js';
import { activeGoal, formatDuration, isStoredEntry, isStoredGoal } from '../training/model.js';
import { cardButton } from './share-card.js';
import { createFunnel, revealField } from './funnel.js';
import { el, shareText } from './ui.js';

const SAVE_ERRORS = {
  quota: 'Storage is full. Export your data, then delete old sessions.',
  unavailable: 'This browser is not saving data. Changes last until you close the page.',
  readonly: 'This data was saved by a newer FIRST LAP. Reload the page to edit it.',
  invalid: 'That file is not FIRST LAP data.',
};

const SCENARIO_LABELS = { optimistic: 'Optimistic', base: 'Base', conservative: 'Conservative' };

// "-1:20" or "+0:45": a signed difference in seconds.
const signed = (seconds) => `${seconds < 0 ? '-' : '+'}${formatDuration(Math.abs(seconds))}`;

function segmentLabel(segment) {
  if (segment.kind === 'run') return `${tr('Run')} ${segment.id.slice(4)}`;
  if (segment.kind === 'roxzone') return tr('Roxzone');
  return tr(stationLabel(segment.id));
}

function conditionText(station) {
  const amount =
    station.unit === 'reps' ? `${station.target} ${tr('reps')}` : `${station.target} m`;
  if (station.load === null) return amount;
  const load =
    station.id === 'farmers-carry' ? `${station.load} kg ${tr('each hand')}` : `${station.load} kg`;
  return `${amount}, ${load}`;
}

export function renderPredict(root, { store, onEvent = () => {} }) {
  const $ = (id) => root.querySelector(`#${id}`),
    form = $('predictForm'),
    status = $('predictStatus');
  let statusTimer = 0,
    // { inputs, result, row, saved } of the estimate on screen. `row` is the snapshot with its
    // id, made once, so a retried save replaces it instead of adding a copy.
    current = null;

  function say(message, tone = 'ok') {
    clearTimeout(statusTimer);
    status.textContent = tr(message);
    status.dataset.tone = tone;
    if (tone === 'ok') statusTimer = setTimeout(() => (status.textContent = ''), 4000);
  }

  const entries = () => store.load().trainingEntries.filter(isStoredEntry);
  const sourceText = (date) => `${tr('From your log')} ${date}`;

  // Any change to the inputs makes the estimate on screen stale: hide it so it cannot be
  // saved or shared with numbers that no longer match the form.
  function dropResult() {
    current = null;
    $('predictResultBlock').hidden = true;
  }

  function fillDivisions() {
    const value = form.division.value;
    form.division.replaceChildren(
      ...PREDICT_DIVISIONS.map((d) => el('option', { value: d.id }, tr(d.label))),
    );
    form.division.value = value || goalDivision() || PREDICT_DIVISIONS[0].id;
  }

  // The division of the race the countdown follows, so the person does not pick it twice.
  function goalDivision() {
    const goal = activeGoal(store.load().raceGoals.filter(isStoredGoal), new Date());
    return PREDICT_DIVISIONS.some((d) => d.id === goal?.division) ? goal.division : null;
  }

  // Builds the eight station fields for the chosen division and keeps typed values.
  function buildStations() {
    const box = $('predictStationFields'),
      kept = Object.fromEntries(
        [...box.querySelectorAll('input')].map((input) => [
          input.name,
          { value: input.value, entry: input.dataset.entry, date: input.dataset.date },
        ]),
      );
    box.replaceChildren(
      ...raceStations(form.division.value).map((station) => {
        const name = `station-${station.id}`,
          input = el('input', { name, placeholder: '5:00', autocomplete: 'off' }),
          source = el('small', { class: 'predict-source' });
        const old = kept[name];
        if (old) {
          input.value = old.value;
          if (old.entry) input.dataset.entry = old.entry;
          if (old.date) {
            input.dataset.date = old.date;
            source.textContent = sourceText(old.date);
          }
        }
        input.oninput = () => setSource(input, null);
        return el(
          'label',
          {},
          el('span', {}, `${tr(station.label)} (${conditionText(station)})`),
          input,
          source,
        );
      }),
    );
  }

  function setSource(input, entry) {
    const source = input.closest('label').querySelector('.predict-source');
    source.textContent = entry ? sourceText(entry.date) : '';
    if (entry) {
      input.dataset.entry = entry.id;
      input.dataset.date = entry.date;
    } else {
      delete input.dataset.entry;
      delete input.dataset.date;
    }
  }

  function fillAssumptions(force = false) {
    for (const [name, row] of Object.entries(DEFAULT_ASSUMPTIONS))
      SCENARIOS.forEach((scenario, i) => {
        const input = form.elements[`${name}-${scenario}`];
        if (force || !input.value)
          input.value = name === 'roxzone' ? formatDuration(row[i]) : String(row[i]);
      });
  }

  function fillFromLog() {
    store.reload();
    const list = entries(),
      found = prefill(list, form.division.value);
    let count = 0;
    if (found.run) {
      form.run.value = formatDuration(found.run.time);
      setSource(form.run, found.run);
      count += 1;
    }
    for (const id of STATION_IDS) {
      const entry = found.stations[id],
        input = form.elements[`station-${id}`];
      if (!entry) continue;
      input.value = formatDuration(entry.time);
      setSource(input, entry);
      count += 1;
    }
    showFiveKm(list);
    dropResult();
    say(count ? 'Filled from your log.' : 'No session matches the race conditions yet.');
  }

  function showFiveKm(list) {
    const five = latestFiveKm(list),
      hint = $('predictFiveKm');
    hint.hidden = !five;
    if (five)
      hint.textContent =
        `${tr('Your latest 5 km')}: ${formatDuration(five.pace)}/km (${five.entry.date}). ` +
        tr('Not used on its own: race runs come between workouts, so add the run slowdown.');
  }

  // A new division may need other loads: values that came from the log for the old load
  // are cleared rather than reused under the wrong condition.
  function changeDivision() {
    buildStations();
    const list = entries();
    let cleared = 0;
    for (const id of STATION_IDS) {
      const input = form.elements[`station-${id}`];
      if (!input.dataset.entry) continue;
      const match = matchingEntry(list, id, form.division.value);
      if (match?.id === input.dataset.entry) continue;
      input.value = '';
      setSource(input, null);
      cleared += 1;
    }
    if (cleared) say('Some logged loads do not match this division. Enter those stations again.');
    dropResult();
  }

  function showErrors(errors = {}) {
    for (const node of form.querySelectorAll('.field-error')) node.remove();
    for (const input of form.elements) input.removeAttribute?.('aria-invalid');
    let first = null;
    for (const [name, message] of Object.entries(errors)) {
      const input = form.elements[name];
      if (!input) continue;
      input.setAttribute('aria-invalid', 'true');
      const box = input.closest('fieldset.predict-row') ?? input.closest('label');
      box.append(el('small', { class: 'field-error' }, tr(message)));
      if (input.closest('details')) input.closest('details').open = true;
      first ??= input;
    }
    revealField(first);
    first?.focus();
  }

  function formValues() {
    const values = {};
    for (const input of form.elements) if (input.name) values[input.name] = input.value;
    return values;
  }

  function renderResult({ inputs, result }) {
    const { scenarios } = result,
      box = $('predictResult');
    const totals = el(
      'dl',
      { class: 'predict-totals' },
      ...SCENARIOS.map((name) =>
        el(
          'div',
          { class: name === 'base' ? 'is-base' : '' },
          el('dt', {}, tr(SCENARIO_LABELS[name])),
          el('dd', {}, formatDuration(scenarios[name].total)),
        ),
      ),
    );
    const notes = [];
    if (!result.complete)
      notes.push(
        el(
          'p',
          { class: 'predict-partial' },
          `${tr('Partial total. Missing')}: ${result.missing
            .map((id) => (id === 'run' ? tr('Run') : tr(stationLabel(id))))
            .join(', ')}.`,
        ),
      );
    if (inputs.goal !== undefined && !result.complete)
      notes.push(el('p', {}, tr('Goal comparison needs every segment.')));
    if (result.goalDiff !== null)
      notes.push(
        el('p', {}, `${tr('Base vs goal')}: ${signed(result.goalDiff)}`),
        el(
          'p',
          {},
          result.goalDiff > 0
            ? tr('The base scenario is slower than the goal.')
            : tr('The base scenario reaches the goal.'),
        ),
      );
    if (!result.reachable)
      notes.push(
        el(
          'p',
          { class: 'predict-partial' },
          tr('Cutting the segments cannot reach this goal. Check the goal and the penalty.'),
        ),
      );
    if (result.biggest)
      notes.push(
        el(
          'p',
          {},
          `${tr('Biggest segment')}: ${segmentLabel(result.biggest)} ${formatDuration(result.biggest.seconds)}`,
        ),
      );
    if (result.cut.length)
      notes.push(
        el('p', {}, `${tr('Faster needed on every segment')}: ${result.cutPercent}%`),
        el('p', {}, `${tr('Biggest cuts')}:`),
        el(
          'ul',
          { class: 'predict-cuts' },
          ...result.cut
            .slice(0, 3)
            .map((c) => el('li', {}, `${segmentLabel(c)}: -${formatDuration(c.cut)}`)),
        ),
      );
    if (inputs.penalty === 0)
      notes.push(el('p', { class: 'training-hint' }, tr('No penalty time is assumed.')));
    const table = el(
      'table',
      { class: 'predict-table' },
      el('caption', {}, tr('Base scenario by segment')),
      el(
        'tbody',
        {},
        ...result.segments.map((segment) =>
          el(
            'tr',
            {},
            el('th', { scope: 'row' }, segmentLabel(segment)),
            el(
              'td',
              {},
              segment.seconds === null ? tr('Not entered') : formatDuration(segment.seconds),
            ),
          ),
        ),
        // The penalty is part of every total, so it gets a row and the rows add up.
        ...(inputs.penalty > 0
          ? [
              el(
                'tr',
                {},
                el('th', { scope: 'row' }, tr('Penalty')),
                el('td', {}, formatDuration(inputs.penalty)),
              ),
            ]
          : []),
      ),
    );
    box.replaceChildren(totals, ...notes, table);
    $('predictResultBlock').hidden = false;
  }

  function renderSaved() {
    const rows = store
      .load()
      .predictions.filter(isStoredPrediction)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    $('predictEmpty').hidden = rows.length > 0;
    $('predictList').replaceChildren(
      ...rows.map((row, index) => {
        const parts = shareParts(row),
          // Only two full estimates compare fairly; a partial total is smaller by design.
          older =
            row.result.complete &&
            rows.slice(index + 1).find((r) => r.division === row.division && r.result.complete),
          date = String(row.createdAt ?? '').slice(0, 10),
          name = `${tr(parts.division)} ${date}`;
        const del = el(
          'button',
          {
            type: 'button',
            class: 'training-link training-danger',
            'aria-label': `${tr('Delete')}: ${name}`,
          },
          tr('Delete'),
        );
        let timer = 0;
        const label = (text) => {
          del.textContent = tr(text);
          del.setAttribute('aria-label', `${tr(text)}: ${name}`);
        };
        del.onclick = () => {
          if (!del.dataset.confirm) {
            del.dataset.confirm = '1';
            label('Tap again to delete');
            timer = setTimeout(() => {
              delete del.dataset.confirm;
              label('Delete');
            }, 4000);
            return;
          }
          clearTimeout(timer);
          const result = save((list) => list.filter((r) => r.id !== row.id), 'Deleted.');
          if (result.ok && current?.row?.id === row.id) current.saved = false;
        };
        return el(
          'li',
          {},
          el(
            'div',
            { class: 'training-item' },
            el('strong', {}, `${parts.base}${parts.complete ? '' : ` (${tr('partial')})`}`),
            el('span', {}, `${date}, ${tr(parts.division)}`),
            el(
              'span',
              { class: 'training-numbers' },
              [
                `${tr('Range')} ${parts.low} - ${parts.high}`,
                older && `${tr('vs previous')} ${signed(row.result.base - older.result.base)}`,
              ]
                .filter(Boolean)
                .join(', '),
            ),
          ),
          el('div', { class: 'training-item-actions' }, del),
        );
      }),
    );
  }

  function save(change, done) {
    const result = store.update((data) => ({ ...data, predictions: change(data.predictions) }));
    if (result.ok) say(done);
    else say(SAVE_ERRORS[result.error] ?? SAVE_ERRORS.unavailable, 'error');
    renderSaved();
    $('predictSavedTitle').focus();
    return result;
  }

  form.onsubmit = (event) => {
    event.preventDefault();
    const checked = validateInputs(formValues());
    showErrors(checked.errors);
    if (!checked.ok) return dropResult();
    const result = predict(checked.value);
    current = { inputs: checked.value, result, row: null, saved: false };
    renderResult(current);
    onEvent('prediction_complete', { complete: result.complete, division: checked.value.division });
    $('predictResultTitle').focus();
  };

  form.division.onchange = changeDivision;
  form.run.oninput = () => setSource(form.run, null);
  form.addEventListener('input', dropResult);
  $('predictFill').onclick = fillFromLog;

  $('predictSave').onclick = () => {
    if (!current) return;
    if (current.saved) return say('This estimate is already saved.');
    const row = (current.row ??= store.stamp(snapshot(current.inputs, current.result)));
    const result = save((list) => [...list.filter((r) => r.id !== row.id), row], 'Estimate saved.');
    if (result.ok) current.saved = true;
  };

  $('predictShare').after(
    cardButton(
      () => {
        if (!current) return null;
        const parts = shareParts({
          division: current.inputs.division,
          result: snapshot(current.inputs, current.result).result,
        });
        return {
          label: tr('My HYROX estimate'),
          value: parts.base,
          title: tr(parts.division),
          lines: [`${tr('Range')} ${parts.low} - ${parts.high}`],
          note: tr('An estimate from my training, not a race result.'),
        };
      },
      {
        name: 'first-lap-estimate',
        done: (method) => onEvent('share', { method, content_type: 'prediction' }),
        failed: () => say('Could not share. Copy the numbers by hand.', 'error'),
      },
    ),
  );
  $('predictShare').onclick = async () => {
    if (!current) return;
    const parts = shareParts({
        division: current.inputs.division,
        result: snapshot(current.inputs, current.result).result,
      }),
      text = [
        `${tr('My HYROX estimate')} (${tr(parts.division)}): ${parts.base}${parts.complete ? '' : ` (${tr('partial')})`}.`,
        `${tr('Range')} ${parts.low} - ${parts.high}.`,
        tr('An estimate from my training, not a race result.'),
        `${location.origin}/predict`,
      ].join(' ');
    try {
      const method = await shareText(text);
      if (!method) return;
      onEvent('share', { method, content_type: 'prediction' });
      if (method === 'copy') say('Copied. Paste it anywhere.');
    } catch {
      say('Could not share. Copy the numbers by hand.', 'error');
    }
  };

  fillDivisions();
  buildStations();
  fillAssumptions();
  const funnel = createFunnel(form, { check: () => validateInputs(formValues()).errors });
  showFiveKm(entries());
  renderSaved();
  if (store.isReadOnly()) say(SAVE_ERRORS.readonly, 'error');

  // Back on this tab: the log or saved estimates may have changed in another tab.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || root.hidden) return;
    store.reload();
    renderSaved();
    showFiveKm(entries());
  });

  // Language change: rebuild everything made in code.
  return () => {
    fillDivisions();
    buildStations();
    funnel.refresh();
    const run = form.run.closest('label').querySelector('.predict-source');
    run.textContent = form.run.dataset.date ? sourceText(form.run.dataset.date) : '';
    renderSaved();
    showFiveKm(entries());
    if (current) renderResult(current);
  };
}
