import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readScene } from '../src/race/gltf.js';
import { PROP_NAMES, place } from '../src/race/props.js';

// The parts and anchors the arena draws and reads for each prop.
const NEEDS = {
  skierg: {
    parts: ['frame', 'handle', 'cord'],
    anchors: ['pulley_L', 'pulley_R', 'counter', 'handle.cord'],
  },
  sled: { parts: ['sled', 'plate', 'rope'], anchors: ['grip_L', 'grip_R', 'rope_eye', 'plates'] },
  rower: {
    parts: ['frame', 'seat', 'handle', 'chain'],
    anchors: ['chain_exit', 'counter', 'handle.chain'],
  },
  kettlebell: { parts: ['kettlebell'], anchors: [] },
  sandbag: { parts: ['sandbag'], anchors: [] },
  wallball: { parts: ['ball'], anchors: [] },
  target: { parts: ['target'], anchors: [] },
};

const load = (name) => {
  const file = readFileSync(new URL(`../public/models/props/${name}.glb`, import.meta.url));
  return { bytes: file.byteLength, scene: readScene(file.buffer.slice(file.byteOffset)) };
};

describe('baked props', () => {
  it.each(PROP_NAMES)('%s has its parts, anchors and texture within budget', (name) => {
    const { bytes, scene } = load(name),
      nodes = (withMesh) =>
        scene.nodes.filter((n) => (n.mesh !== null) === withMesh).map((n) => n.name);
    expect(nodes(true).sort()).toEqual([...NEEDS[name].parts].sort());
    expect(nodes(false).sort()).toEqual([...NEEDS[name].anchors].sort());
    expect(scene.image?.mimeType).toBe('image/jpeg');
    const triangles = scene.meshes.reduce((sum, m) => sum + m.indices.length / 3, 0);
    expect(triangles).toBeLessThanOrEqual(10000);
    expect(bytes).toBeLessThanOrEqual(400 * 1024);
    for (const mesh of scene.meshes) {
      expect(mesh.uvs).toBeTruthy();
      expect(mesh.shine.length).toBe(mesh.positions.length / 3);
      expect(Math.max(...mesh.shine)).toBeLessThanOrEqual(1);
    }
  });

  it('models the SkiErg pulleys at shoulder-wide arm height', () => {
    const { scene } = load('skierg'),
      pulley = scene.nodes.find((n) => n.name === 'pulley_R').translation;
    expect(pulley[0]).toBeCloseTo(0.48);
    expect(pulley[1]).toBeGreaterThan(2);
  });
});

describe('place', () => {
  const apply = (m, p) =>
    [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);

  it('turns like the arena: yaw pi/2 sends local x to -z', () => {
    const m = place.at([1, 2, 3], Math.PI / 2);
    apply(m, [1, 0, 0]).forEach((v, k) => expect(v).toBeCloseTo([1, 2, 2][k]));
  });

  it('stretches a unit part between two points', () => {
    const a = [0, 1, 0],
      b = [0.3, 0.2, -0.4],
      m = place.between(a, b);
    apply(m, [0, 0, 0]).forEach((v, k) => expect(v).toBeCloseTo(a[k]));
    apply(m, [0, 1, 0]).forEach((v, k) => expect(v).toBeCloseTo(b[k]));
  });

  it('frames a part across one direction and up another', () => {
    const m = place.frame([0, 0, 0], [1, 0, 0], [0, 0.5, 0.5]);
    apply(m, [1, 0, 0]).forEach((v, k) => expect(v).toBeCloseTo([1, 0, 0][k]));
    apply(m, [0, 1, 0]).forEach((v, k) =>
      expect(v).toBeCloseTo([0, Math.SQRT1_2, Math.SQRT1_2][k]),
    );
  });
});
