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
  if (parts.length > 3) return `${parts.slice(0, 3).join(', ')} +${parts.length - 3}`;
  return parts.join(', ');
}

// Turns a short <select> into a row of large buttons. The select stays in the form (hidden from
// view and from assistive tech) so form values, change events and validation keep working.
// Returns a function that redraws the buttons (after a language change or new options).
export function chipSelect(select, prefix = `chips${++uid}`) {
  const caption = select.closest('label')?.querySelector(':scope > span');
  if (caption && !caption.id) caption.id = `${prefix}-${select.name}`;
  const group = el('div', {
    class: 'funnel-chips',
    role: 'group',
    ...(caption ? { 'aria-labelledby': caption.id } : {}),
  });
  select.classList.add('funnel-native');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');
  select.after(group);
  const draw = () =>
    group.replaceChildren(
      ...[...select.options].map((option) => {
        const chip = el(
          'button',
          {
            type: 'button',
            class: 'funnel-chip',
            'aria-pressed': String(option.value === select.value),
          },
          option.textContent,
        );
        chip.dataset.value = option.value;
        chip.onclick = () => {
          if (select.value === option.value) return;
          select.value = option.value;
          select.dispatchEvent(new Event('change', { bubbles: true }));
          select.dispatchEvent(new Event('input', { bubbles: true }));
          group.querySelector(`[data-value="${CSS.escape(option.value)}"]`)?.focus();
        };
        return chip;
      }),
    );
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

  const progressText = el('span', { class: 'funnel-count', id: `${id}-count` }),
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
    for (const [name, message] of Object.entries(errors ?? {})) {
      const input = form.elements[name];
      if (!input?.closest || !step.contains(input) || input.closest('[hidden]')) continue;
      const error = `${id}-error-${name}`;
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', error);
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
      edit.onclick = () => go(i);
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
    progressText.textContent = `${index + 1} / ${steps.length}`;
    bar.style.width = `${((index + 1) / steps.length) * 100}%`;
    title.textContent = tr(step.dataset.title);
    back.textContent = tr('Back');
    skip.textContent = tr('Skip');
    next.textContent = tr('Next');
    back.hidden = index === 0;
    skip.hidden = !optional || index === last;
    next.hidden = index === last;
    nav.classList.toggle('is-last', index === last);
    for (const redraw of chips) redraw();
    if (index === last) {
      step.querySelector(':scope > .funnel-summary')?.remove();
      step.prepend(summary());
    }
  }

  function go(to, { focus = true } = {}) {
    index = Math.max(0, Math.min(last, to));
    draw();
    onStep(index, steps[index]);
    if (focus) title.focus();
  }

  function advance() {
    const step = steps[index],
      bad = showStepErrors(step, check());
    if (bad) {
      bad.focus();
      return;
    }
    go(index + 1);
  }

  back.onclick = () => go(index - 1);
  next.onclick = advance;
  skip.onclick = () => {
    const step = steps[index];
    if (step.dataset.optional === 'clear')
      for (const input of step.querySelectorAll('input, textarea'))
        if (isText(input) && input.value) {
          input.value = '';
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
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
