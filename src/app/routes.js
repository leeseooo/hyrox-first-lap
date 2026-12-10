// Which page a URL shows. Every page is a full page load of index.html (Cloudflare Pages
// serves it for any path), so this only has to read the address once at start-up.
export const ROUTES = [
  { id: 'home', path: '/', flag: 'home', label: 'Home' },
  { id: 'race', path: '/race', label: 'Race' },
  { id: 'training', path: '/training', flag: 'training', label: 'Training' },
  { id: 'predict', path: '/predict', flag: 'predict', label: 'Estimate' },
  { id: 'doubles', path: '/doubles', flag: 'doubles', label: 'Doubles' },
  { id: 'type-test', path: '/type-test', flag: 'typeTest', label: 'Type test' },
  { id: 'quiz', path: '/quiz', flag: 'quiz', label: 'Rules quiz' },
  { id: 'challenge', path: '/challenge', flag: 'challenge', label: 'Daily challenge' },
  // The hub for the race prep tools: on when any of them is on.
  {
    id: 'prep',
    path: '/prep',
    anyFlag: ['training', 'predict', 'doubles', 'challenge'],
    label: 'Race prep',
  },
];

// The tab bar (top on desktop, bottom on phones). Five tabs that fit 320px in English and
// Korean. The race simulator and the two quick games (type test, rules quiz) get their own
// tabs; the prep tools sit behind one Prep tab whose hub links to them, so `marks` lights
// Prep on each tool page.
export const NAV = [
  { id: 'home', label: 'Home', routes: ['home'] },
  { id: 'race', label: 'Race', routes: ['race'] },
  { id: 'type', label: 'Type', routes: ['type-test'] },
  { id: 'quiz', label: 'Quiz', routes: ['quiz'] },
  {
    id: 'prep',
    label: 'Prep',
    routes: ['prep'],
    marks: ['training', 'predict', 'doubles', 'challenge'],
  },
];

// Query parameters that only mean something to the race. Old share links put them on "/".
const RACE_PARAMS = ['ghost', 'art'];

export function normalizePath(pathname) {
  let path = String(pathname || '/');
  if (!path.startsWith('/')) path = `/${path}`;
  path = path.replace(/\/index\.html$/, '/').replace(/\/{2,}/g, '/');
  if (path.length > 1) path = path.replace(/\/+$/, '');
  return path || '/';
}

const isEnabled = (route, flags) =>
  route.anyFlag
    ? route.anyFlag.some((name) => Boolean(flags[name]))
    : !route.flag || Boolean(flags[route.flag]);

// Returns { id, redirect }: the page to show and, when the address should change first,
// the address to put in the bar with history.replaceState (null when it stays).
export function resolveRoute({ pathname, search = '', hash = '' }, flags = {}) {
  const path = normalizePath(pathname),
    params = new URLSearchParams(search),
    rest = `${search}${hash}`;
  // Before the home page ships, "/" stays the race exactly as it always was.
  if (path === '/' && !flags.home)
    return { id: 'race', redirect: path === pathname ? null : `/${rest}` };
  if (path === '/' && RACE_PARAMS.some((name) => params.has(name)))
    return { id: 'race', redirect: `/race${rest}` };
  const route = ROUTES.find((r) => r.path === path && isEnabled(r, flags));
  if (route) return { id: route.id, redirect: path === pathname ? null : `${path}${rest}` };
  const fallback = resolveRoute({ pathname: '/', search, hash }, flags);
  return { id: fallback.id, redirect: fallback.redirect ?? `/${rest}` };
}

const enabledRoutes = (ids, flags) =>
  ids
    .map((id) => ROUTES.find((route) => route.id === id))
    .filter((route) => isEnabled(route, flags));

// Tabs for the site navigation: { id, label, path, routes }, where routes are the pages that
// mark the tab as current (its own pages, then the pages in `marks`). A single tab is no
// navigation, so it returns none.
export function navItems(flags = {}) {
  const items = NAV.map((tab) => ({ tab, pages: enabledRoutes(tab.routes, flags) }))
    .filter(({ pages }) => pages.length)
    .map(({ tab, pages }) => ({
      id: tab.id,
      label: tab.label,
      path: pages[0].path,
      routes: [...pages, ...enabledRoutes(tab.marks ?? [], flags)].map((page) => page.id),
    }));
  return items.length > 1 ? items : [];
}

// The browser tab title for a page, as an i18n key. null keeps the site title (home).
export function pageTitle(id) {
  if (id === 'home') return null;
  return ROUTES.find((route) => route.id === id)?.label ?? null;
}
