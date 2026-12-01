import { readFileSync, statSync } from 'node:fs';
import { Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { PROP_FILES, nodeName, readProp } from '../src/render/assets.js';
import { rigMeshOf } from '../src/render/arms.js';

// The parts and anchors the three.js renderer places and reads for each prop (the contract).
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

// Triangle budget per prop (docs/3d-asset-renewal-plan.md): hand-held 5k, large 8k, small 2k.
const TRIANGLES = {
  skierg: 8000,
  sled: 8000,
  rower: 8000,
  kettlebell: 5000,
  sandbag: 5000,
  wallball: 5000,
  target: 8000,
};

const MB = 1024 * 1024;
const dir = new URL('../public/models/', import.meta.url);

// Node has no image decoding, so every texture is an empty stand-in; geometry and nodes are real.
const loader = new GLTFLoader();
loader.register((parser) => {
  parser.loadImageSource = async () => new Texture();
  return { name: 'STUB_IMAGES' };
});
const read = (file) => {
  const bytes = readFileSync(new URL(file, dir));
  return loader.parseAsync(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    '',
  );
};

describe('props through GLTFLoader', () => {
  it('loads every prop of the plan', () => {
    expect([...PROP_FILES].sort()).toEqual(Object.keys(NEEDS).sort());
  });

  it.each(PROP_FILES)('%s keeps its parts and anchors, and stays within budget', async (name) => {
    const gltf = await read(`props/${name}.glb`),
      prop = readProp(gltf);
    expect([...prop.parts.keys()].sort()).toEqual([...NEEDS[name].parts].sort());
    expect([...prop.anchors.keys()].sort()).toEqual([...NEEDS[name].anchors].sort());
    for (const point of prop.anchors.values()) {
      expect(point).toHaveLength(3);
      point.forEach((v) => expect(Number.isFinite(v)).toBe(true));
    }
    let triangles = 0;
    for (const geometry of prop.parts.values()) {
      triangles += geometry.index.count / 3;
      expect(geometry.getAttribute('uv')).toBeTruthy();
      // The baked shine moved off the colour attribute so it cannot tint the albedo.
      expect(geometry.getAttribute('color')).toBeUndefined();
      expect(geometry.getAttribute('shine').count).toBe(geometry.getAttribute('position').count);
    }
    expect(triangles).toBeLessThanOrEqual(TRIANGLES[name]);
    expect(statSync(new URL(`props/${name}.glb`, dir)).size).toBeLessThanOrEqual(400 * 1024);
  });

  it('restores the dotted anchor names GLTFLoader strips', async () => {
    const prop = readProp(await read('props/skierg.glb'));
    expect(prop.anchors.has('handle.cord')).toBe(true);
    expect(prop.anchors.has('handlecord')).toBe(false);
  });

  it('keeps the sled grips and rope eye where the hands and rope expect them', async () => {
    const prop = readProp(await read('props/sled.glb')),
      left = prop.anchors.get('grip_L'),
      right = prop.anchors.get('grip_R');
    expect(left[0]).toBeCloseTo(-right[0]);
    expect(left[1]).toBeGreaterThan(0.9);
    expect(prop.anchors.get('rope_eye')[2]).toBeGreaterThan(0);
  });
});

describe('arms through GLTFLoader', () => {
  it.each(['male', 'female'])('%s arms feed the IK rig', async (sex) => {
    const gltf = await read(`arms-${sex}.glb`),
      mesh = rigMeshOf(gltf);
    expect(mesh.indices.length / 3).toBeLessThanOrEqual(8000);
    expect(mesh.positions.length / 3).toBe(mesh.weights.length / 4);
    expect(mesh.skin.joints.length).toBeGreaterThan(8);
    expect(mesh.skin.inverseBind.length).toBe(mesh.skin.joints.length * 16);
    expect(mesh.nodes.some((n) => n.name === 'hand_L' || /hand/i.test(n.name))).toBe(true);
  });
});

describe('download budget', () => {
  const size = (file) => statSync(new URL(file, dir)).size;
  it('keeps the first play under 4 MB and every asset under 14 MB', () => {
    const props = PROP_FILES.reduce((sum, name) => sum + size(`props/${name}.glb`), 0),
      arms = [size('arms-male.glb'), size('arms-female.glb')];
    // Only the chosen sex of arms downloads.
    expect(props + Math.max(...arms)).toBeLessThanOrEqual(4 * MB);
    expect(props + arms[0] + arms[1]).toBeLessThanOrEqual(14 * MB);
  });
});

describe('node names', () => {
  it('prefers the original name GLTFLoader keeps in userData', () => {
    expect(nodeName({ name: 'handlecord', userData: { name: 'handle.cord' } })).toBe('handle.cord');
    expect(nodeName({ name: 'frame', userData: {} })).toBe('frame');
  });
});
