import { describe, expect, it } from 'vitest';
import { readFlags } from '../src/app/flags.js';
import { navItems, normalizePath, resolveRoute } from '../src/app/routes.js';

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
  it('joins the navigation', () => {
    expect(navItems(both).map((item) => item.path)).toEqual(['/', '/race', '/training']);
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
  it('joins the navigation', () => {
    expect(navItems(all).map((item) => item.path)).toEqual(['/', '/race', '/training', '/predict']);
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
  it('joins the navigation last', () => {
    expect(navItems(all).map((item) => item.path)).toEqual([
      '/',
      '/race',
      '/training',
      '/predict',
      '/doubles',
    ]);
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
  it('joins the navigation last', () => {
    expect(navItems(all).at(-1).path).toBe('/type-test');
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
  it('stays out of the top and bottom bars, which are full', () => {
    expect(navItems(all).map((item) => item.id)).not.toContain('quiz');
    expect(navItems(all)).toHaveLength(6);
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
  it('stays out of the top and bottom bars, reached from the home card', () => {
    expect(navItems(all).map((item) => item.id)).not.toContain('challenge');
    expect(navItems(all)).toHaveLength(6);
  });
});
