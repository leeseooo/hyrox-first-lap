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
    holds = r.stationHolds(i, eq, { ...s, profile: r.profile });
  r.playerArms(participantPose({ ...s, profile: r.profile }), null, r.profile, holds);
  const bones = new Float32Array(sent.bones),
    items = r.stationProps(i, eq, s, true, r.arms.reached, holds, r.arms.handles);
  return { eq, holds, bones, items, reached: r.arms.reached };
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

describe.each([
  ['men-single', 'male'],
  ['women-single', 'female'],
])('%s working the stations with modelled arms', (division, sex) => {
  const r = arena(division, sex),
    rig = r.arms.models.get(sex).rig;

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
    // Hands move fast in a few strokes (arms snapping straight), but a flip turns them 90+.
    expect(worst).toBeLessThan(20);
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

  it('keeps the wall ball in the hands and throws it from there', () => {
    let last = null;
    for (const time of frames(3)) {
      const { eq, items } = work(r, 7, time),
        ball = [...items.find((item) => item[1] === 'ball')[2].slice(12, 15)];
      // Held, the ball drawn between the palms is the ball the throw starts from.
      if (eq.held) expect(vec.length(vec.sub(ball, eq.ball))).toBeLessThan(0.01);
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
