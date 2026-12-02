import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { makeProfile } from '../src/data/divisions.js';
import { AthleteArms } from '../src/race/athlete.js';
import { ArenaRenderer, participantPose, workerPose } from '../src/race/arena.js';
import { readScene, readSkinnedMesh } from '../src/race/gltf.js';
import { PROP_NAMES } from '../src/race/props.js';
import { armRig, compactSkin, compose, vec } from '../src/race/rig.js';

const read = (path) => {
  const file = readFileSync(new URL(`../public/${path}`, import.meta.url));
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
};
// A WebGL context that accepts every call and draws nothing: enough to pose arms and props. It
// keeps the last bone matrices the arms sent.
const sent = { bones: null };
const gl = new Proxy(
  {},
  {
    get: (_, key) =>
      /^[A-Z_0-9]+$/.test(key)
        ? 1
        : (...args) => {
            if (key === 'uniformMatrix4fv' && args[2]?.length > 16) sent.bones = args[2];
            return null;
          },
  },
);
// The baked props as the renderer sees them: which are loaded and where their anchors sit.
const loadedProps = (names = PROP_NAMES) => {
  const anchors = new Map(
    names.map((name) => {
      const scene = readScene(read(`models/props/${name}.glb`));
      return [
        name,
        new Map(
          scene.nodes
            .filter((n) => n.mesh === null)
            .map((n) => [n.name, [...compose(n.translation, n.rotation, n.scale).slice(12, 15)]]),
        ),
      ];
    }),
  );
  return {
    ready: (name) => anchors.has(name),
    anchor: (name, node) => anchors.get(name)?.get(node) || null,
  };
};
// An arena renderer with the modelled arms and props loaded, minus the canvas.
const arena = (division, sex) => {
  const r = Object.create(ArenaRenderer.prototype),
    mesh = compactSkin(readSkinnedMesh(read(`models/arms-${sex}.glb`)));
  r.profile = makeProfile(division, sex);
  r.arms = new AthleteArms(gl, { fogColor: [0, 0, 0], fog: { near: 1, far: 2 }, light: [0, 1, 0] });
  r.arms.models.set(sex, { ready: true, mesh, rig: armRig(mesh), uniforms: {}, buffers: [] });
  r.props = loadedProps();
  return r;
};
// One frame of the player working station i, the way render() poses the arms and the kit.
const work = (r, i, time) => {
  const s = { phase: i * 2 + 1, mode: 'workout', phaseTime: time, progress: 0.3, reduced: false },
    eq = workerPose({ ...s, profile: r.profile }),
    holds = r.stationHolds(i, eq, { ...s, profile: r.profile }),
    pose = participantPose({ ...s, profile: r.profile });
  r.playerArms(pose, null, r.profile, holds);
  const bones = new Float32Array(sent.bones),
    items = r.stationProps(i, eq, s, true, r.arms.reached, holds, r.arms.handles);
  return { pose, eq, holds, bones, items, reached: r.arms.reached, handles: r.arms.handles };
};
// The turn (degrees) of one joint between two posed frames.
const turnBetween = (a, b, id) => {
  const axes = (m) =>
    [0, 4, 8].map((c) => vec.normalize([m[id * 16 + c], m[id * 16 + c + 1], m[id * 16 + c + 2]]));
  const [p, q] = [axes(a), axes(b)],
    trace = p.reduce((sum, axis, c) => sum + vec.dot(axis, q[c]), 0);
  return (Math.acos(Math.min(1, Math.max(-1, (trace - 1) / 2))) * 180) / Math.PI;
};
const frames = (seconds) => Array.from({ length: seconds * 60 }, (_, k) => k / 60);
// A point of a posed joint (rest place p) in the world: the arms model faces +z, half a turn from
// the athlete.
const jointAt = (bones, id, p, pose) => {
  const m = bones.subarray(id * 16, id * 16 + 16),
    q = [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]),
    turn = pose.yaw + Math.PI;
  return vec.add(pose.root, [
    q[0] * Math.cos(turn) + q[2] * Math.sin(turn),
    q[1],
    -q[0] * Math.sin(turn) + q[2] * Math.cos(turn),
  ]);
};
// Which way a posed palm faces in the world.
const palmOf = (bones, side, pose) =>
  vec.normalize(
    vec.sub(
      jointAt(bones, side.ids[2], side.palm, pose),
      jointAt(bones, side.ids[2], [0, 0, 0], pose),
    ),
  );

describe.each([
  ['men-single', 'male'],
  ['women-single', 'female'],
  ['mixed-doubles', 'female'],
])('%s working the stations with modelled arms', (division, sex) => {
  const r = arena(division, sex),
    { rig, mesh } = r.arms.models.get(sex),
    wrists = (bones, pose) =>
      rig.sides.map((side) => {
        const m = rig.globals[mesh.skin.joints[side.ids[2]]];
        return jointAt(bones, side.ids[2], [m[12], m[13], m[14]], pose);
      });

  it.each([0, 1, 2, 4, 5, 7])('never turns a hand over between frames at station %i', (i) => {
    let last = null,
      worst = 0;
    for (const time of frames(4)) {
      const { bones } = work(r, i, time);
      if (last)
        for (const side of rig.sides)
          worst = Math.max(worst, turnBetween(last, bones, side.ids[2]));
      last = bones;
    }
    // Hands move fast in a few strokes (an arm swinging out straight), but a flip turns them 90+.
    expect(worst).toBeLessThan(14);
  });

  it.each([0, 1, 2, 4, 5, 7])('keeps each hand on the end of its forearm at station %i', (i) => {
    for (const time of frames(2)) {
      const { bones, pose } = work(r, i, time);
      for (const side of rig.sides) {
        const m = rig.globals[mesh.skin.joints[side.ids[2]]],
          wrist = [m[12], m[13], m[14]];
        // Where the forearm carries the wrist, and where the hand turns about.
        expect(
          vec.length(
            vec.sub(
              jointAt(bones, side.ids[1], wrist, pose),
              jointAt(bones, side.ids[2], wrist, pose),
            ),
          ),
        ).toBeLessThan(0.003);
      }
    }
  });

  it.each([0, 1, 2, 4, 5, 7])('moves the hands no faster than they are led at station %i', (i) => {
    let last = null,
      worst = 0;
    for (const time of frames(4)) {
      const { bones, pose } = work(r, i, time),
        now = { wrists: wrists(bones, pose), led: pose.hands.map((h) => r.worldPoint(pose, h)) };
      if (last)
        for (const k of [0, 1])
          worst = Math.max(
            worst,
            vec.length(vec.sub(now.wrists[k], last.wrists[k])) -
              vec.length(vec.sub(now.led[k], last.led[k])),
          );
      last = now;
    }
    expect(worst).toBeLessThan(0.02);
  });

  it('closes the hands on the sled poles', () => {
    for (const time of frames(2)) {
      const { holds, reached } = work(r, 1, time);
      holds.forEach((hold, k) =>
        expect(
          Math.hypot(reached[k][0] - hold.point[0], reached[k][2] - hold.point[2]),
        ).toBeLessThan(0.01),
      );
    }
  });

  it('draws the SkiErg handles the way the fists hold them', () => {
    for (const time of frames(2)) {
      const { items, handles } = work(r, 0, time);
      items
        .filter((item) => item[1] === 'handle')
        .forEach((item, k) => {
          const along = vec.normalize([item[2][4], item[2][5], item[2][6]]);
          expect(vec.dot(along, vec.normalize(handles[k]))).toBeGreaterThan(0.9998);
        });
    }
  });

  it('rows with an overhand grip and feeds the sled rope in from ahead', () => {
    for (const time of frames(2)) {
      const { bones, pose } = work(r, 4, time);
      for (const side of rig.sides) expect(-palmOf(bones, side, pose)[1]).toBeGreaterThan(0.8);
    }
    const { eq, holds } = work(r, 2, 0.5),
      ahead = [-Math.sin(eq.yaw), 0, -Math.cos(eq.yaw)];
    for (const hold of holds) expect(vec.dot(hold.axis, ahead)).toBeGreaterThan(0.3);
  });

  it('lets go of the wall ball and catches it without moving the hands or the camera', () => {
    // The moment within [from, to] the ball leaves or lands in the hands, to 0.1 ms.
    const flip = (from, to) => {
      const held = work(r, 7, from).eq.held;
      while (to - from > 1e-4) {
        const mid = (from + to) / 2;
        if (work(r, 7, mid).eq.held === held) from = mid;
        else to = mid;
      }
      return [from, to];
    };
    for (const [before, after] of [flip(0.3, 0.9), flip(1, 1.45)]) {
      const [a, b] = [before, after].map((time) => work(r, 7, time));
      expect(a.eq.held).not.toBe(b.eq.held);
      const [wa, wb] = [wrists(a.bones, a.pose), wrists(b.bones, b.pose)];
      for (const k of [0, 1]) expect(vec.length(vec.sub(wa[k], wb[k]))).toBeLessThan(0.003);
      expect(Math.abs(a.pose.pitch - b.pose.pitch)).toBeLessThan(0.01);
    }
  });

  it('lets the wall ball rise into view without filling it or touching the face', () => {
    for (const time of frames(3)) {
      const { pose, eq } = work(r, 7, time),
        to = vec.sub(eq.ball, pose.eye),
        far = vec.length(to),
        // How far up from level the ball is, and the half-angle it fills, against the view.
        up = (Math.atan2(to[1], Math.hypot(to[0], to[2])) * 180) / Math.PI,
        size = (Math.asin(0.175 / far) * 180) / Math.PI,
        look = (pose.pitch * 180) / Math.PI,
        half = pose.fov / 2,
        seen = Math.max(0, Math.min(up + size, look + half) - Math.max(up - size, look - half));
      // Clear of a face about 12 cm deep in front of the eyes (the teammate's is drawn).
      expect(far).toBeGreaterThan(0.29);
      expect(seen / pose.fov).toBeLessThan(0.7);
    }
  });

  it('reports the handles in the world, whichever way the athlete faces', () => {
    // An overhand bar in front of an athlete turned off the track's axis.
    const yaw = 0.7,
      root = [1, 0, 2],
      at = ([x, y, z]) => [
        root[0] + x * Math.cos(yaw) + z * Math.sin(yaw),
        y,
        root[2] - x * Math.sin(yaw) + z * Math.cos(yaw),
      ],
      across = (side) => vec.sub(at([-side, 0, 0]), root),
      sides = [-1, 1];
    r.arms.draw(sex, null, at([0, 1.68, 0]), {
      root,
      yaw,
      shoulders: sides.map((side) => at([side * 0.22, 1.41, 0.1])),
      elbows: sides.map((side) => at([side * 0.42, 1.1, -0.05])),
      hands: sides.map((side) => at([side * 0.22, 1.1, -0.3])),
      palms: sides.map(() => [0, -1, 0]),
      grip: 0,
      holds: sides.map((side) => ({
        point: at([side * 0.22, 1.1, -0.3]),
        axis: across(side),
        radius: 0.02,
      })),
    });
    sides.forEach((side, k) =>
      expect(vec.dot(vec.normalize(r.arms.handles[k]), across(side))).toBeGreaterThan(0.99),
    );
  });

  it('keeps the wall ball in the hands and throws it from there', () => {
    let last = null;
    for (const time of frames(3)) {
      const { eq, items } = work(r, 7, time),
        ball = [...items.find((item) => item[1] === 'ball')[2].slice(12, 15)];
      // Held, the ball drawn between the palms is the ball the throw starts from.
      if (eq.held) expect(vec.length(vec.sub(ball, eq.ball))).toBeLessThan(0.01);
      // Thrown, it is the ball in flight, whatever the empty hands do.
      else expect(vec.length(vec.sub(ball, eq.ball))).toBeLessThan(1e-4);
      // So it never jumps further between frames than the ball itself moves.
      if (last)
        expect(vec.length(vec.sub(ball, last.ball))).toBeLessThan(
          vec.length(vec.sub(eq.ball, last.eq.ball)) + 0.02,
        );
      last = { ball, eq };
    }
  });
});

describe('arena equipment', () => {
  it('keeps finished stations when the props arrive', () => {
    const r = Object.create(ArenaRenderer.prototype),
      finished = { root: [0, 0, 0] };
    Object.assign(r, {
      settled: new Map([[0, finished]]),
      idlePoses: new Map(),
      stationBatches: new Map([[0, { pose: finished, batch: 'drawn without props' }]]),
      deleteBatch: vi.fn(),
      buildWorld: vi.fn(),
    });
    r.propsLoaded();
    expect(r.settled.get(0)).toBe(finished);
    expect(r.stationBatches.size).toBe(0);
    expect(r.deleteBatch).toHaveBeenCalledWith('drawn without props');
    expect(r.buildWorld).toHaveBeenCalled();
    // Starting over does forget them.
    r.clearEquipment();
    expect(r.settled.size).toBe(0);
  });

  it('shows the target even when the ball model fails to load', () => {
    const r = Object.create(ArenaRenderer.prototype);
    r.profile = makeProfile('men-single', 'male');
    r.props = loadedProps(PROP_NAMES.filter((name) => name !== 'wallball'));
    const s = { phase: 15, mode: 'workout', phaseTime: 0, progress: 0, profile: r.profile },
      items = r.stationProps(7, workerPose(s), s, false);
    expect(items.map((item) => item[1])).toEqual(['target']);
  });
});
