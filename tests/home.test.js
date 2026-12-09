import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { bestRows } from '../src/app/home.js';
import { korean, setLocale, tr } from '../src/i18n/index.js';
import { RULES_VERSION } from '../src/race/pacing.js';
import { ROUTES } from '../src/app/routes.js';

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
    const keys = [...html.matchAll(/data-i18n(?:-aria-label|-title)?="([^"]+)"/g)].map((m) =>
      m[1].replaceAll('&amp;', '&'),
    );
    setLocale('ko');
    keys.push(...ROUTES.map((route) => route.label));
    const missing = keys.filter((key) => !korean[key] && tr(key) === key);
    expect(missing).toEqual([]);
  });
});
