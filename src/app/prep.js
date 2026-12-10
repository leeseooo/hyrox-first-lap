// Prep hub: the four race prep tools in one list, with the countdown when a race is saved.
import { tr } from '../i18n/index.js';
import { raceCard } from './home.js';
import { el } from './ui.js';

// The tools in the order a first-timer needs them. flag: the page's feature flag.
export const PREP_TOOLS = [
  {
    flag: 'training',
    path: '/training',
    title: 'Training',
    text: 'Save your race and log each session.',
  },
  {
    flag: 'predict',
    path: '/predict',
    title: 'Estimate',
    text: 'Estimate your finish time from your own numbers.',
  },
  {
    flag: 'doubles',
    path: '/doubles',
    title: 'Doubles',
    text: 'Plan who does how much at each station.',
  },
  {
    flag: 'challenge',
    path: '/challenge',
    title: 'Challenge',
    text: 'A new short race every day.',
  },
];

export const prepTools = (flags) => PREP_TOOLS.filter((tool) => flags[tool.flag]);

export function renderPrep(root, { flags, data = null, now = new Date() }) {
  const list = root.querySelector('#prepList'),
    countdown = root.querySelector('#prepCountdown'),
    race = flags.training && data ? raceCard(data.raceGoals ?? [], now) : null;
  countdown.hidden = !race || race.past;
  countdown.textContent = race && !race.past ? `${race.dDay} ${race.name}` : '';
  list.replaceChildren(
    ...prepTools(flags).map((tool) =>
      el(
        'li',
        {},
        el(
          'a',
          { class: 'prep-tool', href: tool.path },
          el('strong', {}, tr(tool.title)),
          el('span', {}, tr(tool.text)),
          el('span', { class: 'prep-arrow', 'aria-hidden': 'true' }, '→'),
        ),
      ),
    ),
  );
}
