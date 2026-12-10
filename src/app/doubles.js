// Doubles split page: two partners' numbers, five strategies compared with 50:50, a custom plan
// and saved snapshots. Nicknames stay on this device: they are never shared or sent.
import { cardButton } from './share-card.js';
import { tr } from '../i18n/index.js';
import {
  DEFAULTS,
  DOUBLES_DIVISIONS,
  PARTNERS,
  STATION_IDS,
  STRATEGIES,
  isStoredDoublesPlan,
  planRace,
  prefillA,
  shareParts,
  singlesFor,
  snapshot,
  validateInputs,
} from '../doubles/model.js';
import { RULES_SOURCE, SPLIT_RULES } from '../doubles/rules.js';
import { isStoredPrediction, stationLabel } from '../predictor/model.js';
import { formatDuration, isStoredEntry } from '../training/model.js';
import { createFunnel, revealField } from './funnel.js';
import { el, shareText } from './ui.js';

const SAVE_ERRORS = {
  quota: 'Storage is full. Export your data, then delete old sessions.',
  unavailable: 'This browser is not saving data. Changes last until you close the page.',
  readonly: 'This data was saved by a newer FIRST LAP. Reload the page to edit it.',
};

const STRATEGY_LABELS = {
  best: 'Fastest in this model',
  even: '50:50 split',
  strength: 'Strength split',
  short: 'Short alternation',
  custom: 'Custom plan',
};

const STRATEGY_HINTS = {
  best: 'Every allowed split, each with the fewest switches.',
  even: 'Each partner does half.',
  strength: 'Each partner works about the same time.',
  short: 'Half each, switching after every short bout.',
  custom: 'Your own split. Blank stations stay 50:50.',
};

const signed = (seconds) =>
  seconds === 0 ? '0:00' : `${seconds < 0 ? '-' : '+'}${formatDuration(Math.abs(seconds))}`;

const unitText = (rule) => (rule.unit === 'reps' ? tr('reps') : 'm');
const amountText = (amount, rule) => `${amount} ${unitText(rule)}`;

// "A 60% / B 40% avg": partner A's average share, without names.
const splitText = (split) => (split ? `A ${split.a}% / B ${split.b}% ${tr('avg')}` : '');

export function renderDoubles(root, { store, onEvent = () => {} }) {
  const $ = (id) => root.querySelector(`#${id}`),
    form = $('doublesForm'),
    status = $('doublesStatus');
  let statusTimer = 0,
    // { inputs, result, row, show } of the plan on screen. `row` is made once, so a retried
    // save replaces it instead of adding a copy.
    current = null;

  function say(message, tone = 'ok') {
    clearTimeout(statusTimer);
    status.textContent = tr(message);
    status.dataset.tone = tone;
    if (tone === 'ok') statusTimer = setTimeout(() => (status.textContent = ''), 4000);
  }

  const partnerName = (p, inputs) =>
    inputs?.partners[p].nick || tr(p === 'a' ? 'Partner A' : 'Partner B');

  // Any change to the inputs makes the plan on screen stale: hide it so it cannot be saved or
  // shared with numbers that no longer match the form.
  function dropResult() {
    current = null;
    $('doublesResultBlock').hidden = true;
    $('doublesSave').disabled = $('doublesShare').disabled = true;
  }

  // Saved means the store holds this plan now, so a delete anywhere is seen.
  const isSaved = () =>
    Boolean(current?.row) && store.load().doublesPlans.some((r) => r.id === current.row.id);

  function fillDivisions() {
    const value = form.division.value;
    form.division.replaceChildren(
      ...DOUBLES_DIVISIONS.map((d) => el('option', { value: d.id }, tr(d.label))),
    );
    form.division.value = value || DOUBLES_DIVISIONS[0].id;
  }

  function fillDefaults() {
    if (!form.handoff.value) form.handoff.value = String(DEFAULTS.handoff);
    if (!form.roxzone.value) form.roxzone.value = formatDuration(DEFAULTS.roxzone);
    if (!form.slow.value) form.slow.value = String(DEFAULTS.slow);
    if (!form.maxShare.value) form.maxShare.value = String(DEFAULTS.maxShare);
  }

  const stationTitle = (rule) => `${tr(stationLabel(rule.id))} (${amountText(rule.total, rule)})`;

  // Station rows for both partners and the custom plan. Typed values survive a rebuild.
  function buildFields() {
    const kept = Object.fromEntries(
      [...form.querySelectorAll('[data-built] input, #doublesCustomFields input')].map((input) => [
        input.name,
        { value: input.value, from: input.dataset.from, date: input.dataset.date },
      ]),
    );
    const restore = (input) => {
      const old = kept[input.name];
      if (!old) return input;
      input.value = old.value;
      if (old.from) setSource(input, { from: old.from, date: old.date }, false);
      return input;
    };
    for (const p of PARTNERS)
      form.querySelector(`[data-built="${p}"]`).replaceChildren(
        ...SPLIT_RULES.map((rule) => {
          // Each accessible name starts with the visible label, then says which station.
          const name = stationTitle(rule),
            maxLabel = `${tr('Most per bout')} (${unitText(rule)})`,
            time = el('input', {
              name: `station-${p}-${rule.id}`,
              placeholder: '5:00',
              autocomplete: 'off',
              'aria-label': `${tr('Full station time')}, ${name}`,
            }),
            max = el('input', {
              name: `max-${p}-${rule.id}`,
              inputMode: 'decimal',
              autocomplete: 'off',
              'aria-label': `${maxLabel}, ${name}`,
            });
          time.oninput = () => setSource(time, null);
          const row = el(
            'div',
            { class: 'doubles-station' },
            el('span', { class: 'doubles-station-name' }, name),
            el('label', {}, el('span', {}, tr('Full station time')), time),
            el('label', {}, el('span', {}, maxLabel), max),
            el('small', { class: 'predict-source' }),
          );
          restore(time);
          restore(max);
          return row;
        }),
      );
    $('doublesCustomFields').replaceChildren(
      ...SPLIT_RULES.map((rule) =>
        el(
          'label',
          {},
          el('span', {}, `${stationTitle(rule)}, ${tr('step')} ${amountText(rule.step, rule)}`),
          restore(
            el('input', {
              name: `custom-${rule.id}`,
              inputMode: 'decimal',
              autocomplete: 'off',
              placeholder: String(rule.total / 2),
            }),
          ),
        ),
      ),
    );
  }

  function sourceText(source) {
    return `${tr(source.from === 'log' ? 'From your log' : 'From your saved estimate')} ${source.date}`;
  }

  function setSource(input, source, drop = true) {
    const box = input.closest('.doubles-station') ?? input.closest('label'),
      note = box.querySelector('.predict-source');
    if (source) {
      input.dataset.from = source.from;
      input.dataset.date = source.date;
    } else {
      delete input.dataset.from;
      delete input.dataset.date;
    }
    if (note) note.textContent = source ? sourceText(source) : '';
    if (drop) dropResult();
  }

  const entries = () => store.load().trainingEntries.filter(isStoredEntry);
  const predictions = () => store.load().predictions.filter(isStoredPrediction);

  // Fills only blank fields: a time typed by hand is never replaced.
  function fillFromLog() {
    store.reload();
    const found = prefillA(entries(), predictions(), form.division.value);
    let count = 0;
    const fill = (input, source) => {
      if (!source || input.value.trim()) return;
      input.value = formatDuration(source.seconds);
      setSource(input, source);
      count += 1;
    };
    fill(form['run-a'], found.run);
    for (const id of STATION_IDS) fill(form.elements[`station-a-${id}`], found.stations[id]);
    dropResult();
    say(
      count
        ? 'Filled partner A from this device.'
        : 'Nothing new to fill. Blank fields only, matching these loads.',
    );
  }

  // A new division may use other loads: values filled for the old loads are cleared.
  let loads = singlesFor(form.division.value)?.id;
  function changeDivision() {
    const next = singlesFor(form.division.value)?.id;
    if (next !== loads) {
      let cleared = 0;
      for (const input of form.querySelectorAll('input[data-from]')) {
        input.value = '';
        setSource(input, null);
        cleared += 1;
      }
      if (cleared) say('Filled times were for other loads. Fill partner A again.');
    }
    loads = next;
    dropResult();
  }

  function showErrors(errors = {}) {
    for (const node of form.querySelectorAll('.field-error')) node.remove();
    for (const input of form.elements) {
      input.removeAttribute?.('aria-invalid');
      input.removeAttribute?.('aria-describedby');
    }
    let first = null;
    if (errors.form) say(errors.form, 'error');
    for (const [name, message] of Object.entries(errors)) {
      const input = form.elements[name];
      if (!input) continue;
      const id = `doublesError-${name}`;
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', id);
      input.closest('label').append(el('small', { class: 'field-error', id }, tr(message)));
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

  function strategyTable({ result }) {
    return el(
      'table',
      { class: 'predict-table doubles-compare' },
      el('caption', {}, tr('Strategies compared with 50:50')),
      el(
        'thead',
        {},
        el(
          'tr',
          {},
          el('th', { scope: 'col' }, tr('Strategy')),
          el('th', { scope: 'col' }, tr('Time')),
          el('th', { scope: 'col' }, tr('vs 50:50')),
          el('th', { scope: 'col' }, tr('Switches')),
        ),
      ),
      el(
        'tbody',
        {},
        ...STRATEGIES.map((name) => {
          const plan = result.strategies[name];
          return el(
            'tr',
            { class: name === 'best' ? 'is-base' : '' },
            el(
              'th',
              { scope: 'row' },
              tr(STRATEGY_LABELS[name]),
              el('small', {}, tr(STRATEGY_HINTS[name])),
            ),
            plan.feasible
              ? el('td', {}, formatDuration(plan.total))
              : el('td', { colSpan: 3 }, tr('Not possible with these bout limits.')),
            plan.feasible && el('td', {}, signed(result.diffs[name])),
            plan.feasible && el('td', {}, String(plan.transitions)),
          );
        }),
      ),
    );
  }

  function stationList({ inputs, result, show }) {
    const plan = result.strategies[show],
      a = partnerName('a', inputs),
      b = partnerName('b', inputs);
    return el(
      'ul',
      {
        class: 'doubles-splits',
        'aria-label': `${tr(STRATEGY_LABELS[show])}: ${tr('Split by station')}`,
      },
      ...plan.stations.map((station, i) => {
        const rule = SPLIT_RULES[i],
          title = el(
            'strong',
            {},
            `${tr(stationLabel(rule.id))} (${amountText(rule.total, rule)})`,
          );
        if (!station) return el('li', {}, title, el('span', {}, tr('Not entered')));
        if (!station.feasible)
          return el('li', {}, title, el('span', {}, tr('Not possible with these bout limits.')));
        const who = (p) => (p === 'a' ? a : b);
        return el(
          'li',
          {},
          title,
          el(
            'span',
            {},
            `${a} ${amountText(station.amountA, rule)}, ${b} ${amountText(station.amountB, rule)}, ${tr('Switches')} ${station.transitions}, ${formatDuration(station.seconds)}`,
          ),
          el(
            'span',
            { class: 'training-numbers' },
            `${tr('Order')}: ${station.bouts.map((bout) => `${who(bout.who)} ${amountText(bout.amount, rule)}`).join(', ')}`,
          ),
        );
      }),
    );
  }

  function renderResult() {
    const { result } = current,
      notes = [];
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
    const stationNames = (ids) => ids.map((id) => tr(stationLabel(id))).join(', '),
      // The headline (best) plan, the plan in the station list and the custom plan.
      heavy = [
        ...new Set(
          ['best', current.show, 'custom'].flatMap((name) => result.strategies[name].heavy),
        ),
      ],
      overCap = result.strategies.custom.overCap;
    if (heavy.length)
      notes.push(
        el(
          'p',
          { class: 'predict-partial doubles-warning' },
          `${tr('One partner does 80% or more of')}: ${stationNames(heavy)}. ${tr('That is a lot of work in a row.')}`,
        ),
      );
    if (overCap.length)
      notes.push(
        el(
          'p',
          { class: 'predict-partial doubles-warning' },
          `${tr('Custom plan goes over the max share')} (${current.inputs.maxShare}%): ${stationNames(overCap)}.`,
        ),
      );
    if (result.runPace !== null)
      notes.push(
        el(
          'p',
          {},
          `${tr(result.runSource === 'joint' ? 'Runs at your joint pace' : 'Runs at the slower pace')}: ${formatDuration(result.runPace)}/km`,
        ),
      );
    notes.push(
      el(
        'p',
        { class: 'training-hint' },
        tr(
          'Fastest means fastest inside this model. Work time grows in a straight line with the amount and there is no fatigue model. The max share per partner stands in for fatigue.',
        ),
      ),
    );
    const picker = el(
      'select',
      { id: 'doublesShow', 'aria-label': tr('Show the split for') },
      ...STRATEGIES.map((name) => el('option', { value: name }, tr(STRATEGY_LABELS[name]))),
    );
    picker.value = current.show;
    picker.onchange = () => {
      current.show = picker.value;
      renderResult();
      $('doublesShow').focus();
    };
    const best = result.strategies.best;
    $('doublesSave').hidden = $('doublesShare').hidden = !best.feasible;
    $('doublesSave').disabled = $('doublesShare').disabled = !best.feasible;
    $('doublesResultBlock').hidden = false;
    if (!best.feasible) {
      $('doublesResult').replaceChildren(
        el('p', { class: 'predict-partial' }, tr('Not possible with these bout limits.')),
        ...notes,
        strategyTable(current),
      );
      return;
    }
    $('doublesResult').replaceChildren(
      el(
        'dl',
        { class: 'predict-totals doubles-totals' },
        el(
          'div',
          { class: 'is-base' },
          el('dt', {}, tr(STRATEGY_LABELS.best)),
          el('dd', {}, formatDuration(best.total)),
        ),
        el(
          'div',
          {},
          el('dt', {}, `${tr('vs 50:50')}, ${tr('max share')} ${current.inputs.maxShare}%`),
          el('dd', {}, signed(result.diffs.best)),
        ),
      ),
      el(
        'p',
        { class: 'training-numbers' },
        splitText(shareParts(snapshot(current.inputs, result)).split),
      ),
      ...notes,
      strategyTable(current),
      el('label', { class: 'doubles-picker' }, el('span', {}, tr('Show the split for')), picker),
      el('div', { id: 'doublesSplitBox' }, stationList(current)),
    );
  }

  function renderRules() {
    const s = RULES_SOURCE;
    $('doublesRules').replaceChildren(
      el(
        'p',
        {},
        `${tr(s.document)}, ${tr('season')} ${s.season} (${s.published}). ${tr('Checked')} ${s.checked}. `,
        el('a', { href: s.url, target: '_blank', rel: 'noopener' }, tr('Official rulebook')),
      ),
      el(
        'ul',
        { class: 'doubles-rules' },
        ...SPLIT_RULES.map((rule) =>
          el(
            'li',
            {},
            el('strong', {}, `${tr(stationLabel(rule.id))}: `),
            `${tr(rule.note)} ${tr('Step')} ${amountText(rule.step, rule)}${rule.official ? '' : ` (${tr('a planning step, not a rule')})`}.`,
          ),
        ),
      ),
    );
  }

  function renderSaved() {
    const rows = store
      .load()
      .doublesPlans.filter(isStoredDoublesPlan)
      .sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)));
    $('doublesEmpty').hidden = rows.length > 0;
    $('doublesList').replaceChildren(
      ...rows.map((row) => {
        const parts = shareParts(row),
          date = String(row.createdAt).slice(0, 10),
          names = PARTNERS.map((p) => row.inputs.partners?.[p]?.nick).filter(Boolean),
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
          save((list) => list.filter((r) => r.id !== row.id), 'Deleted.');
        };
        return el(
          'li',
          {},
          el(
            'div',
            { class: 'training-item' },
            el('strong', {}, `${parts.best}${parts.complete ? '' : ` (${tr('partial')})`}`),
            el(
              'span',
              {},
              [date, tr(parts.division), names.join(' & ')].filter(Boolean).join(', '),
            ),
            el(
              'span',
              { class: 'training-numbers' },
              [
                `${tr('vs 50:50')} ${signed(row.result.diff)}`,
                `${tr('max share')} ${parts.maxShare}%`,
                splitText(parts.split),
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
    const result = store.update((data) => ({ ...data, doublesPlans: change(data.doublesPlans) }));
    if (result.ok) say(done);
    else say(SAVE_ERRORS[result.error] ?? SAVE_ERRORS.unavailable, 'error');
    renderSaved();
    $('doublesSavedTitle').focus();
    return result;
  }

  form.onsubmit = (event) => {
    event.preventDefault();
    const checked = validateInputs(formValues());
    showErrors(checked.errors);
    if (!checked.ok) return dropResult();
    const result = planRace(checked.value);
    current = { inputs: checked.value, result, row: null, show: 'best' };
    renderResult();
    onEvent('doubles_plan_complete', {
      complete: result.complete,
      division: checked.value.division,
    });
    $('doublesResultTitle').focus();
  };

  form.division.onchange = changeDivision;
  form['run-a'].oninput = () => setSource(form['run-a'], null);
  form.addEventListener('input', dropResult);
  $('doublesFill').onclick = fillFromLog;

  // Copies the split on screen into the custom plan so it can be edited.
  $('doublesEdit').onclick = () => {
    if (!current) return;
    const plan = current.result.strategies[current.show];
    plan.stations.forEach((station, i) => {
      if (station?.feasible)
        form.elements[`custom-${SPLIT_RULES[i].id}`].value = String(station.amountA);
    });
    const box = $('doublesCustomBox');
    box.open = true;
    dropResult();
    say('Copied to the custom plan. Change it, then plan again.');
    revealField(box.querySelector('input'));
    box.querySelector('input').focus();
  };

  $('doublesSave').onclick = () => {
    if (!current?.result.strategies.best.feasible) return;
    store.reload();
    if (isSaved()) return say('This plan is already saved.');
    const row = (current.row ??= store.stamp(snapshot(current.inputs, current.result)));
    save((list) => [...list.filter((r) => r.id !== row.id), row], 'Plan saved.');
  };

  $('doublesShare').after(
    cardButton(
      () => {
        if (!current?.result.strategies.best.feasible) return null;
        const parts = shareParts(snapshot(current.inputs, current.result));
        return {
          label: tr('Our HYROX doubles plan'),
          value: parts.best,
          title: tr(parts.division),
          lines: [`${tr('Faster than 50:50 by')} ${parts.gain}`],
          note: tr('A model estimate, not a race result.'),
        };
      },
      {
        name: 'first-lap-doubles',
        done: (method) => onEvent('share', { method, content_type: 'doubles_plan' }),
        failed: () => say('Could not share. Copy the numbers by hand.', 'error'),
      },
    ),
  );
  $('doublesShare').onclick = async () => {
    if (!current?.result.strategies.best.feasible) return;
    const parts = shareParts(snapshot(current.inputs, current.result)),
      text = [
        `${tr('Our HYROX doubles plan')} (${tr(parts.division)}): ${parts.best}${parts.complete ? '' : ` (${tr('partial')})`}.`,
        `${tr('Faster than 50:50 by')} ${parts.gain} (${tr('max share')} ${parts.maxShare}%${parts.split ? `, ${splitText(parts.split)}` : ''}).`,
        tr('A model estimate, not a race result.'),
        `${location.origin}/doubles`,
      ].join(' ');
    try {
      const method = await shareText(text);
      if (!method) return;
      onEvent('share', { method, content_type: 'doubles_plan' });
      if (method === 'copy') say('Copied. Paste it anywhere.');
    } catch {
      say('Could not share. Copy the numbers by hand.', 'error');
    }
  };

  fillDivisions();
  loads = singlesFor(form.division.value)?.id;
  fillDefaults();
  buildFields();
  const funnel = createFunnel(form, { check: () => validateInputs(formValues()).errors });
  renderRules();
  renderSaved();
  if (store.isReadOnly()) say(SAVE_ERRORS.readonly, 'error');

  // Back on this tab: saved plans may have changed in another tab.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || root.hidden) return;
    store.reload();
    renderSaved();
  });

  // Language change: rebuild everything made in code.
  return () => {
    fillDivisions();
    buildFields();
    funnel.refresh();
    const run = form['run-a'];
    run.closest('label').querySelector('.predict-source').textContent = run.dataset.from
      ? sourceText({ from: run.dataset.from, date: run.dataset.date })
      : '';
    renderRules();
    renderSaved();
    if (current) renderResult();
  };
}
