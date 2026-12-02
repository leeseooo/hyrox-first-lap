import { readFileSync } from 'node:fs';
import { Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { rigMeshOf } from '../src/render/arms.js';
import { ANKLE, FIT, planAthlete } from '../src/render/bodyplan.js';
import {
  apply,
  bodyRig,
  boneMatrix,
  poseBody,
  posedPoint,
  restTargets,
} from '../src/render/bodyrig.js';
import { exercisePose } from '../src/race/pose.js';

const loader = new GLTFLoader();
loader.register((parser) => {
  parser.loadImageSource = async () => new Texture();
  return { name: 'STUB_IMAGES' };
});
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
let rig;
beforeAll(async () => {
  const bytes = readFileSync(new URL('../public/models/people/body-male.glb', import.meta.url)),
    gltf = await loader.parseAsync(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      '',
    ),
    mesh = rigMeshOf(gltf);
  rig = bodyRig(mesh.nodes, mesh.skin);
});

describe('body rig', () => {
  it('reads the rest skeleton of the model', () => {
    expect(rig.count).toBe(18);
    expect(rig.torso).toBeCloseTo(0.54, 2);
    expect(rig.leg[0]).toBeGreaterThan(0.35);
    expect(rig.head('hips')[1]).toBeCloseTo(0.91, 2);
  });

  it('leaves the model alone when it is asked for its own rest pose', () => {
    const skin = poseBody(rig, restTargets(rig));
    for (const name of rig.names) {
      if (name === 'root') continue;
      // the solver keeps a legs slight bend (1.5 percent slack), so knees may drift a little
      const slack = name.startsWith('shin') ? 0.08 : 6e-3;
      expect(dist(posedPoint(rig, skin, name), rig.head(name)), name).toBeLessThan(slack);
    }
  });

  it('builds a bone matrix that moves the rest head to the target', () => {
    const h = [0.2, 1.4, 0.1],
      d = [0.3, -0.9, 0.1],
      p = [1, 2, 3],
      m = boneMatrix(h, d, p, [0, 0.38, 0, 0.92], 1.1);
    expect(dist(apply(m, h), p)).toBeLessThan(1e-5);
  });

  it('keeps the neck exact and the spine inside its stretch range for a deep lean', () => {
    const t = { ...restTargets(rig), hips: [0, 0.4, -0.6], neck: [0, 1.0, 0.1] },
      skin = poseBody(rig, t),
      neck = posedPoint(rig, skin, 'neck'),
      hips = posedPoint(rig, skin, 'hips');
    expect(dist(neck, t.neck)).toBeLessThan(2e-3);
    const ratio = dist(neck, hips) / rig.torso;
    expect(ratio).toBeGreaterThan(0.87);
    expect(ratio).toBeLessThan(1.13);
  });

  it('plants the ankles on their targets while the knees bend forwards', () => {
    const t = restTargets(rig);
    t.feet = [
      { ankle: [0.1, 0.35, 0.45], knee: [0.12, 0.6, 0.9] },
      { ankle: [-0.1, 0.095, -0.1], knee: [-0.12, 0.55, 0.3] },
    ];
    const skin = poseBody(rig, t);
    expect(dist(posedPoint(rig, skin, 'foot_L'), t.feet[0].ankle)).toBeLessThan(5e-3);
    expect(dist(posedPoint(rig, skin, 'foot_R'), t.feet[1].ankle)).toBeLessThan(5e-3);
    // the knee lies on the pole side of the hip to ankle line, so it sits ahead of their midpoint
    expect(posedPoint(rig, skin, 'shin_L')[2]).toBeGreaterThan(0.25);
  });

  it('reaches for the hands of the far mesh and stays finite', () => {
    const t = restTargets(rig);
    t.arms = [
      { hand: [0.3, 1.6, 0.5], elbow: [0.5, 1.4, 0.2] },
      { hand: [-0.3, 1.2, 0.6], elbow: [-0.5, 1.1, 0.2] },
    ];
    const skin = poseBody(rig, t);
    expect(skin.every(Number.isFinite)).toBe(true);
    expect(dist(posedPoint(rig, skin, 'hand_L'), t.arms[0].hand)).toBeLessThan(0.08);
  });
});

describe('athlete plan', () => {
  // The pose frame (x right, y up, z back) to the model frame (x left, y up, z ahead).
  const place = (v) => [-v[0] / FIT, v[1] / FIT, -v[2] / FIT];
  const profile = { playerSex: 'male', partnerSex: 'female', doubles: true, targetHeight: 1.75 };

  it.each([...Array(16).keys()])('phase %i gives reachable targets in one piece', (phase) => {
    const pose = exercisePose({ phase, progress: 0.4, phaseTime: 4, reduced: false, profile }),
      plan = planAthlete(pose, pose.index, 4, place),
      skin = poseBody(rig, plan);
    expect(skin.every(Number.isFinite)).toBe(true);
    // Neither leg is asked for more than the model can stretch to, hips to ankle.
    const hips = posedPoint(rig, skin, 'hips');
    for (const [i, side] of ['L', 'R'].entries()) {
      const reach = dist(plan.feet[i].ankle, hips),
        legs = rig.leg[0] + rig.leg[1];
      expect(reach, side).toBeLessThan(legs * 1.16);
      expect(plan.feet[i].ankle[1]).toBeGreaterThanOrEqual(ANKLE / FIT - 1e-6);
    }
  });
});
