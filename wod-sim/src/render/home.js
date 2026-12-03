// 집 안 그리기: 6 x 5 m 원룸. 따뜻한 저녁빛, 나무 바닥, 사방 벽(카메라 쪽 남쪽 벽은 낮게).
// 벽과 바닥, 창, 문은 코드로 만들고, 가구는 public/models/home.glb(Kenney Furniture Kit, CC0)를 읽어 놓는다.
// 가구 자리는 map.js 의 충돌 상자에서 읽어 늘 맞춘다. 한 번 만들어 두고 visible 만 바꾼다.

import {
  BoxGeometry,
  CanvasTexture,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
} from 'three';
import { PLACES } from '../world/map.js';
import {
  addBall,
  addBox,
  addPlane,
  mat,
  newGroup,
  textTexture,
  tiledTexture,
} from './world-kit.js';

const TRIM = '#b98a5e';
const WALL_T = 0.22;

function plankTexture() {
  return tiledTexture(
    'planks',
    (g, w, h) => {
      const cols = ['#c99a68', '#c2915e', '#cfa271', '#bd8b58'];
      const n = 4;
      for (let i = 0; i < n; i += 1) {
        g.fillStyle = cols[i % cols.length];
        g.fillRect(0, (i * h) / n, w, h / n);
        g.fillStyle = 'rgba(80,45,20,0.28)';
        g.fillRect(0, (i * h) / n, w, 3);
        const off = (i * 37) % w;
        g.fillRect(off, (i * h) / n, 3, h / n);
        g.fillStyle = 'rgba(255,255,255,0.05)';
        g.fillRect(0, (i * h) / n + 6, w, 2);
      }
    },
    128,
    3,
    2.5,
  );
}

function sunsetTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#6f7ec7');
  grad.addColorStop(0.5, '#f29a6e');
  grad.addColorStop(1, '#ffd08a');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#ffe9a8';
  g.beginPath();
  g.arc(84, 96, 15, 0, Math.PI * 2);
  g.fill();
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

function posterTexture() {
  return textTexture(
    'home-poster',
    (g, w, h) => {
      g.fillStyle = '#fff6e6';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#ff8a1f';
      g.fillRect(w * 0.12, h * 0.12, w * 0.76, h * 0.76);
      g.fillStyle = '#20232a';
      g.fillRect(w * 0.2, h * 0.47, w * 0.6, h * 0.06);
      g.fillRect(w * 0.26, h * 0.3, w * 0.07, h * 0.4);
      g.fillRect(w * 0.67, h * 0.3, w * 0.07, h * 0.4);
    },
    128,
    160,
  );
}

// 벽 재질: 질감은 읽은 뒤에 setHomeTextures 가 끼운다. 그 전에는 색만 보인다.
const wallMat = new MeshStandardMaterial({ color: '#fff0dc', roughness: 0.92 });
const floorMat = new MeshStandardMaterial({ color: '#ffffff', roughness: 0.85 });
const WALL_TILE = 2.0; // 벽 질감 한 장이 덮는 길이(m)
const FLOOR_TILE = 1.7; // 바닥 질감 한 장이 덮는 길이(m)

// 크기에 맞춘 상자: 면마다 크기를 질감 한 장 길이로 나눠 UV 를 잡아 질감이 늘어나지 않게 한다.
function wallBox(g, { w, h, d, x = 0, y = 0, z = 0, material = wallMat }) {
  const geo = new BoxGeometry(w, h, d);
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i += 1) {
    const ax = Math.abs(nor.getX(i));
    const ay = Math.abs(nor.getY(i));
    const px = pos.getX(i) + x;
    const py = pos.getY(i) + y + h / 2;
    const pz = pos.getZ(i) + z;
    if (ax > 0.5) uv.setXY(i, pz / WALL_TILE, py / WALL_TILE);
    else if (ay > 0.5) uv.setXY(i, px / WALL_TILE, pz / WALL_TILE);
    else uv.setXY(i, px / WALL_TILE, py / WALL_TILE);
  }
  const m = new Mesh(geo, material);
  m.position.set(x, y + h / 2, z);
  m.receiveShadow = true;
  g.add(m);
  return m;
}

function walls(g) {
  const W = 6;
  const D = 5;
  const hh = 2.6;
  const parts = [
    { w: W + WALL_T * 2, d: WALL_T, x: 0, z: -D / 2 - WALL_T / 2, h: hh },
    { w: WALL_T, d: D, x: -W / 2 - WALL_T / 2, z: 0, h: hh },
    { w: WALL_T, d: D, x: W / 2 + WALL_T / 2, z: 0, h: hh },
  ];
  for (const p of parts) wallBox(g, p);
  // 남쪽(카메라 쪽) 벽은 낮게. 가운데 0.65 m 는 현관 문틀 자리로 비운다.
  const lowH = 0.42;
  for (const sx of [-1, 1]) {
    wallBox(g, {
      w: 2.35 + WALL_T,
      d: WALL_T,
      x: sx * (0.65 + 1.175 + WALL_T / 2),
      z: D / 2 + WALL_T / 2,
      h: lowH,
    });
  }
  // 아래 몰딩(걸레받이)
  addBox(g, { w: W, h: 0.14, d: 0.05, x: 0, z: -D / 2 + 0.03, color: TRIM, cast: false });
  addBox(g, { w: 0.05, h: 0.14, d: D, x: -W / 2 + 0.03, z: 0, color: TRIM, cast: false });
  addBox(g, { w: 0.05, h: 0.14, d: D, x: W / 2 - 0.03, z: 0, color: TRIM, cast: false });
  // 벽 윗면 띠
  addBox(g, {
    w: W + WALL_T * 2,
    d: WALL_T + 0.04,
    x: 0,
    z: -D / 2 - WALL_T / 2,
    y: hh,
    h: 0.06,
    color: '#d2b48f',
    cast: false,
  });
  addBox(g, {
    w: WALL_T + 0.04,
    d: D,
    x: -W / 2 - WALL_T / 2,
    y: hh,
    h: 0.06,
    color: '#d2b48f',
    cast: false,
  });
  addBox(g, {
    w: WALL_T + 0.04,
    d: D,
    x: W / 2 + WALL_T / 2,
    y: hh,
    h: 0.06,
    color: '#d2b48f',
    cast: false,
  });
  for (const sx of [-1, 1]) {
    addBox(g, {
      w: 2.35 + WALL_T + 0.04,
      d: WALL_T + 0.04,
      x: sx * (0.65 + 1.175 + WALL_T / 2),
      z: D / 2 + WALL_T / 2,
      y: lowH,
      h: 0.05,
      color: '#d2b48f',
      cast: false,
    });
  }
}

function floor(g) {
  floorMat.map = plankTexture(); // 질감 파일을 읽기 전까지의 임시 바닥
  // 바닥 판: 방 크기 + 벽 두께
  addBox(g, {
    w: 6 + WALL_T * 2,
    h: 0.2,
    d: 5 + WALL_T * 2,
    y: -0.2,
    color: '#8f6a45',
    cast: false,
  });
  const f = new Mesh(new PlaneGeometry(6, 5), floorMat);
  f.rotation.x = -Math.PI / 2;
  f.receiveShadow = true;
  g.add(f);
}

function doorway(g) {
  const z = 2.5 + WALL_T / 2;
  for (const sx of [-1, 1])
    addBox(g, { w: 0.1, h: 0.5, d: WALL_T + 0.04, x: sx * 0.7, z, color: '#8a5a38', cast: false });
  // 문틀 윗부분(상인방)은 두지 않는다: 카메라 쪽에 있어 문 앞에 선 선수를 가린다
  // 활짝 열려 안쪽으로 젖혀진 문짝(서쪽 경첩)
  const leaf = addBox(g, {
    w: 0.06,
    h: 2.15,
    d: 0.82,
    x: -0.66,
    z: 2.05,
    color: '#6b4a8a',
    cast: false,
  });
  leaf.userData.leaf = true;
  addBall(g, { r: 0.04, x: -0.62, y: 1.05, z: 1.75, color: '#e8c14a', cast: false });
  // 문 밖 햇빛이 비친 바닥
  addBox(g, {
    w: 1.4,
    h: 0.01,
    d: 0.4,
    x: 0,
    z: 2.5 + WALL_T + 0.1,
    y: -0.005,
    color: mat('#fff3d0', { emissive: '#ffe9b0', emissiveIntensity: 0.6 }),
    cast: false,
  });
}

function windowNorth(g) {
  const z = -2.5 + 0.02;
  const x = -0.55;
  addBox(g, { w: 1.5, h: 1.25, d: 0.08, x, y: 1.0, z, color: '#f4f1ea', cast: false });
  addPlane(g, { tex: sunsetTexture(), w: 1.3, h: 1.05, x, y: 1.1 + 0.525 - 0.1, z: z + 0.05 });
  addBox(g, { w: 0.05, h: 1.05, d: 0.04, x, y: 1.1, z: z + 0.07, color: '#f4f1ea', cast: false });
  addBox(g, { w: 1.3, h: 0.05, d: 0.04, x, y: 1.6, z: z + 0.07, color: '#f4f1ea', cast: false });
  addBox(g, { w: 1.7, h: 0.07, d: 0.22, x, y: 0.95, z: z + 0.12, color: '#f4f1ea', cast: false });
  // 커튼
  for (const sx of [-1, 1])
    addBox(g, {
      w: 0.28,
      h: 1.45,
      d: 0.08,
      x: x + sx * 0.82,
      y: 0.95,
      z: z + 0.09,
      color: '#e08a6a',
      cast: false,
    });
}

function rugs(g) {
  // 요가 매트(map 소품 위치). 거실 러그와 현관 매트는 가구 GLB 의 러그로 놓는다.
  addBox(g, { w: 0.8, h: 0.03, d: 1.8, x: -0.2, z: 0.8, color: '#8a5fb5', cast: false });
  addBox(g, { w: 0.72, h: 0.035, d: 1.72, x: -0.2, z: 0.8, color: '#9a70c6', cast: false });
}

function decor(g) {
  // 벽 포스터
  addPlane(g, { tex: posterTexture(), w: 0.55, h: 0.7, x: 2.2, y: 1.7, z: -2.5 + 0.02 });
}

// 가구 GLB 를 읽은 뒤 놓는다. 노드 원점은 바닥이고, 벽에 붙는 가구는 뒷면 가운데다(앞면 +Z).
// 크기와 자리는 map.js 의 충돌 상자에서 읽는다. 상자 뒷면 = 가구 뒷면.
const collider = (id) => PLACES.home.colliders.find((c) => c.id === id);
const KITCHEN = ['Fridge', 'KitchenCabinet', 'KitchenSink', 'KitchenStove'];
const KITCHEN_W = 0.86; // 주방 한 칸의 폭(가구 GLB)

// 이름이 같은 재질을 복제해 색만 바꾼다(러그가 여러 장이라서)
function tint(obj, colors) {
  obj.traverse((o) => {
    if (!o.isMesh) return;
    const hex = colors[o.material.name.replace(/^M_/, '')];
    if (hex) {
      o.material = o.material.clone();
      o.material.color.set(hex).convertSRGBToLinear();
    }
  });
}

export function furnishHome(home, gltf) {
  const src = gltf?.scene;
  if (!src) return false;
  const g = home.group;
  const put = (name, { x = 0, y = 0, z = 0, ry = 0, sx = 1, sz = 1, colors = null }) => {
    const proto = src.getObjectByName(name);
    if (!proto) return null;
    const o = proto.clone();
    o.position.set(x, y, z);
    o.rotation.y = ry;
    o.scale.set(sx, 1, sz);
    if (colors) tint(o, colors);
    g.add(o);
    return o;
  };
  const bed = collider('bed');
  put('Bed', { x: bed.x, z: bed.z - bed.d / 2 });
  const sofa = collider('sofa');
  put('Sofa', { x: sofa.x, z: sofa.z - sofa.d / 2 });
  put('Pillow', { x: sofa.x + sofa.w / 2 - 0.32, y: 0.34, z: sofa.z - 0.02, ry: -0.35 });
  // 주방: 동쪽 벽에 등을 대고 북쪽에서 남쪽으로 늘어선다. 앞면은 서쪽(-X).
  const k = collider('sink');
  KITCHEN.forEach((name, i) =>
    put(name, {
      x: k.x + k.w / 2,
      z: k.z - k.d / 2 + KITCHEN_W * (i + 0.5),
      ry: -Math.PI / 2,
    }),
  );
  const dresser = collider('wardrobe');
  put('Dresser', { x: dresser.x, z: dresser.z - dresser.d / 2 });
  put('TableLamp', { x: dresser.x + 0.52, y: dresser.h, z: dresser.z });
  put('Books', { x: dresser.x - 0.55, y: dresser.h, z: dresser.z, ry: 0.2 });
  // 러그 둘: 거실(원래 색)과 현관(갈색)
  put('Rug', { x: 0.35, z: -0.85, sx: 2.0, sz: 1.15 });
  const doorMat = PLACES.home.props.find((p) => p.id === 'door-mat');
  put('Rug', {
    x: doorMat.x,
    z: doorMat.z,
    sx: doorMat.w,
    sz: doorMat.d,
    colors: { carpet: '#6b5a48', carpetDarker: '#5a4a3a' },
  });
  put('Plant', { x: -2.65, z: 0.4 });
  put('CoatRack', { x: -2.7, z: 2.2 });
  g.traverse((o) => {
    o.matrixAutoUpdate = false;
    o.updateMatrix();
  });
  return true;
}

// 질감 파일을 읽은 뒤 끼운다(없으면 null 이라 색과 임시 바닥이 그대로다)
export function setHomeTextures({ floor: floorTex, wall: wallTex }) {
  if (wallTex) {
    wallTex.wrapS = wallTex.wrapT = RepeatWrapping;
    wallTex.colorSpace = SRGBColorSpace;
    wallTex.anisotropy = 4;
    wallMat.map = wallTex;
    wallMat.needsUpdate = true;
  }
  if (floorTex) {
    floorTex.wrapS = floorTex.wrapT = RepeatWrapping;
    floorTex.colorSpace = SRGBColorSpace;
    floorTex.anisotropy = 8;
    floorTex.repeat.set(6 / FLOOR_TILE, 5 / FLOOR_TILE);
    floorMat.map = floorTex;
    floorMat.color.set('#f2dcc0');
    floorMat.needsUpdate = true;
  }
}

export function buildHome() {
  const group = newGroup('home');
  floor(group);
  walls(group);
  doorway(group);
  windowNorth(group);
  rugs(group);
  decor(group);
  // 벽과 바닥은 그림자를 받기만 한다. 가구만 그림자를 만든다.
  group.traverse((o) => {
    o.matrixAutoUpdate = false;
    o.updateMatrix();
  });
  return { group };
}
