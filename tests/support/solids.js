// Solid hall geometry for the path clearance test: every modelled piece a runner can walk into,
// as world space triangles read from the same GLB kits the renderer draws, placed with the same
// numbers hall.js, roxzone.js and boards.js use. Pure data and maths, no rendering.
import { readFileSync } from 'node:fs';
import { Euler, Matrix4, Quaternion, Texture, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { nodeName } from '../../src/render/assets.js';
import { LANE as HALL_LANE } from '../../src/render/hall.js';
import { boardsLayout, SCREEN } from '../../src/render/boards.js';
import { roxzonePlacements } from '../../src/render/roxzone.js';
import { layout } from '../../src/race/pose.js';

const publicDir = new URL('../../public/', import.meta.url);
const loader = new GLTFLoader();
loader.register((parser) => {
  parser.loadImageSource = async () => new Texture();
  return { name: 'STUB_IMAGES' };
});

// Named parts of a GLB with node transforms baked in: Map(name -> { positions, index }).
async function readParts(file) {
  const bytes = readFileSync(new URL(file, publicDir)),
    gltf = await loader.parseAsync(
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
      '',
    ),
    parts = new Map();
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((node) => {
    if (!node.isMesh) return;
    const geometry = node.geometry.clone().applyMatrix4(node.matrixWorld),
      position = geometry.getAttribute('position'),
      index = geometry.index
        ? Array.from(geometry.index.array)
        : Array.from({ length: position.count }, (_, i) => i);
    parts.set(nodeName(node), { positions: Float32Array.from(position.array), index });
  });
  return parts;
}

const v = new Vector3();
// Triangles of a part under a matrix, appended to `out` as 9 numbers each.
function place(out, part, matrix) {
  const { positions, index } = part;
  for (const i of index) {
    v.set(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]).applyMatrix4(matrix);
    out.push(v.x, v.y, v.z);
  }
}
const rotY = (x, y, z, ry = 0) => new Matrix4().makeRotationY(ry).setPosition(x, y, z);
// hall.js chunked(): rotation order YXZ, uniform scale.
const chunk = ({ x, y, z, ry = 0, rz = 0, s = 1 }) =>
  new Matrix4().compose(
    new Vector3(x, y, z),
    new Quaternion().setFromEuler(new Euler(0, ry, rz, 'YXZ')),
    new Vector3(s, s, s),
  );
// boards.js placed(): rotation order XYZ, per axis scale.
const placed = ({ x, y = 0, z, pitch = 0, yaw = 0, sx = 1, sy = 1, sz = 1 }) =>
  new Matrix4().compose(
    new Vector3(x, y, z),
    new Quaternion().setFromEuler(new Euler(pitch, yaw, 0)),
    new Vector3(sx, sy, sz),
  );

// Twelve triangles of an axis aligned box given its centre and size.
function boxTriangles(cx, cy, cz, w, h, d) {
  const out = [],
    c = (i) => [cx + (i & 1 ? w : -w) / 2, cy + (i & 2 ? h : -h) / 2, cz + (i & 4 ? d : -d) / 2];
  for (const [a, b, e, f] of [
    [0, 1, 2, 3],
    [4, 5, 6, 7],
    [0, 2, 4, 6],
    [1, 3, 5, 7],
    [0, 1, 4, 5],
    [2, 3, 6, 7],
  ])
    for (const tri of [
      [a, b, e],
      [b, f, e],
    ])
      for (const i of tri) out.push(...c(i));
  return Float32Array.from(out);
}

// Everything at walking height. Overhead rigs (truss lines, fixtures, signs, banners) hang above
// 4 m and are left out; the finish arch of the old hall.js (hidden once the roxzone kit has
// loaded, but drawn if it fails) is kept.
export async function loadSolids() {
  const [hall, rox, boards] = await Promise.all([
      readParts('models/hall/hall_kit.glb'),
      readParts('models/roxzone/roxzone_kit.glb'),
      readParts('models/boards/boards.glb'),
    ]),
    tris = [],
    add = (name, part, matrix) => {
      const out = [];
      place(out, part, matrix);
      tris.push({ name, positions: Float32Array.from(out) });
    };

  // hall.js: station number posts at the near end of every lane.
  for (const [x] of layout)
    add(
      'number post',
      hall.get('marker_post'),
      chunk({ x: x + 2.15, y: 0, z: HALL_LANE.z1 + 0.6 }),
    );
  // hall.js: the wall ball target frame, a thin steel slab on the last lane.
  const [tx, tz] = layout[7];
  tris.push({ name: 'target frame', positions: boxTriangles(tx, 2.25, tz - 0.7, 4.4, 4.5, 0.065) });
  // hall.js: the old finish, barriers and arch legs.
  for (const side of [-1, 1])
    for (let k = 0; k < 6; k++)
      add(
        'legacy barrier',
        hall.get('barrier'),
        chunk({ x: 40 + side * 3.5, y: 0, z: -11.2 - k * 2.4, ry: Math.PI / 2 }),
      );
  for (const x of [36.6, 43.4])
    add('legacy arch leg', hall.get('truss'), chunk({ x, y: 2, z: -20, rz: Math.PI / 2 }));

  // roxzone.js: gates, tables, benches, chute barriers and the finish arch.
  const plan = roxzonePlacements();
  for (const [name, part, list] of [
    ['gate', 'gate', plan.gates],
    ['table', 'table', plan.tables],
    ['bench', 'bench', plan.benches],
    ['chute barrier', 'barrier', plan.barriers],
    ['finish arch', 'arch', [plan.arch]],
  ])
    for (const p of list) add(name, rox.get(part), rotY(p.x, 0, p.z, p.ry));

  // boards.js: stands (the crowd stands on them), ad frames, fences and the LED screen frame.
  const layoutOfBoards = boardsLayout();
  for (const [name, part, list] of [
    ['stand', 'stand', layoutOfBoards.stands],
    ['ad board', 'ad_frame', layoutOfBoards.ads],
    ['fence', 'fence', layoutOfBoards.fences],
    ['led screen', 'led_frame', [{ ...SCREEN, yaw: 0 }]],
  ])
    for (const p of list) add(name, boards.get(part), placed(p));
  return tris;
}
