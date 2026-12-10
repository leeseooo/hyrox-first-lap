import { describe, expect, it } from 'vitest';
import { readFlags } from '../src/app/flags.js';
import { navItems, normalizePath, pageTitle, resolveRoute } from '../src/app/routes.js';

const on = { home: true },
  off = { home: false },
  at = (pathname, search = '', hash = '') => ({ pathname, search, hash });

describe('feature flags', () => {
  it('turns everything on in development', () => {
    expect(readFlags({ DEV: true })).toEqual({
      home: true,
      training: true,
      predict: true,
      doubles: true,
      typeTest: true,
      quiz: true,
      challenge: true,
    });
  });
  it('turns on only the listed pages in production', () => {
    expect(readFlags({ DEV: false })).toEqual({
      home: false,
      training: false,
      predict: false,
      doubles: false,
      typeTest: false,
      quiz: false,
      challenge: false,
    });
    expect(readFlags({ DEV: false, VITE_FEATURES: 'home' })).toEqual({
      home: true,
      training: false,
      predict: false,
      doubles: false,
      typeTest: false,
      quiz: false,
      challenge: false,
    });
    expect(readFlags({ DEV: false, VITE_FEATURES: 'home, training' })).toEqual({
      home: true,
      training: true,
      predict: false,
      doubles: false,
      typeTest: false,
      quiz: false,
      challenge: false,
    });
    expect(readFlags({ DEV: false, VITE_FEATURES: ' all ' })).toEqual({
      home: true,
      training: true,
      predict: true,
      doubles: true,
      typeTest: true,
      quiz: true,
      challenge: true,
    });
    expect(readFlags({ DEV: false, VITE_FEATURES: 'nope' })).toEqual({
      home: false,
      training: false,
      predict: false,
      doubles: false,
      typeTest: false,
      quiz: false,
      challenge: false,
    });
  });
});

describe('normalizePath', () => {
  it.each([
    ['/', '/'],
    ['', '/'],
    ['/index.html', '/'],
    ['/race/', '/race'],
    ['//race//', '/race'],
    ['race', '/race'],
  ])('%s -> %s', (input, output) => expect(normalizePath(input)).toBe(output));
});

describe('resolveRoute before the home page ships', () => {
  it('keeps "/" as the race with every old link untouched', () => {
    expect(resolveRoute(at('/'), off)).toEqual({ id: 'race', redirect: null });
    expect(resolveRoute(at('/', '?ghost=men-single_3_a.b'), off)).toEqual({
      id: 'race',
      redirect: null,
    });
    expect(resolveRoute(at('/', '?art=v1'), off)).toEqual({ id: 'race', redirect: null });
  });
  it('opens /race directly', () => {
    expect(resolveRoute(at('/race'), off)).toEqual({ id: 'race', redirect: null });
  });
  it('sends unknown paths to the race on "/" and keeps the query', () => {
    expect(resolveRoute(at('/nope/deep', '?utm_source=x'), off)).toEqual({
      id: 'race',
      redirect: '/?utm_source=x',
    });
  });
});

describe('resolveRoute with the home page', () => {
  it('shows home on "/"', () => {
    expect(resolveRoute(at('/'), on)).toEqual({ id: 'home', redirect: null });
    expect(resolveRoute(at('/', '?utm_source=x&internal=1'), on)).toEqual({
      id: 'home',
      redirect: null,
    });
  });
  it('moves old race links from "/" to /race with the query and hash', () => {
    expect(resolveRoute(at('/', '?ghost=men-single_3_a.b', '#x'), on)).toEqual({
      id: 'race',
      redirect: '/race?ghost=men-single_3_a.b#x',
    });
    expect(resolveRoute(at('/', '?art=v1&utm_source=x'), on)).toEqual({
      id: 'race',
      redirect: '/race?art=v1&utm_source=x',
    });
  });
  it('tidies a trailing slash so relative links keep working', () => {
    expect(resolveRoute(at('/race/', '?ghost=a'), on)).toEqual({
      id: 'race',
      redirect: '/race?ghost=a',
    });
  });
  it('treats /index.html as "/"', () => {
    expect(resolveRoute(at('/index.html'), on)).toEqual({ id: 'home', redirect: '/' });
    expect(resolveRoute(at('/index.html', '?ghost=a'), on)).toEqual({
      id: 'race',
      redirect: '/race?ghost=a',
    });
  });
  it('sends unknown paths home', () => {
    expect(resolveRoute(at('/nowhere'), on)).toEqual({ id: 'home', redirect: '/' });
  });
});

describe('navItems', () => {
  it('shows no navigation while the race is the only page', () => {
    expect(navItems(off)).toEqual([]);
  });
  it('lists home and race once home ships', () => {
    expect(navItems(on).map((item) => item.path)).toEqual(['/', '/race']);
  });
});

describe('training page', () => {
  const both = { home: true, training: true };
  it('opens only when its flag is on', () => {
    expect(resolveRoute(at('/training'), both)).toEqual({ id: 'training', redirect: null });
    expect(resolveRoute(at('/training/'), both)).toEqual({ id: 'training', redirect: '/training' });
    expect(resolveRoute(at('/training'), on)).toEqual({ id: 'home', redirect: '/' });
    expect(resolveRoute(at('/training'), off)).toEqual({ id: 'race', redirect: '/' });
  });
  it('joins the navigation through the Prep hub', () => {
    expect(navItems(both).map((item) => item.path)).toEqual(['/', '/race', '/prep']);
    expect(navItems(both).find((item) => item.id === 'prep').routes).toEqual(['prep', 'training']);
  });
});

describe('estimate page', () => {
  const all = { home: true, training: true, predict: true };
  it('opens only when its flag is on', () => {
    expect(resolveRoute(at('/predict'), all)).toEqual({ id: 'predict', redirect: null });
    expect(resolveRoute(at('/predict'), { home: true, training: true })).toEqual({
      id: 'home',
      redirect: '/',
    });
    expect(resolveRoute(at('/predict'), off)).toEqual({ id: 'race', redirect: '/' });
  });
  it('lights the Prep tab', () => {
    expect(navItems(all).find((item) => item.id === 'prep').routes).toEqual([
      'prep',
      'training',
      'predict',
    ]);
  });
});

describe('doubles page', () => {
  const all = { home: true, training: true, predict: true, doubles: true };
  it('opens only when its flag is on', () => {
    expect(resolveRoute(at('/doubles'), all)).toEqual({ id: 'doubles', redirect: null });
    expect(resolveRoute(at('/doubles/'), all)).toEqual({ id: 'doubles', redirect: '/doubles' });
    expect(resolveRoute(at('/doubles'), { home: true, predict: true })).toEqual({
      id: 'home',
      redirect: '/',
    });
    expect(resolveRoute(at('/doubles'), off)).toEqual({ id: 'race', redirect: '/' });
  });
  it('lights the Prep tab', () => {
    expect(navItems(all).find((item) => item.id === 'prep').routes).toContain('doubles');
  });
});

describe('type test page', () => {
  const all = { home: true, training: true, predict: true, doubles: true, typeTest: true };
  it('opens only when its flag is on', () => {
    expect(resolveRoute(at('/type-test'), all)).toEqual({ id: 'type-test', redirect: null });
    expect(resolveRoute(at('/type-test/'), all)).toEqual({
      id: 'type-test',
      redirect: '/type-test',
    });
    expect(resolveRoute(at('/type-test'), { home: true })).toEqual({ id: 'home', redirect: '/' });
    expect(resolveRoute(at('/type-test'), off)).toEqual({ id: 'race', redirect: '/' });
  });
  it('gets its own tab', () => {
    expect(navItems(all).find((item) => item.id === 'type').path).toBe('/type-test');
  });
});

describe('rules quiz page', () => {
  const all = {
    home: true,
    training: true,
    predict: true,
    doubles: true,
    typeTest: true,
    quiz: true,
  };
  it('opens only when its flag is on', () => {
    expect(resolveRoute(at('/quiz'), all)).toEqual({ id: 'quiz', redirect: null });
    expect(resolveRoute(at('/quiz/'), all)).toEqual({ id: 'quiz', redirect: '/quiz' });
    expect(resolveRoute(at('/quiz'), { home: true })).toEqual({ id: 'home', redirect: '/' });
    expect(resolveRoute(at('/quiz'), off)).toEqual({ id: 'race', redirect: '/' });
  });
  it('gets its own tab', () => {
    expect(navItems(all).find((item) => item.id === 'quiz').path).toBe('/quiz');
  });
});

describe('daily challenge page', () => {
  const all = {
    home: true,
    training: true,
    predict: true,
    doubles: true,
    typeTest: true,
    quiz: true,
    challenge: true,
  };
  it('opens only when its flag is on', () => {
    expect(resolveRoute(at('/challenge'), all)).toEqual({ id: 'challenge', redirect: null });
    expect(resolveRoute(at('/challenge/'), all)).toEqual({
      id: 'challenge',
      redirect: '/challenge',
    });
    expect(resolveRoute(at('/challenge'), { home: true })).toEqual({ id: 'home', redirect: '/' });
    expect(resolveRoute(at('/challenge'), off)).toEqual({ id: 'race', redirect: '/' });
  });
  it('sits under the Prep tab', () => {
    expect(navItems(all).map((item) => item.id)).not.toContain('challenge');
    expect(navItems(all).find((item) => item.id === 'prep').routes).toContain('challenge');
  });
});

describe('tab bar with every page on', () => {
  const all = readFlags({ VITE_FEATURES: 'all' });
  it('keeps five tabs: home, race, type, quiz, prep', () => {
    expect(navItems(all).map((item) => item.id)).toEqual(['home', 'race', 'type', 'quiz', 'prep']);
  });
  it('lights the Prep tab on its four tools, opening the hub', () => {
    const prep = navItems(all).find((item) => item.id === 'prep');
    expect(prep.path).toBe('/prep');
    expect(prep.routes).toEqual(['prep', 'training', 'predict', 'doubles', 'challenge']);
  });
});

describe('prep hub', () => {
  it('opens when any prep tool is on', () => {
    expect(resolveRoute(at('/prep'), { home: true, challenge: true })).toEqual({
      id: 'prep',
      redirect: null,
    });
    expect(resolveRoute(at('/prep/'), { home: true, training: true })).toEqual({
      id: 'prep',
      redirect: '/prep',
    });
  });
  it('goes home, or to the race, when no prep tool is on', () => {
    expect(resolveRoute(at('/prep'), { home: true, quiz: true })).toEqual({
      id: 'home',
      redirect: '/',
    });
    expect(resolveRoute(at('/prep'), off)).toEqual({ id: 'race', redirect: '/' });
  });
  it('has no tab without a prep tool', () => {
    expect(navItems({ home: true, typeTest: true }).map((item) => item.id)).toEqual([
      'home',
      'race',
      'type',
    ]);
  });
});

describe('production build', () => {
  it('lists every page by name in .env.production', async () => {
    const { readFileSync } = await import('node:fs');
    const text = readFileSync(new URL('../.env.production', import.meta.url), 'utf8'),
      line = text.split('\n').find((row) => row.startsWith('VITE_FEATURES='));
    const listed = line.slice('VITE_FEATURES='.length).split(',');
    expect(listed).not.toContain('all');
    expect(readFlags({ VITE_FEATURES: listed.join(',') })).toEqual(
      readFlags({ VITE_FEATURES: 'all' }),
    );
  });
});

describe('pageTitle', () => {
  it('keeps the site title on home and names every other page', () => {
    expect(pageTitle('home')).toBeNull();
    expect(pageTitle('race')).toBe('Race');
    expect(pageTitle('doubles')).toBe('Doubles');
    expect(pageTitle('nope')).toBeNull();
  });
});

describe('prep hub tools', () => {
  it('lists only the tools whose page is on, in a fixed order', async () => {
    const { prepTools } = await import('../src/app/prep.js');
    expect(prepTools(readFlags({ VITE_FEATURES: 'all' })).map((tool) => tool.path)).toEqual([
      '/training',
      '/predict',
      '/doubles',
      '/challenge',
    ]);
    expect(prepTools({ challenge: true, quiz: true }).map((tool) => tool.path)).toEqual([
      '/challenge',
    ]);
  });
});
