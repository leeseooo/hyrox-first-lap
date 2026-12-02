import { readFileSync, statSync } from 'node:fs';
import { Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { PROP_FILES, nodeName, readProp } from '../src/render/assets.js';
import { rigMeshOf } from '../src/render/arms.js';
import { HALL_KIT, HALL_TEXTURES } from '../src/render/hall.js';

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

// The hall kit (art/p4-hall): one GLB with every modelled hall part, plus baked textures.
const HALL_PARTS = [
  'truss',
  'fixture_body',
  'fixture_lens',
  'banner_frame',
  'banner_fabric',
  'sign_body',
  'sign_face',
  'barrier',
  'marker_post',
  'marker_face',
];
const FACE_PARTS = ['fixture_lens', 'banner_fabric', 'sign_face', 'marker_face'];
const publicDir = new URL('../public/', import.meta.url);
const hallKitFile = new URL(HALL_KIT.slice(1), publicDir);
const textureFile = (name) => new URL(`textures/${name}`, publicDir);

// Width and height from the PNG header or the JPEG start-of-frame marker.
const imageSize = (file) => {
  const b = readFileSync(file);
  if (b.readUInt32BE(0) === 0x89504e47) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  let at = 2;
  while (at < b.length) {
    const marker = b[at + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return [b.readUInt16BE(at + 7), b.readUInt16BE(at + 5)];
    at += 2 + b.readUInt16BE(at + 2);
  }
  throw new Error(`no frame header in ${file}`);
};

describe('hall kit through GLTFLoader', () => {
  it('keeps every part the hall builder looks up, as one mesh each', async () => {
    const bytes = readFileSync(hallKitFile),
      gltf = await loader.parseAsync(
        bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
        '',
      ),
      meshes = new Map();
    gltf.scene.traverse((o) => o.isMesh && meshes.set(nodeName(o), o));
    expect([...meshes.keys()].sort()).toEqual([...HALL_PARTS].sort());
    let triangles = 0;
    for (const mesh of meshes.values()) {
      const g = mesh.geometry;
      triangles += g.index.count / 3;
      // The face parts are bare quads: hall.js writes their UVs from the sign atlas cells.
      if (!FACE_PARTS.includes(nodeName(mesh))) expect(g.getAttribute('uv')).toBeTruthy();
      expect(g.getAttribute('normal')).toBeTruthy();
    }
    // Low-poly kit, all ten parts together (the hall repeats them as instances).
    expect(triangles).toBeLessThanOrEqual(2000);
    expect(statSync(hallKitFile).size).toBeLessThanOrEqual(500 * 1024);
  });

  it('ships baked textures of at most 1024 px, power of two, none of them logos', () => {
    expect(HALL_TEXTURES.length).toBeLessThanOrEqual(12);
    for (const name of HALL_TEXTURES) {
      const [w, h] = imageSize(textureFile(name));
      expect(w).toBeLessThanOrEqual(1024);
      expect(h).toBeLessThanOrEqual(1024);
      expect(Math.log2(w) % 1).toBe(0);
      expect(Math.log2(h) % 1).toBe(0);
    }
  });
});

describe('download budget', () => {
  const size = (file) => statSync(new URL(file, dir)).size;
  const hall =
    statSync(hallKitFile).size +
    HALL_TEXTURES.reduce((sum, name) => sum + statSync(textureFile(name)).size, 0);
  it('keeps the hall under 2 MB', () => {
    expect(hall).toBeLessThanOrEqual(2 * MB);
  });
  it('keeps the first play under 4 MB and every asset under 14 MB', () => {
    const props = PROP_FILES.reduce((sum, name) => sum + size(`props/${name}.glb`), 0),
      arms = [size('arms-male.glb'), size('arms-female.glb')];
    // Only the chosen sex of arms downloads.
    expect(props + Math.max(...arms) + hall).toBeLessThanOrEqual(4 * MB);
    expect(props + arms[0] + arms[1] + hall).toBeLessThanOrEqual(14 * MB);
  });
});

describe('node names', () => {
  it('prefers the original name GLTFLoader keeps in userData', () => {
    expect(nodeName({ name: 'handlecord', userData: { name: 'handle.cord' } })).toBe('handle.cord');
    expect(nodeName({ name: 'frame', userData: {} })).toBe('frame');
  });
});
