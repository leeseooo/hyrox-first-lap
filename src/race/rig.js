// Bone maths for the skinned athlete arms: rest skeleton, two-bone IK and joint matrices.
// Matrices are column-major Float32Array(16) like the rest of the renderer; quaternions are [x, y, z, w].
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k],
  dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ],
  length = (a) => Math.hypot(a[0], a[1], a[2]),
  normalize = (a) => scale(a, 1 / (length(a) || 1));
export const vec = { sub, add, scale, dot, cross, length, normalize };

export function multiply(a, b) {
  const c = new Float32Array(16);
  for (let j = 0; j < 4; j++)
    for (let i = 0; i < 4; i++)
      for (let k = 0; k < 4; k++) c[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k];
  return c;
}

// Inverse of an affine matrix (rotation, scale and translation).
export function invert(m) {
  const [a, b, c, , d, e, f, , g, h, i] = m,
    A = e * i - f * h,
    B = c * h - b * i,
    C = b * f - c * e,
    det = a * A + d * B + g * C,
    k = 1 / det,
    r = [
      A * k,
      B * k,
      C * k,
      (f * g - d * i) * k,
      (a * i - c * g) * k,
      (c * d - a * f) * k,
      (d * h - e * g) * k,
      (b * g - a * h) * k,
      (a * e - b * d) * k,
    ],
    t = [m[12], m[13], m[14]];
  return new Float32Array([
    r[0],
    r[1],
    r[2],
    0,
    r[3],
    r[4],
    r[5],
    0,
    r[6],
    r[7],
    r[8],
    0,
    -(r[0] * t[0] + r[3] * t[1] + r[6] * t[2]),
    -(r[1] * t[0] + r[4] * t[1] + r[7] * t[2]),
    -(r[2] * t[0] + r[5] * t[1] + r[8] * t[2]),
    1,
  ]);
}

// Drops joints no vertex uses so the bone uniforms fit the smallest WebGL limit.
export function compactSkin(mesh) {
  const used = new Set();
  for (let i = 0; i < mesh.joints.length; i++) if (mesh.weights[i] > 0) used.add(mesh.joints[i]);
  const order = [...used].sort((a, b) => a - b),
    slot = new Map(order.map((j, i) => [j, i])),
    joints = new Uint8Array(mesh.joints.length),
    inverseBind = new Float32Array(order.length * 16);
  for (let i = 0; i < joints.length; i++)
    joints[i] = mesh.weights[i] > 0 ? slot.get(mesh.joints[i]) : 0;
  order.forEach((j, i) =>
    inverseBind.set(mesh.skin.inverseBind.subarray(j * 16, j * 16 + 16), i * 16),
  );
  return { ...mesh, joints, skin: { joints: order.map((j) => mesh.skin.joints[j]), inverseBind } };
}

export function compose(t, q, s) {
  const [x, y, z, w] = q;
  return new Float32Array([
    (1 - 2 * (y * y + z * z)) * s[0],
    2 * (x * y + z * w) * s[0],
    2 * (x * z - y * w) * s[0],
    0,
    2 * (x * y - z * w) * s[1],
    (1 - 2 * (x * x + z * z)) * s[1],
    2 * (y * z + x * w) * s[1],
    0,
    2 * (x * z + y * w) * s[2],
    2 * (y * z - x * w) * s[2],
    (1 - 2 * (x * x + y * y)) * s[2],
    0,
    t[0],
    t[1],
    t[2],
    1,
  ]);
}

export function quatMultiply(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

export function axisAngle(axis, angle) {
  const [x, y, z] = normalize(axis),
    s = Math.sin(angle / 2);
  return [x * s, y * s, z * s, Math.cos(angle / 2)];
}

// Shortest rotation taking unit vector u onto unit vector v.
export function fromTo(u, v) {
  const d = dot(u, v);
  if (d < -0.999999) {
    const helper = Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    return axisAngle(cross(u, helper), Math.PI);
  }
  const c = cross(u, v),
    q = [c[0], c[1], c[2], 1 + d],
    n = Math.hypot(...q);
  return q.map((value) => value / n);
}

export function rotate(q, v) {
  const t = scale(cross(q, v), 2);
  return add(add(v, scale(t, q[3])), cross(q, t));
}

// Keeps the rest scale and orientation of matrix m, rotates it by q and moves it to point p.
function place(m, q, p) {
  const out = new Float32Array(m);
  for (let c = 0; c < 3; c++) {
    const r = rotate(q, [m[c * 4], m[c * 4 + 1], m[c * 4 + 2]]);
    out[c * 4] = r[0];
    out[c * 4 + 1] = r[1];
    out[c * 4 + 2] = r[2];
  }
  out[12] = p[0];
  out[13] = p[1];
  out[14] = p[2];
  return out;
}

export function restGlobals(nodes) {
  const globals = new Array(nodes.length);
  const resolve = (i) => {
    if (globals[i]) return globals[i];
    const n = nodes[i],
      local = compose(n.translation, n.rotation, n.scale);
    globals[i] = n.parent < 0 ? local : multiply(resolve(n.parent), local);
    return globals[i];
  };
  nodes.forEach((_, i) => resolve(i));
  return globals;
}

const head = (m) => [m[12], m[13], m[14]];

// The last share of an arm's length over which it straightens ever more slowly, never quite
// locking: a target sweeping out of reach otherwise snapped the elbow straight in one frame.
const SOFT_REACH = 0.03;

// Elbow and wrist for a shoulder s reaching for w, bending towards pole, with bone lengths a and b.
export function solveTwoBone(s, w, pole, a, b) {
  const toward = sub(w, s),
    full = a + b,
    soft = full * (1 - SOFT_REACH),
    distance = length(toward),
    eased =
      distance > soft
        ? soft + full * SOFT_REACH * (1 - Math.exp((soft - distance) / (full * SOFT_REACH)))
        : distance,
    reach = Math.min(Math.max(eased, Math.abs(a - b) + 1e-4), full - 1e-4),
    dir = normalize(toward),
    cosA = (a * a + reach * reach - b * b) / (2 * a * reach),
    sideways = sub(pole, s),
    bend = normalize(sub(sideways, scale(dir, dot(sideways, dir)))),
    elbow = add(
      add(s, scale(dir, a * cosA)),
      scale(bend, a * Math.sqrt(Math.max(0, 1 - cosA * cosA))),
    );
  return { elbow, wrist: add(s, scale(dir, reach)) };
}

// Everything the poser needs to know about one arm, read once from the rest skeleton and mesh.
export function armRig(mesh) {
  const globals = restGlobals(mesh.nodes),
    joint = (name) => mesh.skin.joints.findIndex((n) => mesh.nodes[n].name === name),
    vertex = (v) => [mesh.positions[v * 3], mesh.positions[v * 3 + 1], mesh.positions[v * 3 + 2]],
    // The joint (skin index) that drives vertex v most.
    owner = (v) => {
      let best = 0;
      for (let k = 1; k < 4; k++)
        if (mesh.weights[v * 4 + k] > mesh.weights[v * 4 + best]) best = k;
      return mesh.joints[v * 4 + best];
    },
    driven = (id) => {
      const out = [];
      for (let v = 0; v < mesh.weights.length / 4; v++) if (owner(v) === id) out.push(vertex(v));
      return out;
    };
  const sides = ['Left', 'Right'].map((side, j) => {
    const ids = ['Arm', 'ForeArm', 'Hand'].map((part) => joint(side + part)),
      chain = (parts) => {
        const found = parts.map((part) => joint(side + part));
        return found.every((id) => id >= 0) ? found : null;
      },
      fingers = chain(['Fingers', 'FingerMid', 'FingerTips']),
      thumb = chain(['Thumb', 'ThumbTip']);
    if (ids.some((id) => id < 0)) throw new Error(`Missing ${side} arm bones`);
    const node = (id) => mesh.skin.joints[id],
      at = (id) => head(globals[node(id)]),
      [arm, fore, hand] = ids.map((id) => globals[node(id)]),
      shoulder = head(arm),
      elbow = head(fore),
      wrist = head(hand);
    // The hand points from the wrist to the middle of the vertices it drives most.
    const palmVertices = driven(ids[2]),
      centre = palmVertices.length
        ? scale(palmVertices.reduce(add, [0, 0, 0]), 1 / palmVertices.length)
        : add(wrist, normalize(sub(wrist, elbow))),
      handAxis = normalize(sub(centre, wrist)),
      // In the rest A-pose the palms face the thighs (left hand sits on +x).
      inward = [j === 0 ? -1 : 1, 0, 0],
      palm = normalize(sub(inward, scale(handAxis, dot(inward, handAxis)))),
      across = normalize(cross(handAxis, palm));
    // Each chain bone's rest matrix relative to its parent, for posing the digits.
    const offsets = (bones) =>
      bones.map((id, k) =>
        multiply(invert(k ? globals[node(bones[k - 1])] : hand), globals[node(id)]),
      );
    let grasp = null;
    if (fingers) {
      const knuckle = at(fingers[0]),
        last = at(fingers[2]),
        tips = driven(fingers[2]),
        tipDirection = normalize(
          sub(scale(tips.reduce(add, [0, 0, 0]), 1 / Math.max(1, tips.length)), last),
        ),
        fingertip = add(
          last,
          scale(
            tipDirection,
            tips.reduce((most, q) => Math.max(most, dot(sub(q, last), tipDirection)), 0.015),
          ),
        ),
        // The finger joints and tip seen side on: along the hand and out of the palm, from the wrist.
        side2d = (p) => [dot(sub(p, wrist), handAxis), dot(sub(p, wrist), palm)],
        chainPoints = [knuckle, at(fingers[1]), last, fingertip].map(side2d);
      grasp = {
        // The knuckle from the wrist in the hand frame (along the hand, across it, out of the palm).
        knuckle: [handAxis, across, palm].map((d) => dot(sub(knuckle, wrist), d)),
        chain: chainPoints,
      };
    }
    return {
      ids,
      fingers,
      fingerOffsets: fingers && offsets(fingers),
      thumb,
      thumbOffsets: thumb && offsets(thumb),
      thumbAxis: thumb && normalize(sub(at(thumb[1]), at(thumb[0]))),
      // The thumb sits on this side of the hand along `across`.
      thumbSide: j === 0 ? -1 : 1,
      grasp,
      across,
      upper: length(sub(elbow, shoulder)),
      lower: length(sub(wrist, elbow)),
      reach: length(sub(centre, wrist)),
      upperAxis: normalize(sub(elbow, shoulder)),
      lowerAxis: normalize(sub(wrist, elbow)),
      handAxis,
      palm,
    };
  });
  return { globals, sides, count: mesh.skin.joints.length };
}

function signedAngle(from, to, axis) {
  return Math.atan2(dot(cross(from, to), axis), dot(from, to));
}

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x)),
  // u without its component along unit vector d, normalised (or null when u lies along d).
  across0 = (u, d) => {
    const r = sub(u, scale(d, dot(u, d)));
    return length(r) < 1e-4 ? null : normalize(r);
  };

// Thumb wrapped round a handle: its direction in the hand frame (out of the palm, across towards
// the fingers, along the hand) and how far the tip curls (radians).
const THUMB = { out: 0.7, across: 0.6, along: 0.3, curl: 0.9 };
// How far each finger joint turns (radians) for a full fist with nothing in the hand.
const FIST = [1.35, 1.55, 1.0];
// Most a joint can bend while wrapping something.
const BEND_LIMIT = [1.6, 1.9, 1.4];
// Most the wrist turns the hand off the forearm line to meet a handle (about 35 degrees).
const WRIST_BEND = 0.6;
// Skin depths in metres: palm skin off the knuckle bone line and the palm centre, finger pads off
// the finger bones (read off real hands; the decimated mesh is too coarse to measure them).
const SKIN = { knuckle: 0.016, palm: 0.02, pad: 0.009 };

const smoothstep = (x, lo, hi) => {
  const q = clamp((x - lo) / (hi - lo), 0, 1);
  return q * q * (3 - 2 * q);
};

// Where the hand points and which way the palm faces, for a forearm direction and target t. For a
// handle, also the line it actually takes through the fist (its axis end out by the thumb).
function handFrame(side, forearm, t) {
  const hold = t.hold,
    preferred = across0(t.palm, forearm) || across0([0, 1, 0], forearm) || [1, 0, 0];
  if (hold?.sphere) {
    // Palm pressed onto the ball, facing its centre.
    const facing = normalize(sub(hold.point, t.hand));
    return { axis: forearm, palm: across0(facing, forearm) || preferred, handle: null };
  }
  if (!hold) return { axis: forearm, palm: preferred, handle: null };
  // A fixed handle turns the hand: first the forearm rolls the palm round to face across it, thumb
  // towards its axis end. A handle running nearly along the forearm says little about which way
  // the palm should face, so the roll fades out there and the pose's palm holds. A handle on a
  // cord or rope (free) sits in the fist however the pose turns the hand and only tilts after the
  // cord: its cord sweeps across the forearm line every stroke, and following it turned the hand
  // over between frames.
  const d = normalize(hold.axis),
    off = sub(d, scale(forearm, dot(d, forearm))),
    lean = length(off),
    rolled = lean > 1e-6 ? cross(scale(off, side.thumbSide / lean), forearm) : preferred,
    roll = hold.free ? 0 : signedAngle(preferred, rolled, forearm) * smoothstep(lean, 0.15, 0.45),
    palm = rotate(axisAngle(forearm, roll), preferred),
    across = cross(forearm, palm),
    // Then the wrist bends sideways (about the palm normal) until the handle crosses the hand, at
    // most WRIST_BEND; past that the handle tilts in the fist instead.
    bend = hold.free
      ? side.thumbSide * WRIST_BEND * dot(d, forearm)
      : clamp(
          Math.atan2(side.thumbSide * dot(d, forearm), side.thumbSide * dot(d, across)),
          -WRIST_BEND,
          WRIST_BEND,
        ),
    axis = sub(scale(forearm, Math.cos(bend)), scale(across, Math.sin(bend))),
    handle = scale(
      add(scale(across, Math.cos(bend)), scale(forearm, Math.sin(bend))),
      side.thumbSide,
    );
  return { axis, palm, handle };
}

// From the wrist to the held point (handle axis or ball centre) in a posed hand frame.
function holdOffset(side, frame, hold) {
  const g = side.grasp,
    across = cross(frame.axis, frame.palm);
  if (hold.sphere)
    return add(scale(frame.axis, side.reach), scale(frame.palm, SKIN.palm + hold.radius));
  // The handle lies across the palm just short of the knuckles.
  return add(
    add(scale(frame.axis, g.knuckle[0] - 0.012), scale(across, g.knuckle[1])),
    scale(frame.palm, g.knuckle[2] + SKIN.knuckle + hold.radius),
  );
}

// Joint turns that curl the fingers round a handle (or ball) held against the palm. Seen side on,
// each finger bone in turn swings until it touches the handle (a tangent to the circle of its
// radius plus the finger pad), counting from how bent the finger already is at rest.
function wrapAngles(side, hold) {
  const g = side.grasp,
    centre = hold.sphere
      ? [side.reach, SKIN.palm + hold.radius]
      : [g.knuckle[0] - 0.012, g.knuckle[2] + SKIN.knuckle + hold.radius],
    reach = hold.radius + SKIN.pad,
    rest = g.chain.slice(1).map((p, k) => {
      const q = g.chain[k];
      return [Math.atan2(p[1] - q[1], p[0] - q[0]), Math.hypot(p[0] - q[0], p[1] - q[1])];
    });
  let joint = g.chain[0],
    turned = 0;
  return rest.map(([angle, bone], k) => {
    const now = angle + turned,
      v = [centre[0] - joint[0], centre[1] - joint[1]],
      distance = Math.hypot(v[0], v[1]),
      touching = distance > reach ? Math.atan2(v[1], v[0]) - Math.asin(reach / distance) : now,
      // The turn from where the bone points now, taken the short way round.
      turn = touching - now - 2 * Math.PI * Math.round((touching - now) / (2 * Math.PI));
    // Only ever closes, and never past what the joint allows.
    const curl = clamp(turn, 0, BEND_LIMIT[k]);
    turned += curl;
    joint = [joint[0] + Math.cos(now + curl) * bone, joint[1] + Math.sin(now + curl) * bone];
    return curl;
  });
}

// targets[j] = { shoulder, elbow (pole hint), hand (palm centre), palm (normal), grip 0..1,
//   hold? { point, axis, radius, free? } for a handle or { point, radius, sphere: true } for a ball }
// in model space. A hold overrides hand: the hand closes round the handle wherever it is. A
// handle's axis points to the end that sticks out by the thumb (where a SkiErg cord leaves);
// free marks one on a cord or rope, which lies however the hand holds it (see handFrame).
// `reached` (optional) receives where the hold point (or palm without one) actually ended up:
// short of the target when the arm cannot stretch that far (see SOFT_REACH). `handles`
// (optional) receives the line each handle actually takes through the fist: a fixed handle's axis
// unless the wrist cannot bend that far, a free one only tilted part way after its cord (null for
// a ball or an empty hand).
export function poseArms(rig, mesh, targets, reached = [], handles = []) {
  const posed = rig.globals.slice();
  rig.sides.forEach((side, j) => {
    const t = targets[j],
      hold = side.grasp ? t.hold : null,
      goal = hold ? hold.point : t.hand,
      held = { ...t, hold },
      [armJoint, foreJoint, handJoint] = side.ids.map((id) => mesh.skin.joints[id]);
    // Where the wrist must go depends on how the hand turns, which depends on where the elbow
    // lands; a few rounds settle all three. A palm pressed on a ball turns with the forearm, and
    // with the arm near straight the elbow swings far for a small turn, so plain rounds overshot
    // and swung between two poses: each overshoot halves the step after it.
    let forearm = normalize(sub(goal, t.elbow)),
      step = 1,
      last = null,
      frame,
      offset,
      elbow,
      wrist;
    for (let k = 0; k < 10; k++) {
      frame = handFrame(side, forearm, held);
      offset = hold ? holdOffset(side, frame, hold) : scale(frame.axis, side.reach);
      ({ elbow, wrist } = solveTwoBone(
        t.shoulder,
        sub(goal, offset),
        t.elbow,
        side.upper,
        side.lower,
      ));
      const change = sub(normalize(sub(wrist, elbow)), forearm);
      if (last && dot(change, last) < 0) step *= 0.5;
      forearm = normalize(add(forearm, scale(change, step)));
      last = change;
    }
    frame = handFrame(side, forearm, held);
    offset = hold ? holdOffset(side, frame, hold) : scale(frame.axis, side.reach);
    handles[j] = frame.handle;
    const alignHand = fromTo(side.handAxis, frame.axis),
      twist = signedAngle(rotate(alignHand, side.palm), frame.palm, frame.axis);
    // Half the wrist twist goes into the forearm so the skin does not wring at the wrist.
    const foreRotation = quatMultiply(
      axisAngle(forearm, twist * 0.5),
      fromTo(side.lowerAxis, forearm),
    );
    posed[armJoint] = place(
      rig.globals[armJoint],
      fromTo(side.upperAxis, normalize(sub(elbow, t.shoulder))),
      t.shoulder,
    );
    posed[foreJoint] = place(rig.globals[foreJoint], foreRotation, elbow);
    const handRotation = quatMultiply(axisAngle(frame.axis, twist), alignHand);
    posed[handJoint] = place(rig.globals[handJoint], handRotation, wrist);
    reached[j] = add(wrist, offset);
    const across = rotate(handRotation, side.across),
      grip = clamp(t.grip || 0, 0, 1);
    if (side.fingers) {
      // Turning about the knuckle axis (a x palm) by a positive angle closes the fingers.
      const curl = hold ? wrapAngles(side, hold) : FIST.map((angle) => angle * grip);
      let parent = posed[handJoint];
      side.fingers.forEach((id, k) => {
        const open = multiply(parent, side.fingerOffsets[k]);
        parent = place(open, axisAngle(across, curl[k]), head(open));
        posed[mesh.skin.joints[id]] = parent;
      });
    }
    if (side.thumb) {
      // The thumb swings out of the palm and across towards the fingers, then curls its tip.
      const closing = hold ? (hold.sphere ? 0.25 : 1) : grip,
        rest = rotate(handRotation, side.thumbAxis),
        wrapped = normalize(
          add(
            add(scale(frame.palm, THUMB.out), scale(across, -side.thumbSide * THUMB.across)),
            scale(frame.axis, THUMB.along),
          ),
        ),
        swing = fromTo(rest, wrapped),
        angle = 2 * Math.acos(clamp(swing[3], -1, 1)) * closing,
        turn = length(swing) > 1e-6 ? axisAngle(swing.slice(0, 3), angle) : [0, 0, 0, 1];
      const base = multiply(posed[handJoint], side.thumbOffsets[0]),
        thumbBone = place(base, turn, head(base)),
        direction = rotate(turn, rest),
        tip = multiply(thumbBone, side.thumbOffsets[1]),
        curlAxis = cross(frame.palm, direction);
      posed[mesh.skin.joints[side.thumb[0]]] = thumbBone;
      posed[mesh.skin.joints[side.thumb[1]]] = place(
        tip,
        axisAngle(curlAxis, THUMB.curl * closing),
        head(tip),
      );
    }
  });
  const matrices = new Float32Array(rig.count * 16);
  mesh.skin.joints.forEach((node, j) =>
    matrices.set(
      multiply(posed[node], mesh.skin.inverseBind.subarray(j * 16, j * 16 + 16)),
      j * 16,
    ),
  );
  return matrices;
}
