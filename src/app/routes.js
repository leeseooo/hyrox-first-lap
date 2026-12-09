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
];

// The tab bar (top on desktop, bottom on phones). Five tabs: the bottom bar fits them at 320px
// in English and Korean (the CSS shrinks the labels on phones). "Race Lab" holds the estimate
// and the doubles plan and opens whichever is on first. The type test and the rules quiz
// (Discover) are reached from the home page, so `marks` lights the Home tab on them.
export const NAV = [
  { id: 'home', label: 'Home', routes: ['home'], marks: ['type-test', 'quiz'] },
  { id: 'race', label: 'Race', routes: ['race'] },
  { id: 'lab', label: 'Race Lab', routes: ['predict', 'doubles'] },
  { id: 'challenge', label: 'Challenge', routes: ['challenge'] },
  { id: 'training', label: 'Training', routes: ['training'] },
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

const isEnabled = (route, flags) => !route.flag || Boolean(flags[route.flag]);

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

// The pages inside the tab that holds `current`, for a second row of links. Empty when the
// tab holds a single page.
export function subNavItems(current, flags = {}) {
  const tab = NAV.find((item) => item.routes.includes(current));
  const pages = tab ? enabledRoutes(tab.routes, flags) : [];
  return pages.length > 1 ? pages : [];
}

// The browser tab title for a page, as an i18n key. null keeps the site title (home).
export function pageTitle(id) {
  if (id === 'home') return null;
  return ROUTES.find((route) => route.id === id)?.label ?? null;
}
