// Every stretch of the race the camera moves through on foot, sampled the way main.js plays it.
import { stations } from '../../src/data/stations.js';
import { segmentFor } from '../../src/race/course.js';
import { makeRoute, participantPose, travelKnots, watchPose } from '../../src/race/pose.js';

const base = { reduced: false, route: null, profile: { targetHeight: 3 } };
const poseAt = (phase, progress, phaseTime, mode = phase % 2 ? 'workout' : 'run') =>
  participantPose({ ...base, phase, mode, progress, phaseTime });

// The end of a run, and where a station starts and ends, as main.js builds them. A station that is
// a cycle (burpees, lunges) ends at a different place for each moment its clock stops, so the ends
// are tried at several clock offsets.
const OFFSETS = [0, 0.13, 0.31, 0.5, 0.77, 1.0, 1.3, 1.6, 1.9];

export function travelRoutes({ doubles = false } = {}) {
  const out = [];
  for (let i = 0; i < 8; i++) {
    const phase = i * 2 + 1,
      length = stations[i].duration * (doubles ? 0.5 : 1),
      runEnd = poseAt(i * 2, 1, 0, 'run'),
      start = poseAt(phase, 0, 0),
      add = (mode, from, to, extra = '') =>
        out.push({
          station: i + 1,
          from,
          to,
          mode,
          label: `${mode}${extra}`,
          phase,
          route: makeRoute(from, to, travelKnots(mode, from.eye, to.eye, i)),
          lengthSeconds: segmentFor(mode, i, doubles).length,
        });
    add('enter', runEnd, start);
    for (const dt of OFFSETS) {
      const extra = dt ? ` (clock +${dt})` : '';
      const worked = poseAt(phase, 1, stations[i].duration + dt);
      let after = worked;
      if (doubles) {
        add(
          'handoff',
          poseAt(phase, 0.5, stations[i].duration / 2 + dt),
          watchPose({ ...base, mode: 'partner', phase, progress: 0.5, phaseTime: 0 }),
          extra,
        );
        after = watchPose({ ...base, mode: 'partner', phase, progress: 1, phaseTime: length + dt });
      }
      if (i < 7) add('exit', after, poseAt(i * 2 + 2, 0, 0), extra);
      else {
        const to = poseAt(0, 0, 0);
        to.eye = [40, 1.68, -24];
        to.root = [40, 0, -24];
        to.yaw = 0;
        to.pitch = -0.05;
        add('finish', after, to, extra);
      }
    }
  }
  return out;
}

// Camera samples along one route at `steps` points, with the walking clock running between them.
export function walk({ route, mode, phase, lengthSeconds }, steps = 400) {
  const samples = [];
  for (let k = 0; k <= steps; k++) {
    const progress = k / steps,
      pose = participantPose({
        ...base,
        route,
        mode,
        phase,
        progress,
        phaseTime: progress * lengthSeconds,
      });
    samples.push({ progress, pose });
  }
  return samples;
}

// One lap of the running track for the run before station `i`.
export function runLap(i, steps = 2800) {
  const samples = [];
  for (let k = 0; k <= steps; k++) {
    const progress = k / steps;
    samples.push({
      progress,
      pose: poseAt(i * 2, progress, progress * segmentFor('run', i, false).length, 'run'),
    });
  }
  return samples;
}
