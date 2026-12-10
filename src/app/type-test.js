// HYROX type test page: one question per screen, then a result card. Just for fun: the page
// says so, and the result never reads as a fitness test or a training plan. Only the type and
// its scores are saved; the answers stay in memory and are never shared or sent.
import { cardButton } from './share-card.js';
import { tr } from '../i18n/index.js';
import { typeArt } from '../quiz/art.js';
import {
  KEEP_RESULTS,
  QUESTIONS,
  TYPES,
  answer,
  back,
  isFinished,
  latestResult,
  likedPages,
  localDate,
  resultFor,
  resultRow,
  startState,
} from '../type-test/model.js';
import { ROUTES } from './routes.js';
import { el } from './ui.js';

const SAVE_ERRORS = {
  quota: 'Storage is full. Your type shows now but was not saved.',
  unavailable: 'This browser is not saving data. Your type shows until you close the page.',
  readonly: 'This data was saved by a newer FIRST LAP. Your type was not saved.',
  invalid: 'Your type shows now but was not saved.',
};

const LINK_TEXT = {
  race: 'Try the race',
  training: 'Log your training',
  predict: 'Estimate your race time',
  doubles: 'Plan a doubles race',
  quiz: 'Take the rules quiz',
};

// flags: the build's feature flags, so links only point at pages that are on.
export function renderTypeTest(root, { store, onEvent = () => {}, flags = {} }) {
  const $ = (id) => root.querySelector(`#${id}`),
    title = $('typeTestTitle'),
    body = $('typeTestBody'),
    status = $('typeTestStatus');
  // test: the run in progress (null when none). finished: a result this visit made, shown even
  // when it could not be saved.
  let test = null,
    finished = null;

  const enabled = (id) => {
    const route = ROUTES.find((item) => item.id === id);
    return Boolean(route && (!route.flag || flags[route.flag]));
  };

  function say(message, tone = 'info') {
    status.dataset.tone = tone;
    status.textContent = message ? tr(message) : '';
  }

  const button = (text, onclick, className = '') =>
    el('button', { type: 'button', class: className, onclick }, tr(text));

  function setTitle(text) {
    title.textContent = text;
  }

  function drawIntro() {
    setTitle(tr('FIND YOUR HYROX TYPE'));
    body.replaceChildren(
      el('p', {}, tr('Ten quick questions about what you like. It takes about a minute.')),
      el('div', { class: 'training-actions' }, button('Start the test', start, 'training-primary')),
    );
  }

  // A tap on an answer moves straight on. The chosen button lights up for a moment first, so
  // the tap feels answered.
  function drawQuestion() {
    const question = QUESTIONS[test.index],
      total = QUESTIONS.length,
      old = body.querySelector('.type-test-question'),
      chosen = test.answers[test.index];
    setTitle(`${tr('QUESTION')} ${test.index + 1} / ${total}`);
    const options = question.options.map((option) => {
      const node = el(
        'button',
        {
          type: 'button',
          class: 'type-test-option',
          'aria-pressed': String(option.id === chosen),
        },
        el('span', {}, tr(option.text)),
      );
      node.onclick = () => pick(node, option.id);
      return node;
    });
    const pick = (node, id) => {
      if (form.dataset.picked) return;
      form.dataset.picked = '1';
      for (const other of options) other.setAttribute('aria-pressed', String(other === node));
      setTimeout(() => form.isConnected && next(id), 180);
    };
    const form = el(
      'div',
      { class: 'type-test-question', data: { index: String(test.index) } },
      el('progress', {
        class: 'type-test-progress',
        max: total,
        value: test.index,
        'aria-label': `${tr('Progress')} ${test.index} / ${total}`,
      }),
      el(
        'fieldset',
        // Focus lands here on a new question, so the question itself is read out.
        { class: 'type-test-options', tabindex: '-1' },
        el(
          'legend',
          {},
          el('span', { class: 'sr-only' }, `${tr('Question')} ${test.index + 1} / ${total}. `),
          tr(question.text),
        ),
        ...options,
      ),
      test.index > 0 && el('div', { class: 'training-actions' }, button('Back', goBack)),
      el('div', { class: 'type-test-restart' }, restartButton()),
    );
    const moved = old?.dataset.index !== String(test.index);
    body.replaceChildren(form);
    if (moved) {
      body.classList.remove('type-test-enter');
      void body.offsetWidth;
      body.classList.add('type-test-enter');
    }
  }

  // Starting over drops every answer, so it asks for a second tap, like delete does.
  function restartButton() {
    const node = button('Restart', null, 'training-link');
    node.onclick = () => {
      if (node.dataset.confirm) return restart();
      node.dataset.confirm = '1';
      node.textContent = tr('Tap again to start over');
      setTimeout(() => {
        if (!node.isConnected) return;
        delete node.dataset.confirm;
        node.textContent = tr('Restart');
      }, 4000);
    };
    return node;
  }

  function drawResult(row, saved) {
    const info = TYPES[row.type],
      pages = likedPages(row.type, enabled);
    setTitle(tr('YOUR HYROX TYPE'));
    body.replaceChildren(
      el(
        'div',
        { class: 'type-test-result' },
        el('img', {
          class: 'type-test-art',
          src: typeArt(row.type),
          alt: '',
          width: 96,
          height: 96,
        }),
        el('p', { class: 'type-test-name' }, tr(row.type)),
        el('p', { class: 'type-test-description' }, tr(info.description)),
        saved &&
          el('p', { class: 'training-hint' }, `${tr('Last result')}: ${localDate(row.createdAt)}`),
        el(
          'p',
          { class: 'training-hint' },
          tr('Just for fun. Not a fitness test and not a training plan.'),
        ),
        el('h3', { class: 'type-test-likes-title' }, tr('You might like')),
        el(
          'ul',
          { class: 'type-test-likes' },
          ...pages.map((id) =>
            el(
              'li',
              {},
              el('a', { href: ROUTES.find((route) => route.id === id).path }, tr(LINK_TEXT[id])),
            ),
          ),
        ),
        el(
          'div',
          { class: 'training-actions' },
          cardButton(
            () => ({
              label: tr('My HYROX type on FIRST LAP'),
              value: tr(row.type),
              lines: [tr(info.description)],
              note: tr('Just for fun.'),
              art: typeArt(row.type),
            }),
            {
              name: 'first-lap-type',
              className: 'training-primary',
              done: (method) => onEvent('share', { method, content_type: 'type_test' }),
              failed: () => say('Could not share. Try again later.', 'error'),
            },
          ),
          button('Copy link', () => copyLink(row)),
          button('Take the test again', start),
        ),
      ),
    );
  }

  function draw() {
    try {
      if (test) return drawQuestion();
      const saved = latestResult(store.load().typeTestResults ?? []);
      // The result this visit just made always shows, saved or not.
      const row = finished ?? saved;
      if (row) return drawResult(row, row !== finished);
      drawIntro();
    } catch {
      test = null;
      setTitle(tr('FIND YOUR HYROX TYPE'));
      body.replaceChildren(el('p', {}, tr('Something went wrong. Reload the page.')));
    }
  }

  const focusTitle = () => title.focus();
  const focusQuestion = () => body.querySelector('.type-test-options')?.focus();

  function start() {
    test = startState();
    body.replaceChildren();
    say('');
    draw();
    focusQuestion();
  }

  function restart() {
    start();
    say('Started again from the first question.');
  }

  function goBack() {
    test = back(test);
    say('');
    draw();
    focusQuestion();
  }

  function next(optionId) {
    test = answer(test, optionId);
    say('');
    if (!isFinished(test)) {
      draw();
      return focusQuestion();
    }
    const row = store.stamp(resultRow(resultFor(test.answers)));
    test = null;
    finished = row;
    const saved = store.update((data) => ({
      ...data,
      typeTestResults: [row, ...(data.typeTestResults ?? [])].slice(0, KEEP_RESULTS),
    }));
    if (!saved.ok) say(SAVE_ERRORS[saved.error] ?? SAVE_ERRORS.invalid, 'error');
    onEvent('type_test_complete', { type: row.type });
    draw();
    focusTitle();
  }

  async function copyLink(row) {
    const text = `${tr('My HYROX type on FIRST LAP')}: ${tr(row.type)}. ${tr('Just for fun.')}`;
    try {
      await navigator.clipboard.writeText(`${text} ${location.origin}/type-test`);
      onEvent('share', { method: 'copy', content_type: 'type_test' });
      say('Copied. Paste it anywhere.');
    } catch {
      say('Could not share. Try again later.', 'error');
    }
  }

  draw();
  return draw;
}
