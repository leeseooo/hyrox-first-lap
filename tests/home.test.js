import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { bestRows } from '../src/app/home.js';
import { korean, setLocale, tr } from '../src/i18n/index.js';
import { RULES_VERSION } from '../src/race/pacing.js';
import { NAV, ROUTES } from '../src/app/routes.js';
import { EXERCISES, SESSION_TYPES } from '../src/training/model.js';
import { SOURCES } from '../src/quiz/questions.js';

const storage = (value) => ({ getItem: () => JSON.stringify(value) });

describe('home bests', () => {
  it('lists only divisions with a best from these rules, in division order', () => {
    const rows = bestRows(
      storage({
        'women-doubles': { rules: RULES_VERSION, time: 150 },
        'men-single': { rules: RULES_VERSION, time: 149 },
        'mixed-doubles': { rules: RULES_VERSION - 1, time: 100 },
      }),
    );
    expect(rows.map((row) => row.division)).toEqual(['men-single', 'women-doubles']);
    // 149 game seconds x 34 = 5066 s.
    expect(rows[0]).toEqual({ division: 'men-single', label: 'Men Single', clock: '1:24:26' });
  });
  it('is empty without storage', () => {
    expect(bestRows(null)).toEqual([]);
  });
});

describe('Korean copy', () => {
  afterEach(() => setLocale('en'));
  it('has a translation for every text in index.html', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    // data-title: the funnel screen titles (src/app/funnel.js translates them).
    const keys = [
      ...html.matchAll(/(?:data-i18n(?:-aria-label|-title)?|data-title)="([^"]+)"/g),
    ].map((m) => m[1].replaceAll('&amp;', '&'));
    setLocale('ko');
    keys.push(...ROUTES.map((route) => route.label), ...NAV.map((tab) => tab.label));
    const missing = keys.filter((key) => !korean[key] && tr(key) === key);
    expect(missing).toEqual([]);
  });

  it('has a translation for every text the new pages build in code', () => {
    const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
    // Sentences and labels: quoted text that starts with a capital letter and is not code.
    const code = ['UTC', 'AbortError', 'INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'Enter'];
    const keys = [
      '../src/app/training.js',
      '../src/app/home.js',
      '../src/app/funnel.js',
      '../src/app/prep.js',
      '../src/training/model.js',
      '../src/app/predict.js',
      '../src/predictor/model.js',
      '../src/app/doubles.js',
      '../src/doubles/model.js',
      '../src/doubles/rules.js',
      '../src/app/type-test.js',
      '../src/type-test/model.js',
      '../src/type-test/questions.js',
      '../src/app/quiz.js',
      '../src/quiz/model.js',
      '../src/quiz/progress.js',
    ]
      .flatMap((path) => [...read(path).matchAll(/'([A-Z][^'\n]*)'/g)].map((m) => m[1]))
      .filter((key) => !code.includes(key));
    keys.push(
      ...EXERCISES.map((e) => e.label),
      ...SESSION_TYPES.map((t) => t.label),
      'each hand',
      'partial',
      'vs previous',
      'right last time',
      ...Object.values(SOURCES),
    );
    setLocale('ko');
    const missing = [...new Set(keys)].filter((key) => !korean[key] && tr(key) === key);
    expect(missing).toEqual([]);
  });
});
