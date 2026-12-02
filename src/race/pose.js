// Pure pose and route math for the race. No rendering, so both renderers share it.
import { PACING, speedOf } from './pacing.js';

const clamp = (x) => Math.max(0, Math.min(1, x));
export const ease = (x) => {
  x = clamp(x);
  return x * x * (3 - 2 * x);
};
export const lerp = (a, b, x) => a + (b - a) * x;
export const blend = (a, b, q) => a.map((v, i) => lerp(v, b[i], q));
function curve(c, keys) {
  for (let i = 1; i < keys.length; i++)
    if (c <= keys[i][0])
      return lerp(
        keys[i - 1][1],
        keys[i][1],
        ease((c - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0])),
      );
  return keys.at(-1)[1];
}
function cycle(t, period) {
  return (t % period) / period;
}

// Holding doubles the game clock, which would double footfalls and arm swing to a buzz (6 to 7 a
// second) and whip the camera through every stroke. The clock itself stays honest (judges, strokes
// and segment lengths use phaseTime); only what the eye sees is eased at the boost speed:
// footfalls keep time at 1.25x instead of 2x, and the camera's own travel is cut by 30%.
export const GAIT_BOOST = 0.25;
export const CALM_BOOST = 0.3;
// How fast the visual gait clock runs at a given screen speed.
export const gaitRate = (speed) => (speed <= 1 ? speed : 1 + GAIT_BOOST * (speed - 1));
// 1 at the resting speed, 1 - CALM_BOOST at the boost speed.
const calmOf = (s) => 1 - CALM_BOOST * clamp(speedOf(s.sim?.pace ?? PACING.ease) - 1);
const gaitOf = (s) => s.gait ?? s.phaseTime;

export const layout = Array.from({ length: 8 }, (_, i) => [-28 + i * 8, 12]);

// The running track, one lap of 280 m, as corners of a closed loop of [x, z]. It is the old
// 88 x 52 m rectangle with its far right corner stepped round the finish straight: the stands,
// advertising boards, fences and chute barriers stand at x 32 to 48 and z -34 to -10, so the lap
// crosses the straight at z -8 and runs down the gap between lane 8 (x 29.7) and the west stand
// (x 32.1). A stair keeps the length (88 + 52 each way), so a run is still 280 m per progress.
// The near side sits at z 26.3 to clear the benches of the Roxzone (z up to 25.9).
export const RUN_PATH = [
  [-44, 26.3],
  [44, 26.3],
  [44, -8],
  [30.9, -8],
  [30.9, -25.7],
  [-44, -25.7],
  [-44, 26.3],
];
const RUN_LENGTHS = RUN_PATH.slice(1).map((b, k) =>
    Math.hypot(b[0] - RUN_PATH[k][0], b[1] - RUN_PATH[k][1]),
  ),
  RUN_LENGTH = RUN_LENGTHS.reduce((sum, v) => sum + v, 0);
// The path a travel segment follows on the floor, as [x, z] points between two eyes.
export function travelKnots(mode, from, to, i) {
  const [fx, , fz] = from;
  if (mode === 'enter') {
    const [x] = layout[i];
    return [
      [fx, fz],
      [x, fz],
      [x, 20],
      [to[0], to[2]],
    ];
  }
  if (mode === 'handoff')
    return [
      [fx, fz],
      [fx + 2, fz + 1],
      [to[0], to[2]],
    ];
  if (mode === 'finish')
    return [
      [fx, fz],
      [fx + 3, fz],
      [40, fz],
      [40, -24],
    ];
  return [
    [fx, fz],
    [fx - 2.5, fz],
    [fx - 2.5, 21],
    [to[0], 21],
    [to[0], to[2]],
  ];
}
export function makeRoute(from, to, points) {
  const knots = points.filter(
      (p, i) => i === 0 || Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) > 0.01,
    ),
    samples = [knots[0]];
  const straight = (target) => {
    const start = samples.at(-1),
      n = Math.max(1, Math.ceil(Math.hypot(target[0] - start[0], target[1] - start[1]) / 0.5));
    for (let k = 1; k <= n; k++) samples.push(blend(start, target, k / n));
  };
  for (let j = 1; j < knots.length - 1; j++) {
    const a = knots[j - 1],
      b = knots[j],
      c = knots[j + 1],
      ab = Math.hypot(a[0] - b[0], a[1] - b[1]),
      bc = Math.hypot(c[0] - b[0], c[1] - b[1]),
      radius = Math.min(2.5, ab * 0.32, bc * 0.32),
      entry = blend(b, a, radius / ab),
      exit = blend(b, c, radius / bc);
    straight(entry);
    for (let k = 1; k <= 16; k++) {
      const q = k / 16;
      samples.push(
        entry.map((v, i) => (1 - q) * (1 - q) * v + 2 * (1 - q) * q * b[i] + q * q * exit[i]),
      );
    }
  }
  straight(knots.at(-1));
  const lengths = [0];
  for (let i = 1; i < samples.length; i++)
    lengths.push(
      lengths[i - 1] +
        Math.hypot(samples[i][0] - samples[i - 1][0], samples[i][1] - samples[i - 1][1]),
    );
  const headings = [];
  let previous = from.yaw;
  for (let i = 0; i < samples.length; i++) {
    const a = samples[Math.max(0, i - 1)],
      b = samples[Math.min(samples.length - 1, i + 1)];
    let heading = Math.atan2(-(b[0] - a[0]), -(b[1] - a[1]));
    while (heading - previous > Math.PI) heading -= Math.PI * 2;
    while (heading - previous < -Math.PI) heading += Math.PI * 2;
    headings.push(heading);
    previous = heading;
  }
  let toYaw = to.yaw;
  while (toYaw - previous > Math.PI) toYaw -= Math.PI * 2;
  while (toYaw - previous < -Math.PI) toYaw += Math.PI * 2;
  return { from, to, samples, lengths, headings, toYaw, length: lengths.at(-1) };
}
export function sampleRoute(route, p) {
  const distance = clamp(p) * route.length;
  let i = 1;
  while (i < route.lengths.length - 1 && route.lengths[i] < distance) i++;
  const a = route.samples[i - 1],
    b = route.samples[i],
    q = (distance - route.lengths[i - 1]) / (route.lengths[i] - route.lengths[i - 1] || 1);
  return blend(a, b, q);
}
function routeHeading(route, p) {
  const d = clamp(p) * route.length;
  let i = 1;
  while (i < route.lengths.length - 1 && route.lengths[i] < d) i++;
  const q = (d - route.lengths[i - 1]) / (route.lengths[i] - route.lengths[i - 1] || 1);
  return lerp(route.headings[i - 1], route.headings[i], q);
}
export function participantPose(s) {
  if (s.route && ['enter', 'exit', 'finish', 'handoff'].includes(s.mode)) {
    const p = clamp(s.progress),
      route = s.route,
      [x, z] = sampleRoute(route, p),
      m = (s.reduced ? 0.22 : 1) * calmOf(s),
      envelope = Math.sin(Math.PI * p),
      step = gaitOf(s) * 10.8;
    let yaw = lerp(route.from.yaw, routeHeading(route, p), ease(p / 0.13));
    yaw = lerp(yaw, route.toYaw, ease((p - 0.87) / 0.13));
    const y =
      lerp(route.from.eye[1], 1.68, ease(p / 0.15)) +
      (route.to.eye[1] - 1.68) * ease((p - 0.85) / 0.15) +
      Math.abs(Math.sin(step)) * 0.08 * m * envelope;
    const hands = [-1, 1].map((side, j) => {
      const running = [
        side * 0.29,
        y - 0.46 + Math.sin(step * 0.5 + side * Math.PI) * 0.1,
        -0.63 + Math.sin(step * 0.5 + side * Math.PI) * 0.15,
      ];
      return blend(
        blend(route.from.hands[j], running, ease(p / 0.15)),
        route.to.hands[j],
        ease((p - 0.85) / 0.15),
      );
    });
    const pitch =
      lerp(route.from.pitch, -0.07, ease(p / 0.12)) +
      (route.to.pitch + 0.07) * ease((p - 0.87) / 0.13) +
      Math.sin(step) * 0.02 * m * envelope;
    return {
      root: [x, 0, z],
      eye: [x, y, z],
      yaw,
      pitch,
      roll:
        lerp(route.from.roll, 0, ease(p / 0.12)) +
        route.to.roll * ease((p - 0.87) / 0.13) +
        Math.sin(step * 0.5) * 0.027 * m * envelope,
      fov: lerp(route.from.fov, 74, ease(p / 0.15)) + (route.to.fov - 74) * ease((p - 0.85) / 0.15),
      hands,
      shoulderY: y - 0.27,
      run: true,
      travel: true,
      index: Math.min(7, Math.floor(s.phase / 2)),
      offset: [0, 0],
    };
  }
  if (s.mode === 'celebrate' || s.mode === 'complete') {
    const p = clamp(s.progress),
      m = s.reduced ? 0.22 : 1,
      lift = ease(p / 0.42),
      wave = Math.sin(s.phaseTime * 7) * 0.075 * Math.sin(Math.PI * p);
    const y = 1.68 + Math.sin(p * Math.PI * 4) * 0.055 * m;
    return {
      root: [40, 0, -24],
      eye: [40, y, -24],
      yaw: Math.sin(p * Math.PI * 2) * 0.12 * m,
      pitch: -0.05 + lift * 0.25,
      roll: wave * 0.2 * m,
      fov: 74,
      hands: [-1, 1].map((side) => [
        side * lerp(0.29, 0.46, lift) + wave,
        lerp(1.22, 2.38, lift),
        -0.63,
      ]),
      shoulderY: y - 0.27,
      run: false,
      celebrating: true,
      index: 7,
      offset: [0, 0],
    };
  }
  if (s.mode === 'partner') return watchPose(s);
  return exercisePose(s);
}

const workoutDurations = [12, 11, 11, 14, 12, 10, 12, 15];
// The baked prop each station draws (burpee broad jumps need none).
export const STATION_PROPS = [
  'skierg',
  'sled',
  'sled',
  null,
  'rower',
  'kettlebell',
  'sandbag',
  'wallball',
];
export function workerPose(s) {
  const half = workoutDurations[Math.floor(s.phase / 2)] / 2;
  const workTime =
    s.mode === 'partner' ? half + s.phaseTime : s.mode === 'handoff' ? half : s.phaseTime;
  const profile =
    s.mode === 'partner'
      ? { ...s.profile, targetHeight: s.profile?.partnerTargetHeight }
      : s.profile;
  return exercisePose({
    ...s,
    mode: 'workout',
    phase: s.phase | 1,
    phaseTime: workTime,
    // The teammate works at the resting speed: no gait lag or calm from the player's own pace.
    ...(s.mode === 'workout' ? {} : { gait: workTime, sim: undefined }),
    progress: s.mode === 'handoff' ? 0.5 : s.progress,
    profile,
  });
}
export function watchPose(s) {
  const worker = s.mode === 'workout' ? exercisePose(s) : workerPose(s),
    i = worker.index,
    m = s.reduced ? 0.22 : 1,
    moving = [1, 3, 5, 6].includes(i),
    dx = moving ? 0.65 : 1.8,
    // The sled pull lane has its number post 2.15 m to the side and 0.6 m behind the lane end, right
    // where the teammate would stand at 3 m, so there they stand a step nearer.
    dz = i === 7 ? -0.25 : i === 2 ? 1.8 : 3;
  const x = worker.root[0] + dx,
    z = worker.root[2] + dz,
    step = s.phaseTime * 8;
  const y = 1.68 + (moving ? Math.abs(Math.sin(step)) * 0.04 : 0.008 * Math.sin(step * 0.3)) * m;
  const yaw = Math.atan2(dx, dz),
    pitch = Math.atan2(worker.shoulderY + 0.12 - y, Math.hypot(dx, dz)) * 0.55;
  return {
    root: [x, 0, z],
    eye: [x, y, z],
    yaw,
    pitch,
    roll: moving ? Math.sin(step * 0.5) * 0.012 * m : 0,
    fov: 76,
    hands: [
      [-0.29, y - 0.47, -0.47],
      [0.29, y - 0.47, -0.47],
    ],
    shoulderY: y - 0.27,
    run: false,
    watching: true,
    following: moving,
    index: i,
    offset: [0, 0],
  };
}

export function exercisePose(s) {
  const p = s.progress,
    t = s.phaseTime * 1.04 * (1 - 0.055 * p),
    // The same clock for the stepping stations, on the gait clock.
    g = gaitOf(s) * 1.04 * (1 - 0.055 * p),
    i = Math.floor(s.phase / 2),
    run = s.phase % 2 === 0,
    m = (s.reduced ? 0.22 : 1) * calmOf(s);
  const pose = {
    root: [0, 0, 28],
    eye: [0, 1.68, 28],
    yaw: 0,
    pitch: 0,
    roll: 0,
    fov: 72,
    hands: [],
    run,
    index: i,
  };
  let y = 1.68,
    x = 0,
    z = 28,
    hip = 0;
  if (run) {
    const points = RUN_PATH,
      distance = p * RUN_LENGTH;
    let total = 0,
      j = 0;
    for (; j < RUN_LENGTHS.length - 1; j++) {
      if (distance < total + RUN_LENGTHS[j]) break;
      total += RUN_LENGTHS[j];
    }
    const q = (distance - total) / RUN_LENGTHS[j],
      a = points[j],
      b = points[j + 1];
    x = lerp(a[0], b[0], q);
    z = lerp(a[1], b[1], q);
    pose.yaw = Math.atan2(-(b[0] - a[0]), -(b[1] - a[1]));
    const n = points[(j + 2) % RUN_LENGTHS.length];
    let da = Math.atan2(-(n[0] - b[0]), -(n[1] - b[1])) - pose.yaw;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    // The head turns into the corner over the last 9% of a long side, at least 4.5 m of a short one.
    const turn = Math.min(0.5, Math.max(0.09, 4.5 / RUN_LENGTHS[j]));
    pose.yaw += da * ease((q - (1 - turn)) / turn);
    const step = g * 10.8;
    y += Math.abs(Math.sin(step)) * 0.11 * m;
    pose.roll = Math.sin(step * 0.5) * 0.035 * m;
    pose.pitch = (Math.sin(step) * 0.026 - 0.1) * m;
    pose.fov = 74;
    for (const side of [-1, 1])
      pose.hands.push([
        side * 0.29,
        1.22 + Math.sin(step * 0.5 + side * Math.PI) * 0.13,
        -0.63 + Math.sin(step * 0.5 + side * Math.PI) * 0.16,
      ]);
  } else if (i === 0) {
    const c = cycle(t, 0.98),
      pull = curve(c, [
        [0, 0],
        [0.08, 0],
        [0.47, 1],
        [0.52, 1],
        [1, 0],
      ]);
    y = 1.78 - 0.71 * pull * m;
    z = 27.95 - 0.42 * pull * m;
    pose.pitch = (0.26 - 0.82 * pull) * m;
    pose.roll = Math.sin(c * Math.PI * 2) * 0.023 * m;
    pose.fov = 72 + 3 * pull * m;
    pose.action = pull;
    for (const side of [-1, 1])
      pose.hands.push([side * 0.36, lerp(2.27, 0.83, pull), lerp(-0.47, -0.73, pull)]);
  } else if (i === 1) {
    const step = g * 9;
    x = Math.sin(step * 0.5) * 0.055 * m;
    z = 28.5 - p * 20;
    y = 1.3 + Math.abs(Math.sin(step)) * 0.12 * m;
    pose.pitch = (-0.23 + Math.sin(step) * 0.055) * m;
    pose.roll = Math.sin(step * 0.5) * 0.033 * m;
    pose.fov = 76;
    // Close enough that the hands reach the poles (they sit 0.45 m behind the sled's centre).
    pose.sledZ = z - 0.8;
    for (const side of [-1, 1]) pose.hands.push([side * 0.43, 1.12, -0.35]);
  } else if (i === 2) {
    const c = cycle(t, 1.25),
      force = curve(c, [
        [0, 0],
        [0.35, 1],
        [0.58, 1],
        [1, 0],
      ]);
    z = 28.1 + force * 0.65 * m;
    y = 1.67 - force * 0.24 * m;
    x = Math.sin(t * 3.9) * 0.05 * m;
    // Looking down the rope at the hands.
    pose.pitch = (-0.3 + force * 0.14) * m;
    pose.roll = Math.sin(t * 3.9) * 0.045 * m;
    pose.fov = 73 + force * 2 * m;
    pose.sledZ = 7 + p * 17;
    // Hand over hand on the one rope, within arm's reach.
    for (const side of [-1, 1]) {
      const w = 0.5 + 0.5 * Math.sin(c * Math.PI * 2 + side * Math.PI);
      pose.hands.push([side * 0.05, 1.05 + w * 0.2, lerp(-0.62, -0.3, w)]);
    }
  } else if (i === 3) {
    const c = cycle(t, 1.8),
      low = curve(c, [
        [0, 0],
        [0.18, 1],
        [0.38, 1],
        [0.59, 0],
        [1, 0],
      ]),
      jump = curve(c, [
        [0, 0],
        [0.61, 0],
        [0.76, 1],
        [0.95, 0],
        [1, 0],
      ]);
    z = 29 - (Math.floor(t / 1.8) + ease((c - 0.6) / 0.35)) * 2.35;
    y = 1.68 - 1.34 * low * m + 0.52 * jump * m;
    pose.pitch = (-0.9 * low + 0.13 * jump) * m;
    pose.roll = Math.sin(c * Math.PI * 2) * 0.045 * m;
    pose.fov = 73 + low * 5 * m;
    for (const side of [-1, 1])
      pose.hands.push([side * 0.34, lerp(1.05, 0.12, low), lerp(-0.47, -0.49, low)]);
    pose.action = low;
  } else if (i === 4) {
    const c = cycle(t, 1.9),
      drive = curve(c, [
        [0, 0],
        [0.43, 1],
        [0.53, 1],
        [1, 0],
      ]);
    z = 27.25 + drive * 0.85;
    y = 1.12 + Math.sin(c * Math.PI) * 0.06 * m;
    pose.pitch = (-0.2 + drive * 0.34) * m;
    pose.roll = Math.sin(c * Math.PI * 2) * 0.018 * m;
    pose.fov = 70 + 2 * drive * m;
    for (const side of [-1, 1]) pose.hands.push([side * 0.22, 0.85, lerp(-0.78, -0.36, drive)]);
    pose.action = drive;
  } else if (i === 5) {
    const step = g * 8;
    z = 29 - p * 20;
    x = Math.sin(step * 0.5) * 0.09 * m;
    y = 1.68 + Math.abs(Math.sin(step)) * 0.09 * m;
    pose.roll = Math.sin(step * 0.5) * 0.045 * m;
    pose.pitch = (-0.3 + Math.sin(step) * 0.022) * m;
    pose.fov = 74;
    for (const side of [-1, 1])
      pose.hands.push([side * 0.47, 1.0 + Math.sin(step * 0.5 + side * Math.PI) * 0.035, -0.62]);
  } else if (i === 6) {
    const c = cycle(t, 1.6),
      low = curve(c, [
        [0, 0],
        [0.42, 1],
        [0.58, 1],
        [0.91, 0],
        [1, 0],
      ]);
    z = 29 - (Math.floor(t / 1.6) + ease(c / 0.88)) * 2.4;
    y = 1.68 - 0.68 * low * m;
    x = Math.sin((t * Math.PI) / 1.6) * 0.035 * m;
    pose.pitch = (-0.08 - 0.14 * low) * m;
    pose.roll = Math.sin((t * Math.PI) / 1.6) * 0.055 * m;
    pose.fov = 72 + 2 * low * m;
    for (const side of [-1, 1]) pose.hands.push([side * 0.43, y - 0.08, 0.04]);
    pose.action = low;
  } else if (i === 7) {
    const c = cycle(t, 1.45),
      squat = curve(c, [
        [0, 0],
        [0.25, 1],
        [0.43, 0],
        [1, 0],
      ]);
    y = 1.68 - 0.76 * squat * m;
    z = 27.95 + 0.2 * squat * m;
    const release = 0.44,
      catchAt = 0.95,
      // The ball from the eye (up, ahead) held at the chest and as it leaves the hands: both within
      // arm's reach, so the modelled hands hold it where it is and it flies on from there. It
      // leaves clear of the face (the teammate's is drawn).
      chest = [-0.38, -0.36],
      overhead = [0, -0.31],
      // The ball's centre where it meets the target.
      wall = 24.54,
      // The camera follows the ball up from where it leaves the hands, looking this far over it: at
      // the target, with the ball rising into the lower half of the view rather than filling it.
      over = 0.2,
      lookUp = Math.atan2(overhead[0] + over, -overhead[1]) * 0.86;
    let ball;
    pose.held = c < release || c >= catchAt;
    if (c < release) {
      const lift = curve(c, [
        [0, 0],
        [0.26, 0],
        [0.44, 1],
      ]);
      ball = [0, y + lerp(chest[0], overhead[0], lift), z + lerp(chest[1], overhead[1], lift)];
    } else {
      const q = (c - release) / (catchAt - release),
        from = q <= 0.5 ? overhead : chest,
        rise = Math.sin(Math.PI * q),
        target = s.profile?.targetHeight || 3;
      ball = [0, lerp(y + from[0], target, rise), lerp(z + from[1], wall, rise)];
    }
    if (c >= catchAt) ball = [0, y + chest[0], z + chest[1]];
    pose.ball = ball;
    pose.pitch =
      c < release
        ? (-0.15 * squat +
            curve(c, [
              [0, 0],
              [0.29, 0],
              [0.44, lookUp],
            ])) *
          m
        : Math.atan2(ball[1] - y + over, z - ball[2]) * 0.86 * m;
    if (c >= catchAt) pose.pitch *= 1 - ease((c - catchAt) / (1 - catchAt));
    pose.roll = Math.sin(c * Math.PI * 2) * 0.02 * m;
    pose.fov =
      72 +
      curve(c, [
        [0, 0],
        [0.35, 0],
        [0.48, 3],
        [0.95, 0],
        [1, 0],
      ]) *
        m;
    // Between the palms: the ball while it is held; after the throw the hands push on up, then come
    // back to catch it at the chest, still shaped round it.
    const cup = pose.held
      ? [ball[1] - y, ball[2] - z]
      : [
          curve(c, [
            [release, overhead[0]],
            [0.55, overhead[0] + 0.06],
            [0.75, -0.2],
            [catchAt, chest[0]],
          ]),
          curve(c, [
            [release, overhead[1]],
            [0.55, overhead[1] - 0.06],
            [catchAt, chest[1]],
          ]),
        ];
    pose.cup = [0, y + cup[0], z + cup[1]];
    for (const side of [-1, 1]) pose.hands.push([side * 0.24, y + cup[0] - 0.08, cup[1] + 0.04]);
    pose.action = squat;
  }
  // Head, shoulders, hands and carried objects all use this same participant pose.
  const offset = run ? [0, 0] : [layout[i][0], layout[i][1] - 25];
  pose.offset = offset;
  pose.root = [x + offset[0], hip, z + offset[1]];
  pose.eye = [x + offset[0], y, z + offset[1]];
  pose.shoulderY = y - 0.27;
  if (pose.sledZ !== undefined) pose.sledZ += offset[1];
  if (pose.ball) {
    pose.ball[0] += offset[0];
    pose.ball[2] += offset[1];
  }
  if (pose.cup) {
    pose.cup[0] += offset[0];
    pose.cup[2] += offset[1];
  }
  return pose;
}
export function cameraFov(aspect, fov) {
  return aspect >= 1
    ? fov
    : Math.min(112, (2 * Math.atan(Math.tan((fov * Math.PI) / 360) / aspect) * 180) / Math.PI);
}
