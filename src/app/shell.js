// Entry point for every page: picks the page from the address, draws the navigation and
// starts that page. The race (main.js) loads only on the race page, so other pages never
// download the race code or the 3D renderer.
import { initAnalytics, refreshAnalyticsLanguage, track } from '../analytics/index.js';
import {
  applyStaticLanguage,
  getLanguage,
  initialLanguage,
  setLocale,
  setPageTitle,
  tr,
} from '../i18n/index.js';
import { flags } from './flags.js';
import { ROUTES, navItems, pageTitle, resolveRoute } from './routes.js';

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
        // "page" when the tab opens this very page, "true" when it only holds it (the prep
        // tools under Prep).
        if (item.routes.includes(current))
          link.setAttribute('aria-current', item.routes[0] === current ? 'page' : 'true');
        return link;
      }),
    );
  }
}

// On a narrow screen the bottom bar scrolls sideways: keep the current page's link in view and
// mark the bar when links are out of sight so the CSS can fade its edges.
function revealCurrent() {
  for (const nav of document.querySelectorAll('[data-site-nav]')) {
    const current = nav.querySelector('[aria-current]'),
      overflow = nav.scrollWidth > nav.clientWidth + 1;
    nav.toggleAttribute('data-overflow', overflow);
    if (!current || !overflow) continue;
    nav.scrollLeft = current.offsetLeft - (nav.clientWidth - current.offsetWidth) / 2;
  }
}

// Canonical and og:url follow the page, on the site's own origin from the static tag.
function setPageAddress(id) {
  const path = ROUTES.find((r) => r.id === id)?.path ?? '/';
  for (const [selector, attr] of [
    ['link[rel="canonical"]', 'href'],
    ['meta[property="og:url"]', 'content'],
  ]) {
    const tag = document.querySelector(selector);
    if (tag) tag.setAttribute(attr, new URL(path, tag.getAttribute(attr)).href);
  }
}

const route = resolveRoute(location, flags);
if (route.redirect) history.replaceState(history.state, '', route.redirect);
document.body.dataset.view = route.id;
setPageTitle(pageTitle(route.id));
setPageAddress(route.id);
setLocale(initialLanguage());
renderNav(route.id);
applyStaticLanguage();
$('language').value = getLanguage();
revealCurrent();
addEventListener('resize', revealCurrent);

if (route.id === 'race') {
  $('raceView').hidden = false;
  await import('../main.js');
  // The home button links to /race#play: bring the arena to the middle of the screen and put
  // focus on it, so holding Space or the arena starts running straight away.
  if (location.hash === '#play') {
    history.replaceState(history.state, '', location.pathname + location.search);
    const arena = $('arena');
    arena?.scrollIntoView({
      block: 'center',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
    arena?.focus({ preventScroll: true });
  }
} else {
  const { createStore } = await import('../storage/store.js'),
    store = createStore(browserStorage());
  let redraw;
  if (route.id === 'training') {
    const { renderTraining } = await import('./training.js'),
      view = $('trainingView');
    view.hidden = false;
    redraw = renderTraining(view, { store, onEvent: track });
  } else if (route.id === 'predict') {
    const { renderPredict } = await import('./predict.js'),
      view = $('predictView');
    view.hidden = false;
    redraw = renderPredict(view, { store, onEvent: track });
  } else if (route.id === 'doubles') {
    const { renderDoubles } = await import('./doubles.js'),
      view = $('doublesView');
    view.hidden = false;
    redraw = renderDoubles(view, { store, onEvent: track });
  } else if (route.id === 'type-test') {
    const { renderTypeTest } = await import('./type-test.js'),
      view = $('typeTestView');
    view.hidden = false;
    redraw = renderTypeTest(view, { store, onEvent: track, flags });
  } else if (route.id === 'quiz') {
    const { renderQuiz } = await import('./quiz.js'),
      view = $('quizView');
    view.hidden = false;
    redraw = renderQuiz(view, { store, onEvent: track });
  } else if (route.id === 'challenge') {
    const { renderChallenge } = await import('./challenge.js'),
      view = $('challengeView');
    view.hidden = false;
    redraw = renderChallenge(view, { store, onEvent: track });
  } else if (route.id === 'prep') {
    const { renderPrep } = await import('./prep.js'),
      view = $('prepView');
    view.hidden = false;
    redraw = () =>
      renderPrep(view, {
        flags,
        data: store.load(),
      });
    redraw();
  } else {
    const { renderHome } = await import('./home.js'),
      view = $('homeView');
    view.hidden = false;
    redraw = () =>
      renderHome(view, browserStorage(), {
        data:
          flags.training ||
          flags.predict ||
          flags.doubles ||
          flags.typeTest ||
          flags.quiz ||
          flags.challenge
            ? store.load()
            : null,
        cards: {
          race: flags.training,
          predict: flags.predict,
          doubles: flags.doubles,
          typeTest: flags.typeTest,
          quiz: flags.quiz,
          challenge: flags.challenge,
        },
      });
    redraw();
  }
  initAnalytics();
  track('feature_view', { feature: route.id });
  $('language').onchange = () => {
    setLocale($('language').value);
    applyStaticLanguage();
    refreshAnalyticsLanguage();
    revealCurrent();
    redraw();
  };
  // A tab left open past midnight should show the new day's countdown when it comes back.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) redraw();
  });
}
