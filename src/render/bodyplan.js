// What the athlete body is asked to do for a pose: the targets poseBody (bodyrig.js) takes, worked
// out from the same numbers the old drawn athlete used (eye height, shoulder height, the stride of
// a runner, the crouch of the burpee, the seat of the rower). Pure: place maps a point of the pose's
// own frame (x right, y up, z back, root on the floor) into the body's model space.
import { lerp } from '../race/pose.js';

// The model stands 1.80 m with its shoulders at 1.40 m; the athletes of the poses carry their
// shoulders a little higher, so the model is scaled by this much about the root.
export const FIT = 1.05;
// The ankle joint of the model above the floor (m).
export const ANKLE = 0.095;
const HIP_STRIDE_SPEED = 5.4;

// Targets for poseBody. index is the station of the pose, t the time within the phase.
export function planAthlete(pose, index, t, place) {
  const y = pose.eye[1],
    low = !pose.run && index === 3 ? pose.action || 0 : 0,
    row = !pose.run && index === 4 && !pose.watching,
    hipY = row ? 0.52 : Math.max(0.22, y - 0.84),
    hipZ = low ? 0.65 : 0.1,
    moving = Boolean(
      pose.run || pose.following || ([1, 3, 5, 6].includes(index) && !pose.watching),
    ),
    phase = t * (index === 6 ? 3.9 : HIP_STRIDE_SPEED),
    stride = moving ? Math.sin(phase) * 0.38 : 0,
    swing = moving ? Math.cos(phase) : 0;
  const feet = [-1, 1].map((side) => {
    // The foot that moves forward is the one that lifts; a crouch or a seat keeps both down.
    const lift = moving && !low && !row ? 0.11 * Math.max(0, -side * swing) : 0,
      z = row ? -0.8 : hipZ + side * stride + (low ? 0.4 : 0);
    return {
      ankle: place([side * 0.13, row ? 0.35 : ANKLE + low * 0.02 + lift, z]),
      knee: place([
        side * 0.14,
        Math.max(0.15, hipY * 0.52) + (row ? 0.18 : 0),
        hipZ - 0.12 + (row ? -0.5 : side * stride * 0.55),
      ]),
      pitch: lift * 4,
    };
  });
  const arms = [-1, 1].map((side, j) => ({
    hand: place(pose.hands[j]),
    elbow: place([
      side * 0.42,
      lerp(pose.shoulderY, pose.hands[j][1], 0.58) - 0.14,
      lerp(0.1, pose.hands[j][2], 0.47) + 0.12,
    ]),
  }));
  return {
    hips: place([0, hipY, hipZ]),
    neck: place([0, pose.shoulderY + 0.05, 0.1]),
    head: place([0, y - 0.115, 0.09]),
    pitch: Math.max(-0.6, Math.min(0.6, pose.pitch || 0)),
    feet,
    arms,
  };
}
