// My Training page: race goals with a countdown, a training log, weekly totals, personal
// bests and the data file tools. All data lives in the versioned store on this device.
import { divisions } from '../data/divisions.js';
import {
  FIND_MY_RACE,
  VERIFIED_AT,
  countryForZone,
  raceById,
  raceCountries,
  raceDays,
  racePicks,
} from '../data/races.js';
import { getLanguage, tr } from '../i18n/index.js';
import { createFunnel, focusField, revealField } from './funnel.js';
import { canShareImage, shareCard } from './share-card.js';
import { el } from './ui.js';
import { isUsableData } from '../storage/rows.js';
import { countdown, dDayLabel, dateIn, deviceTimeZone } from '../training/dates.js';
import {
  EXERCISES,
  SESSION_TYPES,
  activeGoal,
  divisionLabel,
  exerciseLabel,
  formatDuration,
  isStoredEntry,
  isStoredGoal,
  personalBests,
  recentEntries,
  sessionLabel,
  setActive,
  validateEntry,
  validateGoal,
  weeklySummary,
} from '../training/model.js';

const SAVE_ERRORS = {
  quota: 'Storage is full. Export your data, then delete old sessions.',
  unavailable: 'This browser is not saving data. Changes last until you close the page.',
  readonly: 'This data was saved by a newer FIRST LAP. Reload the page to edit it.',
  invalid: 'That file is not FIRST LAP data.',
};

function timeZones() {
  const device = deviceTimeZone();
  let zones = [];
  try {
    zones = Intl.supportedValuesOf('timeZone');
  } catch {}
  return [...new Set([device, 'UTC', ...zones])];
}

const CUSTOM_RACE = 'custom';
const OTHER_COUNTRY = 'other';

// "대한민국" or "South Korea" for a country code, in the page language.
export function countryName(code) {
  try {
    return (
      new Intl.DisplayNames([getLanguage() === 'ko' ? 'ko' : 'en'], { type: 'region' }).of(code) ??
      code
    );
  } catch {
    return code;
  }
}

const SHARE_LABEL = () => (canShareImage() ? 'Share to Instagram' : 'Save as image');

const dateFormat = (options) =>
  new Intl.DateTimeFormat(getLanguage() === 'ko' ? 'ko-KR' : 'en-GB', {
    timeZone: 'UTC',
    ...options,
  });
const utc = (text) => new Date(`${text}T00:00:00Z`);

// "2027년 5월 13일 ~ 16일" style range for a race card.
export function raceDates(race) {
  return dateFormat({ year: 'numeric', month: 'short', day: 'numeric' }).formatRange(
    utc(race.start),
    utc(race.end),
  );
}

// "5월 13일 (목)" for a race day chip.
export function dayLabel(text) {
  return dateFormat({ month: 'long', day: 'numeric', weekday: 'short' }).format(utc(text));
}

// The goal the form describes. An official race fills its own name, date and time zone, so the
// person only picks the race and the day.
export function goalFromForm(values) {
  if (!values.raceId) return { ...values, name: '', raceId: undefined, missingRace: true };
  const race = raceById(values.raceId);
  if (!race) return { ...values, raceId: undefined };
  return {
    ...values,
    raceId: race.id,
    name: race.name,
    date: values.raceDay,
    timeZone: race.timeZone,
  };
}

export function checkGoal(values) {
  const goal = goalFromForm(values),
    checked = validateGoal(goal);
  if (!goal.missingRace) return checked;
  return { ok: false, errors: { raceId: 'Choose a race.' } };
}

// "1.2 km" or "800 m".
const metres = (value) => (value >= 1000 ? `${+(value / 1000).toFixed(2)} km` : `${value} m`);

// Short text for what an entry measured: "1 km · 4:30" style parts, joined by commas.
export function entryDetails(entry) {
  return [
    entry.distance !== undefined && metres(entry.distance),
    entry.reps !== undefined && `${entry.reps} ${tr('reps')}`,
    entry.weight !== undefined && `${entry.weight} kg`,
    entry.time !== undefined && formatDuration(entry.time),
    entry.rpe !== undefined && `RPE ${entry.rpe}`,
  ]
    .filter(Boolean)
    .join(', ');
}

export function renderTraining(root, { store, now = () => new Date(), onEvent = () => {} }) {
  const $ = (id) => root.querySelector(`#${id}`),
    goalForm = $('goalForm'),
    entryForm = $('entryForm'),
    status = $('trainingStatus');
  let statusTimer = 0;

  // The status line stays in the page (empty when quiet) so screen readers hear each update.
  function say(message, tone = 'ok') {
    clearTimeout(statusTimer);
    status.textContent = tr(message);
    status.dataset.tone = tone;
    if (tone === 'ok') statusTimer = setTimeout(() => (status.textContent = ''), 4000);
  }

  function report(result, done) {
    if (result.ok) say(done);
    else say(SAVE_ERRORS[result.error] ?? SAVE_ERRORS.unavailable, 'error');
    // A full or blocked storage still keeps the change in memory for this visit.
    return result.ok || result.error === 'quota' || result.error === 'unavailable';
  }

  function fill(select, items) {
    const value = select.value;
    select.replaceChildren(...items.map(([id, label]) => el('option', { value: id }, tr(label))));
    if (value) select.value = value;
  }

  function fillSelects() {
    const zone = goalForm.timeZone.value;
    goalForm.timeZone.replaceChildren(
      ...timeZones().map((zone) => el('option', { value: zone }, zone)),
    );
    if (zone) goalForm.timeZone.value = zone;
    fillCountries();
    fillRaces();
    fill(
      goalForm.division,
      divisions.map((d) => [d.id, d.label]),
    );
    fill(
      entryForm.exercise,
      EXERCISES.map((e) => [e.id, e.label]),
    );
    fill(
      entryForm.sessionType,
      SESSION_TYPES.map((t) => [t.id, t.label]),
    );
  }

  // Official races still to come: Korea on top, other countries in a fold, then a way out
  // for a race that is not on the list.
  // The country step: every country on the race list plus "somewhere else". The device time
  // zone picks the first answer, so most people only press Next.
  function fillCountries() {
    const select = goalForm.country,
      value = select.value || countryForZone(deviceTimeZone()) || OTHER_COUNTRY;
    select.replaceChildren(
      ...raceCountries().map((code) => el('option', { value: code }, countryName(code))),
      el('option', { value: OTHER_COUNTRY }, tr('Somewhere else')),
    );
    select.value = value;
  }

  // Races still to come for the chosen country first, then the next few races elsewhere,
  // then the rest in a fold, then a way out for a race that is not on the list.
  function fillRaces() {
    const select = goalForm.raceId,
      value = select.value,
      country = goalForm.country.value,
      picks = racePicks(country, now()),
      listed = [...picks.home, ...picks.nearest, ...picks.rest];
    const option = (race, group, more) => {
      const node = el('option', { value: race.id }, race.name);
      node.dataset.detail = `${raceDates(race)}, ${race.city}, ${race.venue}`;
      if (group) node.dataset.group = group;
      if (more) node.dataset.more = '';
      return node;
    };
    const homeTitle = tr('Races in {country}').replace('{country}', countryName(country));
    const custom = el('option', { value: CUSTOM_RACE }, tr('My race is not on the list'));
    custom.dataset.detail = tr('Type the name and date');
    custom.dataset.group = tr('Not on the list?');
    select.replaceChildren(
      el('option', { value: '' }, ''),
      ...picks.home.map((race) => option(race, homeTitle)),
      ...picks.nearest.map((race) => option(race, tr('Coming up soon in other countries'))),
      custom,
      ...picks.rest.map((race) => option(race, null, true)),
    );
    $('raceNone').hidden = country === OTHER_COUNTRY || picks.home.length > 0;
    $('raceNone').textContent =
      `${countryName(country)}: ${tr('No official race on the list yet. Here are the nearest dates.')}`;
    // A race that has left the list (it is over) is kept so an edit does not lose it.
    const kept = raceById(value);
    if (kept && !listed.includes(kept)) select.add(option(kept, tr('Your race')), 1);
    select.value = value;
    const source = $('raceSource');
    source.replaceChildren(
      `${tr('From the official schedule on hyrox.com, checked')} ${VERIFIED_AT}. `,
      el(
        'a',
        { href: FIND_MY_RACE, target: '_blank', rel: 'noopener' },
        tr('See every race on hyrox.com'),
      ),
    );
    syncGoalFields();
  }

  // Shows the name and date fields only for a race typed in by hand, and the day chips for an
  // official race. Keeps the chosen day when it is still one of the race's days.
  function syncGoalFields() {
    const id = goalForm.raceId.value,
      race = raceById(id),
      custom = id === CUSTOM_RACE;
    $('goalCustomName').hidden = !custom;
    $('goalCustomDate').hidden = !custom;
    $('goalOfficialDay').hidden = !race;
    if (!race) return;
    const day = goalForm.raceDay.value,
      days = raceDays(race);
    goalForm.raceDay.replaceChildren(
      ...days.map((text) => el('option', { value: text }, dayLabel(text))),
    );
    goalForm.raceDay.value = days.includes(day) ? day : days[0];
  }

  function showErrors(form, errors = {}) {
    for (const node of form.querySelectorAll('.field-error')) node.remove();
    for (const input of form.elements) input.removeAttribute?.('aria-invalid');
    let first = null;
    for (const [name, message] of Object.entries(errors)) {
      const input = form.elements[name];
      if (!input) continue;
      input.setAttribute('aria-invalid', 'true');
      input.closest('label').append(el('small', { class: 'field-error' }, tr(message)));
      first ??= input;
    }
    revealField(first);
    focusField(first);
  }

  function today() {
    return dateIn(deviceTimeZone(), now());
  }

  function resetGoalForm() {
    goalForm.reset();
    delete goalForm.dataset.id;
    goalForm.timeZone.value = deviceTimeZone();
    goalForm.division.value = divisions[0].id;
    goalForm.raceId.value = '';
    goalForm.country.value = countryForZone(deviceTimeZone()) || OTHER_COUNTRY;
    fillRaces();
    showErrors(goalForm);
  }

  function resetEntryForm() {
    entryForm.reset();
    delete entryForm.dataset.id;
    entryForm.date.value = today();
    entryForm.sessionType.value = 'single';
    showErrors(entryForm);
    syncEntryFields();
  }

  // Shows only the measurements that make sense for the chosen exercise.
  function syncEntryFields() {
    const fields = EXERCISES.find((e) => e.id === entryForm.exercise.value)?.fields ?? [];
    for (const label of entryForm.querySelectorAll('[data-field]'))
      label.hidden = !fields.includes(label.dataset.field);
  }

  function formValues(form) {
    const values = {};
    for (const input of form.elements) {
      if (!input.name || input.closest('[hidden]')) continue;
      // A number field with text the browser cannot read reports '' as its value; pass
      // something that fails the check so the person sees an error instead of a silent blank.
      values[input.name] =
        input.type === 'checkbox' ? input.checked : input.validity?.badInput ? 'x' : input.value;
    }
    return values;
  }

  // Sets a button's text and keeps its data-i18n span, so a language change still finds it.
  function setLabel(button, key) {
    const span = button.querySelector('[data-i18n]');
    if (span) ((span.dataset.i18n = key), (span.textContent = tr(key)));
    else button.textContent = tr(key);
  }

  // A delete button that asks for a second tap instead of a browser dialog.
  function deleteButton(itemName, onConfirm) {
    const button = el(
      'button',
      {
        type: 'button',
        class: 'training-link training-danger',
        'aria-label': `${tr('Delete')}: ${itemName}`,
      },
      tr('Delete'),
    );
    button.onclick = () => {
      if (button.dataset.confirm) return onConfirm();
      button.dataset.confirm = '1';
      button.textContent = tr('Tap again to delete');
      setTimeout(() => {
        delete button.dataset.confirm;
        button.textContent = tr('Delete');
      }, 4000);
    };
    return button;
  }

  function linkButton(label, itemName, onClick) {
    const button = el(
      'button',
      { type: 'button', class: 'training-link', 'aria-label': `${tr(label)}: ${itemName}` },
      tr(label),
    );
    button.onclick = onClick;
    return button;
  }

  // Shares a card image (Instagram on a phone, a saved file elsewhere).
  async function shareImage(card, name, contentType) {
    try {
      const method = await shareCard(card, name);
      if (method) onEvent('share', { method, content_type: contentType });
      if (method === 'download') say('Image saved.');
    } catch {
      say('Could not share. Try again later.', 'error');
    }
  }

  function entryCard(entry) {
    return {
      label: tr('TRAINING LOG'),
      value: entry.time !== undefined ? formatDuration(entry.time) : entryDetails(entry),
      title: tr(exerciseLabel(entry.exercise)),
      lines: [entryDetails(entry), entry.date],
      note: tr(sessionLabel(entry.sessionType)),
    };
  }

  function goalCard(goal) {
    const race = raceById(goal.raceId);
    return {
      label: tr('MY RACE'),
      value: dDayLabel(countdown(goal, now())),
      title: goal.name,
      lines: [
        [goal.date, tr(divisionLabel(goal.division))].join(', '),
        race?.venue,
        goal.goalTime && `${tr('Goal')} ${formatDuration(goal.goalTime)}`,
      ].filter(Boolean),
    };
  }

  function renderCountdown(goal) {
    const box = $('goalCountdown');
    box.hidden = !goal;
    if (!goal) return box.replaceChildren();
    const count = countdown(goal, now()),
      race = raceById(goal.raceId);
    const parts = [
      el('strong', { class: 'countdown-days' }, dDayLabel(count)),
      el('span', { class: 'countdown-name' }, goal.name),
      el(
        'span',
        { class: 'countdown-meta' },
        [
          goal.date,
          tr(divisionLabel(goal.division)),
          goal.goalTime && `${tr('Goal')} ${formatDuration(goal.goalTime)}`,
        ]
          .filter(Boolean)
          .join(', '),
      ),
      race &&
        el(
          'span',
          { class: 'countdown-meta' },
          `${race.venue}, `,
          el('a', { href: race.url, target: '_blank', rel: 'noopener' }, tr('Official race page')),
        ),
      race &&
        el(
          'span',
          { class: 'countdown-meta countdown-source' },
          `${tr('Official schedule on hyrox.com, checked')} ${VERIFIED_AT}`,
        ),
      count.status === 'past' &&
        el('span', { class: 'countdown-meta' }, tr('This race is over. Add your next one.')),
      linkButton(SHARE_LABEL(), goal.name, () =>
        shareImage(goalCard(goal), 'first-lap-dday', 'dday'),
      ),
    ];
    box.replaceChildren(...parts.filter(Boolean));
  }

  function renderGoals(goals) {
    const current = activeGoal(goals, now());
    renderCountdown(current);
    $('goalEmpty').hidden = goals.length > 0;
    const sorted = [...goals].sort((a, b) => a.date.localeCompare(b.date));
    $('goalList').replaceChildren(
      ...sorted.map((goal) =>
        el(
          'li',
          { class: goal.id === current?.id ? 'is-active' : '' },
          el(
            'div',
            { class: 'training-item' },
            el('strong', {}, goal.name),
            el('span', {}, `${goal.date} (${goal.timeZone}), ${tr(divisionLabel(goal.division))}`),
          ),
          el(
            'div',
            { class: 'training-item-actions' },
            goal.id !== current?.id &&
              linkButton('Follow', goal.name, () =>
                saveGoals((list) => setActive(list, goal.id), 'Saved.'),
              ),
            linkButton('Edit', goal.name, () => editGoal(goal)),
            deleteButton(goal.name, () =>
              saveGoals((list) => list.filter((g) => g.id !== goal.id), 'Deleted.', 'goalTitle'),
            ),
          ),
        ),
      ),
    );
  }

  function renderWeek(entries) {
    const { thisWeek, lastWeek } = weeklySummary(entries, today());
    const row = (label, now, before, format = String) =>
      el(
        'div',
        {},
        el('dt', {}, tr(label)),
        el('dd', {}, format(now)),
        el('dd', { class: 'week-before' }, `${tr('Last week')} ${format(before)}`),
      );
    $('weekSummary').replaceChildren(
      row('Sessions', thisWeek.entries, lastWeek.entries),
      row('Training days', thisWeek.days, lastWeek.days),
      row('Run distance', thisWeek.runMetres, lastWeek.runMetres, metres),
      row('Timed work', thisWeek.seconds, lastWeek.seconds, formatDuration),
    );
  }

  function entryItem(entry, actions) {
    return el(
      'li',
      {},
      el(
        'div',
        { class: 'training-item' },
        el('strong', {}, `${tr(exerciseLabel(entry.exercise))}`),
        el('span', {}, `${entry.date}, ${tr(sessionLabel(entry.sessionType))}`),
        el('span', { class: 'training-numbers' }, entryDetails(entry)),
        entry.note && el('span', { class: 'training-note' }, entry.note),
      ),
      actions && el('div', { class: 'training-item-actions' }, ...actions),
    );
  }

  function renderEntries(entries) {
    const recent = recentEntries(entries, 30);
    $('entryEmpty').hidden = entries.length > 0;
    $('entryList').replaceChildren(
      ...recent.map((entry) => {
        const name = `${tr(exerciseLabel(entry.exercise))} ${entry.date}`;
        return entryItem(entry, [
          linkButton(SHARE_LABEL(), name, () =>
            shareImage(entryCard(entry), 'first-lap-session', 'training_entry'),
          ),
          linkButton('Edit', name, () => editEntry(entry)),
          deleteButton(name, () =>
            saveEntries((list) => list.filter((e) => e.id !== entry.id), 'Deleted.', 'entryTitle'),
          ),
        ]);
      }),
    );
    const bests = personalBests(entries);
    $('bestEmpty').hidden = bests.length > 0;
    $('bestList').replaceChildren(...bests.map((entry) => entryItem(entry)));
  }

  // Rows that fail the stored-row checks (a damaged or hand-edited file) are left out so one
  // bad row cannot break the page.
  function draw() {
    const data = store.load(),
      goals = data.raceGoals.filter(isStoredGoal),
      entries = data.trainingEntries.filter(isStoredEntry);
    try {
      renderGoals(goals);
      renderWeek(entries);
      renderEntries(entries);
    } catch (error) {
      console.error(error);
      say(SAVE_ERRORS.invalid, 'error');
    }
    $('exportData').disabled = store.isReadOnly();
  }

  // change gets the list as it is in storage right now (another tab may have changed it) and
  // returns the next list. focusId: where focus goes after the row it was on is gone.
  function save(listName, change, done, focusId) {
    const result = store.update((data) => ({ ...data, [listName]: change(data[listName]) }));
    const kept = report(result, done);
    draw();
    if (focusId) $(focusId)?.focus();
    return { kept, ok: result.ok };
  }
  const saveGoals = (change, done, focusId) => save('raceGoals', change, done, focusId);
  const saveEntries = (change, done, focusId) => save('trainingEntries', change, done, focusId);

  // Replaces the item with this id, or adds it when it is new (or was deleted in another tab).
  function upsert(list, id, value) {
    if (!list.some((item) => item.id === id)) return [...list, store.stamp(value)];
    return list.map((item) =>
      item.id === id
        ? { id, createdAt: item.createdAt, ...value, updatedAt: now().toISOString() }
        : item,
    );
  }

  function editGoal(goal) {
    resetGoalForm();
    goalForm.dataset.id = goal.id;
    // A goal from the official list opens on that race (fillRaces keeps it even when it is
    // over); anything else opens as a race typed in by hand.
    const official = raceById(goal.raceId);
    if (official) goalForm.country.value = official.country;
    fillRaces();
    goalForm.raceId.value = official ? official.id : CUSTOM_RACE;
    if (official && goalForm.raceId.value !== official.id) {
      goalForm.raceId.add(el('option', { value: official.id }, official.name));
      goalForm.raceId.value = official.id;
    }
    syncGoalFields();
    if (official) goalForm.raceDay.value = goal.date;
    for (const name of ['name', 'date', 'timeZone', 'division']) goalForm[name].value = goal[name];
    goalForm.goalTime.value = goal.goalTime ? formatDuration(goal.goalTime) : '';
    goalForm.active.checked = Boolean(goal.active);
    openForm('goal', true);
  }

  function editEntry(entry) {
    resetEntryForm();
    entryForm.dataset.id = entry.id;
    for (const name of [
      'date',
      'exercise',
      'sessionType',
      'distance',
      'reps',
      'weight',
      'rpe',
      'note',
    ])
      entryForm[name].value = entry[name] ?? '';
    entryForm.time.value = entry.time ? formatDuration(entry.time) : '';
    syncEntryFields();
    openForm('entry', true);
  }

  // The forms open as funnels from their add buttons. Editing opens on the summary screen,
  // where every answer has its own Edit button.
  const forms = {
    goal: { form: goalForm, box: $('goalFormBox'), add: $('goalAdd'), title: 'goalTitle' },
    entry: { form: entryForm, box: $('entryFormBox'), add: $('entryAdd'), title: 'entryTitle' },
  };
  function openForm(kind, edit = false) {
    const { box, add } = forms[kind],
      funnel = funnels[kind];
    box.hidden = false;
    add.hidden = true;
    funnel.start(edit ? funnel.length - 1 : 0, { focus: true });
  }
  function closeForm(kind, focus = true) {
    const { box, add, title } = forms[kind];
    box.hidden = true;
    add.hidden = false;
    if (focus) $(title)?.focus();
  }

  goalForm.onsubmit = (event) => {
    event.preventDefault();
    const checked = checkGoal(formValues(goalForm));
    showErrors(goalForm, checked.errors);
    if (!checked.ok) return;
    const id = goalForm.dataset.id;
    let action = 'create';
    const saved = saveGoals((goals) => {
      if (goals.some((goal) => goal.id === id)) action = 'update';
      let next = upsert(goals, id, checked.value);
      if (checked.value.active) next = setActive(next, action === 'update' ? id : next.at(-1).id);
      return next;
    }, 'Race saved.');
    if (saved.ok) onEvent('race_goal_saved', { action });
    if (saved.kept) {
      resetGoalForm();
      closeForm('goal');
    }
  };

  entryForm.onsubmit = (event) => {
    event.preventDefault();
    const checked = validateEntry(formValues(entryForm));
    showErrors(entryForm, checked.errors);
    if (!checked.ok) return;
    const id = entryForm.dataset.id;
    let action = 'create';
    const saved = saveEntries((entries) => {
      if (entries.some((entry) => entry.id === id)) action = 'update';
      return upsert(entries, id, checked.value);
    }, 'Session saved.');
    if (saved.ok) onEvent('training_entry_saved', { action });
    if (saved.kept) {
      resetEntryForm();
      closeForm('entry');
    }
  };

  entryForm.exercise.onchange = syncEntryFields;
  goalForm.raceId.addEventListener('change', syncGoalFields);
  goalForm.country.addEventListener('change', fillRaces);
  for (const form of [goalForm, entryForm])
    form.querySelector('[data-cancel]').onclick = () => {
      if (form === goalForm) resetGoalForm();
      else resetEntryForm();
      closeForm(form === goalForm ? 'goal' : 'entry');
    };
  $('goalAdd').onclick = () => {
    resetGoalForm();
    openForm('goal');
  };
  $('entryAdd').onclick = () => {
    resetEntryForm();
    openForm('entry');
  };

  $('exportData').onclick = () => {
    const blob = new Blob([store.exportJson()], { type: 'application/json' }),
      url = URL.createObjectURL(blob),
      link = el('a', { href: url, download: `first-lap-data-${today()}.json` });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Importing replaces everything, so the file is checked first and the person confirms
  // after seeing what it holds.
  const confirmBox = $('importConfirm');
  let pending = null;
  function closeImport() {
    pending = null;
    confirmBox.hidden = true;
  }
  $('importData').onchange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    closeImport();
    if (!file) return;
    let text = '';
    try {
      text = await file.text();
    } catch {}
    const data = store.parseImport(text, isUsableData);
    if (!data) return say(SAVE_ERRORS.invalid, 'error');
    pending = text;
    $('importSummary').textContent =
      `${tr('Races')} ${data.raceGoals.length}, ` +
      `${tr('Sessions')} ${data.trainingEntries.length}. ${tr('Importing replaces everything saved here.')}`;
    confirmBox.hidden = false;
    $('importApply').focus();
  };
  $('importApply').onclick = () => {
    if (pending === null) return;
    const result = store.importJson(pending, isUsableData);
    closeImport();
    report(result, 'Imported.');
    draw();
    $('dataTitle')?.focus();
  };
  $('importCancel').onclick = () => {
    closeImport();
    $('dataTitle')?.focus();
  };

  const clear = $('clearData');
  clear.onclick = () => {
    if (!clear.dataset.confirm) {
      clear.dataset.confirm = '1';
      setLabel(clear, 'Tap again to delete everything');
      setTimeout(() => {
        delete clear.dataset.confirm;
        setLabel(clear, 'Delete all');
      }, 4000);
      return;
    }
    delete clear.dataset.confirm;
    setLabel(clear, 'Delete all');
    report(store.clear(), 'Deleted.');
    draw();
  };

  fillSelects();
  const funnels = {
    goal: createFunnel(goalForm, { check: () => checkGoal(formValues(goalForm)).errors ?? {} }),
    entry: createFunnel(entryForm, { check: () => validateEntry(formValues(entryForm)).errors }),
  };
  resetGoalForm();
  resetEntryForm();
  if (store.isReadOnly()) say(SAVE_ERRORS.readonly, 'error');
  draw();

  // Language change: redraw everything that was built in code.
  return () => {
    fillSelects();
    syncEntryFields();
    funnels.goal.refresh();
    funnels.entry.refresh();
    draw();
  };
}
