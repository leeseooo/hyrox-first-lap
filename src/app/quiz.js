// HYROX rules quiz page: pick filters, answer one question per screen, see the reason and the
// rulebook page after each answer, then a score with the missed questions and a retry. Only
// per-question counts are saved (quizProgress); the share text holds the score, never answers.
import { getLanguage, tr } from '../i18n/index.js';
import {
  CATEGORIES,
  DEFAULT_FILTERS,
  DIVISIONS,
  ROUND_SIZES,
  SEASONS,
  answerCurrent,
  applyRound,
  buildRound,
  isOver,
  isRight,
  isStoredQuizProgress,
  matching,
  nextQuestion,
  progressSummary,
  questionById,
  retryRound,
  score,
  sourceOf,
  wrongIds,
} from '../quiz/model.js';
import { el } from './ui.js';

const SAVE_ERRORS = {
  quota: 'Storage is full. Your score shows now but was not saved.',
  unavailable: 'This browser is not saving data. Your score shows until you close the page.',
  readonly: 'This data was saved by a newer FIRST LAP. Your score was not saved.',
  invalid: 'Your score shows now but was not saved.',
};

// Text from the question bank, which carries both languages.
const local = (text) => text?.[getLanguage()] ?? text?.en ?? '';

export function renderQuiz(root, { store, onEvent = () => {}, now = () => new Date() }) {
  const $ = (id) => root.querySelector(`#${id}`),
    title = $('quizTitle'),
    body = $('quizBody'),
    status = $('quizStatus');
  // round: the round in play (null on the start screen). done: a finished round, shown until
  // a new one starts. retry: whether the round only holds questions missed before.
  let filters = { ...DEFAULT_FILTERS },
    round = null,
    done = null,
    retry = false;

  function say(message, tone = 'info') {
    status.dataset.tone = tone;
    status.textContent = message ? tr(message) : '';
  }

  const button = (text, onclick, className = '') =>
    el('button', { type: 'button', class: className, onclick }, tr(text));

  function savedProgress() {
    const progress = store.load().quizProgress ?? null;
    return isStoredQuizProgress(progress, now()) ? progress : null;
  }

  function select(name, label, options, value) {
    return el(
      'label',
      {},
      el('span', {}, tr(label)),
      el(
        'select',
        { name },
        ...options.map((option) =>
          el(
            'option',
            { value: String(option.id), selected: String(option.id) === String(value) },
            option.text ?? tr(option.label),
          ),
        ),
      ),
    );
  }

  function readFilters(form) {
    const data = new FormData(form);
    return {
      category: data.get('category'),
      division: data.get('division'),
      season: data.get('season'),
      size: Number(data.get('size')),
    };
  }

  function drawIntro() {
    title.textContent = tr('RULES QUIZ');
    const summary = progressSummary(savedProgress(), filters.season),
      form = el(
        'form',
        { class: 'training-form quiz-filters', novalidate: true },
        select('category', 'Topic', CATEGORIES, filters.category),
        select('division', 'Division', DIVISIONS, filters.division),
        select(
          'season',
          'Season',
          SEASONS.map((id) => ({ id, text: `${id}` })),
          filters.season,
        ),
        select(
          'size',
          'Questions',
          ROUND_SIZES.map((id) => ({ id, text: String(id) })),
          filters.size,
        ),
        el('p', { class: 'training-hint quiz-count', 'aria-live': 'polite' }),
        el(
          'div',
          { class: 'training-actions' },
          el('button', { type: 'submit', class: 'training-primary' }, tr('Start the quiz')),
        ),
      );
    const count = form.querySelector('.quiz-count'),
      submit = form.querySelector('button[type="submit"]');
    const refresh = () => {
      filters = readFilters(form);
      const matches = matching(filters).length;
      count.textContent =
        matches === 0
          ? tr('No questions match. Try another topic or division.')
          : `${tr('Matching questions')}: ${matches}`;
      submit.disabled = matches === 0;
    };
    form.onchange = refresh;
    form.onsubmit = (event) => {
      event.preventDefault();
      refresh();
      if (!submit.disabled) start(buildRound(filters, { progress: savedProgress() }), false);
    };
    body.replaceChildren(
      el(
        'p',
        {},
        tr(
          'Answer, then see the reason and the rulebook page. Questions you missed come back first.',
        ),
      ),
      summary.tried > 0 &&
        el(
          'p',
          { class: 'training-hint' },
          `${tr('Tried')} ${summary.tried} / ${summary.total}, ${tr('right last time')} ${summary.right}`,
        ),
      form,
    );
    refresh();
  }

  function optionLabel(question, optionId) {
    return local(question.options.find((option) => option.id === optionId)?.text);
  }

  function sourceLine(question) {
    const source = sourceOf(question),
      page = getLanguage() === 'ko' ? `${source.page}쪽` : `p. ${source.page}`;
    return el(
      'p',
      { class: 'quiz-source' },
      `${tr('Source')}: `,
      el(
        'a',
        { href: source.url, target: '_blank', rel: 'noopener noreferrer' },
        `${tr(source.name)} ${source.season}`,
      ),
      `, ${source.section}, ${page}`,
    );
  }

  function feedback(question, picked) {
    const right = isRight(question, picked),
      answer = optionLabel(question, question.correctOptionIds[0]);
    return el(
      'div',
      { class: `quiz-feedback ${right ? 'is-right' : 'is-wrong'}`, tabindex: '-1' },
      el('p', { class: 'quiz-verdict' }, tr(right ? 'Correct' : 'Not quite')),
      !right && el('p', {}, `${tr('Answer')}: ${answer}`),
      el('p', {}, local(question.explanation)),
      sourceLine(question),
    );
  }

  function drawQuestion() {
    const id = round.ids[round.index],
      question = questionById(id),
      total = round.ids.length,
      picked = round.answers[id],
      answered = picked !== undefined,
      last = round.index === total - 1,
      // A pick not yet checked survives a redraw (language change, tab return).
      old = body.querySelector('form.quiz-question'),
      pending =
        old?.dataset.id === id
          ? old.querySelector('input[name="answer"]:checked')?.value
          : undefined;
    title.textContent = `${tr('QUESTION')} ${round.index + 1} / ${total}`;
    const form = el(
      'form',
      { class: 'type-test-question quiz-question', novalidate: true, data: { id } },
      el('progress', {
        class: 'type-test-progress',
        max: total,
        value: round.index + (answered ? 1 : 0),
        'aria-label': `${tr('Progress')} ${round.index + (answered ? 1 : 0)} / ${total}`,
      }),
      el(
        'fieldset',
        { class: 'type-test-options', tabindex: '-1', disabled: answered },
        el('legend', {}, local(question.question)),
        ...round.order[id].map((optionId) => {
          const mark = !answered
            ? ''
            : question.correctOptionIds.includes(optionId)
              ? 'is-answer'
              : optionId === picked
                ? 'is-missed'
                : '';
          return el(
            'label',
            { class: `type-test-option ${mark}`.trim() },
            el('input', {
              type: 'radio',
              name: 'answer',
              value: optionId,
              checked: optionId === (picked ?? pending),
            }),
            el('span', {}, optionLabel(question, optionId)),
          );
        }),
      ),
      answered && feedback(question, picked),
      el(
        'div',
        { class: 'training-actions' },
        answered
          ? el(
              'button',
              { type: 'submit', class: 'training-primary' },
              tr(last ? 'See my score' : 'Next question'),
            )
          : el('button', { type: 'submit', class: 'training-primary' }, tr('Check answer')),
      ),
      el('div', { class: 'type-test-restart' }, quitButton()),
    );
    form.onsubmit = (event) => {
      event.preventDefault();
      if (answered) return advance();
      const choice = form.querySelector('input[name="answer"]:checked');
      if (!choice) {
        say('Pick one answer.', 'error');
        form.querySelector('input[name="answer"]').focus();
        return;
      }
      check(choice.value);
    };
    body.replaceChildren(form);
  }

  // Leaving drops the round, so it asks for a second tap, like delete does.
  function quitButton() {
    const node = button('Quit this round', null, 'training-link');
    node.onclick = () => {
      if (node.dataset.confirm) return quit();
      node.dataset.confirm = '1';
      node.textContent = tr('Tap again to quit');
      setTimeout(() => {
        if (!node.isConnected) return;
        delete node.dataset.confirm;
        node.textContent = tr('Quit this round');
      }, 4000);
    };
    return node;
  }

  function drawScore() {
    const { correct, total } = score(done),
      missed = wrongIds(done),
      summary = progressSummary(savedProgress(), filters.season);
    title.textContent = tr('YOUR SCORE');
    body.replaceChildren(
      el(
        'div',
        { class: 'type-test-result quiz-score' },
        el('p', { class: 'type-test-name' }, `${correct} / ${total}`),
        el(
          'p',
          { class: 'type-test-description' },
          tr(
            correct === total
              ? 'Every answer right. You know your rules.'
              : 'Check the missed ones below, then try them again.',
          ),
        ),
        summary.tried > 0 &&
          el(
            'p',
            { class: 'training-hint' },
            `${tr('Tried')} ${summary.tried} / ${summary.total}, ${tr('right last time')} ${summary.right}`,
          ),
        missed.length > 0 && el('h3', { class: 'type-test-likes-title' }, tr('Missed questions')),
        missed.length > 0 &&
          el(
            'ol',
            { class: 'quiz-missed' },
            ...missed.map((id) => {
              const question = questionById(id);
              return el(
                'li',
                {},
                el('p', { class: 'quiz-missed-question' }, local(question.question)),
                el(
                  'p',
                  {},
                  `${tr('Answer')}: ${optionLabel(question, question.correctOptionIds[0])}`,
                ),
                el('p', { class: 'training-hint' }, local(question.explanation)),
                sourceLine(question),
              );
            }),
          ),
        el(
          'div',
          { class: 'training-actions' },
          missed.length > 0 &&
            button(
              'Retry the missed ones',
              () => start(retryRound(done), true),
              'training-primary',
            ),
          button('New round', newRound, missed.length ? '' : 'training-primary'),
          button('Share my score', () => share(correct, total)),
        ),
      ),
    );
  }

  function draw() {
    try {
      if (round) return drawQuestion();
      if (done) return drawScore();
      drawIntro();
    } catch {
      round = null;
      done = null;
      title.textContent = tr('RULES QUIZ');
      body.replaceChildren(el('p', {}, tr('Something went wrong. Reload the page.')));
    }
  }

  const focusTitle = () => title.focus();
  const focusQuestion = () => body.querySelector('.type-test-options')?.focus();

  function start(next, isRetry) {
    round = next;
    done = null;
    retry = isRetry;
    body.replaceChildren();
    say('');
    draw();
    focusQuestion();
  }

  function newRound() {
    done = null;
    round = null;
    say('');
    draw();
    focusTitle();
  }

  function quit() {
    round = null;
    say('Round stopped. Nothing was saved.');
    draw();
    focusTitle();
  }

  function check(optionId) {
    round = answerCurrent(round, optionId);
    say('');
    draw();
    body.querySelector('.quiz-feedback')?.focus();
  }

  function advance() {
    round = nextQuestion(round);
    if (!isOver(round)) {
      draw();
      return focusQuestion();
    }
    done = round;
    round = null;
    const { correct, total } = score(done);
    const saved = store.update((data) => ({
      ...data,
      quizProgress: applyRound(
        isStoredQuizProgress(data.quizProgress, now()) ? data.quizProgress : null,
        done,
        now(),
      ),
    }));
    say(saved.ok ? '' : (SAVE_ERRORS[saved.error] ?? SAVE_ERRORS.invalid), 'error');
    onEvent('quiz_complete', {
      category: filters.category,
      division: filters.division,
      season: filters.season,
      total,
      correct,
      retry,
    });
    draw();
    focusTitle();
  }

  async function share(correct, total) {
    const text = [
      `${tr('My FIRST LAP HYROX rules quiz score')}: ${correct} / ${total}.`,
      `${tr('Season')} ${filters.season}.`,
      `${location.origin}/quiz`,
    ].join(' ');
    try {
      if (navigator.share) {
        await navigator.share({ text });
        onEvent('share', { method: 'native', content_type: 'quiz' });
        return;
      }
      await navigator.clipboard.writeText(text);
      onEvent('share', { method: 'copy', content_type: 'quiz' });
      say('Copied. Paste it anywhere.');
    } catch (error) {
      if (error?.name !== 'AbortError') say('Could not share. Try again later.', 'error');
    }
  }

  draw();
  return draw;
}
