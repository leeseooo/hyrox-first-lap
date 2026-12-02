// The Roxzone (the transition zone between stations) and the finish: entry gates at every lane
// head, an exit gate, supply tables and benches along the corridor, and the finish arch with its
// timing mat and chute barriers. Everything comes from one kit GLB built in art/p4-roxzone and is
// merged into a few cells, so the whole zone costs a handful of draw calls. The kit is not part of
// the first play: it loads when the browser is idle and the scene looks the same without it,
// except that the older, plainer finish of hall.js stays until the new one has arrived.
import {
  Box3,
  CanvasTexture,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { layout } from '../race/pose.js';
import { createLoader, nodeName } from './assets.js';
import { noPrepare } from './prepare.js';

export const ROXZONE_KIT = '/models/roxzone/roxzone_kit.glb';

// Parts of the GLB, as the Blender side names them (art/p4-roxzone/roxlib.py).
export const KIT_PARTS = ['gate', 'bench', 'table', 'barrier', 'arch'];
export const FACE_PARTS = ['gate_face', 'table_face', 'arch_face'];

// Where the runner walks (see travelKnots in pose.js): in along x of the lane from z 26.3 to 20, out
// along z 21 to x -44 and then to z 26.3. The zone sits behind the number posts (z 18.6) and the truss
// line (z 20), so the corridor at z 21 stays clear.
const GATE_Z = 23.2;
const EXIT_X = -44;
const EXIT_Z = 23.4;
const TABLE_Z = 24.4;
const BENCH_Z = 25.7;
const FINISH_X = 40;
const FINISH_Z = -20;
const BARRIER_X = 4.0;

const MIDS = layout.slice(0, -1).map(([x]) => x + 4);

// Every placement is { x, z, ry }; ry turns about y, 0 faces +z (toward the runner coming in).
export function roxzonePlacements() {
  const gates = [
    ...layout.map(([x]) => ({ x, z: GATE_Z, ry: 0, sign: 'in' })),
    { x: EXIT_X, z: EXIT_Z, ry: Math.PI, sign: 'out' },
  ];
  // The long side of a table faces along x, the way the runner walks the corridor, so the word on it
  // is seen almost head on from 8 to 10 m (on the old front the same word was seen at about 70 degrees).
  const tables = MIDS.map((x) => ({ x, z: TABLE_Z, ry: Math.PI / 2 }));
  const benches = MIDS.flatMap((x) => [-1.1, 1.1].map((dx) => ({ x: x + dx, z: BENCH_Z, ry: 0 })));
  const barriers = [];
  for (const side of [-1, 1])
    for (let k = 0; k < 6; k++)
      barriers.push({ x: FINISH_X + side * BARRIER_X, z: -11.2 - k * 2.4, ry: Math.PI / 2 });
  const arch = { x: FINISH_X, z: FINISH_Z, ry: 0 };
  return { gates, tables, benches, barriers, arch };
}

// Cells that are merged and culled together: bins along x. The finish shares the last one.
export const CELL_EDGES = [-20, 4, 28];
export const cellOf = (x) => CELL_EDGES.filter((edge) => x >= edge).length;

// Sign atlas, in pixels of a 1024 x 512 canvas: [x, y, width, height], and the aspect of the face
// the cell is stretched onto (the text is drawn narrower or wider to cancel the stretch). Cells use
// yellow with dark type unless they give `ink` and `paper`: the supply table words are white on a
// dark panel with a yellow rule, the highest contrast the hall allows from across the corridor.
const ATLAS = { w: 1024, h: 512 };
// The table face quad in the GLB is 0.8 x 0.2 m; it is stretched to this size on the cloth.
export const TABLE_FACE = { w: 1.7, h: 0.56, y: 0.5 };
export const SIGN_CELLS = {
  in: { rect: [0, 0, 1024, 88], face: 4.18 / 0.46, text: 'ROXZONE IN' },
  out: { rect: [0, 88, 1024, 88], face: 4.18 / 0.46, text: 'ROXZONE OUT' },
  finish: { rect: [0, 176, 1024, 240], face: 4.06 / 1.01, text: 'FINISH' },
  water: {
    rect: [0, 416, 512, 96],
    face: TABLE_FACE.w / TABLE_FACE.h,
    text: 'WATER',
    ink: '#ffffff',
    paper: '#101010',
  },
  towels: {
    rect: [512, 416, 512, 96],
    face: TABLE_FACE.w / TABLE_FACE.h,
    text: 'TOWELS',
    ink: '#ffffff',
    paper: '#101010',
  },
};
const SIGN_YELLOW = '#ffed00';
const SIGN_INK = '#101010';

function signCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS.w;
  canvas.height = ATLAS.h;
  const g = canvas.getContext('2d');
  g.fillStyle = SIGN_INK;
  g.fillRect(0, 0, ATLAS.w, ATLAS.h);
  for (const { rect, face, text, ink = SIGN_INK, paper = SIGN_YELLOW } of Object.values(
    SIGN_CELLS,
  )) {
    const [x, y, w, h] = rect,
      squash = face / (w / h);
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.fillStyle = paper;
    g.fillRect(x, y, w, h);
    if (paper !== SIGN_YELLOW) {
      g.fillStyle = SIGN_YELLOW;
      g.fillRect(x, y, w, h * 0.06);
      g.fillRect(x, y + h * 0.94, w, h * 0.06);
    }
    g.translate(x + w / 2, y + h / 2);
    g.scale(squash, 1);
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // widest letters first: shrink the type until the word fits the cell with a margin
    let size = h * (paper === SIGN_YELLOW ? 0.76 : 0.8);
    g.font = `800 ${size}px Arial, Helvetica, sans-serif`;
    const room = (w / squash) * 0.92,
      width = g.measureText(text).width;
    if (width > room) {
      // the table words are narrowed a little first (down to 72%) so the letters stay tall
      const narrow = paper === SIGN_YELLOW ? 1 : Math.max(room / width, 0.72);
      g.scale(narrow, 1);
      size *= Math.min(1, room / (width * narrow));
      g.font = `800 ${size}px Arial, Helvetica, sans-serif`;
    }
    g.fillText(text, 0, size * 0.04);
    g.restore();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

// The mesh parts of the GLB with node transforms baked in, keeping position, normal and uv only so
// that the parts merge, plus the atlas material the GLB carries.
function readKit(gltf) {
  const parts = new Map();
  let material = null;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((node) => {
    if (!node.isMesh) return;
    const geometry = node.geometry.clone().applyMatrix4(node.matrixWorld);
    for (const name of Object.keys(geometry.attributes))
      if (!['position', 'normal', 'uv'].includes(name)) geometry.deleteAttribute(name);
    parts.set(nodeName(node), geometry);
    if (node.material.map) material ??= node.material;
  });
  return { parts, material };
}

const turned = (geometry, { x, z, ry = 0 }) =>
  geometry.clone().applyMatrix4(new Matrix4().makeRotationY(ry).setPosition(x, 0, z));

// A face part (one quad, uv 0..1) set on a placement and pointed at a cell of the sign atlas. The
// glTF uv origin is top left, so v runs down the canvas rows.
function sign(geometry, placement, cell) {
  const g = turned(geometry, placement),
    uv = g.getAttribute('uv'),
    [rx, ry, rw, rh] = SIGN_CELLS[cell].rect;
  for (let i = 0; i < uv.count; i++)
    uv.setXY(i, (rx + uv.getX(i) * rw) / ATLAS.w, 1 - (ry + uv.getY(i) * rh) / ATLAS.h);
  return g;
}

// The table face quad grown about its own centre to TABLE_FACE (a scale of the GLB part, so the
// triangle count stays at two) and lifted so the bigger panel sits in the middle of the cloth.
export function growFace(geometry) {
  const g = geometry.clone();
  g.computeBoundingBox();
  const { min, max } = g.boundingBox,
    cx = (min.x + max.x) / 2,
    cz = (min.z + max.z) / 2,
    w = max.x - min.x || 1,
    h = max.y - min.y || 1;
  g.translate(-cx, -(min.y + max.y) / 2, -cz);
  g.scale(TABLE_FACE.w / w, TABLE_FACE.h / h, 1);
  g.translate(cx, TABLE_FACE.y, cz);
  return g;
}

// Hall.js still draws its own plain finish (arch of truss modules, sign, grey mat, barriers). Once
// the kit is in, the top level pieces that lie entirely inside the finish straight are hidden. The
// wide lane paint and the station signs reach past it and stay.
const LEGACY = new Box3(new Vector3(34, -1, -26), new Vector3(46, 8, -9));
export function hideLegacyFinish(hall) {
  const box = new Box3();
  let hidden = 0;
  for (const child of hall.children) {
    box.setFromObject(child);
    if (!box.isEmpty() && LEGACY.containsBox(box)) {
      child.visible = false;
      hidden++;
    }
  }
  return hidden;
}

// Cells of the kit and the sign mesh as one group-less list of meshes.
export function buildZone(kit) {
  const { parts, material } = kit,
    plan = roxzonePlacements(),
    cells = [[], [], [], []],
    signs = [];
  const put = (part, placement) =>
    cells[cellOf(placement.x)].push(turned(parts.get(part), placement));
  plan.gates.forEach((p) => {
    put('gate', p);
    signs.push(sign(parts.get('gate_face'), p, p.sign));
  });
  plan.tables.forEach((p) => {
    put('table', p);
    const face = growFace(parts.get('table_face'));
    signs.push(sign(face, p, 'water'), sign(face, { ...p, ry: p.ry + Math.PI }, 'towels'));
  });
  plan.benches.forEach((p) => put('bench', p));
  plan.barriers.forEach((p) => put('barrier', p));
  put('arch', plan.arch);
  signs.push(sign(parts.get('arch_face'), plan.arch, 'finish'));

  const meshes = cells.map((list) => {
    const mesh = new Mesh(mergeGeometries(list), material);
    mesh.receiveShadow = true;
    return mesh;
  });
  const faces = new Mesh(
    mergeGeometries(signs),
    new MeshBasicMaterial({ map: signCanvas(), toneMapped: false }),
  );
  return [...meshes, faces];
}

export class Roxzone {
  // `hall` is the group buildHall returns, `signs` the Labels that carries the old OUT text.
  constructor(scene, hall, onChange = () => {}, signs = null, prepare = noPrepare) {
    this.scene = scene;
    this.prepare = prepare;
    this.hall = hall;
    this.onChange = onChange;
    this.signs = signs;
    this.meshes = [];
    this.ready = false;
    const idle = globalThis.requestIdleCallback ?? ((fn) => setTimeout(fn, 1500));
    idle(() => this.load(), { timeout: 5000 });
  }
  async load() {
    try {
      const kit = readKit(await createLoader().loadAsync(ROXZONE_KIT));
      this.meshes = buildZone(kit);
      await this.prepare(this.meshes);
      this.meshes.forEach((mesh) => this.scene.add(mesh));
      // the old finish goes once the hall itself is on screen
      const settle = () => {
        if (!this.hall.visible) return setTimeout(settle, 300);
        this.hidden = hideLegacyFinish(this.hall);
        if (this.signs) this.signs.group.visible = false;
        this.ready = true;
        this.onChange();
      };
      settle();
    } catch (error) {
      console.error('roxzone kit failed to load', error);
    }
  }
}
