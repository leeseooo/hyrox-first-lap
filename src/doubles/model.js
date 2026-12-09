// Doubles split planner. Two partners run together and take turns at each station.
//   station time = A's work + B's work + switches x handoff, then the station slowdown
//   work         = amount x (the partner's full-volume time / the official total)
// Work is linear in the amount: that is an assumption, and the page says so. "Best" means the
// smallest total inside this model, nothing more. Everything is whole seconds and whole steps.
import { divisions } from '../data/divisions.js';
import { formatDuration, parseDuration } from '../training/model.js';
import {
  PREDICT_DIVISIONS,
  isStoredPrediction,
  latestKmRun,
  matchingEntry,
} from '../predictor/model.js';
import { ALLOW_FULL_SHARE, RULES_VERSION, SPLIT_RULES, unitsOf } from './rules.js';

export const MODEL_VERSION = 1;
export const DOUBLES_DIVISIONS = divisions.filter((division) => division.doubles);
export const PARTNERS = ['a', 'b'];
export const STRATEGIES = ['best', 'even', 'strength', 'short', 'custom'];
export const STATION_IDS = SPLIT_RULES.map((rule) => rule.id);
export const NICK_LIMIT = 20;
export const DEFAULTS = { handoff: 5, roxzone: 360, slow: 0 };
const DAY_SECONDS = 86400;
const EPSILON = 1e-9;

export const DEFAULT_RULES = { allowFullShare: ALLOW_FULL_SHARE, splits: SPLIT_RULES };

const blank = (value) => value === undefined || value === null || String(value).trim() === '';

// m:ss or h:mm:ss only. A bare number is refused so "5" never becomes five seconds.
function readSeconds(value, { min = 1, max = DAY_SECONDS } = {}) {
  if (blank(value)) return undefined;
  if (typeof value === 'number')
    return Number.isInteger(value) && value >= min && value <= max ? value : NaN;
  const text = String(value).trim(),
    seconds = text.includes(':') ? parseDuration(text) : null;
  return seconds !== null && seconds >= min && seconds <= max ? seconds : NaN;
}

// A plain number with a dot or a comma as the decimal mark.
function readNumber(value) {
  if (blank(value)) return undefined;
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  const text = String(value).trim().replace(',', '.');
  return /^\d+(\.\d+)?$/.test(text) ? Number(text) : NaN;
}

// Steps in an amount: 37.5 m of a sled is 3 lanes. NaN when it is not a whole number of steps.
function toUnits(amount, rule) {
  const units = amount / rule.step,
    whole = Math.round(units);
  return Math.abs(units - whole) < EPSILON ? whole : NaN;
}

const amountOf = (units, rule) => Math.round(units * rule.step * 100) / 100;

// Checks the form (or stored inputs). Returns { ok, value } or { ok, errors } where errors maps
// a field name to a short message key. Partner fields are "<field>-a" and "<field>-b", station
// fields "station-<partner>-<id>", "max-<partner>-<id>" and "custom-<id>".
export function validateInputs(input = {}, rules = DEFAULT_RULES) {
  const errors = {},
    division = DOUBLES_DIVISIONS.some((d) => d.id === input.division) ? input.division : null,
    handoff = readNumber(input.handoff),
    roxzone = readSeconds(input.roxzone, { min: 0, max: 3600 }),
    slow = readNumber(input.slow),
    runJoint = readSeconds(input.runJoint, { min: 120, max: 1200 });
  if (!division) errors.division = 'Choose a doubles division.';
  if (handoff === undefined || !Number.isInteger(handoff) || handoff > 60)
    errors.handoff = 'Use whole seconds, 0 to 60.';
  if (roxzone === undefined || Number.isNaN(roxzone)) errors.roxzone = 'Use m:ss, 0:00 to 60:00.';
  if (slow === undefined || Number.isNaN(slow) || slow > 30) errors.slow = 'Use 0 to 30 %.';
  if (Number.isNaN(runJoint)) errors.runJoint = 'Use m:ss between 2:00 and 20:00.';

  const partners = {};
  for (const p of PARTNERS) {
    const nick = String(input[`nick-${p}`] ?? '').trim(),
      run = readSeconds(input[`run-${p}`], { min: 120, max: 1200 }),
      times = {},
      max = {};
    if (nick.length > NICK_LIMIT) errors[`nick-${p}`] = 'Use 20 characters or fewer.';
    if (Number.isNaN(run)) errors[`run-${p}`] = 'Use m:ss between 2:00 and 20:00.';
    for (const rule of rules.splits) {
      const timeName = `station-${p}-${rule.id}`,
        maxName = `max-${p}-${rule.id}`,
        seconds = readSeconds(input[timeName], { min: 30, max: 3600 }),
        limit = readNumber(input[maxName]);
      if (Number.isNaN(seconds)) errors[timeName] = 'Use m:ss between 0:30 and 60:00.';
      else if (seconds !== undefined) times[rule.id] = seconds;
      if (limit === undefined) continue;
      if (Number.isNaN(limit) || limit < rule.step || limit > rule.total)
        errors[maxName] = 'Use at least one step and no more than the station total.';
      else max[rule.id] = limit;
    }
    partners[p] = { ...(nick ? { nick } : {}), ...(run === undefined ? {} : { run }), times, max };
  }

  const custom = {};
  for (const rule of rules.splits) {
    const name = `custom-${rule.id}`,
      amount = readNumber(input[name]);
    if (amount === undefined) continue;
    const units = Number.isNaN(amount) ? NaN : toUnits(amount, rule),
      total = unitsOf(rule),
      low = rules.allowFullShare ? 0 : 1;
    if (Number.isNaN(units) || units < low || units > total - low)
      errors[name] = 'Use a step of this station, from 0 to the station total.';
    else custom[rule.id] = amount;
  }

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      division,
      handoff,
      roxzone,
      slow,
      ...(runJoint === undefined ? {} : { runJoint }),
      partners,
      custom,
    },
  };
}

// Fewest bouts for a split, or null when the per-bout limits make it impossible. Partners
// alternate, so their bout counts differ by one at most, and every bout has at least one step.
export function boutCounts(unitsA, unitsB, capA = Infinity, capB = Infinity) {
  if (unitsA + unitsB === 0) return null;
  if (unitsB === 0) return unitsA <= capA ? { a: 1, b: 0 } : null;
  if (unitsA === 0) return unitsB <= capB ? { a: 0, b: 1 } : null;
  let a = Math.max(1, Math.ceil(unitsA / capA)),
    b = Math.max(1, Math.ceil(unitsB / capB));
  if (a > b + 1) b = a - 1;
  else if (b > a + 1) a = b - 1;
  return a <= unitsA && b <= unitsB ? { a, b } : null;
}

// Spreads units over bouts as evenly as possible, bigger bouts first.
function spread(units, bouts) {
  const base = Math.floor(units / bouts),
    extra = units % bouts;
  return Array.from({ length: bouts }, (_, i) => base + (i < extra ? 1 : 0));
}

// The turn order: whoever has more bouts starts; with equal bouts, whoever does more; with an
// equal split, partner A (a label rule only: it never changes the time).
function boutOrder(unitsA, unitsB, counts, rule) {
  const first =
    counts.a !== counts.b ? (counts.a > counts.b ? 'a' : 'b') : unitsB > unitsA ? 'b' : 'a';
  const sizes = { a: spread(unitsA, counts.a), b: spread(unitsB, counts.b) },
    order = [],
    next = { a: 0, b: 0 };
  let who = first;
  while (order.length < counts.a + counts.b) {
    order.push({ who, amount: amountOf(sizes[who][next[who]], rule) });
    next[who] += 1;
    who = who === 'a' ? 'b' : 'a';
  }
  return order;
}

// One station under one split. `ctx` holds seconds per step and bout limits (in steps).
function stationPlan(rule, unitsA, ctx) {
  const total = unitsOf(rule),
    unitsB = total - unitsA,
    counts = boutCounts(unitsA, unitsB, ctx.capA, ctx.capB),
    base = {
      id: rule.id,
      unitsA,
      amountA: amountOf(unitsA, rule),
      amountB: amountOf(unitsB, rule),
    };
  if (!counts) return { ...base, feasible: false };
  const transitions = counts.a + counts.b - 1,
    work = (unitsA * ctx.stepA + unitsB * ctx.stepB) * (1 + ctx.slow / 100),
    exact = work + transitions * ctx.handoff;
  return {
    ...base,
    feasible: true,
    bouts: boutOrder(unitsA, unitsB, counts, rule),
    transitions,
    exact,
    seconds: Math.round(exact),
  };
}

// Which of two plans for the same station wins. Ties (within floating point) go to fewer
// switches, then the split nearer 50:50, then more work for the faster partner (A when equal).
function better(p, q, ctx) {
  if (!q?.feasible) return Boolean(p.feasible);
  if (!p.feasible) return false;
  if (Math.abs(p.exact - q.exact) > EPSILON) return p.exact < q.exact;
  if (p.transitions !== q.transitions) return p.transitions < q.transitions;
  const dp = Math.abs(2 * p.unitsA - ctx.total),
    dq = Math.abs(2 * q.unitsA - ctx.total);
  if (dp !== dq) return dp < dq;
  return ctx.stepA <= ctx.stepB ? p.unitsA > q.unitsA : p.unitsA < q.unitsA;
}

const range = (total, rules) => (rules.allowFullShare ? [0, total] : [1, total - 1]);
const clamp = (value, [low, high]) => Math.min(high, Math.max(low, value));

// Rounds a share to whole steps. An exact half goes toward 50:50, then to the faster partner.
function roundShare(exact, total, fasterA) {
  const low = Math.floor(exact),
    rest = exact - low;
  if (Math.abs(rest - 0.5) > EPSILON) return Math.round(exact);
  const dLow = Math.abs(2 * low - total),
    dHigh = Math.abs(2 * (low + 1) - total);
  if (dLow !== dHigh) return dLow < dHigh ? low : low + 1;
  return fasterA ? low + 1 : low;
}

// Plans for one station: the five strategies. null when a partner has no time for it.
function planStation(rule, inputs, rules) {
  const a = inputs.partners.a,
    b = inputs.partners.b;
  if (a.times[rule.id] === undefined || b.times[rule.id] === undefined) return null;
  const total = unitsOf(rule),
    bounds = range(total, rules),
    cap = (p) =>
      p.max[rule.id] === undefined ? Infinity : Math.floor(p.max[rule.id] / rule.step + EPSILON),
    ctx = {
      total,
      stepA: (a.times[rule.id] / rule.total) * rule.step,
      stepB: (b.times[rule.id] / rule.total) * rule.step,
      capA: cap(a),
      capB: cap(b),
      handoff: inputs.handoff,
      slow: inputs.slow,
    },
    fasterA = ctx.stepA <= ctx.stepB,
    even = clamp(roundShare(total / 2, total, fasterA), bounds);

  // Bounded search: every allowed split, each with its fewest switches. More switches only add
  // handoff time in this model, so they are never better.
  let best = null;
  for (let units = bounds[0]; units <= bounds[1]; units += 1) {
    const plan = stationPlan(rule, units, ctx);
    if (better(plan, best, ctx)) best = plan;
  }

  // Equal work time: each partner's share is proportional to their speed.
  const strength = clamp(
    roundShare((total * ctx.stepB) / (ctx.stepA + ctx.stepB), total, fasterA),
    bounds,
  );
  const shortUnits = Math.max(1, Math.round(rule.short / rule.step)),
    short = stationPlan(rule, even, {
      ...ctx,
      capA: Math.min(ctx.capA, shortUnits),
      capB: Math.min(ctx.capB, shortUnits),
    }),
    custom = inputs.custom[rule.id] === undefined ? even : toUnits(inputs.custom[rule.id], rule);
  return {
    best,
    even: stationPlan(rule, even, ctx),
    strength: stationPlan(rule, strength, ctx),
    short,
    custom: stationPlan(rule, custom, ctx),
  };
}

// The whole plan. Same inputs always give the same result.
export function planRace(inputs, rules = DEFAULT_RULES) {
  const { a, b } = inputs.partners,
    runPace =
      inputs.runJoint ??
      (a.run !== undefined && b.run !== undefined ? Math.max(a.run, b.run) : undefined),
    runSource = inputs.runJoint !== undefined ? 'joint' : runPace === undefined ? null : 'slower',
    runs = runPace === undefined ? null : runPace * 8,
    perStation = rules.splits.map((rule) => planStation(rule, inputs, rules)),
    missing = [
      ...(runs === null ? ['run'] : []),
      ...rules.splits.filter((_, i) => perStation[i] === null).map((rule) => rule.id),
    ];
  const strategies = Object.fromEntries(
    STRATEGIES.map((name) => {
      const stations = perStation.map((plans) => (plans ? plans[name] : null)),
        feasible = stations.every((plan) => plan === null || plan.feasible),
        work = stations.reduce((sum, plan) => sum + (plan?.feasible ? plan.seconds : 0), 0);
      return [
        name,
        {
          stations,
          feasible,
          total: feasible ? work + (runs ?? 0) + inputs.roxzone : null,
          transitions: stations.reduce((sum, plan) => sum + (plan?.transitions ?? 0), 0),
        },
      ];
    }),
  );
  const diff = (name) =>
    strategies[name].total === null ? null : strategies[name].total - strategies.even.total;
  return {
    complete: missing.length === 0,
    missing,
    runPace: runPace ?? null,
    runSource,
    runs,
    roxzone: inputs.roxzone,
    strategies,
    diffs: Object.fromEntries(STRATEGIES.map((name) => [name, diff(name)])),
  };
}

// Doubles use the singles loads of the same sex; mixed uses the men's. A logged session or a
// saved estimate counts only when its singles division has exactly the same loads.
const LOAD_KEYS = ['push', 'pull', 'carry', 'bag', 'ball'];
export function singlesFor(doublesId) {
  const team = DOUBLES_DIVISIONS.find((d) => d.id === doublesId);
  if (!team) return null;
  return PREDICT_DIVISIONS.find((s) => LOAD_KEYS.every((key) => s[key] === team[key])) ?? null;
}

const newestFirst = (a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''));
const inRange = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

// Partner A from this device: { run, stations: { id: { seconds, from, date } } }. The training
// log comes first; the newest saved estimate with the same loads fills what the log does not.
export function prefillA(entries, predictions, doublesId) {
  const singles = singlesFor(doublesId),
    found = { run: null, stations: {} };
  if (!singles) return found;
  const run = latestKmRun(entries);
  if (run) found.run = { seconds: run.time, from: 'log', date: run.date };
  for (const id of STATION_IDS) {
    const entry = matchingEntry(entries, id, singles.id);
    if (entry) found.stations[id] = { seconds: entry.time, from: 'log', date: entry.date };
  }
  const estimate = predictions
    .filter((row) => isStoredPrediction(row) && row.division === singles.id)
    .sort(newestFirst)[0];
  if (!estimate) return found;
  const date = String(estimate.createdAt).slice(0, 10),
    saved = estimate.inputs;
  if (!found.run && inRange(saved.run, 120, 1200))
    found.run = { seconds: saved.run, from: 'estimate', date };
  for (const id of STATION_IDS)
    if (!found.stations[id] && inRange(saved.stations?.[id], 30, 3600))
      found.stations[id] = { seconds: saved.stations[id], from: 'estimate', date };
  return found;
}

// A saved plan. It keeps its own inputs and result, so later edits never change it.
export function snapshot(inputs, result) {
  const best = result.strategies.best;
  return {
    modelVersion: MODEL_VERSION,
    rulesVersion: RULES_VERSION,
    inputs,
    result: {
      complete: result.complete,
      missing: result.missing,
      best: best.total,
      even: result.strategies.even.total,
      diff: result.diffs.best,
      splits: Object.fromEntries(
        best.stations.filter(Boolean).map((plan) => [plan.id, plan.amountA]),
      ),
    },
  };
}

const isWhole = (value) => Number.isInteger(value) && value >= 0;
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// A saved plan the page can trust.
export function isStoredDoublesPlan(row) {
  const result = row?.result;
  return (
    typeof row?.id === 'string' &&
    row.id !== '' &&
    typeof row.createdAt === 'string' &&
    Number.isInteger(row.modelVersion) &&
    Number.isInteger(row.rulesVersion) &&
    isObject(row.inputs) &&
    DOUBLES_DIVISIONS.some((d) => d.id === row.inputs.division) &&
    typeof result?.complete === 'boolean' &&
    Array.isArray(result.missing) &&
    isWhole(result.best) &&
    isWhole(result.even) &&
    result.best <= result.even &&
    result.diff === result.best - result.even &&
    isObject(result.splits) &&
    Object.values(result.splits).every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0)
  );
}

// Text for sharing: the division, the time and the gain over 50:50. No names, no splits.
export function shareParts(row) {
  return {
    division: DOUBLES_DIVISIONS.find((d) => d.id === row.inputs.division)?.label ?? '',
    best: formatDuration(row.result.best),
    gain: formatDuration(-row.result.diff),
    complete: row.result.complete,
  };
}

export const splitRule = (id) => SPLIT_RULES.find((rule) => rule.id === id);
