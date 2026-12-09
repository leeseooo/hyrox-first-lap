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
import { formatDuration, isStoredEntry } from '../training/model.js';
import { el } from './ui.js';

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
    current = null; // { inputs, result } of the last estimate on screen

  function say(message, tone = 'ok') {
    clearTimeout(statusTimer);
    status.textContent = tr(message);
    status.dataset.tone = tone;
    if (tone === 'ok') statusTimer = setTimeout(() => (status.textContent = ''), 4000);
  }

  const entries = () => store.load().trainingEntries.filter(isStoredEntry);

  function fillDivisions() {
    const value = form.division.value;
    form.division.replaceChildren(
      ...PREDICT_DIVISIONS.map((d) => el('option', { value: d.id }, tr(d.label))),
    );
    form.division.value = value || PREDICT_DIVISIONS[0].id;
  }

  // Builds the eight station fields for the chosen division and keeps typed values.
  function buildStations() {
    const box = $('predictStationFields'),
      kept = Object.fromEntries(
        [...box.querySelectorAll('input')].map((input) => [
          input.name,
          { value: input.value, entry: input.dataset.entry, source: input.dataset.source },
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
          if (old.source) {
            input.dataset.source = old.source;
            source.textContent = old.source;
          }
        }
        input.oninput = () => {
          delete input.dataset.entry;
          delete input.dataset.source;
          source.textContent = '';
        };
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
    const source = input.closest('label').querySelector('.predict-source'),
      text = entry ? `${tr('From your log')} ${entry.date}` : '';
    source.textContent = text;
    if (entry) {
      input.dataset.entry = entry.id;
      input.dataset.source = text;
    } else {
      delete input.dataset.entry;
      delete input.dataset.source;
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
    current = null;
    $('predictResultBlock').hidden = true;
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
    if (result.complete && result.goalDiff !== null)
      notes.push(
        el(
          'p',
          {},
          result.goalDiff > 0
            ? `${tr('Over the goal by')}: ${formatDuration(result.goalDiff)}`
            : tr('The base scenario reaches the goal.'),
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
      el('caption', {}, tr('Base scenario, 17 segments')),
      el(
        'tbody',
        {},
        ...result.segments.map((segment) =>
          el(
            'tr',
            {},
            el('th', { scope: 'row' }, segmentLabel(segment)),
            el('td', {}, segment.seconds === null ? '-' : formatDuration(segment.seconds)),
          ),
        ),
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
          older = rows.slice(index + 1).find((r) => r.division === row.division),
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
        del.onclick = () => {
          if (!del.dataset.confirm) {
            del.dataset.confirm = '1';
            del.textContent = tr('Tap again to delete');
            setTimeout(() => {
              delete del.dataset.confirm;
              del.textContent = tr('Delete');
            }, 4000);
            return;
          }
          save((list) => list.filter((r) => r.id !== row.id), 'Deleted.');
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
    if (!checked.ok) return;
    const result = predict(checked.value);
    current = { inputs: checked.value, result };
    renderResult(current);
    onEvent('prediction_complete', { complete: result.complete, division: checked.value.division });
    $('predictResultTitle').focus();
  };

  form.division.onchange = changeDivision;
  $('predictFill').onclick = fillFromLog;

  $('predictSave').onclick = () => {
    if (!current || current.saved) return say('This estimate is already saved.');
    const result = save(
      (list) => [...list, store.stamp(snapshot(current.inputs, current.result))],
      'Estimate saved.',
    );
    if (result.ok) current.saved = true;
  };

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
      if (navigator.share) {
        await navigator.share({ text });
        onEvent('share', { method: 'native', content_type: 'prediction' });
        return;
      }
      await navigator.clipboard.writeText(text);
      onEvent('share', { method: 'copy', content_type: 'prediction' });
      say('Copied. Paste it anywhere.');
    } catch (error) {
      if (error?.name !== 'AbortError') say('Could not share. Copy the numbers by hand.', 'error');
    }
  };

  fillDivisions();
  buildStations();
  fillAssumptions();
  showFiveKm(entries());
  renderSaved();
  if (store.isReadOnly()) say(SAVE_ERRORS.readonly, 'error');

  // Language change: rebuild everything made in code.
  return () => {
    fillDivisions();
    buildStations();
    renderSaved();
    showFiveKm(entries());
    if (current) renderResult(current);
  };
}
