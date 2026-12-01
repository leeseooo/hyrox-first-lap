// The hall: floor, walls, boards, truss, station lanes, signs and the finish straight, plus the
// lights. Values follow docs/art-bible.md; repeated pieces are instanced to keep draw calls low.
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Group,
  HemisphereLight,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  PointLight,
  RepeatWrapping,
  SpotLight,
  SRGBColorSpace,
} from 'three';
import { layout } from '../race/pose.js';

export const HALL = { width: 106, depth: 68, wall: 5.2 };
export const LANE = { width: 3.4, z0: -12, z1: 18 };
// Lights over the lane, z relative to the player (art bible section 4).
export const SPOT_OFFSETS = [1, -5, -11];

// A small noisy canvas so flat floors read as turf or concrete instead of a plain colour.
function noiseTexture(base, spread, repeat) {
  const size = 256,
    canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < size * size * 0.9; i++) {
    const v = Math.floor(Math.random() * spread);
    g.fillStyle = `rgba(${v},${v},${v},${Math.random() * 0.35})`;
    g.fillRect(Math.random() * size, Math.random() * size, 1 + Math.random() * 2, 1);
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(...repeat);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// A flat sign: text on a plate of the given aspect ratio.
function signTexture(text, color, background, aspect = 4) {
  const canvas = document.createElement('canvas');
  canvas.height = 128;
  canvas.width = Math.round(128 * aspect);
  const g = canvas.getContext('2d');
  g.fillStyle = background;
  g.fillRect(0, 0, canvas.width, 128);
  g.fillStyle = color;
  g.font = '800 84px Arial, Helvetica, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, canvas.width / 2, 70);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// Soft light pool painted on the floor, so a lane reads as lit without one real light per lane.
function poolTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d'),
    grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,241,220,0.55)');
  grad.addColorStop(1, 'rgba(255,241,220,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new CanvasTexture(canvas);
}

// One InstancedMesh for many copies of a unit shape: [x, y, z, sx, sy, sz, rotationX] each.
function instanced(geometry, material, placements, receive = true) {
  const mesh = new InstancedMesh(geometry, material, placements.length),
    dummy = new Object3D();
  placements.forEach(([x, y, z, sx, sy, sz, rx = 0], i) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(rx, 0, 0);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  });
  mesh.receiveShadow = receive;
  mesh.frustumCulled = false;
  return mesh;
}

// The eight lane number plates share one atlas and one geometry.
function numberPlates() {
  const cell = [256, 128],
    canvas = document.createElement('canvas');
  canvas.width = cell[0];
  canvas.height = cell[1] * 8;
  const g = canvas.getContext('2d');
  g.fillStyle = '#ffed00';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = '#000';
  g.font = '800 92px Arial, Helvetica, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let j = 0; j < 8; j++) g.fillText(String(j + 1).padStart(2, '0'), 128, j * 128 + 68);
  const positions = [],
    uvs = [],
    index = [];
  for (let j = 0; j < 8; j++) {
    const x = layout[j][0] + 2.25,
      v0 = 1 - (j + 1) / 8,
      v1 = 1 - j / 8,
      o = j * 4;
    positions.push(
      x - 0.375,
      1.0625,
      0,
      x + 0.375,
      1.0625,
      0,
      x + 0.375,
      1.4375,
      0,
      x - 0.375,
      1.4375,
      0,
    );
    uvs.push(0, v0, 1, v0, 1, v1, 0, v1);
    index.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  const geometry = new BufferGeometry(),
    texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geometry.setIndex(index);
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ map: texture, toneMapped: false }));
  mesh.position.z = LANE.z1 + 0.5;
  return mesh;
}

export function buildHall(scene, m) {
  const hall = new Group(),
    box = new BoxGeometry(1, 1, 1),
    plane = new PlaneGeometry(1, 1),
    add = (geometry, material, x, y, z, rx = 0) => {
      const mesh = new Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.rotation.x = rx;
      mesh.receiveShadow = true;
      hall.add(mesh);
      return mesh;
    };

  const concrete = m.concrete_floor.clone();
  concrete.color = new Color('#6c6d70');
  concrete.map = noiseTexture('#232426', 60, [HALL.width / 4, HALL.depth / 4]);
  add(new PlaneGeometry(HALL.width, HALL.depth), concrete, 0, 0, 0, -Math.PI / 2);

  const wall = m.concrete_floor.clone();
  wall.color = new Color('#17181a');
  wall.side = DoubleSide;
  const long = new PlaneGeometry(HALL.width, HALL.wall),
    short = new PlaneGeometry(HALL.depth, HALL.wall);
  add(long, wall, 0, HALL.wall / 2, -HALL.depth / 2);
  add(long, wall, 0, HALL.wall / 2, HALL.depth / 2);
  for (const side of [-1, 1]) {
    const mesh = add(short, wall, (side * HALL.width) / 2, HALL.wall / 2, 0);
    mesh.rotation.y = Math.PI / 2;
  }

  // Advertising boards along the wall bases, dark with a yellow top edge.
  const board = new MeshStandardMaterial({ color: '#141414', roughness: 0.6 }),
    edge = m.paint_yellow;
  hall.add(
    instanced(box, board, [
      [0, 0.6, -33.9, 105.6, 1.2, 0.08],
      [0, 0.6, 33.9, 105.6, 1.2, 0.08],
      [-52.9, 0.6, 0, 0.08, 1.2, 67.6],
      [52.9, 0.6, 0, 0.08, 1.2, 67.6],
    ]),
    instanced(box, edge, [
      [0, 1.21, -33.9, 105.6, 0.03, 0.09],
      [0, 1.21, 33.9, 105.6, 0.03, 0.09],
      [-52.9, 1.21, 0, 0.09, 0.03, 67.6],
      [52.9, 1.21, 0, 0.09, 0.03, 67.6],
    ]),
  );

  // Truss grid above the lanes carries the lights.
  const truss = [];
  for (let x = -48; x <= 48; x += 12) truss.push([x, HALL.wall, 0, 0.3, 0.3, HALL.depth]);
  for (let z = -28; z <= 28; z += 14) truss.push([0, HALL.wall - 0.1, z, HALL.width, 0.3, 0.3]);
  hall.add(instanced(box, m.steel_black, truss, false));

  // Station lanes: black turf, white edge lines, yellow start and end bars.
  const turf = m.turf_black.clone();
  turf.color = new Color('#8a8b8d');
  turf.map = noiseTexture('#0f1011', 50, [1, 8]);
  const white = new MeshStandardMaterial({ color: '#d8d8d4', roughness: 0.7 }),
    length = LANE.z1 - LANE.z0,
    zc = (LANE.z0 + LANE.z1) / 2,
    flat = -Math.PI / 2,
    floor = [],
    lines = [],
    bars = [];
  for (let j = 0; j < 8; j++) {
    const x = layout[j][0];
    floor.push([x, 0.004, zc, LANE.width, length, 1, flat]);
    for (const dx of [-LANE.width / 2, LANE.width / 2])
      lines.push([x + dx, 0.008, zc, 0.07, length, 1, flat]);
    for (const z of [LANE.z1 - 1, LANE.z0 + 2]) bars.push([x, 0.009, z, LANE.width, 0.12, 1, flat]);
  }
  hall.add(
    instanced(plane, turf, floor),
    instanced(plane, white, lines),
    instanced(plane, m.paint_yellow, bars),
    numberPlates(),
  );

  // Finish straight: arch, timing strip and barriers.
  hall.add(
    instanced(box, m.steel_black, [
      [36.8, 1.8, -20, 0.15, 3.6, 0.15],
      [43.2, 1.8, -20, 0.15, 3.6, 0.15],
    ]),
    instanced(plane, new MeshStandardMaterial({ color: '#5e5e5e', roughness: 0.6 }), [
      [40, 0.03, -20, 6.2, 0.45, 1, flat],
    ]),
  );
  const arch = new Mesh(
    new PlaneGeometry(6.5, 0.7),
    new MeshBasicMaterial({
      map: signTexture('FINISH', '#000', '#ffed00', 6.5 / 0.7),
      toneMapped: false,
    }),
  );
  arch.position.set(40, 3.25, -19.9);
  hall.add(arch);
  const barriers = [];
  for (const side of [-1, 1])
    for (let k = 0; k < 6; k++) {
      const x = 40 + side * 3.5,
        z = -10 - k * 3.5;
      barriers.push([x, 0.5, z, 0.04, 1, 0.04], [x, 0.8, z - 1.3, 0.04, 0.04, 2.6]);
    }
  hall.add(instanced(box, m.steel_chrome, barriers));

  // ROXZONE entrance sign.
  const roxzone = new Mesh(
    new PlaneGeometry(4.5, 0.75),
    new MeshBasicMaterial({
      map: signTexture('ROXZONE IN', '#000', '#ffed00', 6),
      toneMapped: false,
    }),
  );
  roxzone.position.set(0, 2.75, 21);
  hall.add(roxzone);

  // Wall ball target frame and landing mat on the last lane.
  const [tx, tz] = layout[7];
  hall.add(
    instanced(box, m.steel_black, [[tx, 2.25, tz - 0.7, 4.4, 4.5, 0.065]]),
    instanced(box, m.rubber_black, [[tx + 1.8, 0.024, tz + 2.5, 1, 0.02, 1.5]]),
  );

  scene.add(hall);
  return hall;
}

// Spots over the lane follow the player; one casts the shadow. Cheap pools on the floor under
// every lane stand in for the lights that are not real.
export function buildLights(scene) {
  scene.add(new HemisphereLight('#5a6068', '#0a0a0a', 0.3));
  const spots = SPOT_OFFSETS.map((_, i) => {
    const spot = new SpotLight('#fff1dc', 650, 40, 0.4, 0.9, 2);
    if (i === 0) {
      spot.castShadow = true;
      spot.shadow.mapSize.set(2048, 2048);
      spot.shadow.bias = -0.0004;
    }
    scene.add(spot, spot.target);
    return spot;
  });
  const glow = new PointLight('#ffed00', 26, 9);
  glow.position.set(40, 3.2, -18.5);
  scene.add(glow);
  const pool = new MeshBasicMaterial({
      map: poolTexture(),
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      opacity: 0.35,
    }),
    pools = instanced(
      new PlaneGeometry(1, 1),
      pool,
      Array.from({ length: 8 }, (_, j) => [layout[j][0], 0.012, 6, 7, 14, 1, -Math.PI / 2]),
      false,
    );
  scene.add(pools);
  return spots;
}
