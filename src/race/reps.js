// What a lane judge says, as pure functions of the station clock. Nothing here touches the race
// state: the renderer reads phaseTime and progress and asks. A stroke is one visible cycle of
// exercisePose; the judge reacts to each finished stroke, and some of them are called no rep.
import { stations } from '../data/stations.js';

const clamp = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));

// Per station: the period of one stroke in exercisePose (seconds of its clock) and the fraction
// of the stroke at which a rep is complete (the catch, the landing, the stand).
export const STROKES = [
  { period: 0.98, done: 0.52 }, // SkiErg: end of the pull
  { period: 1.4, done: 0.5 }, // sled push: two steps
  { period: 1.25, done: 0.6 }, // sled pull: end of the hand over hand
  { period: 1.8, done: 0.95 }, // burpee broad jump: the landing
  { period: 1.9, done: 0.53 }, // rowing: the finish of the drive
  { period: 1.57, done: 0.5 }, // farmers carry: two steps
  { period: 1.6, done: 0.91 }, // sandbag lunge: back to standing
  { period: 1.45, done: 0.95 }, // wall ball: the catch
];

// Stations whose judge says a running count, and what it counts to: the HUD target in the HUD's
// own unit (burpee broad jumps and lunges are meters there, wall balls are reps), so a call never
// reads differently from the number on screen. The others show quarter marks instead.
export const REP_TOTALS = Object.fromEntries([3, 6, 7].map((i) => [i, stations[i].target]));

// The words for a count: meter stations carry the unit like the quarter marks do ("12 M"), reps are bare.
export const countLabel = (index, count) =>
  stations[index].unit === 'm' ? `${count} M` : String(count);

// How long a call stays up, in seconds of the stroke clock.
export const CALL_WINDOW = 1.0;
export const NO_REP_WINDOW = 1.6;

// The fixed seed of the schedule: every start of the race gets the same calls.
export const SEED = 0x7a31;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// exercisePose runs its strokes on this clock (a little faster than phaseTime, slowing with progress).
export const strokeClock = (phaseTime, progress) =>
  phaseTime * 1.04 * (1 - 0.055 * clamp(progress));

// Strokes of a whole station.
export function strokeTotal(index) {
  const { period, done } = STROKES[index],
    u = strokeClock(stations[index].duration, 1) / period;
  return Math.max(1, Math.floor(u) + (u - Math.floor(u) >= done ? 1 : 0));
}

// How many strokes are complete at this moment, and for how long ago the last one finished (in
// seconds of the stroke clock, Infinity before the first).
export function strokesDone(index, phaseTime, progress) {
  const { period, done } = STROKES[index],
    t = strokeClock(Math.max(0, phaseTime), progress),
    u = t / period,
    k = Math.floor(u),
    n = Math.min(strokeTotal(index), k + (u - k >= done ? 1 : 0));
  return { n, since: n > 0 ? t - (n - 1 + done) * period : Infinity, total: strokeTotal(index) };
}

// The strokes called no rep for one athlete of one station: one or two, never the first or last
// stroke, never two in a row. who is 0 for the player, a field athlete's id otherwise.
export function noRepStrokes(index, who, total) {
  const rand = mulberry32(SEED + index * 7919 + who * 104729),
    want = rand() < 0.5 ? 1 : 2,
    picks = new Set();
  for (let tries = 0; picks.size < want && tries < 24; tries++) {
    const k = 2 + Math.floor(rand() * (total - 2));
    if (k >= total || picks.has(k) || picks.has(k - 1) || picks.has(k + 1)) continue;
    picks.add(k);
  }
  return picks;
}

// The count a judge says on a counted station: the same number the HUD shows (floor of progress times the
// target), so a call never disagrees with the screen. A no rep changes nothing here and nothing in the
// race: the call is only drawn. Null on the stations judged by distance.
export function countAt(index, progress) {
  const total = REP_TOTALS[index];
  return total ? Math.min(total, Math.floor(clamp(progress) * total + 1e-9)) : null;
}

// Quarter marks of a distance station and the text a judge shows when one passes.
const QUARTERS = [0.25, 0.5, 0.75];
export function milestone(index, progress) {
  const station = stations[index];
  if (REP_TOTALS[index] || station.unit !== 'm') return null;
  for (let k = QUARTERS.length - 1; k >= 0; k--)
    if (progress >= QUARTERS[k]) {
      // Game seconds since the mark, with progress running over the station's duration.
      const since = (progress - QUARTERS[k]) * station.duration;
      return { text: `${Math.round(station.target * QUARTERS[k])} M`, since, mark: k };
    }
  return null;
}

// What the judge of station `index` does for this athlete right now:
//   stroke   { n, total, since }   the last completed stroke
//   noRep    this stroke was called no rep
//   count    the number to say now (rep stations), or null
//   distance a quarter mark that just passed (distance stations), or null
export function judgeCall(index, who, phaseTime, progress) {
  const stroke = strokesDone(index, phaseTime, progress),
    bad = stroke.n > 0 && noRepStrokes(index, who, stroke.total).has(stroke.n),
    mark = milestone(index, progress);
  return {
    stroke,
    noRep: bad,
    count: countAt(index, progress),
    distance: mark && mark.since < CALL_WINDOW + 0.4 ? mark : null,
  };
}
