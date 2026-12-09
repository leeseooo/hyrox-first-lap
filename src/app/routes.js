// Which page a URL shows. Every page is a full page load of index.html (Cloudflare Pages
// serves it for any path), so this only has to read the address once at start-up.
export const ROUTES = [
  { id: 'home', path: '/', flag: 'home', label: 'Home' },
  { id: 'race', path: '/race', label: 'Race' },
  { id: 'training', path: '/training', flag: 'training', label: 'Training' },
  { id: 'predict', path: '/predict', flag: 'predict', label: 'Estimate' },
  { id: 'doubles', path: '/doubles', flag: 'doubles', label: 'Doubles' },
  { id: 'type-test', path: '/type-test', flag: 'typeTest', label: 'Type test' },
  // Reached from the home page and the type test, not the top bar: the bar is full.
  { id: 'quiz', path: '/quiz', flag: 'quiz', label: 'Rules quiz', nav: false },
  { id: 'challenge', path: '/challenge', flag: 'challenge', label: 'Daily challenge', nav: false },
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

// Links for the site navigation. A single link is no navigation, so it returns none.
export function navItems(flags = {}) {
  const items = ROUTES.filter((route) => route.nav !== false && isEnabled(route, flags));
  return items.length > 1 ? items : [];
}
