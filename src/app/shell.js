// Entry point for every page: picks the page from the address, draws the navigation and
// starts that page. The race (main.js) loads only on the race page, so other pages never
// download the race code or the 3D renderer.
import { initAnalytics, refreshAnalyticsLanguage } from '../analytics/index.js';
import { applyStaticLanguage, getLanguage, initialLanguage, setLocale, tr } from '../i18n/index.js';
import { flags } from './flags.js';
import { navItems, resolveRoute } from './routes.js';

const $ = (id) => document.getElementById(id);

function browserStorage() {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

function renderNav(current) {
  const items = navItems(flags);
  for (const nav of document.querySelectorAll('[data-site-nav]')) {
    nav.hidden = items.length === 0;
    nav.replaceChildren(
      ...items.map((item) => {
        const link = document.createElement('a');
        link.href = item.path;
        link.dataset.i18n = item.label;
        link.textContent = tr(item.label);
        if (item.id === current) link.setAttribute('aria-current', 'page');
        return link;
      }),
    );
  }
}

const route = resolveRoute(location, flags);
if (route.redirect) history.replaceState(history.state, '', route.redirect);
document.body.dataset.view = route.id;
setLocale(initialLanguage());
renderNav(route.id);
applyStaticLanguage();
$('language').value = getLanguage();

if (route.id === 'race') {
  $('raceView').hidden = false;
  await import('../main.js');
} else {
  const { renderHome } = await import('./home.js');
  const view = $('homeView'),
    draw = () => renderHome(view, browserStorage());
  view.hidden = false;
  draw();
  initAnalytics();
  $('language').onchange = () => {
    setLocale($('language').value);
    applyStaticLanguage();
    refreshAnalyticsLanguage();
    draw();
  };
}
