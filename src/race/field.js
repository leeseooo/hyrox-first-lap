// The other runners of the race. Pure and seeded: the same seed and time give the same field, and
// every position comes from the pose.js course (run lap, station poses, travel routes), only moved
// sideways so nobody stands in the player's own lane. Rendering lives in src/render/field.js.
import { coursePlan } from './course.js';
import { ease, exercisePose, layout, makeRoute, participantPose } from './pose.js';

export const FIELD_MIN = 8;
export const FIELD_MAX = 14;
// Shirt colours of the field (never yellow, see docs/art-bible.md) and the skin tones they pick from.
export const SHIRTS = ['#2f5f8a', '#a33b32', '#2f7a6b', '#6a4c93', '#d2d2cd', '#c9722e'];
export const SKINS = ['light', 'medium', 'tan', 'deep', 'dark'];
// Stations are 8 m apart; a neighbour lane sits half way between two stations.
export const LANE_GAP = 4;
// Seconds a finisher stays in the finish pen before leaving the picture.
export const LINGER = 25;

const SLOTS = 9;
const MARGIN = 1;
const MAX_WAIT = 600;
const LAP = 280;
// Hip stride in rad per second of pose time, as render/bodyplan.js runs the legs.
const STRIDE = 5.4;
const CADENCE = 0.9;
const slotX = (slot) => -32 + slot * 8;

const PLAN = coursePlan(false).filter((seg) => seg.mode !== 'celebrate');

// mulberry32: a small seeded generator.
export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(list, rand) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// Rigid moves of a pose: along the world axes, or to the athlete's right.
export function shiftPose(pose, dx, dz) {
  const out = { ...pose, root: [...pose.root], eye: [...pose.eye] };
  out.root[0] += dx;
  out.eye[0] += dx;
  out.root[2] += dz;
  out.eye[2] += dz;
  if (pose.sledZ !== undefined) out.sledZ += dz;
  for (const key of ['ball', 'cup'])
    if (pose[key]) {
      out[key] = [...pose[key]];
      out[key][0] += dx;
      out[key][2] += dz;
    }
  return out;
}
export const lateral = (pose, side) =>
  shiftPose(pose, side * Math.cos(pose.yaw), -side * Math.sin(pose.yaw));

const base = (phase, progress, phaseTime) => ({
  phase,
  progress,
  phaseTime,
  reduced: false,
  profile: {},
});
const runPose = (i, p, time) => exercisePose({ ...base(i * 2, p, time), mode: 'run' });
const workPose = (i, p, time) => exercisePose({ ...base(i * 2 + 1, p, time), mode: 'workout' });

// The route of one travel segment, built like main.js does it (travelKnots there is private).
function travel(kind, i, from, to, away = -1) {
  const [fx, , fz] = from.eye;
  let knots;
  if (kind === 'enter') {
    const x = to.eye[0];
    knots = [
      [fx, fz],
      [x, fz],
      [x, 20],
      [x, to.eye[2]],
    ];
  } else if (kind === 'finish')
    knots = [
      [fx, fz],
      [fx + 3, fz],
      [to.eye[0], fz],
      [to.eye[0], to.eye[2]],
    ];
  else
    knots = [
      [fx, fz],
      [fx + away * 2, fz],
      [fx + away * 2, 21],
      [to.eye[0], 21],
      [to.eye[0], to.eye[2]],
    ];
  return makeRoute(from, to, knots);
}

// A runner's arms swing at the sides, elbows bent, against the legs. The first-person run pose holds
// the hands out in front, which reads as a zombie from outside.
function swing(pose, t) {
  return [-1, 1].map((side) => {
    const forward = Math.sin(t * STRIDE) * side;
    return [
      side * 0.25,
      pose.shoulderY - 0.46 + 0.09 * Math.max(0, forward),
      0.05 - 0.36 * forward,
    ];
  });
}

function overlaps(events, from, to) {
  return events.some((e) => !(to + MARGIN <= e.start || from - MARGIN >= e.end));
}

// One athlete's whole race as a list of timed segments.
function schedule(a, slots, rand) {
  const segs = [];
  let t = a.delay;
  for (let i = 0; i < 8; i++) {
    const [run, enter, work, leave] = PLAN.slice(i * 4, i * 4 + 4),
      factor = (spread) => 1 + spread * (2 * rand() - 1),
      paceRun = a.pace * factor(0.05),
      paceWork = Math.max(0.5, a.pace * a.strength[i] * factor(0.04)),
      paceMove = a.pace * factor(0.04),
      p0 = i === 0 ? a.row / LAP : 0,
      runTime = (run.length * (1 - p0)) / paceRun,
      enterTime = enter.length / paceMove,
      workTime = work.length / paceWork,
      leaveTime = leave.length / paceMove;
    // A free neighbour lane, waiting out a busy one by running a little slower.
    const choices =
      i === 7
        ? [{ slot: 8, dx: LANE_GAP }]
        : shuffle(
            [
              { slot: i, dx: -LANE_GAP },
              { slot: i + 1, dx: LANE_GAP },
            ],
            rand,
          );
    let pick = null,
      wait = 0;
    while (!pick && wait < MAX_WAIT) {
      const from = t + runTime + wait + enterTime * 0.4,
        to = t + runTime + wait + enterTime + workTime + leaveTime * 0.5;
      pick = choices.find((c) => !overlaps(slots[c.slot], from, to));
      if (!pick) wait += 0.5;
    }
    pick ||= choices[0];
    const runEnd = t + runTime + wait,
      workStart = runEnd + enterTime,
      workEnd = workStart + workTime,
      end = workEnd + leaveTime,
      dx = pick.dx;
    slots[pick.slot].push({
      start: runEnd + enterTime * 0.4,
      end: workEnd + leaveTime * 0.5,
      workStart,
      workEnd,
      station: i,
      athlete: a.id,
    });
    const last = i === 7,
      runEndPose = lateral(runPose(i, 1, run.length), a.lateral),
      workStartPose = shiftPose(workPose(i, 0, 0), dx, 0),
      workEndPose = shiftPose(workPose(i, 1, work.length), dx, 0);
    let exitTo;
    if (last) {
      // The finish chute: two columns beside the player's own finish spot, one row behind another.
      const side = Math.sign(a.lateral) || 1,
        x = 40 + side * (0.9 + 0.1 * Math.abs(a.lateral)),
        z = -24 + 0.95 * a.rank;
      exitTo = { ...runPose(0, 0, 0), root: [x, 0, z], eye: [x, 1.68, z], yaw: 0, pitch: -0.05 };
    } else exitTo = lateral(runPose(i + 1, 0, 0), a.lateral);
    segs.push(
      { kind: 'run', station: i, start: t, end: runEnd, length: run.length, p0, lat: a.lateral },
      {
        kind: 'enter',
        station: i,
        start: runEnd,
        end: workStart,
        length: enter.length,
        route: travel('enter', i, runEndPose, workStartPose),
      },
      { kind: 'workout', station: i, start: workStart, end: workEnd, length: work.length, dx },
      {
        kind: last ? 'finish' : 'exit',
        station: i,
        start: workEnd,
        end,
        length: leave.length,
        route: travel(last ? 'finish' : 'exit', i, workEndPose, exitTo, Math.sign(dx)),
      },
    );
    t = end;
  }
  return segs;
}

// A field of `count` athletes for one race. Slow and fast ones mix, so some are always ahead of
// and some behind a player at any pace, and the gaps open up the longer the race runs.
export function buildField(seed = 1, count = 12) {
  const rand = random(seed),
    n = Math.max(FIELD_MIN, Math.min(FIELD_MAX, count)),
    ranks = shuffle(
      Array.from({ length: n }, (_, k) => k),
      rand,
    ),
    // Lines beside the player's own track, none closer than 1.2 m.
    lines = shuffle(
      Array.from({ length: n }, (_, k) => (k % 2 ? 1 : -1) * (1.2 + Math.floor(k / 2) * 0.55)),
      rand,
    ),
    bibs = shuffle(
      Array.from({ length: 90 }, (_, k) => 110 + k * 7),
      rand,
    ),
    slots = Array.from({ length: SLOTS }, () => []),
    athletes = [];
  for (let id = 0; id < n; id++) {
    const a = {
      id,
      bib: bibs[id],
      shirt: Math.floor(rand() * SHIRTS.length),
      skin: SKINS[Math.floor(rand() * SKINS.length)],
      lateral: lines[id],
      rank: id % 6,
      delay: (id % 3) * 0.8 + rand() * 0.2,
      row: -5 + rand() * 10,
      pace: 0.66 + (0.42 * (ranks[id] + 0.5 + (rand() - 0.5) * 0.6)) / n,
      strength: Array.from({ length: 8 }, () => 1 + 0.12 * (2 * rand() - 1)),
    };
    a.segs = schedule(a, slots, rand);
    a.finish = a.segs.at(-1).end;
    athletes.push(a);
  }
  for (const list of slots) list.sort((p, q) => p.start - q.start);
  return { seed, athletes, slots };
}

function segmentAt(a, t) {
  const { segs } = a;
  if (t <= segs[0].start) return [segs[0], 0];
  let lo = 0,
    hi = segs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (segs[mid].start <= t) lo = mid;
    else hi = mid - 1;
  }
  const seg = segs[lo];
  return [seg, Math.min(1, (t - seg.start) / (seg.end - seg.start))];
}

// Segments done plus the part of the current one: never goes down as t goes up.
export function progressAt(a, t) {
  const [seg, q] = segmentAt(a, t);
  return a.segs.indexOf(seg) + q;
}

// Where athlete a is at time t, or null once they have left the finish pen.
export function stateAt(a, t) {
  if (t > a.finish + LINGER) return null;
  const [seg, q] = segmentAt(a, t),
    i = seg.station,
    // Runners keep their own stride however long a queue held them back.
    phaseTime = seg.kind === 'run' ? Math.max(0, t - seg.start) * CADENCE : q * seg.length;
  let pose;
  if (seg.kind === 'run') {
    const p = seg.p0 + (1 - seg.p0) * q;
    pose = lateral(runPose(i, p, phaseTime), seg.lat);
    pose.hands = swing(pose, phaseTime);
  } else if (seg.kind === 'workout') pose = shiftPose(workPose(i, q, phaseTime), seg.dx, 0);
  else {
    pose = participantPose({
      ...base(i * 2 + 1, q, phaseTime),
      mode: seg.kind,
      route: seg.route,
    });
    // Swap the first-person running hands of the travel pose for the swinging ones, as much as the
    // pose runs (it blends them with the hands at either end of the route).
    const w = ease(q / 0.15) * (1 - ease((q - 0.85) / 0.15)),
      y = pose.eye[1],
      step = phaseTime * 10.8,
      own = swing(pose, phaseTime);
    pose.hands = pose.hands.map((hand, j) => {
      const side = j ? 1 : -1,
        held = [
          side * 0.29,
          y - 0.46 + Math.sin(step * 0.5 + side * Math.PI) * 0.1,
          -0.63 + Math.sin(step * 0.5 + side * Math.PI) * 0.15,
        ];
      return hand.map((v, k) => v + w * (own[j][k] - held[k]));
    });
  }
  // Finished: the arms hang loose.
  if (t >= a.finish) pose.hands = [-1, 1].map((side) => [side * 0.27, pose.shoulderY - 0.72, 0.04]);
  return {
    athlete: a,
    pose,
    mode: seg.kind,
    station: i,
    q,
    time: phaseTime,
    standing: t >= a.finish,
  };
}

export function fieldAt(field, t) {
  return field.athletes.map((a) => stateAt(a, t));
}

// What stands in neighbour lane `slot` at time t: the station of the latest athlete to arrive there
// and whether they are working it, or null while nobody has come yet.
export function slotAt(field, slot, t) {
  let found = null;
  for (const e of field.slots[slot]) if (e.start <= t) found = e;
  if (!found) return null;
  const { station, workStart, workEnd } = found,
    work = PLAN[station * 4 + 2].length,
    state = t < workStart ? 'idle' : t < workEnd ? 'active' : 'settled',
    q = state === 'active' ? (t - workStart) / (workEnd - workStart) : state === 'idle' ? 0 : 1;
  return {
    slot,
    station,
    state,
    q,
    time: q * work,
    x: slotX(slot),
    dx: slotX(slot) - layout[station][0],
  };
}

// Where a player who jumped in at (phase, mode, progress) would be on the nominal course, in seconds
// of field time: the segment lengths so far, run at the pace of a middling runner of the field.
const FULL = coursePlan(false),
  STARTS = FULL.reduce((list, seg) => [...list, list.at(-1) + seg.length], [0]);
const MIDDLE_PACE = 0.9;
export function nominalTime(phase, mode, progress = 0) {
  const kind = mode === 'handoff' || mode === 'partner' ? 'workout' : mode,
    at = FULL.findIndex((seg) => seg.phase === phase && seg.mode === kind);
  if (at < 0) return 0;
  return (STARTS[at] + Math.max(0, Math.min(1, progress)) * FULL[at].length) / MIDDLE_PACE;
}

export const SLOT_COUNT = SLOTS;
export { workPose };
export { slotX };
