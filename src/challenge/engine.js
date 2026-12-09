// A short slice of the race, played with the race's own pacing rules. It reuses the pure parts
// of the race engine (pacing.js, course.js) and none of its page code, so the race page, its
// renderer and its saved bests stay exactly as they are. Everything here is plain data in and
// out: the page calls stepRun once a frame, tests call it with a scripted hold.
import { segmentFor } from '../race/course.js';
import { createPacing, speedOf, stepPacing } from '../race/pacing.js';
import { stations } from '../data/stations.js';

// parts: [{ mode: 'run' | 'enter' | 'workout' | 'exit' | 'finish', station }] in play order.
// station is the index (0..7) the segment belongs to, as in the race.
export function segmentsFor(parts) {
  return parts.map(({ mode, station }) => ({
    ...segmentFor(mode, station, false),
    station,
    name: stations[station].name,
  }));
}

// Seconds the slice takes when nobody holds: the floor of effort, the ceiling of time.
export function restSeconds(segments) {
  return segments.reduce((total, segment) => total + segment.length, 0);
}

// challenge.rules: failOn (null, 'blowup' or 'redline') and redline decide when a run stops
// early; par, maxBlowups and negativeSplit (seconds) are judged at the end.
export function createRun(challenge) {
  return {
    segment: 0,
    phaseTime: 0,
    // Seconds since the first hold, and the challenge clock (every segment here is clocked).
    time: 0,
    clock: 0,
    splits: [],
    maxEffort: challenge.startEffort ?? 0,
    sim: { ...createPacing(), effort: challenge.startEffort ?? 0 },
    started: false,
    // null while playing, then 'finished' (crossed the end) or 'failed' (a rule ended it).
    end: null,
  };
}

// One frame. holding: whether the hold control is down. dt: seconds, capped by the caller (the
// page caps it at 0.05 s, so below 20 frames a second the run and its clock slow down together
// instead of jumping). The run starts on the first hold and then keeps moving at the easing
// pace, like the race.
export function stepRun(run, challenge, { holding, dt }) {
  if (run.end) return run;
  if (!run.started && !holding) return run;
  const segment = challenge.segments[run.segment],
    sim = stepPacing(run.sim, { holding, segment, dt }),
    next = {
      ...run,
      started: true,
      sim,
      time: run.time + dt,
      clock: run.clock + dt,
      phaseTime: run.phaseTime + dt * speedOf(sim.pace),
      maxEffort: Math.max(run.maxEffort, sim.effort),
      splits: run.splits,
    };
  const { failOn, redline = 0.9 } = challenge.rules;
  if (
    (failOn === 'blowup' && sim.blowups > run.sim.blowups) ||
    (failOn === 'redline' && sim.effort >= redline)
  )
    return { ...next, end: 'failed' };
  if (next.phaseTime >= segment.length) {
    next.splits = [...run.splits, next.clock];
    next.segment = run.segment + 1;
    // Progress past the end of a segment carries into the next one.
    next.phaseTime -= segment.length;
    if (next.segment >= challenge.segments.length) next.end = 'finished';
  }
  return next;
}

// How far through the whole slice the run is, 0 to 1, for the progress bar.
export function overallProgress(run, challenge) {
  const total = restSeconds(challenge.segments),
    done = restSeconds(challenge.segments.slice(0, run.segment)),
    current = challenge.segments[run.segment];
  const inside = current ? Math.min(run.phaseTime, current.length) : 0;
  return Math.min(1, (done + inside) / total);
}

// Seconds each segment took, from the split clock times.
export function segmentTimes(run) {
  return run.splits.map((t, i) => t - (i ? run.splits[i - 1] : 0));
}

// A time as the page shows it (tenths). Display, saving and the par check all use this, so two
// times that look the same are judged the same.
export const roundTime = (seconds) => Math.round(seconds * 10) / 10;

// The outcome of an ended run: { end, success, time, blowups, maxEffort, reason }. time is
// rounded with roundTime. reason is the English key of the rule that was missed, or null.
export function judge(run, challenge) {
  const base = {
    end: run.end,
    time: roundTime(run.clock),
    blowups: run.sim.blowups,
    maxEffort: run.maxEffort,
  };
  if (run.end !== 'finished')
    return {
      ...base,
      success: false,
      reason:
        run.end === 'failed'
          ? challenge.rules.failOn === 'redline'
            ? 'You touched the red line.'
            : 'You blew up.'
          : 'You stopped before the end.',
    };
  const { par, maxBlowups, negativeSplit } = challenge.rules;
  if (par !== undefined && base.time > par)
    return { ...base, success: false, reason: 'Slower than the target time.' };
  if (maxBlowups !== undefined && run.sim.blowups > maxBlowups)
    return { ...base, success: false, reason: 'Too many blowups.' };
  if (negativeSplit) {
    const times = segmentTimes(run),
      half = times.length / 2,
      sum = (list) => list.reduce((a, b) => a + b, 0);
    if (sum(times.slice(0, half)) - sum(times.slice(half)) < negativeSplit)
      return { ...base, success: false, reason: 'The second half was not faster.' };
  }
  return { ...base, success: true, reason: null };
}
