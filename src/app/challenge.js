// Daily challenge page: today's slice of the race, the same for everyone on the same UTC day.
// Hold the button or Space to go 2x, like the race. Official tries (three a day) are saved on
// this device; practice runs never are. Only the day, template and result go to analytics or
// into the share text.
import { cardButton } from './share-card.js';
import { getLanguage, tr } from '../i18n/index.js';
import { challengeWindow, dailyChallenge, utcDay } from '../challenge/daily.js';
import { createRun, judge, overallProgress, stepRun } from '../challenge/engine.js';
import {
  CHALLENGE_VERSION,
  OFFICIAL_PER_DAY,
  RECORD_VERSION,
  daySummary,
  isStoredChallengeAttempt,
  streak,
  timeBucket,
  upsertAttempt,
} from '../challenge/records.js';
import { stations } from '../data/stations.js';
import { formatRaceTime } from '../race/record.js';
import { heartRate } from '../race/strain.js';
import { el, shareText } from './ui.js';

const SAVE_ERRORS = {
  quota: 'Storage is full. This try was not saved.',
  unavailable: 'This browser is not saving data. This try was not saved.',
  readonly: 'This data was saved by a newer FIRST LAP. This try was not saved.',
  invalid: 'This try was not saved.',
};

const BLOWN = 'Blown up. Ease off until your heart rate drops.';
const NOW_PRACTICE = 'Saving is not working, so this run is practice.';
// Heart rate share where the bar turns amber, below the red line.
const AMBER_BELOW_RED = 0.1;
const QUIT_CONFIRM = 'Tap again to stop. An official try that started still counts.';

// Fills {name} placeholders in already translated text.
export const fill = (text, values = {}) =>
  text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ''));

const heartRateLabel = (effort) => `${heartRate(effort)} bpm`;
const HEART_LEVELS = { ok: 'Easy', amber: 'Near the red', red: 'In the red', blown: 'Blown up' };
const stationName = (index) => tr(stations[index].name);

// The day's goal in the current language.
export function goalText(challenge) {
  const v = challenge.values;
  return fill(tr(challenge.goal), {
    runs: v.runs,
    par: v.par === undefined ? '' : formatRaceTime(v.par),
    station: v.station === undefined ? '' : stationName(v.station),
    stations: (v.stations ?? []).map(stationName).join(', '),
    effort: v.effort,
  });
}

// What a segment is, in the current language.
export function partLabel(segment) {
  if (segment.mode === 'run') return fill(tr('Run to {station}'), { station: tr(segment.name) });
  if (segment.mode === 'enter')
    return fill(tr('Roxzone in: {station}'), { station: tr(segment.name) });
  if (segment.mode === 'workout') return tr(segment.name);
  if (segment.mode === 'exit') return tr('Roxzone out');
  return tr('Finish line');
}

const isControl = (node) =>
  node instanceof Element && Boolean(node.closest('button, a, input, select, textarea, summary'));

export function renderChallenge(root, { store, onEvent = () => {}, now = () => new Date() }) {
  const $ = (id) => root.querySelector(`#${id}`),
    title = $('challengeTitle'),
    body = $('challengeBody'),
    status = $('challengeStatus');
  // phase: 'intro', 'play' or 'result'. challenge stays fixed from the start of a try, so a try
  // that crosses UTC midnight still counts for the day it started on.
  let phase = 'intro',
    challenge = dailyChallenge(utcDay(now())),
    mode = 'official',
    run = null,
    row = null,
    result = null,
    frame = 0,
    last = 0,
    pointerHeld = false,
    keyHeld = false,
    refs = null,
    // The status message is kept as its English key (and values) so a language change redraws it.
    notice = { message: '', tone: 'info', values: {} },
    // English keys of a save problem in this try. They stay after the status message so a new
    // part or a blowup does not hide them.
    saveErrors = [];

  function showNotice() {
    status.dataset.tone = saveErrors.length ? 'error' : notice.tone;
    const values = Object.fromEntries(
      Object.entries(notice.values).map(([key, value]) => [
        key,
        typeof value === 'function' ? value() : value,
      ]),
    );
    status.textContent = [notice.message && fill(tr(notice.message), values), ...saveErrors.map(tr)]
      .filter(Boolean)
      .join(' ');
  }

  function say(message, tone = 'info', values = {}) {
    notice = { message, tone, values };
    showNotice();
  }

  const button = (text, onclick, className = '') =>
    el('button', { type: 'button', class: className, onclick }, tr(text));

  function attempts() {
    const list = store.reload().challengeAttempts ?? [];
    return list.filter((item) => isStoredChallengeAttempt(item, now()));
  }

  function save(next) {
    const saved = store.update((data) => ({
      ...data,
      challengeAttempts: upsertAttempt(data.challengeAttempts ?? [], next),
    }));
    if (!saved.ok) {
      const message = SAVE_ERRORS[saved.error] ?? SAVE_ERRORS.invalid;
      if (!saveErrors.includes(message)) saveErrors = [...saveErrors, message];
      showNotice();
    }
    return saved.ok;
  }

  // ---- Intro ------------------------------------------------------------------------------

  function windowText(day) {
    const { start, end } = challengeWindow(day),
      format = new Intl.DateTimeFormat(getLanguage() === 'ko' ? 'ko-KR' : 'en', {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
    return `${format.format(start)} - ${format.format(end)}`;
  }

  function stat(label, value) {
    return el('div', {}, el('dt', {}, tr(label)), el('dd', {}, value));
  }

  function streakText(count) {
    if (!count) return tr('No streak yet');
    return count === 1 ? tr('1 day in a row') : fill(tr('{n} days in a row'), { n: count });
  }

  function summaryList(summary, days) {
    return el(
      'dl',
      { class: 'challenge-stats' },
      stat("Today's best", summary.best === null ? '-' : formatRaceTime(summary.best)),
      stat('Official tries left', `${summary.left} / ${OFFICIAL_PER_DAY}`),
      summary.unfinished > 0 && stat('Unfinished tries', String(summary.unfinished)),
      stat('Streak', streakText(days)),
      stat('Today', tr(summary.cleared ? 'Cleared' : 'Not cleared yet')),
    );
  }

  function drawIntro() {
    if (utcDay(now()) !== challenge.day) challenge = dailyChallenge(utcDay(now()));
    const list = attempts(),
      summary = daySummary(list, challenge.day, now()),
      days = streak(list, challenge.day, now());
    title.textContent = tr(challenge.title);
    const official = button(
      'Official try',
      () => start('official'),
      'training-primary challenge-official',
    );
    official.disabled = summary.left === 0;
    body.replaceChildren(
      el('p', { class: 'challenge-goal' }, goalText(challenge)),
      el(
        'p',
        { class: 'training-hint' },
        `${challenge.day} (UTC). ${tr('Open in your time')}: ${windowText(challenge.day)}`,
      ),
      el(
        'ol',
        { class: 'challenge-parts', 'aria-label': tr('Parts of the challenge') },
        ...challenge.segments.map((segment) => el('li', {}, partLabel(segment))),
      ),
      summaryList(summary, days),
      el(
        'div',
        { class: 'training-actions' },
        official,
        button('Practice', () => start('practice'), 'training-secondary'),
      ),
      el(
        'p',
        { class: 'training-hint' },
        tr(
          summary.left === 0
            ? 'No official tries left today. Practice as much as you like. A new challenge opens at 00:00 UTC.'
            : 'Three official tries a day count for your best and streak. Practice never saves.',
        ),
      ),
      ...(summary.left > 0
        ? [
            el(
              'p',
              { class: 'training-hint' },
              tr(
                'Your first hold uses one official try. Leaving the page during a try also uses it.',
              ),
            ),
          ]
        : []),
    );
  }

  // ---- Play -------------------------------------------------------------------------------

  function meter(label) {
    const fillBar = el('span', { class: 'challenge-bar-fill' });
    const node = el(
      'div',
      {
        class: 'challenge-bar',
        role: 'progressbar',
        'aria-label': tr(label),
        'aria-valuemin': '0',
        'aria-valuemax': '100',
      },
      fillBar,
    );
    return { node, fill: fillBar };
  }

  function quitButton() {
    const node = button('Stop this try', null, 'training-link');
    node.onclick = () => {
      if (node.dataset.confirm) return quit();
      node.dataset.confirm = '1';
      node.textContent = tr('Tap again to stop');
      say(QUIT_CONFIRM);
      setTimeout(() => {
        if (!node.isConnected) return;
        delete node.dataset.confirm;
        node.textContent = tr('Stop this try');
        if (notice.message === QUIT_CONFIRM) say('');
      }, 4000);
    };
    return node;
  }

  function drawPlay() {
    title.textContent = tr(challenge.title);
    const part = el('strong', { class: 'challenge-part' }),
      count = el('span', { class: 'challenge-count' }),
      partBar = meter('This part'),
      wholeBar = meter('Whole challenge'),
      heart = meter('Heart rate'),
      heartText = el('span', { class: 'challenge-heart-text' }),
      clock = el('strong', { class: 'challenge-clock' }),
      blowups = el('span', { class: 'challenge-blowups' }),
      hold = el(
        'button',
        { type: 'button', class: 'challenge-hold', 'aria-pressed': 'false' },
        tr('Hold to speed up'),
      );
    heart.node.classList.add('challenge-heart');
    if (challenge.rules.failOn === 'redline')
      heart.node.append(
        el('span', {
          class: 'challenge-heart-mark',
          style: `left: ${(challenge.rules.redline ?? 0.9) * 100}%`,
          'aria-hidden': 'true',
        }),
      );
    const modeLabel = el('p', { class: 'challenge-mode' });
    hold.onpointerdown = (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      hold.setPointerCapture?.(event.pointerId);
      pointerHeld = true;
    };
    const release = () => (pointerHeld = false);
    hold.onpointerup = release;
    hold.onpointercancel = release;
    hold.onlostpointercapture = release;
    hold.oncontextmenu = (event) => event.preventDefault();
    // Focus leaving the hold button lets go, so a key or finger cannot stay stuck down.
    hold.addEventListener('focusout', () => (pointerHeld = keyHeld = false));
    body.replaceChildren(
      modeLabel,
      el('p', { class: 'challenge-goal' }, goalText(challenge)),
      el('div', { class: 'challenge-now' }, part, count),
      partBar.node,
      el(
        'div',
        { class: 'challenge-readout' },
        el('span', {}, `${tr('Time')} `, clock),
        el('span', {}, `${tr('Blowups')} `, blowups),
      ),
      el('div', { class: 'challenge-heart-row' }, el('span', {}, tr('Heart rate')), heartText),
      heart.node,
      el('div', { class: 'challenge-whole' }, el('span', {}, tr('Whole challenge')), wholeBar.node),
      hold,
      el(
        'p',
        { class: 'training-hint' },
        tr(
          'Hold the button or Space to go 2x. Let go and you keep moving. Keep your heart rate out of the red.',
        ),
      ),
      el('div', { class: 'type-test-restart' }, quitButton()),
    );
    refs = { modeLabel, part, count, partBar, wholeBar, heart, heartText, clock, blowups, hold };
    update();
  }

  function setBar(bar, share, text) {
    const pct = Math.round(Math.max(0, Math.min(1, share)) * 100);
    bar.fill.style.width = `${pct}%`;
    bar.node.setAttribute('aria-valuenow', String(pct));
    if (text) bar.node.setAttribute('aria-valuetext', text);
  }

  function update() {
    if (!refs || !run) return;
    const index = Math.min(run.segment, challenge.segments.length - 1),
      segment = challenge.segments[index],
      effort = run.sim.effort,
      redline = challenge.rules.redline ?? 0.9;
    refs.part.textContent = partLabel(segment);
    refs.count.textContent = `${index + 1} / ${challenge.segments.length}`;
    setBar(refs.partBar, run.phaseTime / segment.length);
    setBar(refs.wholeBar, overallProgress(run, challenge));
    // Colour and words together, so the state never depends on colour alone.
    const level = run.sim.blown
        ? 'blown'
        : effort >= redline
          ? 'red'
          : effort >= redline - AMBER_BELOW_RED
            ? 'amber'
            : 'ok',
      heart = `${heartRateLabel(effort)}, ${tr(HEART_LEVELS[level])}`;
    setBar(refs.heart, effort, heart);
    refs.heartText.textContent = heart;
    refs.heart.node.dataset.level = level;
    refs.modeLabel.textContent = tr(mode === 'official' ? 'Official try' : 'Practice, not saved');
    refs.clock.textContent = formatRaceTime(run.clock);
    refs.blowups.textContent = String(run.sim.blowups);
    refs.hold.setAttribute('aria-pressed', String(pointerHeld || keyHeld));
    refs.hold.textContent = tr(run.started ? 'Hold to speed up' : 'Hold to start');
  }

  function start(nextMode) {
    if (nextMode === 'official') {
      if (utcDay(now()) !== challenge.day) challenge = dailyChallenge(utcDay(now()));
      if (daySummary(attempts(), challenge.day, now()).left === 0) return drawIntro();
    }
    mode = nextMode;
    run = createRun(challenge);
    row = null;
    result = null;
    phase = 'play';
    pointerHeld = keyHeld = false;
    saveErrors = [];
    // Saving cannot work (a newer FIRST LAP owns the data): play it as practice, and say so.
    if (mode === 'official' && store.isReadOnly?.()) {
      mode = 'practice';
      saveErrors = [SAVE_ERRORS.readonly, NOW_PRACTICE];
    }
    say(
      mode === 'official'
        ? 'Hold to start. Your first hold uses one official try.'
        : 'Hold to start. The clock starts on your first hold.',
    );
    drawPlay();
    refs.hold.focus();
    last = 0;
    frame = requestAnimationFrame(tick);
  }

  // The first hold starts the clock. An official try is saved as started right then, so
  // reloading the page mid-try still uses it up.
  function begin() {
    onEvent('challenge_start', { template: challenge.template, mode });
    say('');
    if (mode !== 'official') return;
    row = store.stamp({
      day: challenge.day,
      challengeId: challenge.id,
      version: RECORD_VERSION,
      challengeVersion: CHALLENGE_VERSION,
      template: challenge.template,
      status: 'started',
    });
    if (save(row)) return;
    // The try could not be saved, so it does not count: carry on as practice.
    mode = 'practice';
    row = null;
    saveErrors = [...saveErrors, NOW_PRACTICE];
    showNotice();
  }

  function tick(time) {
    frame = 0;
    if (phase !== 'play') return;
    const dt = last ? Math.min(0.05, (time - last) / 1000) : 0;
    last = time;
    const before = run,
      holding = pointerHeld || keyHeld;
    run = stepRun(run, challenge, { holding, dt });
    if (run.started && !before.started) begin();
    if (run.sim.blowups > before.sim.blowups && !run.end) say(BLOWN, 'error');
    else if (run.segment !== before.segment && !run.end)
      say('Now: {part}', 'info', { part: () => partLabel(challenge.segments[run.segment]) });
    else if (notice.message === BLOWN && !run.sim.blown) say('');
    if (run.end) return finish();
    update();
    frame = requestAnimationFrame(tick);
  }

  function stopLoop() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    pointerHeld = keyHeld = false;
  }

  function finish() {
    stopLoop();
    result = judge(run, challenge);
    phase = 'result';
    const done = result;
    say(done.reason ? '{verdict}. {reason} Time {time}.' : '{verdict}. Time {time}.', 'info', {
      verdict: () => tr(done.success ? 'Challenge cleared' : 'Not this time'),
      reason: () => (done.reason ? tr(done.reason) : ''),
      time: formatRaceTime(done.time),
    });
    if (mode === 'official' && row) {
      row = {
        ...row,
        updatedAt: now().toISOString(),
        status: result.end === 'finished' ? 'finished' : 'failed',
        time: result.time,
        blowups: result.blowups,
        success: result.success,
      };
      save(row);
    }
    onEvent('challenge_complete', {
      template: challenge.template,
      mode,
      result: result.success ? 'success' : 'fail',
      time_bucket: timeBucket(result.time),
      blowups: result.blowups,
    });
    drawResult();
    title.focus();
  }

  function quit() {
    stopLoop();
    const started = run?.started && mode === 'official';
    phase = 'intro';
    run = null;
    refs = null;
    drawIntro();
    say(started ? 'Try stopped. It still counts as an official try.' : 'Try stopped.');
    title.focus();
  }

  // ---- Result -----------------------------------------------------------------------------

  function drawResult() {
    title.textContent = tr(challenge.title);
    const list = attempts(),
      summary = daySummary(list, challenge.day, now()),
      days = streak(list, challenge.day, now()),
      official = mode === 'official';
    const again = official
      ? summary.left > 0 &&
        button(
          `${tr('Official try again')} (${fill(tr('{n} left'), { n: summary.left })})`,
          () => start('official'),
          'training-primary',
        )
      : button('Practice again', () => start('practice'), 'training-primary');
    // Wrapped in el() so the maybe-false children below are skipped.
    const screen = el(
      'div',
      {},
      el(
        'div',
        { class: 'type-test-result challenge-result', data: { success: String(result.success) } },
        el(
          'p',
          { class: 'type-test-name' },
          tr(result.success ? 'Challenge cleared' : 'Not this time'),
        ),
        result.reason && el('p', { class: 'type-test-description' }, tr(result.reason)),
        el(
          'dl',
          { class: 'challenge-stats' },
          stat('Time', formatRaceTime(result.time)),
          stat('Blowups', String(result.blowups)),
          stat('Mode', tr(official ? 'Official try' : 'Practice, not saved')),
        ),
      ),
      official && summaryList(summary, days),
      el(
        'div',
        { class: 'training-actions' },
        again,
        official && button('Practice', () => start('practice'), 'training-secondary'),
        !official && button('Back to today', back, 'training-secondary'),
        official && button('Share', () => share(summary, days), 'training-secondary'),
        official &&
          cardButton(
            () => ({
              label: `${tr('FIRST LAP daily challenge')} ${challenge.day}`,
              value: summary.cleared ? formatRaceTime(summary.best) : tr('Not cleared yet'),
              title: tr(challenge.title),
              lines: [`${tr('Streak')}: ${streakText(days)}`],
            }),
            {
              name: 'first-lap-challenge',
              className: 'training-secondary',
              done: (method) => onEvent('share', { method, content_type: 'challenge' }),
              failed: () => say('Could not share. Try again later.', 'error'),
            },
          ),
      ),
    );
    body.replaceChildren(screen);
  }

  function back() {
    phase = 'intro';
    run = null;
    saveErrors = [];
    say('');
    drawIntro();
    title.focus();
  }

  async function share(summary, days) {
    const text = [
      `${tr('FIRST LAP daily challenge')} ${challenge.day}: ${tr(challenge.title)}.`,
      summary.cleared
        ? `${tr('Cleared in')} ${formatRaceTime(summary.best)}.`
        : `${tr('Not cleared yet')}.`,
      `${tr('Streak')}: ${streakText(days)}.`,
      `${location.origin}/challenge`,
    ].join(' ');
    try {
      const method = await shareText(text);
      if (!method) return;
      onEvent('share', { method, content_type: 'challenge' });
      if (method === 'copy') say('Copied. Paste it anywhere.');
    } catch {
      say('Could not share. Try again later.', 'error');
    }
  }

  // ---- Keyboard and page life -----------------------------------------------------------

  // Space holds anywhere on the page except on other controls, like the race.
  const isHoldKey = (event) =>
    event.code === 'Space' &&
    phase === 'play' &&
    (!isControl(event.target) || event.target === refs?.hold);
  document.addEventListener('keydown', (event) => {
    if (!isHoldKey(event)) return;
    event.preventDefault();
    keyHeld = true;
  });
  // Any Space release lets go, wherever focus is by then (Tab can move it mid-hold).
  document.addEventListener('keyup', (event) => {
    if (event.code !== 'Space') return;
    keyHeld = false;
    if (isHoldKey(event)) event.preventDefault();
  });
  // A held key or finger is lost when the window loses focus; let go so the run eases.
  addEventListener('blur', () => (pointerHeld = keyHeld = false));
  document.addEventListener('visibilitychange', () => {
    pointerHeld = keyHeld = false;
    last = 0;
  });
  // An open intro moves to the next challenge when the UTC day changes.
  setInterval(() => {
    if (phase === 'intro' && utcDay(now()) !== challenge.day) drawIntro();
  }, 30000);

  // Redraws the current screen, for a language change or the tab coming back. A run in play
  // keeps its state; only the text is redrawn.
  function draw() {
    showNotice();
    if (phase === 'play') {
      const focused = document.activeElement === refs?.hold;
      drawPlay();
      if (focused) refs.hold.focus();
    } else if (phase === 'result') drawResult();
    else drawIntro();
  }

  draw();
  return draw;
}
