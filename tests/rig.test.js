import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readSkinnedMesh } from '../src/race/gltf.js';
import {
  armRig,
  compactSkin,
  fromTo,
  invert,
  multiply,
  poseArms,
  rotate,
  solveTwoBone,
  vec,
} from '../src/race/rig.js';

const close = (a, b, digits = 4) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], digits));
const model = (sex) => {
  const file = readFileSync(new URL(`../public/models/arms-${sex}.glb`, import.meta.url));
  return compactSkin(
    readSkinnedMesh(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)),
  );
};

describe('rig maths', () => {
  it('rotates one direction onto another', () => {
    const u = vec.normalize([1, 2, 3]),
      v = vec.normalize([-2, 0.5, 1]);
    close(rotate(fromTo(u, v), u), v);
    close(rotate(fromTo(u, vec.scale(u, -1)), u), vec.scale(u, -1));
  });

  it('keeps both bone lengths and bends towards the pole', () => {
    const s = [0, 1.4, 0],
      { elbow, wrist } = solveTwoBone(s, [0.1, 1.1, -0.35], [0.4, 1.1, 0.2], 0.25, 0.26);
    expect(vec.length(vec.sub(elbow, s))).toBeCloseTo(0.25, 5);
    expect(vec.length(vec.sub(wrist, elbow))).toBeCloseTo(0.26, 5);
    expect(elbow[0]).toBeGreaterThan(0.05);
  });

  it('inverts affine matrices', () => {
    const m = new Float32Array([0, 0.02, 0, 0, -0.02, 0, 0, 0, 0, 0, 0.02, 0, 1, 2, 3, 1]);
    close(multiply(m, invert(m)), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  });

  it('straightens the arm when the target is out of reach', () => {
    const { elbow, wrist } = solveTwoBone([0, 0, 0], [0, 0, -5], [0, -1, 0], 0.25, 0.26);
    expect(vec.length(wrist)).toBeCloseTo(0.51, 3);
    expect(vec.length(vec.sub(wrist, elbow))).toBeCloseTo(0.26, 3);
  });
});

describe.each(['male', 'female'])('%s arms model', (sex) => {
  const mesh = model(sex),
    rig = armRig(mesh);

  it('ships a light skinned mesh with a base colour texture', () => {
    expect(mesh.indices.length / 3).toBeLessThanOrEqual(8000);
    expect(mesh.positions.length / 3).toBeLessThan(65536);
    expect(mesh.image?.mimeType).toBe('image/webp');
    // Only the arm, finger and thumb joints stay, well inside the smallest WebGL uniform budget.
    expect(rig.count).toBe(16);
    expect(rig.sides.every((side) => side.fingers?.length === 3 && side.thumb)).toBe(true);
  });

  it('measures real arm lengths in metres', () => {
    for (const side of rig.sides) {
      expect(side.upper).toBeGreaterThan(0.2);
      expect(side.upper).toBeLessThan(0.35);
      expect(side.lower).toBeGreaterThan(0.2);
      expect(side.lower).toBeLessThan(0.35);
    }
  });

  const targets = (grip) =>
    [-1, 1].map((x) => ({
      shoulder: [-x * 0.22, 1.41, -0.1],
      elbow: [-x * 0.42, 1.1, 0.05],
      hand: [-x * 0.25, 1.15, 0.4],
      palm: [x, 0, 0],
      grip,
    }));
  const jointAt = (bones, id, p) => {
    const m = bones.subarray(id * 16, id * 16 + 16);
    return [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
  };

  it('closes the fingers towards the palm when gripping', () => {
    const open = poseArms(rig, mesh, targets(0)),
      fist = poseArms(rig, mesh, targets(1));
    rig.sides.forEach((side, j) => {
      const tips = rig.globals[mesh.skin.joints[side.fingers[1]]],
        p = [tips[12], tips[13], tips[14]],
        palm = targets(1)[j].palm,
        shift = vec.sub(jointAt(fist, side.fingers[1], p), jointAt(open, side.fingers[1], p));
      expect(vec.dot(shift, palm)).toBeGreaterThan(0.01);
    });
  });

  it('puts the posed shoulders and hands where they were asked', () => {
    const asked = [-1, 1].map((x) => ({
      shoulder: [-x * 0.22, 1.41, -0.1],
      elbow: [-x * 0.42, 1.1, 0.05],
      hand: [-x * 0.25, 1.15, 0.4],
      palm: [x, 0, 0],
    }));
    const bones = poseArms(rig, mesh, asked);
    rig.sides.forEach((side, j) => {
      // The arm joint matrix carries the rest shoulder onto the target shoulder.
      const arm = rig.globals[mesh.skin.joints[side.ids[0]]];
      close(jointAt(bones, side.ids[0], [arm[12], arm[13], arm[14]]), asked[j].shoulder, 3);
    });
  });

  it('reports where the palms reached, short of a target out of reach', () => {
    const asked = (y, z) =>
        [-1, 1].map((x) => ({
          shoulder: [-x * 0.22, 1.41, -0.1],
          elbow: [-x * 0.42, 1.1, 0.05],
          hand: [-x * 0.25, y, z],
          palm: [x, 0, 0],
        })),
      near = [],
      far = [];
    poseArms(rig, mesh, asked(1.15, 0.25), near);
    poseArms(rig, mesh, asked(3, 0.4), far);
    rig.sides.forEach((side, j) => {
      expect(vec.length(vec.sub(near[j], asked(1.15, 0.25)[j].hand))).toBeLessThan(0.005);
      const span = vec.length(vec.sub(far[j], asked(3, 0.4)[j].shoulder));
      expect(far[j][1]).toBeLessThan(3);
      expect(span).toBeLessThanOrEqual(side.upper + side.lower + side.reach + 1e-3);
    });
  });

  // Both hands holding a bar in front of the chest; the bar runs along x unless axis says otherwise.
  const bar = (hold) =>
    [-1, 1].map((x) => ({
      shoulder: [-x * 0.22, 1.41, -0.1],
      elbow: [-x * 0.42, 1.1, 0.05],
      hand: [-x * 0.22, 1.1, 0.3],
      palm: [0, -1, 0],
      grip: 0,
      hold: hold && { point: [-x * 0.22, 1.1, 0.3], axis: [x, 0, 0], radius: 0.02, ...hold },
    }));
  const restHead = (id) => {
    const m = rig.globals[mesh.skin.joints[id]];
    return [m[12], m[13], m[14]];
  };
  // How far a posed joint sits from the bar's axis (the bar runs along x).
  const fromBar = (bones, id, centre) => {
    const p = jointAt(bones, id, restHead(id));
    return Math.hypot(p[1] - centre[1], p[2] - centre[2]);
  };
  // The turn (degrees) between the same joint posed two ways.
  const turnBetween = (a, b, id) => {
    const axes = (m) =>
      [0, 4, 8].map((c) => vec.normalize([m[id * 16 + c], m[id * 16 + c + 1], m[id * 16 + c + 2]]));
    const [p, q] = [axes(a), axes(b)],
      trace = p.reduce((sum, axis, c) => sum + vec.dot(axis, q[c]), 0);
    return (Math.acos(Math.min(1, Math.max(-1, (trace - 1) / 2))) * 180) / Math.PI;
  };
  // Which way a posed palm faces, and a posed forearm points (elbow to wrist).
  const palmOf = (bones, side) => {
    const m = bones.subarray(side.ids[2] * 16, side.ids[2] * 16 + 16),
      p = side.palm;
    return vec.normalize([0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2]));
  };
  const forearmOf = (bones, side) =>
    vec.normalize(
      vec.sub(
        jointAt(bones, side.ids[2], restHead(side.ids[2])),
        jointAt(bones, side.ids[1], restHead(side.ids[1])),
      ),
    );
  // A finger's far end: past its last joint by most of the bone before.
  const fingertip = (bones, side) => {
    const [, middle, last] = side.fingers.map(restHead);
    return jointAt(bones, side.fingers[2], vec.add(last, vec.scale(vec.sub(last, middle), 0.6)));
  };
  // How a joint sits on the one it hangs from.
  const relative = (bones, parent, child) =>
    multiply(
      invert(bones.subarray(parent * 16, parent * 16 + 16)),
      bones.subarray(child * 16, child * 16 + 16),
    );

  it.each([0.016, 0.024])('wraps the fingers and thumb round a %s m bar', (radius) => {
    const reached = [],
      held = poseArms(rig, mesh, bar({ radius }), reached),
      open = poseArms(rig, mesh, bar(null));
    rig.sides.forEach((side, j) => {
      const centre = bar({ radius })[j].hold.point;
      // The bar sits in the hand where it was asked to be.
      expect(vec.length(vec.sub(reached[j], centre))).toBeLessThan(0.005);
      // Each finger joint rests on the bar, its pad between bone and bar: not sunk in, not off it.
      for (const id of side.fingers.slice(1)) {
        expect(fromBar(held, id, centre) - radius).toBeGreaterThan(0.006);
        expect(fromBar(held, id, centre) - radius).toBeLessThan(0.022);
      }
      // So does the fingertip, the last joint closed over the bar too.
      const end = fingertip(held, side);
      expect(Math.hypot(end[1] - centre[1], end[2] - centre[2]) - radius).toBeLessThan(0.016);
      // The thumb closes over the bar from the other side, its tip reaching along the bar towards
      // the fingers rather than off the end it sits by (the end the axis points to).
      const tip = jointAt(
        held,
        side.thumb[1],
        vec.add(restHead(side.thumb[1]), vec.scale(side.thumbAxis, 0.025)),
      );
      expect(fromBar(held, side.thumb[1], centre) - radius).toBeGreaterThan(-0.005);
      expect(fromBar(held, side.thumb[1], centre) - radius).toBeLessThan(0.03);
      expect(-vec.dot(vec.sub(tip, centre), bar({})[j].hold.axis)).toBeGreaterThan(-0.008);
      // Its tip curls over the bar.
      expect(
        turnBetween(
          relative(held, side.thumb[0], side.thumb[1]),
          relative(open, side.thumb[0], side.thumb[1]),
          0,
        ),
      ).toBeGreaterThan(30);
      expect(fromBar(open, side.fingers[2], centre)).toBeGreaterThan(0.07);
    });
  });

  it('bends the wrist to cross a tilted handle, and tilts it in the fist past that', () => {
    // How far (degrees) the handle in each fist lies off a bar turned by `degrees` about y.
    const tilted = (degrees) => {
      const a = (degrees * Math.PI) / 180,
        axis = (j) => [(j === 0 ? -1 : 1) * Math.cos(a), 0, Math.sin(a)],
        handles = [];
      poseArms(
        rig,
        mesh,
        bar({}).map((t, j) => ({ ...t, hold: { ...t.hold, axis: axis(j) } })),
        [],
        handles,
      );
      expect(handles).toHaveLength(2);
      return handles.map((h, j) => (Math.acos(Math.min(1, vec.dot(h, axis(j)))) * 180) / Math.PI);
    };
    // Here the forearms point in and forward, so even a straight bar needs the wrists bent about
    // 30 degrees; within that the handle lies where it was asked.
    for (const off of [...tilted(0), ...tilted(-20)]) expect(off).toBeLessThan(3);
    // Turned towards the forearm line it needs more than a wrist can bend: it tilts in the fist.
    for (const off of tilted(40)) expect(off).toBeGreaterThan(15);
  });

  it('turns the palm across a fixed handle only once it leans off the forearm', () => {
    // A handle `degrees` off each forearm, leaning the way the pose wants the palm to face; posed a
    // few times over, as the handle moves the forearm.
    const lean = (degrees) => {
      const a = (degrees * Math.PI) / 180;
      let bones = poseArms(rig, mesh, bar(null)),
        asked;
      for (let k = 0; k < 4; k++) {
        asked = bar({}).map((t, j) => {
          const forearm = forearmOf(bones, rig.sides[j]),
            palm = vec.normalize(vec.sub(t.palm, vec.scale(forearm, vec.dot(t.palm, forearm))));
          return {
            ...t,
            hold: {
              ...t.hold,
              axis: vec.add(vec.scale(forearm, Math.cos(a)), vec.scale(palm, Math.sin(a))),
            },
          };
        });
        bones = poseArms(rig, mesh, asked);
      }
      return rig.sides.map((side, j) => {
        const forearm = forearmOf(bones, side),
          axis = asked[j].hold.axis;
        return {
          palm: palmOf(bones, side),
          axis,
          asked: vec.normalize(vec.sub([0, -1, 0], vec.scale(forearm, -forearm[1]))),
          lean: vec.length(vec.sub(axis, vec.scale(forearm, vec.dot(axis, forearm)))),
        };
      });
    };
    // Nearly along the forearm it says little about the palm: the pose's palm holds.
    for (const hand of lean(5)) {
      expect(hand.lean).toBeLessThan(0.15);
      expect(vec.dot(hand.palm, hand.asked)).toBeGreaterThan(0.95);
    }
    // Well off it, the palm faces square across it.
    for (const hand of lean(35)) {
      expect(hand.lean).toBeGreaterThan(0.45);
      expect(Math.abs(vec.dot(hand.palm, hand.axis))).toBeLessThan(0.1);
    }
  });

  it('keeps the fist steady while a cord swings across the forearm', () => {
    // A SkiErg-like cord swinging from ahead and below to straight up passes the forearm line.
    let last = null,
      worst = 0;
    for (let degrees = -60; degrees <= 90; degrees += 2) {
      const a = (degrees * Math.PI) / 180,
        cord = [0, Math.sin(a), Math.cos(a)],
        handles = [],
        bones = poseArms(
          rig,
          mesh,
          [-1, 1].map((x, j) => ({
            ...bar(null)[j],
            palm: [x, 0, 0],
            hold: { ...bar({})[j].hold, axis: cord, free: true },
          })),
          [],
          handles,
        );
      if (last)
        for (const side of rig.sides)
          worst = Math.max(worst, turnBetween(last, bones, side.ids[2]));
      last = bones;
      // The handle only tilts part way after the cord, but always towards it.
      rig.sides.forEach((side, j) => {
        const forearm = forearmOf(bones, side),
          pull = vec.dot(cord, forearm);
        if (Math.abs(pull) > 0.3)
          expect(vec.dot(handles[j], forearm) * Math.sign(pull)).toBeGreaterThan(0.1);
      });
    }
    expect(worst).toBeLessThan(4);
  });

  it.each([0.175, 0.3])('never bends a finger joint back past rest round a %s m ball', (radius) => {
    const ball = (hold) =>
        bar(null).map((t) => ({
          ...t,
          hold: hold && { point: [0, 1.1, 0.42], radius, sphere: true },
        })),
      held = poseArms(rig, mesh, ball(true)),
      open = poseArms(rig, mesh, ball(false));
    rig.sides.forEach((side) => {
      const [, middle, last] = side.fingers.map(restHead),
        // Each finger bone with the point at its far end, and the bone (or hand) it hangs from.
        bones = [
          [side.ids[2], side.fingers[0], middle],
          [side.fingers[0], side.fingers[1], last],
          [side.fingers[1], side.fingers[2], vec.add(last, vec.scale(vec.sub(last, middle), 0.6))],
        ];
      // How far a bone's far end comes out in front of the palm, seen from the bone it hangs from
      // (carried back to that bone's rest place): this grows as the joint closes.
      const closed = (posed, [parent, child, end]) =>
        vec.dot(
          jointAt(
            multiply(
              invert(posed.subarray(parent * 16, parent * 16 + 16)),
              posed.subarray(child * 16, child * 16 + 16),
            ),
            0,
            end,
          ),
          side.palm,
        );
      for (const bone of bones)
        expect(closed(held, bone)).toBeGreaterThan(closed(open, bone) - 0.0005);
    });
  });

  it.each([0.165, 0.175])('rests the thumb on a %s m ball rather than in it', (radius) => {
    const reached = [],
      held = poseArms(
        rig,
        mesh,
        bar(null).map((t) => ({ ...t, hold: { point: [0, 1.1, 0.32], radius, sphere: true } })),
        reached,
      );
    rig.sides.forEach((side, j) => {
      const joint = jointAt(held, side.thumb[1], restHead(side.thumb[1]));
      expect(vec.length(vec.sub(joint, reached[j])) - radius).toBeGreaterThan(-0.006);
    });
  });
});
