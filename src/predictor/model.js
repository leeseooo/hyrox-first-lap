// Race time estimate from the person's own numbers. Everything is whole seconds.
//   total = 8 run splits + 8 station splits + Roxzone + penalty
// Three scenarios (optimistic, base, conservative) come only from the assumptions the person
// can see and edit. They are not a confidence interval and make no claim about accuracy.
import { divisions } from '../data/divisions.js';
import { stations } from '../data/stations.js';
import { formatDuration, parseDuration } from '../training/model.js';

export const MODEL_VERSION = 1;
export const SCENARIOS = ['optimistic', 'base', 'conservative'];
const DAY_SECONDS = 86400;

// Singles only: a doubles team shares the stations, which is the doubles planner's job.
export const PREDICT_DIVISIONS = divisions.filter((division) => !division.doubles);

const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
// The load each station uses in a division, by race order. null when there is none.
const LOAD_KEYS = [null, 'push', 'pull', null, null, 'carry', 'bag', 'ball'];

// The eight stations with the exact race condition for a division.
export function raceStations(divisionId) {
  const division = PREDICT_DIVISIONS.find((d) => d.id === divisionId);
  return stations.map((station, index) => ({
    id: slug(station.name),
    label: station.name,
    target: station.target,
    unit: station.unit,
    load: division && LOAD_KEYS[index] ? division[LOAD_KEYS[index]] : null,
  }));
}

export const STATION_IDS = stations.map((station) => slug(station.name));

// Assumption defaults. Each row is [optimistic, base, conservative].
export const DEFAULT_ASSUMPTIONS = {
  fatigue: [1, 3, 5], // % slower for each run after the first
  roxzone: [240, 360, 480], // seconds for all transitions together
  stationSlow: [0, 5, 10], // % slower on race day than the logged station time
};

const blank = (value) => value === undefined || value === null || String(value).trim() === '';

function readSeconds(value, { min = 1, max = DAY_SECONDS } = {}) {
  if (blank(value)) return undefined;
  const seconds =
    typeof value === 'number' ? (Number.isInteger(value) ? value : NaN) : parseDuration(value);
  return seconds !== null && seconds >= min && seconds <= max ? seconds : NaN;
}

function readPercent(value, max) {
  if (blank(value)) return NaN;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 && number <= max ? number : NaN;
}

const ordered = ([a, b, c]) => a <= b && b <= c;

// Checks the form (or stored inputs). Returns { ok, value } or { ok, errors } where errors
// maps a field name to a short message key. Station fields are named "station-<id>".
export function validateInputs(input = {}) {
  const errors = {},
    division = PREDICT_DIVISIONS.some((d) => d.id === input.division) ? input.division : null,
    goal = readSeconds(input.goal),
    run = readSeconds(input.run, { min: 120, max: 1200 }),
    penalty = blank(input.penalty) ? 0 : readSeconds(input.penalty, { min: 0, max: 3600 }),
    station = {};
  if (!division) errors.division = 'Choose a singles division.';
  if (Number.isNaN(goal)) errors.goal = 'Use h:mm:ss, for example 1:29:00.';
  if (Number.isNaN(run)) errors.run = 'Use m:ss between 2:00 and 20:00.';
  if (Number.isNaN(penalty)) errors.penalty = 'Use m:ss, 0 to 60:00.';
  for (const id of STATION_IDS) {
    const seconds = readSeconds(input[`station-${id}`], { max: 3600 });
    if (Number.isNaN(seconds)) errors[`station-${id}`] = 'Use m:ss, up to 60:00.';
    else if (seconds !== undefined) station[id] = seconds;
  }
  const assumptions = {};
  for (const [name, read, message] of [
    ['fatigue', (v) => readPercent(v, 30), 'Use 0 to 30 %, smallest first.'],
    ['roxzone', (v) => readSeconds(v, { min: 0, max: 3600 }), 'Use m:ss, smallest first.'],
    ['stationSlow', (v) => readPercent(v, 50), 'Use 0 to 50 %, smallest first.'],
  ]) {
    const row = SCENARIOS.map((scenario) => read(input[`${name}-${scenario}`]));
    if (row.some((v) => v === undefined || Number.isNaN(v)) || !ordered(row))
      errors[`${name}-base`] = message;
    else assumptions[name] = row;
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      division,
      ...(goal === undefined ? {} : { goal }),
      ...(run === undefined ? {} : { run }),
      penalty,
      stations: station,
      assumptions,
    },
  };
}

// One scenario: whole-second splits from the inputs. Unknown parts are null.
function scenario(inputs, index) {
  const { run, stations: logged, assumptions, penalty } = inputs,
    fatigue = assumptions.fatigue[index] / 100,
    slow = assumptions.stationSlow[index] / 100;
  const runs = Array.from({ length: 8 }, (_, i) =>
      run === undefined ? null : Math.round(run * (1 + fatigue * i)),
    ),
    stationSplits = STATION_IDS.map((id) =>
      logged[id] === undefined ? null : Math.round(logged[id] * (1 + slow)),
    ),
    roxzone = assumptions.roxzone[index],
    known = [...runs, ...stationSplits].filter((v) => v !== null);
  return {
    runs,
    stations: stationSplits,
    roxzone,
    penalty,
    total: known.reduce((sum, v) => sum + v, 0) + roxzone + penalty,
  };
}

// Splits `gap` seconds over the segments in proportion to their size. Whole seconds that add
// up to the gap exactly; leftover seconds go to the largest remainders, earlier segment first.
export function shareCut(segments, gap) {
  const total = segments.reduce((sum, s) => sum + s.seconds, 0);
  if (gap <= 0 || total <= 0) return [];
  const exact = segments.map((s) => (gap * s.seconds) / total),
    cuts = exact.map(Math.floor);
  let left = gap - cuts.reduce((a, b) => a + b, 0);
  const order = exact
    .map((value, index) => ({ index, rest: value - Math.floor(value) }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index);
  for (const { index } of order) {
    if (left <= 0) break;
    cuts[index] += 1;
    left -= 1;
  }
  return segments
    .map((s, index) => ({ id: s.id, kind: s.kind, cut: cuts[index] }))
    .filter((s) => s.cut > 0)
    .sort(
      (a, b) =>
        b.cut - a.cut ||
        segments.findIndex((s) => s.id === a.id) - segments.findIndex((s) => s.id === b.id),
    );
}

// The whole estimate. Same inputs always give the same result.
export function predict(inputs) {
  const [optimistic, base, conservative] = SCENARIOS.map((_, i) => scenario(inputs, i)),
    missing = [
      ...(inputs.run === undefined ? ['run'] : []),
      ...STATION_IDS.filter((id) => inputs.stations[id] === undefined),
    ];
  // The 17 segments of the base scenario: runs 1 to 8, stations, Roxzone (all transitions).
  const segments = [
    ...base.runs.map((seconds, i) => ({ id: `run-${i + 1}`, kind: 'run', seconds })),
    ...base.stations.map((seconds, i) => ({ id: STATION_IDS[i], kind: 'station', seconds })),
    { id: 'roxzone', kind: 'roxzone', seconds: base.roxzone },
  ];
  const known = segments.filter((s) => s.seconds !== null),
    biggest = known.reduce((top, s) => (!top || s.seconds > top.seconds ? s : top), null),
    complete = missing.length === 0,
    gap = inputs.goal === undefined ? null : base.total - inputs.goal;
  return {
    complete,
    missing,
    scenarios: { optimistic, base, conservative },
    segments,
    biggest,
    goalDiff: complete ? gap : null,
    // Only a complete estimate above the goal gets a cut plan.
    cut: complete && gap > 0 ? shareCut(known, gap) : [],
    cutPercent: complete && gap > 0 ? Math.round((gap / base.total) * 1000) / 10 : 0,
  };
}

// The newest training entry that matches the race condition exactly: same exercise, the race
// distance or reps, and the division's load when the station has one. Nothing is converted.
export function matchingEntry(entries, stationId, divisionId) {
  const station = raceStations(divisionId).find((s) => s.id === stationId);
  if (!station) return null;
  const amount = station.unit === 'reps' ? 'reps' : 'distance';
  return (
    entries
      .filter(
        (e) =>
          e.exercise === stationId &&
          e.time !== undefined &&
          e[amount] === station.target &&
          (station.load === null ? !e.weight : e.weight === station.load),
      )
      .sort(newestFirst)[0] ?? null
  );
}

const newestFirst = (a, b) =>
  b.date.localeCompare(a.date) ||
  String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''));

// The newest 1 km run. A longer run is never used as a race run split.
export function latestKmRun(entries) {
  return (
    entries
      .filter((e) => e.exercise === 'run' && e.distance === 1000 && e.time !== undefined)
      .sort(newestFirst)[0] ?? null
  );
}

// The newest 5 km run, shown only as a hint with its pace per km.
export function latestFiveKm(entries) {
  const entry = entries
    .filter((e) => e.exercise === 'run' && e.distance === 5000 && e.time !== undefined)
    .sort(newestFirst)[0];
  return entry ? { entry, pace: Math.round(entry.time / 5) } : null;
}

// Form values filled from the log: { run, stations: { id: entry } }.
export function prefill(entries, divisionId) {
  return {
    run: latestKmRun(entries),
    stations: Object.fromEntries(
      STATION_IDS.map((id) => [id, matchingEntry(entries, id, divisionId)]),
    ),
  };
}

// A saved estimate. It keeps its own inputs and result, so later log changes never touch it.
export function snapshot(inputs, result) {
  const { optimistic, base, conservative } = result.scenarios;
  return {
    modelVersion: MODEL_VERSION,
    division: inputs.division,
    inputs,
    result: {
      complete: result.complete,
      missing: result.missing,
      optimistic: optimistic.total,
      base: base.total,
      conservative: conservative.total,
      ...(inputs.goal === undefined ? {} : { goal: inputs.goal }),
    },
  };
}

const isWhole = (value) => Number.isInteger(value) && value >= 0;

// A saved estimate the page can trust.
export function isStoredPrediction(row) {
  const result = row?.result;
  return (
    typeof row?.id === 'string' &&
    row.id !== '' &&
    Number.isInteger(row.modelVersion) &&
    PREDICT_DIVISIONS.some((d) => d.id === row.division) &&
    row.inputs !== null &&
    typeof row.inputs === 'object' &&
    typeof result?.complete === 'boolean' &&
    Array.isArray(result.missing) &&
    isWhole(result.optimistic) &&
    isWhole(result.base) &&
    isWhole(result.conservative) &&
    result.optimistic <= result.base &&
    result.base <= result.conservative &&
    (result.goal === undefined || isWhole(result.goal))
  );
}

// Text for sharing: the division and the range, nothing personal.
export function shareParts(row) {
  return {
    division: PREDICT_DIVISIONS.find((d) => d.id === row.division)?.label ?? row.division,
    base: formatDuration(row.result.base),
    low: formatDuration(row.result.optimistic),
    high: formatDuration(row.result.conservative),
    complete: row.result.complete,
  };
}

export const stationLabel = (id) => stations.find((s) => slug(s.name) === id)?.name ?? id;
