import { readFileSync, readdirSync, statSync } from 'node:fs';
import { Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { layout } from '../src/race/pose.js';
import { nodeName } from '../src/render/assets.js';
import { HALL_KIT, HALL_TEXTURES } from '../src/render/hall.js';
import {
  CELL_EDGES,
  FACE_PARTS,
  KIT_PARTS,
  ROXZONE_KIT,
  SIGN_CELLS,
  cellOf,
  roxzonePlacements,
} from '../src/render/roxzone.js';

// The Roxzone and finish kit (art/p4-roxzone): one GLB, one 1024 atlas, loaded lazily.
const MB = 1024 * 1024;
const publicDir = new URL('../public/', import.meta.url);
const kitFile = new URL(ROXZONE_KIT.slice(1), publicDir);

const loader = new GLTFLoader();
loader.register((parser) => {
  parser.loadImageSource = async () => new Texture();
  return { name: 'STUB_IMAGES' };
});
const bytes = readFileSync(kitFile);
const parse = () =>
  loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
const json = () => {
  const length = bytes.readUInt32LE(12);
  return JSON.parse(bytes.subarray(20, 20 + length).toString('utf8'));
};

// Embedded JPEG or PNG size from its own header.
const imageSize = (b) => {
  if (b.readUInt32BE(0) === 0x89504e47) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  let at = 2;
  while (at < b.length) {
    const marker = b[at + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return [b.readUInt16BE(at + 7), b.readUInt16BE(at + 5)];
    at += 2 + b.readUInt16BE(at + 2);
  }
  throw new Error('no frame header');
};

const triangles = (geometry) =>
  (geometry.index?.count ?? geometry.getAttribute('position').count) / 3;

describe('roxzone kit through GLTFLoader', () => {
  it('has every part, one mesh each, with the two game materials', async () => {
    const gltf = await parse(),
      meshes = new Map();
    gltf.scene.traverse((o) => o.isMesh && meshes.set(nodeName(o), o));
    expect([...meshes.keys()].sort()).toEqual([...KIT_PARTS, ...FACE_PARTS].sort());
    for (const [name, mesh] of meshes) {
      expect(mesh.geometry.getAttribute('normal')).toBeTruthy();
      expect(mesh.geometry.getAttribute('uv')).toBeTruthy();
      expect(mesh.material.name).toBe(FACE_PARTS.includes(name) ? 'rox_face' : 'rox_kit');
    }
    const kit = [...meshes.values()].find((m) => m.material.name === 'rox_kit').material;
    expect(kit.map).toBeTruthy();
    expect(kit.normalMap).toBeTruthy();
    expect(kit.roughnessMap).toBeTruthy();
    expect(kit.metalnessMap).toBeTruthy();
    expect(new Set([...meshes.values()].map((m) => m.material.name)).size).toBe(2);
  });

  it('keeps the kit light: low-poly parts, one 1024 atlas, a small file', () => {
    const j = json(),
      views = j.bufferViews;
    let tris = 0;
    for (const mesh of j.meshes)
      for (const p of mesh.primitives) tris += j.accessors[p.indices].count / 3;
    expect(tris).toBeLessThanOrEqual(1500);
    expect(j.images.length).toBeLessThanOrEqual(3);
    for (const image of j.images) {
      const view = views[image.bufferView],
        start = 20 + bytes.readUInt32LE(12) + 8 + (view.byteOffset ?? 0),
        [w, h] = imageSize(bytes.subarray(start, start + view.byteLength));
      expect(w).toBeLessThanOrEqual(1024);
      expect(h).toBeLessThanOrEqual(1024);
      expect(Math.log2(w) % 1).toBe(0);
      expect(Math.log2(h) % 1).toBe(0);
    }
    expect(statSync(kitFile).size).toBeLessThanOrEqual(1 * MB);
  });
});

describe('roxzone placements', () => {
  const plan = roxzonePlacements();

  it('puts an entry gate at every lane head and one exit gate on the way out', () => {
    expect(plan.gates.filter((g) => g.sign === 'in').map((g) => g.x)).toEqual(
      layout.map(([x]) => x),
    );
    const out = plan.gates.filter((g) => g.sign === 'out');
    expect(out).toHaveLength(1);
    // the exit path (main.js travelKnots) leaves along z 21 to x -44 and then runs +z through it
    expect(out[0].x).toBe(-44);
    expect(out[0].z).toBeGreaterThan(21);
    expect(Math.cos(out[0].ry)).toBeLessThan(0);
  });

  it('keeps the walking corridor and every lane centre clear', () => {
    const things = [...plan.gates, ...plan.tables, ...plan.benches];
    for (const t of things) expect(t.z).toBeGreaterThan(22.5);
    // supply tables stand between lanes, never on a lane centre
    for (const t of [...plan.tables, ...plan.benches])
      for (const [x] of layout) expect(Math.abs(t.x - x)).toBeGreaterThan(0.9);
  });

  it('builds the finish with a mat arch and twelve chute barriers outside it', () => {
    expect(plan.arch).toEqual({ x: 40, z: -20, ry: 0 });
    expect(plan.barriers).toHaveLength(12);
    for (const b of plan.barriers) {
      expect(Math.abs(b.x - 40)).toBeGreaterThan(3.8);
      expect(b.z).toBeLessThan(-11);
      expect(b.z).toBeGreaterThan(-26);
    }
  });

  it('stays inside the P4 budget: at most 6000 triangles and 8 draw calls', async () => {
    const gltf = await parse(),
      cost = new Map();
    gltf.scene.traverse((o) => o.isMesh && cost.set(nodeName(o), triangles(o.geometry)));
    const total =
      plan.gates.length * (cost.get('gate') + cost.get('gate_face')) +
      plan.tables.length * (cost.get('table') + 2 * cost.get('table_face')) +
      plan.benches.length * cost.get('bench') +
      plan.barriers.length * cost.get('barrier') +
      cost.get('arch') +
      cost.get('arch_face');
    expect(total).toBeLessThanOrEqual(6000);
    // four x cells of the kit and one sign mesh
    const cells = new Set(
      [...plan.gates, ...plan.tables, ...plan.benches, ...plan.barriers, plan.arch].map((p) =>
        cellOf(p.x),
      ),
    );
    expect(cells.size + 1).toBeLessThanOrEqual(CELL_EDGES.length + 2);
    expect(CELL_EDGES.length + 2).toBeLessThanOrEqual(8);
  });

  it('draws the signs from one atlas of non-overlapping cells inside 1024 x 512', () => {
    const cells = Object.values(SIGN_CELLS).map((c) => c.rect);
    for (const [x, y, w, h] of cells) {
      expect(x + w).toBeLessThanOrEqual(1024);
      expect(y + h).toBeLessThanOrEqual(512);
    }
    for (const [i, a] of cells.entries())
      for (const b of cells.slice(i + 1))
        expect(
          a[0] + a[2] <= b[0] || b[0] + b[2] <= a[0] || a[1] + a[3] <= b[1] || b[1] + b[3] <= a[1],
        ).toBe(true);
  });
});

describe('roxzone download budget', () => {
  const models = new URL('models/', publicDir),
    sizeOf = (dir) =>
      readdirSync(dir, { withFileTypes: true }).reduce(
        (sum, f) =>
          sum +
          (f.isDirectory()
            ? sizeOf(new URL(`${f.name}/`, dir))
            : statSync(new URL(f.name, dir)).size),
        0,
      );

  it('is not part of the first play: the kit is not in the hall files', () => {
    expect(ROXZONE_KIT).not.toBe(HALL_KIT);
    expect(HALL_TEXTURES.some((name) => name.includes('rox'))).toBe(false);
    expect(ROXZONE_KIT.startsWith('/models/roxzone/')).toBe(true);
  });

  it('keeps all models and textures under 14 MB', () => {
    expect(sizeOf(models) + sizeOf(new URL('textures/', publicDir))).toBeLessThanOrEqual(14 * MB);
  });
});
