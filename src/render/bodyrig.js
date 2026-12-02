// Bone maths for the athlete body (public/models/people/body-*.glb). Pure and renderer free: it
// turns a handful of targets (hips, neck, head, ankles and, for the far mesh, hands) into the skin
// matrices of the 17 body bones, in the model's own space (+z ahead, +y up, the left side on +x).
//
// Every bone is placed by aiming it at the next joint: its head goes to the posed joint, its rest
// axis is turned onto the posed axis, and it is stretched along that axis a little (at most
// STRETCH) so neighbouring bones still meet. A skin matrix is posed global * inverse bind, which
// for a rigid bone equals T(posed head) * R * T(-rest head), so no inverse bind data is needed.
import {
  axisAngle,
  fromTo,
  quatMultiply,
  rotate,
  restGlobals,
  solveTwoBone,
  vec,
} from '../race/rig.js';

const { sub, add, scale, dot, cross, length, normalize } = vec;

// How far a bone may grow or shrink to meet its neighbours (the spine, the legs and the arms).
export const STRETCH = { spine: [0.88, 1.12], limb: [0.9, 1.15] };

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

// The rest skeleton of a body GLB: rest head and axis of every bone in skin order. nodes and
// skin are the fields rigMeshOf (arms.js) reads from a loaded file.
export function bodyRig(nodes, skin) {
  const globals = restGlobals(nodes),
    names = skin.joints.map((j) => nodes[j].name),
    slot = new Map(names.map((name, i) => [name, i])),
    rest = skin.joints.map((j) => {
      const m = globals[j];
      return { head: [m[12], m[13], m[14]], dir: normalize([m[4], m[5], m[6]]) };
    }),
    head = (name) => rest[slot.get(name)].head,
    dist = (a, b) => length(sub(head(a), head(b))),
    torso = dist('neck', 'hips');
  return {
    names,
    slot,
    rest,
    count: names.length,
    head,
    torso,
    spineAt: [dist('spine', 'hips') / torso, dist('chest', 'hips') / torso],
    leg: ['thigh', 'shin'].map((_, k) =>
      k ? dist('shin_L', 'foot_L') : dist('thigh_L', 'shin_L'),
    ),
    arm: ['arm', 'forearm'].map((_, k) =>
      k ? dist('forearm_L', 'hand_L') : dist('arm_L', 'forearm_L'),
    ),
  };
}

// T(p) * R(q) * (I + (k - 1) d d^T) * T(-h) as a column-major matrix: the bone with rest head h and
// rest axis d, moved to p, turned by q and stretched k times along its axis.
export function boneMatrix(h, d, p, q, k = 1) {
  const out = new Float32Array(16),
    columns = [0, 1, 2].map((c) => {
      const e = [0, 0, 0];
      e[c] = 1;
      return rotate(q, add(e, scale(d, (k - 1) * d[c])));
    }),
    moved = add(add(scale(columns[0], h[0]), scale(columns[1], h[1])), scale(columns[2], h[2]));
  columns.forEach((col, c) => out.set(col, c * 4));
  out.set(sub(p, moved), 12);
  out[15] = 1;
  return out;
}

export const apply = (m, v) => [
  m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12],
  m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13],
  m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14],
];

// The targets of the rest pose (what the body looks like in the GLB).
export function restTargets(rig) {
  const at = rig.head;
  return {
    hips: at('hips'),
    neck: at('neck'),
    head: at('head'),
    feet: ['L', 'R'].map((s) => ({ ankle: at(`foot_${s}`), knee: at(`shin_${s}`) })),
  };
}

// Skin matrices for one pose.
//   t.hips, t.neck      the pelvis and the base of the neck (the neck is exact, the hips move to keep
//                       the spine within its stretch range)
//   t.head              where the head bone's head goes (the neck bone aims at it)
//   t.pitch, t.yaw      the head's look angle (pitch up positive) in the model frame
//   t.bulge             how far the mid spine bows backwards for a forward lean (m, default 0.07)
//   t.feet[i]           { ankle, knee?, pitch?, yaw? } for the left (0) and right (1) leg; knee is a
//                       point the knee bends towards, pitch lowers the toes
//   t.arms[i]           { hand, elbow } for the far mesh (arms hanging off the chest bone), optional
// Returns the matrices as a Float32Array(16 * rig.count) in skin order.
export function poseBody(rig, t, out = new Float32Array(rig.count * 16)) {
  const { slot, rest } = rig;
  for (let i = 0; i < rig.count; i++) out.set(IDENTITY, i * 16);
  const put = (name, p, q, k = 1) => {
    const i = slot.get(name);
    if (i === undefined) return;
    out.set(boneMatrix(rest[i].head, rest[i].dir, p, q, k), i * 16);
  };
  const aim = (name, from, to, lengthAtRest) => {
    const i = slot.get(name),
      v = sub(to, from),
      len = length(v) || 1e-6;
    return { q: fromTo(rest[i].dir, scale(v, 1 / len)), k: len / lengthAtRest, p: from };
  };

  // ---- the spine: hips, spine, chest, neck ----------------------------------------------------
  const neck = t.neck,
    toNeck = sub(neck, t.hips),
    ratio = clamp(length(toNeck) / rig.torso, ...STRETCH.spine),
    axis = normalize(toNeck),
    hips = sub(neck, scale(axis, rig.torso * ratio)),
    forward = normalize(sub([0, 0, 1], scale(axis, axis[2]))),
    bow = (t.bulge ?? 0.07) * clamp(axis[2], 0, 1) * 4,
    along = (f) =>
      add(add(hips, scale(axis, rig.torso * ratio * f)), scale(forward, -bow * f * (1 - f))),
    joints = [hips, along(rig.spineAt[0]), along(rig.spineAt[1]), neck],
    chain = ['hips', 'spine', 'chest'],
    spineQ = [];
  chain.forEach((name, i) => {
    const a = aim(
      name,
      joints[i],
      joints[i + 1],
      length(sub(rest[slot.get(chain[i + 1] ?? 'neck')].head, rest[slot.get(name)].head)),
    );
    spineQ.push(a);
    put(name, a.p, a.q, a.k);
  });
  const turnHips = spineQ[0].q;

  // ---- the head ---------------------------------------------------------------------------------
  const headBase = t.head ?? add(neck, sub(rig.head('head'), rig.head('neck'))),
    headQ = quatMultiply(axisAngle([0, 1, 0], t.yaw ?? 0), axisAngle([1, 0, 0], -(t.pitch ?? 0))),
    nk = aim('neck', neck, headBase, length(sub(rig.head('head'), rig.head('neck'))));
  put('neck', nk.p, nk.q, nk.k);
  put('head', headBase, headQ);

  // ---- the legs ---------------------------------------------------------------------------------
  ['L', 'R'].forEach((side, i) => {
    const f = t.feet?.[i];
    if (!f) return;
    const hipJoint = add(hips, rotate(turnHips, sub(rig.head(`thigh_${side}`), rig.head('hips')))),
      [a, b] = rig.leg,
      reach = length(sub(f.ankle, hipJoint)),
      grow = clamp(reach / ((a + b) * 0.985), STRETCH.limb[0], STRETCH.limb[1]),
      pole = f.knee ?? add(hipJoint, [(side === 'L' ? 1 : -1) * 0.08, -0.05, 1]),
      { elbow: knee, wrist: ankle } = solveTwoBone(hipJoint, f.ankle, pole, a * grow, b * grow),
      thigh = aim(`thigh_${side}`, hipJoint, knee, a),
      shin = aim(`shin_${side}`, knee, ankle, b),
      foot = quatMultiply(axisAngle([0, 1, 0], f.yaw ?? 0), axisAngle([1, 0, 0], f.pitch ?? 0));
    put(`thigh_${side}`, thigh.p, thigh.q, thigh.k);
    put(`shin_${side}`, shin.p, shin.q, shin.k);
    put(`foot_${side}`, ankle, foot);
  });

  // ---- the arms of the far mesh, hanging off the chest -----------------------------------------
  const chest = out.subarray(slot.get('chest') * 16, slot.get('chest') * 16 + 16);
  ['L', 'R'].forEach((side, i) => {
    const target = t.arms?.[i];
    if (!target || !slot.has(`arm_${side}`)) return;
    const shoulder = apply(chest, rig.head(`arm_${side}`)),
      [a, b] = rig.arm,
      reach = length(sub(target.hand, shoulder)),
      grow = clamp(reach / ((a + b) * 0.985), STRETCH.limb[0], STRETCH.limb[1]),
      { elbow, wrist } = solveTwoBone(shoulder, target.hand, target.elbow, a * grow, b * grow),
      upper = aim(`arm_${side}`, shoulder, elbow, a),
      lower = aim(`forearm_${side}`, elbow, wrist, b),
      hand = aim(`hand_${side}`, wrist, add(wrist, sub(wrist, elbow)), b);
    put(`arm_${side}`, upper.p, upper.q, upper.k);
    put(`forearm_${side}`, lower.p, lower.q, lower.k);
    put(`hand_${side}`, wrist, hand.q);
  });
  return out;
}

// Where a bone's rest point ends up under the matrices poseBody returned.
export function posedPoint(rig, skin, name, point = null) {
  const i = rig.slot.get(name);
  return apply(skin.subarray(i * 16, i * 16 + 16), point ?? rig.rest[i].head);
}

export { cross, dot };
