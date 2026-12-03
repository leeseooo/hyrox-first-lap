// 집 안 그리기: 6 x 5 m 원룸. 따뜻한 저녁빛, 나무 바닥, 사방 벽(카메라 쪽 남쪽 벽은 낮게).
// 가구 크기는 map.js 의 충돌 상자와 소품에 맞춘다. 한 번 만들어 두고 visible 만 바꾼다.

import { CanvasTexture, Mesh, PlaneGeometry, SRGBColorSpace } from 'three';
import {
  addBall,
  addBox,
  addCyl,
  addPlane,
  mat,
  newGroup,
  textTexture,
  tiledTexture,
} from './world-kit.js';
import { addWardrobe } from './wardrobe-prop.js';

const WALL = '#ecd9bf';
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

function walls(g) {
  const W = 6;
  const D = 5;
  const hh = 2.6;
  const parts = [
    { w: W + WALL_T * 2, d: WALL_T, x: 0, z: -D / 2 - WALL_T / 2, h: hh },
    { w: WALL_T, d: D, x: -W / 2 - WALL_T / 2, z: 0, h: hh },
    { w: WALL_T, d: D, x: W / 2 + WALL_T / 2, z: 0, h: hh },
  ];
  for (const p of parts) addBox(g, { ...p, color: WALL, cast: false });
  // 남쪽(카메라 쪽) 벽은 낮게. 가운데 0.65 m 는 현관 문틀 자리로 비운다.
  const lowH = 0.42;
  for (const sx of [-1, 1]) {
    addBox(g, {
      w: 2.35 + WALL_T,
      d: WALL_T,
      x: sx * (0.65 + 1.175 + WALL_T / 2),
      z: D / 2 + WALL_T / 2,
      h: lowH,
      color: WALL,
      cast: false,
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
  const m = mat('#ffffff').clone();
  m.map = plankTexture();
  // 바닥 판: 방 크기 + 벽 두께
  addBox(g, {
    w: 6 + WALL_T * 2,
    h: 0.2,
    d: 5 + WALL_T * 2,
    y: -0.2,
    color: '#8f6a45',
    cast: false,
  });
  const f = new Mesh(new PlaneGeometry(6, 5), m);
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

// 침대: 충돌 상자 중심 (-2.1, -1.45), 1.6 x 2.1, 높이 0.5. 베개는 북쪽(머리) 끝.
function bed(g) {
  const g2 = newGroup('bed');
  g2.position.set(-2.1, 0, -1.45);
  addBox(g2, { w: 1.6, h: 0.22, d: 2.1, color: '#8a5a38' });
  addBox(g2, { w: 1.5, h: 0.2, d: 2.0, y: 0.22, color: '#f1ece0' });
  addBox(g2, { w: 1.5, h: 0.12, d: 1.35, y: 0.4, z: 0.3, color: '#3f9aa6' });
  addBox(g2, { w: 1.5, h: 0.04, d: 0.12, y: 0.47, z: -0.38, color: '#f4f4ee' });
  for (const sx of [-1, 1])
    addBox(g2, { w: 0.6, h: 0.14, d: 0.4, x: sx * 0.38, y: 0.4, z: -0.72, color: '#fffaf0' });
  addBox(g2, { w: 1.62, h: 0.9, d: 0.08, z: -1.05, color: '#7a4b2d' });
  g.add(g2);
}

// 소파: 충돌 상자 중심 (1.5, -1.95), 2.2 x 1.0, 높이 0.8. 등받이는 북쪽 벽 쪽.
function sofa(g) {
  const g2 = newGroup('sofa');
  g2.position.set(1.5, 0, -1.95);
  addBox(g2, { w: 2.2, h: 0.38, d: 1.0, color: '#4c6c92' });
  addBox(g2, { w: 2.2, h: 0.8, d: 0.26, z: -0.37, color: '#5b7fa8' });
  for (const sx of [-1, 1]) addBox(g2, { w: 0.22, h: 0.6, d: 1.0, x: sx * 1.0, color: '#4c6c92' });
  for (const sx of [-0.5, 0.5])
    addBox(g2, { w: 0.82, h: 0.14, d: 0.62, x: sx, y: 0.38, z: 0.1, color: '#6b92bd' });
  addBox(g2, { w: 0.4, h: 0.4, d: 0.12, x: 0.75, y: 0.52, z: -0.1, color: '#f0b84a', ry: -0.3 });
  g.add(g2);
}

// 주방: 충돌 상자 중심 (2.65, 0.3), 0.7 x 2.4, 높이 0.9. 북쪽 끝에 냉장고, 나머지는 싱크대와 인덕션.
function kitchen(g) {
  const g2 = newGroup('kitchen');
  g2.position.set(2.65, 0, 0.3);
  // 냉장고 z -1.2 ~ -0.5
  addBox(g2, { w: 0.7, h: 1.85, d: 0.7, z: -0.85, color: '#e6e8ea' });
  addBox(g2, {
    w: 0.02,
    h: 0.04,
    d: 0.7,
    x: -0.351,
    y: 1.1,
    z: -0.85,
    color: '#9aa0a6',
    cast: false,
  });
  addBox(g2, {
    w: 0.04,
    h: 0.5,
    d: 0.04,
    x: -0.37,
    y: 1.15,
    z: -0.65,
    color: '#9aa0a6',
    cast: false,
  });
  addBox(g2, {
    w: 0.04,
    h: 0.8,
    d: 0.04,
    x: -0.37,
    y: 0.3,
    z: -0.65,
    color: '#9aa0a6',
    cast: false,
  });
  // 하부장과 상판 z -0.5 ~ 1.2
  addBox(g2, { w: 0.7, h: 0.82, d: 1.7, z: 0.35, color: '#f0eadc' });
  addBox(g2, { w: 0.74, h: 0.08, d: 1.74, y: 0.82, z: 0.35, color: '#a8aeb4' });
  // 싱크 (남쪽)
  addBox(g2, {
    w: 0.46,
    h: 0.02,
    d: 0.56,
    x: -0.02,
    y: 0.9,
    z: 0.78,
    color: '#6e757c',
    cast: false,
  });
  addCyl(g2, { r: 0.025, h: 0.28, x: 0.24, y: 0.9, z: 0.78, color: '#c9ced4', cast: false });
  addBox(g2, {
    w: 0.2,
    h: 0.03,
    d: 0.03,
    x: 0.15,
    y: 1.17,
    z: 0.78,
    color: '#c9ced4',
    cast: false,
  });
  // 인덕션
  for (const dz of [-0.1, 0.25])
    addCyl(g2, { r: 0.12, h: 0.01, x: 0, y: 0.9, z: dz, color: '#2a2d33', cast: false });
  // 서랍 손잡이
  for (const dz of [0.0, 0.55, 1.05])
    addBox(g2, {
      w: 0.03,
      h: 0.04,
      d: 0.18,
      x: -0.36,
      y: 0.6,
      z: dz,
      color: '#9aa0a6',
      cast: false,
    });
  g.add(g2);
}

function rugs(g) {
  // 거실 러그(소파 앞), 요가 매트(map 소품 위치), 현관 매트(map 소품 위치)
  addBox(g, { w: 2.0, h: 0.015, d: 1.15, x: 0.35, z: -0.85, color: '#c2605a', cast: false });
  addBox(g, { w: 1.7, h: 0.018, d: 0.85, x: 0.35, z: -0.85, color: '#e8a56d', cast: false });
  addBox(g, { w: 0.8, h: 0.03, d: 1.8, x: -0.2, z: 0.8, color: '#8a5fb5', cast: false });
  addBox(g, { w: 0.72, h: 0.035, d: 1.72, x: -0.2, z: 0.8, color: '#9a70c6', cast: false });
  addBox(g, { w: 1.0, h: 0.03, d: 0.6, x: 0, z: 2.1, color: '#6b5a48', cast: false });
}

function decor(g) {
  // 벽 포스터
  addPlane(g, { tex: posterTexture(), w: 0.55, h: 0.7, x: 2.2, y: 1.7, z: -2.5 + 0.02 });
  // 화분(북쪽 창 밑은 옷장 자리라서 침대 아래쪽 서쪽 벽 앞에 둔다)
  addCyl(g, { r: 0.17, h: 0.3, x: -2.65, z: 0.4, color: '#c0714e' });
  addBall(g, { r: 0.22, ry: 0.32, x: -2.65, y: 0.62, z: 0.4, color: '#4f9a54' });
}

export function buildHome() {
  const group = newGroup('home');
  floor(group);
  walls(group);
  doorway(group);
  windowNorth(group);
  rugs(group);
  bed(group);
  sofa(group);
  kitchen(group);
  addWardrobe(group);
  decor(group);
  // 벽과 바닥은 그림자를 받기만 한다. 가구만 그림자를 만든다.
  group.traverse((o) => {
    o.matrixAutoUpdate = false;
    o.updateMatrix();
  });
  return { group };
}
