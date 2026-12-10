// Turns a long form into a funnel: one question per screen with progress, Back and Next, and
// a last screen that sums up the answers before the form's own submit button. The form keeps
// its fields, names, validation and submit handler; this only decides what is on screen.
//
// Markup: each `.funnel-step` child of the form is one screen, titled by its data-title (an
// i18n key). data-optional adds a Skip button (data-optional="clear" also empties the step's
// text fields). The step with data-review is the last screen and holds the submit button.
// A <select data-chips> becomes a row of large buttons; the select stays in the form.
import { tr } from '../i18n/index.js';
import { el } from './ui.js';

const funnels = new WeakMap();
let uid = 0;

// Shows the screen that holds this field, so a page can focus a field with an error.
export function revealField(input) {
  const form = input?.form ?? input?.closest?.('form');
  if (form) funnels.get(form)?.reveal(input);
}

// Focuses a field, or the chosen button of a select shown as chips.
export function focusField(input) {
  if (input?.classList?.contains('funnel-native'))
    input.nextElementSibling?.querySelector('[tabindex="0"]')?.focus();
  else input?.focus();
}

const isText = (input) =>
  (input.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit'].includes(input.type)) ||
  input.tagName === 'TEXTAREA';

// Text of the label a field belongs to, without the error text added below it.
function labelOf(input) {
  const named = input.getAttribute('aria-label');
  if (named) return named;
  return input.closest('label')?.querySelector(':scope > span')?.textContent?.trim() ?? '';
}

function valueOf(input) {
  if (input.type === 'checkbox') return input.checked ? tr('Yes') : tr('No');
  if (input.tagName === 'SELECT') return input.selectedOptions[0]?.textContent ?? '';
  return input.value.trim();
}

// The answers on one screen as short text for the summary.
export function stepSummary(step) {
  const parts = [];
  for (const input of step.querySelectorAll('input, select, textarea')) {
    if (!input.name || input.closest('[hidden]') || input.dataset.funnelSkip !== undefined)
      continue;
    const value = valueOf(input);
    if (!value) continue;
    const label = labelOf(input);
    parts.push(label ? `${label}: ${value}` : value);
  }
  if (parts.length > 5) return `${parts.slice(0, 5).join(', ')} +${parts.length - 5}`;
  return parts.join(', ');
}

// Turns a short <select> into a row of large buttons that act as one radio group: Tab reaches
// the chosen button, arrow keys move and choose. The select stays in the form (hidden from view
// and from assistive tech) so form values, change events and validation keep working.
// An option with an empty value is a placeholder and gets no button. data-detail adds a second
// line to a button; options marked data-more sit in a fold labelled by the select's
// data-more-label (an i18n key), which opens when one of them is chosen. data-group puts a
// small heading above a run of options.
// Returns a function that redraws the buttons (after a language change or new options).
export function chipSelect(select, prefix = `chips${++uid}`) {
  const caption = select.closest('label')?.querySelector(':scope > span');
  if (caption && !caption.id) caption.id = `${prefix}-${select.name}`;
  const group = el('div', {
    class: 'funnel-chips',
    role: 'radiogroup',
    ...(caption ? { 'aria-labelledby': caption.id } : {}),
  });
  select.classList.add('funnel-native');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');
  select.after(group);
  const choices = () => [...select.options].filter((option) => option.value !== '');
  const choose = (value) => {
    if (select.value !== value) {
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      select.dispatchEvent(new Event('input', { bubbles: true }));
    }
    group.querySelector(`[data-value="${CSS.escape(value)}"]`)?.focus();
  };
  group.addEventListener('keydown', (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step || event.target.getAttribute('role') !== 'radio') return;
    event.preventDefault();
    const options = choices(),
      at = options.findIndex((option) => option.value === select.value);
    choose(options[(at + step + options.length) % options.length].value);
  });
  let folded = false;
  const draw = () => {
    const options = choices(),
      selected = options.some((option) => option.value === select.value);
    const chip = (option, index) => {
      const checked = option.value === select.value,
        detail = option.dataset.detail,
        button = el(
          'button',
          {
            type: 'button',
            class: detail ? 'funnel-chip has-detail' : 'funnel-chip',
            role: 'radio',
            'aria-checked': String(checked),
            tabindex: checked || (!selected && index === 0) ? '0' : '-1',
          },
          el('span', { class: 'funnel-chip-label' }, option.textContent),
          detail ? el('span', { class: 'funnel-chip-detail' }, detail) : null,
        );
      button.dataset.value = option.value;
      button.onclick = () => choose(option.value);
      return button;
    };
    const main = [],
      more = [];
    let lastHeading = null;
    options.forEach((option, index) => {
      if (option.dataset.more !== undefined) return more.push(chip(option, index));
      // data-group: a small heading before the first button of each group.
      const heading = option.dataset.group ?? null;
      if (heading && heading !== lastHeading)
        main.push(el('p', { class: 'funnel-chip-group', 'aria-hidden': 'true' }, heading));
      lastHeading = heading;
      main.push(chip(option, index));
    });
    if (!more.length) return group.replaceChildren(...main);
    const fold = el(
      'details',
      { class: 'funnel-more' },
      el('summary', {}, tr(select.dataset.moreLabel ?? 'More')),
      el('div', { class: 'funnel-more-list' }, ...more),
    );
    fold.open = folded || more.some((button) => button.getAttribute('aria-checked') === 'true');
    fold.ontoggle = () => (folded = fold.open);
    group.replaceChildren(...main, fold);
  };
  select.addEventListener('change', draw);
  draw();
  return draw;
}

// form: the <form>. check(): errors for the whole form ({ name: message key }), from the
// page's own validation; only the errors on the current screen stop Next.
export function createFunnel(form, { check = () => ({}), onStep = () => {} } = {}) {
  const steps = [...form.querySelectorAll(':scope > .funnel-step')],
    last = steps.length - 1,
    id = `funnel${++uid}`;
  let index = 0;

  // returnTo: the review screen, while a step opened from its Edit button is being changed.
  // shown: the errors on screen, kept so a language change can redraw them.
  let returnTo = null,
    shown = null;

  const progressText = el('span', {
      class: 'funnel-count',
      id: `${id}-count`,
      'aria-live': 'polite',
    }),
    bar = el('span', { class: 'funnel-bar' }),
    title = el('h3', {
      class: 'funnel-title',
      tabindex: '-1',
      'aria-describedby': `${id}-count`,
    }),
    head = el(
      'div',
      { class: 'funnel-head' },
      el(
        'div',
        { class: 'funnel-progress' },
        progressText,
        el('span', { class: 'funnel-track' }, bar),
      ),
      title,
    ),
    back = el('button', { type: 'button', class: 'funnel-back' }),
    skip = el('button', { type: 'button', class: 'funnel-skip' }),
    next = el('button', { type: 'button', class: 'funnel-next training-primary' }),
    nav = el('div', { class: 'funnel-nav' }, back, skip, next);
  form.classList.add('funnel');
  form.prepend(head);
  form.append(nav);

  // Large buttons in place of a short select. The select stays for the form values.
  const chips = [...form.querySelectorAll('select[data-chips]')].map((select) =>
    chipSelect(select, id),
  );

  function clearErrors(step) {
    if (shown?.step === step) shown = null;
    for (const node of step.querySelectorAll('.field-error')) node.remove();
    for (const input of step.querySelectorAll('[aria-invalid]')) {
      input.removeAttribute('aria-invalid');
      if (input.getAttribute('aria-describedby')?.startsWith(`${id}-error`))
        input.removeAttribute('aria-describedby');
    }
  }

  // Errors for the fields on this screen, shown under each field. Returns the first bad field.
  function showStepErrors(step, errors) {
    clearErrors(step);
    let first = null;
    shown = { step, errors };
    for (const [name, message] of Object.entries(errors ?? {})) {
      const input = form.elements[name];
      if (!input?.closest || !step.contains(input) || input.closest('[hidden]')) continue;
      const error = `${id}-error-${name}`;
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', error);
      // A closed <details> would hide the field and its message: open it.
      const details = input.closest('details');
      if (details && !details.open) details.open = true;
      const box = input.closest('fieldset.predict-row') ?? input.closest('label');
      box?.append(el('small', { class: 'field-error', id: error }, tr(message)));
      first ??= input;
    }
    return first;
  }

  function summary() {
    const list = el('dl', { class: 'funnel-summary' });
    steps.slice(0, last).forEach((step, i) => {
      const edit = el(
        'button',
        {
          type: 'button',
          class: 'funnel-edit',
          'aria-label': `${tr('Edit')}: ${tr(step.dataset.title)}`,
        },
        tr('Edit'),
      );
      edit.onclick = () => {
        go(i);
        returnTo = last;
        draw();
      };
      list.append(
        el(
          'div',
          { class: 'funnel-summary-row' },
          el('dt', {}, tr(step.dataset.title)),
          el('dd', {}, stepSummary(step) || tr('Not entered')),
          edit,
        ),
      );
    });
    return list;
  }

  function draw() {
    const step = steps[index],
      optional = step.dataset.optional !== undefined;
    steps.forEach((s, i) => s.toggleAttribute('data-current', i === index));
    progressText.textContent = tr('Step {n} of {m}')
      .replace('{n}', String(index + 1))
      .replace('{m}', String(steps.length));
    bar.style.width = `${((index + 1) / steps.length) * 100}%`;
    title.textContent = tr(step.dataset.title);
    back.textContent = tr('Back');
    skip.textContent = tr('Skip');
    next.textContent = tr(returnTo === null ? 'Next' : 'Back to review');
    back.hidden = index === 0;
    skip.hidden = !optional || index === last || returnTo !== null;
    next.hidden = index === last;
    nav.classList.toggle('is-last', index === last);
    for (const redraw of chips) redraw();
    // On the review screen Back sits beside the submit button; elsewhere it leads the nav.
    const actions = index === last ? step.querySelector('.training-actions') : null;
    if (actions) actions.prepend(back);
    else nav.prepend(back);
    if (index === last) {
      step.querySelector(':scope > .funnel-summary')?.remove();
      step.prepend(summary());
    }
    if (shown?.step === step) showStepErrors(step, shown.errors);
  }

  function go(to, { focus = true } = {}) {
    returnTo = null;
    index = Math.max(0, Math.min(last, to));
    draw();
    onStep(index, steps[index]);
    if (focus) title.focus();
  }

  function advance() {
    const step = steps[index],
      bad = showStepErrors(step, check());
    if (bad) {
      focusField(bad);
      return;
    }
    go(returnTo ?? index + 1);
  }

  back.onclick = () => go(index - 1);
  next.onclick = advance;
  // Skip empties the step's text fields when it says so, and always empties a field whose value
  // would fail, so nothing invalid is left behind on a screen the person chose to pass.
  skip.onclick = () => {
    const step = steps[index],
      errors = check(),
      clear = (input) => {
        if (!isText(input) || !input.value) return;
        input.value = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      };
    for (const input of step.querySelectorAll('input, textarea'))
      if (step.dataset.optional === 'clear' || errors[input.name]) clear(input);
    clearErrors(step);
    go(index + 1);
  };
  // Enter moves on instead of sending the form early; on the last screen it submits.
  form.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing || index === last) return;
    const target = event.target;
    if (target.tagName === 'TEXTAREA' || target.tagName === 'BUTTON') return;
    if (target.tagName === 'INPUT' || target.tagName === 'SELECT') {
      event.preventDefault();
      advance();
    }
  });

  const api = {
    get index() {
      return index;
    },
    get length() {
      return steps.length;
    },
    // Opens on a screen without moving focus (first screen by default).
    start(to = 0, options = { focus: false }) {
      go(to, options);
    },
    go,
    review: () => go(last),
    reveal(input) {
      const at = steps.findIndex((step) => step.contains(input));
      if (at >= 0 && at !== index) go(at, { focus: false });
    },
    // Language change or rebuilt options: redraw the text made here.
    refresh: () => draw(),
  };
  funnels.set(form, api);
  draw();
  return api;
}
