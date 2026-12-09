// Today's challenge: one for everyone on the same UTC day. The id is the UTC date, the seed
// comes from the id and CHALLENGE_VERSION, and the template rotates by day. The same date and
// version always build the same challenge, on every device.
import { restSeconds, segmentsFor } from './engine.js';

// Bump CHALLENGE_VERSION (in records.js) when a template or its numbers change, so old results
// are not compared with new ones.
import { CHALLENGE_VERSION } from './records.js';
export { CHALLENGE_VERSION };
export const DAY_MS = 86400000;

// "YYYY-MM-DD" of the UTC day that holds `now`.
export const utcDay = (now = new Date()) => now.toISOString().slice(0, 10);
export const challengeId = (day) => `daily-${day}`;
const dayNumber = (day) => Math.floor(Date.parse(`${day}T00:00:00Z`) / DAY_MS);

// FNV-1a: a stable 32-bit number from text.
export function hashText(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

// mulberry32: numbers in [0, 1) from a seed, the same on every device.
export function seededRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (rng, from, to) => from + Math.floor(rng() * (to - from + 1));
const run = (station) => ({ mode: 'run', station });
// The run before a station, the way in, the work and the way out (or the finish after 8).
const stationBlock = (station, withRun = true) => [
  ...(withRun ? [run(station)] : []),
  { mode: 'enter', station },
  { mode: 'workout', station },
  { mode: station === 7 ? 'finish' : 'exit', station },
];
// A target time: a share of the time the slice takes with no holding, rounded to 0.5 s.
const parOf = (parts, share) => Math.round(restSeconds(segmentsFor(parts)) * share * 2) / 2;

// Each template turns the day's random numbers into parts, rules and the numbers its goal
// text shows. Goals use {station}, {stations}, {runs}, {par}, {effort} placeholders.
export const TEMPLATES = [
  {
    id: 'steady-engine',
    title: 'Steady engine',
    goal: 'Run {runs} laps within {par} without blowing up.',
    build(rng) {
      const first = pick(rng, 0, 3),
        runs = pick(rng, 4, 5);
      const parts = Array.from({ length: runs }, (_, i) => run(first + i)),
        par = parOf(parts, 0.75);
      return { parts, rules: { failOn: 'blowup', par }, values: { runs, par } };
    },
  },
  {
    id: 'station-sprint',
    title: 'Station sprint',
    goal: 'Run in, finish {station} and get out within {par} without blowing up.',
    build(rng) {
      const station = pick(rng, 0, 7),
        parts = stationBlock(station),
        par = parOf(parts, 0.76 + pick(rng, 0, 2) * 0.01);
      return { parts, rules: { failOn: 'blowup', par }, values: { station, par } };
    },
  },
  {
    id: 'negative-split',
    title: 'Negative split',
    goal: 'Run {runs} laps. Make the second half at least 1 second faster than the first.',
    build(rng) {
      const first = pick(rng, 0, 4);
      return {
        parts: Array.from({ length: 4 }, (_, i) => run(first + i)),
        rules: { negativeSplit: 1 },
        values: { runs: 4 },
      };
    },
  },
  {
    id: 'stay-green',
    title: 'Stay out of the red',
    goal: 'Run and finish {stations} within {par}. Never let your heart rate reach 90%.',
    build(rng) {
      const a = pick(rng, 0, 6),
        b = pick(rng, a + 1, 7);
      const parts = [...stationBlock(a), ...stationBlock(b)],
        par = parOf(parts, 0.78);
      return {
        parts,
        rules: { failOn: 'redline', redline: 0.9, par },
        values: { stations: [a, b], par },
      };
    },
  },
  {
    id: 'final-kick',
    title: 'Final kick',
    goal: 'The last two stations and the finish within {par}, with at most one blowup.',
    build() {
      const parts = [...stationBlock(6), ...stationBlock(7)],
        par = parOf(parts, 0.76);
      return { parts, rules: { maxBlowups: 1, par }, values: { stations: [6, 7], par } };
    },
  },
  {
    id: 'tired-legs',
    title: 'Tired legs',
    goal: 'Start at {effort}% heart rate. Run {runs} laps and finish {station} within {par} without blowing up.',
    build(rng) {
      const station = pick(rng, 3, 7),
        effort = 55 + pick(rng, 0, 2) * 5;
      const parts = [run(station - 2), run(station - 1), ...stationBlock(station)],
        par = parOf(parts, 0.8);
      return {
        parts,
        startEffort: effort / 100,
        rules: { failOn: 'blowup', par },
        values: { station, effort, runs: 3, par },
      };
    },
  },
  {
    id: 'roxzone-flow',
    title: 'Roxzone flow',
    goal: 'Three stations back to back, {stations}, within {par} with no blowups.',
    build(rng) {
      const first = pick(rng, 0, 5),
        parts = [0, 1, 2].flatMap((i) => stationBlock(first + i, false)),
        par = parOf(parts, 0.76 + pick(rng, 0, 2) * 0.01);
      return {
        parts,
        rules: { maxBlowups: 0, par },
        values: { stations: [first, first + 1, first + 2], par },
      };
    },
  },
];

export const TEMPLATE_IDS = TEMPLATES.map((template) => template.id);

// The challenge for a UTC day: { id, day, version, seed, template, title, goal, values,
// segments, rules, startEffort }.
export function dailyChallenge(day = utcDay(), version = CHALLENGE_VERSION) {
  const id = challengeId(day),
    seed = hashText(`${id}:v${version}`),
    index = ((dayNumber(day) % TEMPLATES.length) + TEMPLATES.length) % TEMPLATES.length,
    template = TEMPLATES[index],
    built = template.build(seededRng(seed));
  return {
    id,
    day,
    version,
    seed,
    template: template.id,
    title: template.title,
    goal: template.goal,
    values: built.values,
    segments: segmentsFor(built.parts),
    rules: built.rules,
    startEffort: built.startEffort ?? 0,
  };
}

// When the day's challenge opens and closes, as Date objects (the page shows them in local time).
export function challengeWindow(day) {
  const start = new Date(`${day}T00:00:00Z`);
  return { start, end: new Date(start.getTime() + DAY_MS) };
}
