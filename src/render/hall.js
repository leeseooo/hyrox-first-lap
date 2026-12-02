// The hall: floor, walls, boards, truss rig, station lanes, signs and the finish straight, plus
// the lights. Values follow docs/art-bible.md. The modelled pieces (truss, fixture, banner frame,
// sign body, barrier, marker post) come from one kit GLB built in art/p4-hall; floors, walls and
// lane paint use baked tileable textures. Repeated pieces are instanced in chunks so frustum
// culling can drop the far ones.
import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  ClampToEdgeWrapping,
  DoubleSide,
  Group,
  HemisphereLight,
  ImageBitmapLoader,
  InstancedMesh,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NearestFilter,
  Object3D,
  PlaneGeometry,
  PointLight,
  RepeatWrapping,
  SpotLight,
  SRGBColorSpace,
  Texture,
} from 'three';
import { layout } from '../race/pose.js';
import { createLoader, nodeName } from './assets.js';

export const HALL = { width: 106, depth: 68, wall: 7.4 };
export const LANE = { width: 3.4, z0: -12, z1: 18 };
// Lights over the lane, z relative to the player (art bible section 4).
export const SPOT_OFFSETS = [1, -5, -11];

export const HALL_KIT = '/models/hall/hall_kit.glb';
export const HALL_TEXTURES = [
  'floor_concrete.webp',
  'floor_concrete_n.webp',
  'turf.webp',
  'turf_n.webp',
  'wall_panel.webp',
  'wall_panel_n.webp',
  'wall_band.webp',
  'led_strip.png',
  'hall_lane.webp',
  'hall_signs.webp',
];

// Rig heights: the truss sits below the spots (7.4 m) so the fixtures hang in view.
const TRUSS_Y = 6.5;
const CLAMP_Y = TRUSS_Y - 0.2 - 0.03;
const FLAT = -Math.PI / 2;
// Atlas cells of hall_signs.webp, in pixels (art/p4-hall/texgen.py).
const SIGN_CELL = (j) => [(j % 2) * 512, Math.floor(j / 2) * 128, 512, 128];
const CELLS = {
  finish: [0, 512, 512, 128],
  transition: [512, 512, 512, 128],
  plate: (j) => [j * 128, 640, 128, 128],
  clothA: [0, 768, 1024, 128],
  clothB: [0, 896, 1024, 128],
};
// Atlas cells of hall_lane.webp.
const LANE_CELLS = {
  bar: [0, 0, 1024, 96],
  line: [0, 96, 1024, 32],
  chevron: [0, 128, 384, 384],
  corner: [0, 0, 0, 0],
  num: (j) => [(j % 4) * 256, 512 + Math.floor(j / 4) * 128, 256, 128],
};
LANE_CELLS.corner = [384, 128, 160, 160];

// ---- helpers ---------------------------------------------------------------------------------

// A unit-ish plane whose UVs are pre-scaled, so one texture serves planes of any size.
function plane(width, height, uRepeat, vRepeat) {
  const geometry = new PlaneGeometry(width, height),
    uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * uRepeat, uv.getY(i) * vRepeat);
  return geometry;
}

// One merged geometry from quads: { c: [x, y, z], w, h, ry, rect: [px, py, pw, ph] } in a vertical
// plane facing +z (rotated by ry about y), UVs cut from a 1024 px atlas.
function faces(items, atlas = 1024) {
  const positions = [],
    uvs = [],
    index = [];
  items.forEach(({ c, w, h, ry = 0, rect }, i) => {
    const cos = Math.cos(ry),
      sin = Math.sin(ry),
      [rx, rY, rw, rh] = rect;
    [
      [-1, -1, 0, 1],
      [1, -1, 1, 1],
      [1, 1, 1, 0],
      [-1, 1, 0, 0],
    ].forEach(([sx, sy, u, v]) => {
      const lx = (sx * w) / 2;
      positions.push(c[0] + lx * cos, c[1] + (sy * h) / 2, c[2] - lx * sin);
      uvs.push((rx + u * rw) / atlas, 1 - (rY + v * rh) / atlas);
    });
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  return buffers(positions, uvs, index);
}

// Quads lying on the floor: { x, z, w (along x), d (along z), rect, alongZ } facing up. The image
// top points toward -z, or along -z for strips drawn lengthwise (alongZ).
function decals(items, y, atlas = 1024) {
  const positions = [],
    uvs = [],
    index = [];
  items.forEach(({ x, z, w, d, rect, alongZ = false }, i) => {
    const [rx, rY, rw, rh] = rect;
    [
      [-1, 1],
      [1, 1],
      [1, -1],
      [-1, -1],
    ].forEach(([sx, sz]) => {
      positions.push(x + (sx * w) / 2, y, z + (sz * d) / 2);
      // fu runs left to right, fv top to bottom of the image cell
      const fx = (sx + 1) / 2,
        fz = (sz + 1) / 2,
        fu = alongZ ? fz : fx,
        fv = alongZ ? fx : fz;
      uvs.push((rx + fu * rw) / atlas, 1 - (rY + fv * rh) / atlas);
    });
    index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  return buffers(positions, uvs, index);
}

function buffers(positions, uvs, index) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

// Placements are { x, y, z, ry, s }. Neighbours in the list share a chunk, and each chunk is its
// own InstancedMesh with a bounding sphere, so the renderer culls the ones out of view.
function chunked(geometry, material, placements, size = 6, shadow = false) {
  const group = new Group(),
    dummy = new Object3D();
  for (let start = 0; start < placements.length; start += size) {
    const part = placements.slice(start, start + size),
      mesh = new InstancedMesh(geometry, material, part.length);
    part.forEach(({ x, y, z, ry = 0, rz = 0, s = 1 }, i) => {
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, ry, rz, 'YXZ');
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.computeBoundingSphere();
    mesh.receiveShadow = true;
    mesh.castShadow = shadow;
    group.add(mesh);
  }
  return group;
}

// The mesh parts of a kit GLB with node transforms baked in, plus the shared atlas maps.
function readKit(gltf) {
  const parts = new Map();
  let maps = null;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((node) => {
    if (!node.isMesh) return;
    parts.set(nodeName(node), node.geometry.clone().applyMatrix4(node.matrixWorld));
    if (node.material.normalMap)
      maps = { map: node.material.map, normalMap: node.material.normalMap };
  });
  return { parts, maps };
}

// Size and centre of a flat face part (sign_face and friends), read from its geometry.
function quadOf(geometry) {
  geometry.computeBoundingBox();
  const b = geometry.boundingBox;
  return {
    c: [(b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2],
    w: b.max.x - b.min.x,
    h: b.max.y - b.min.y,
  };
}

// A placement turned by ry about y moves a local point the same way.
function turn(c, ry, [px, py, pz]) {
  return [
    px + c[0] * Math.cos(ry) + c[2] * Math.sin(ry),
    py + c[1],
    pz - c[0] * Math.sin(ry) + c[2] * Math.cos(ry),
  ];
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

// ---- the hall --------------------------------------------------------------------------------

// buildHall returns at once with the hall hidden; it shows (and calls onChange so the dirty-flag
// render loop draws a frame) when the kit and the textures have arrived.
export function buildHall(scene, m, onChange = () => {}) {
  const hall = new Group();
  hall.visible = false;
  scene.add(hall);
  // ImageBitmapLoader decodes the image off the main thread, so the later GPU upload is a copy
  // and not a decode (the old TextureLoader decoded inside texSubImage2D). The bitmap is flipped
  // while decoding, which is what flipY would do at upload.
  const loader = new ImageBitmapLoader().setOptions({
    imageOrientation: 'flipY',
    premultiplyAlpha: 'none',
  });
  const load = (file, { srgb = true, wrap = true } = {}) =>
    new Promise((resolve) => {
      loader.load(
        `/textures/${file}`,
        (bitmap) => {
          const texture = new Texture(bitmap);
          texture.flipY = false;
          texture.colorSpace = srgb ? SRGBColorSpace : '';
          texture.wrapS = texture.wrapT = wrap ? RepeatWrapping : ClampToEdgeWrapping;
          texture.anisotropy = 8;
          texture.minFilter = LinearMipmapLinearFilter;
          texture.needsUpdate = true;
          resolve(texture);
        },
        undefined,
        () => resolve(null),
      );
    });
  const keys = [
      ['concrete', 'floor_concrete.webp'],
      ['concreteN', 'floor_concrete_n.webp', { srgb: false }],
      ['turf', 'turf.webp'],
      ['turfN', 'turf_n.webp', { srgb: false }],
      ['wall', 'wall_panel.webp'],
      ['wallN', 'wall_panel_n.webp', { srgb: false }],
      ['band', 'wall_band.webp'],
      ['led', 'led_strip.png', { wrap: false }],
      ['lane', 'hall_lane.webp', { wrap: false }],
      ['signs', 'hall_signs.webp', { wrap: false }],
    ],
    textures = Promise.all(keys.map(([, file, options]) => load(file, options))).then((list) =>
      Object.fromEntries(keys.map(([key], i) => [key, list[i]])),
    ),
    kit = createLoader()
      .loadAsync(HALL_KIT)
      .then(readKit)
      .catch((error) => {
        console.error('hall kit failed to load', error);
        return null;
      });
  Promise.all([textures, kit]).then(([t, k]) => {
    populate(hall, m, t, k);
    hall.visible = true;
    onChange();
  });
  return hall;
}

function populate(hall, m, t, kit) {
  const box = new BoxGeometry(1, 1, 1),
    add = (geometry, material, x, y, z, rx = 0, ry = 0) => {
      const mesh = new Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, 0);
      mesh.receiveShadow = true;
      hall.add(mesh);
      return mesh;
    },
    // Albedo maps carry the colour; the material colour is a brightness trim.
    surface = (map, normalMap, lib, trim, extra = {}) =>
      new MeshStandardMaterial({
        map,
        normalMap,
        color: trim,
        roughness: lib.roughness,
        metalness: lib.metalness,
        ...extra,
      });

  // Floor and walls.
  const concrete = surface(t.concrete, t.concreteN, m.concrete_floor, '#ffffff');
  add(plane(HALL.width, HALL.depth, HALL.width / 5, HALL.depth / 5), concrete, 0, 0, 0, FLAT);
  const wall = surface(t.wall, t.wallN, m.concrete_floor, '#ffffff', { side: DoubleSide });
  const long = plane(HALL.width, HALL.wall, HALL.width / 4, 1),
    short = plane(HALL.depth, HALL.wall, HALL.depth / 4, 1);
  add(long, wall, 0, HALL.wall / 2, -HALL.depth / 2);
  add(long, wall, 0, HALL.wall / 2, HALL.depth / 2);
  add(short, wall, -HALL.width / 2, HALL.wall / 2, 0, 0, Math.PI / 2);
  add(short, wall, HALL.width / 2, HALL.wall / 2, 0, 0, Math.PI / 2);

  // Advertising boards along the wall bases: printed band, yellow top edge.
  const band = new MeshStandardMaterial({ map: t.band, roughness: 0.55, metalness: 0 }),
    edge = m.paint_yellow,
    inset = 0.05,
    bw = HALL.width - 0.2,
    bd = HALL.depth - 0.2;
  add(plane(bw, 1.2, bw / 9.6, 1), band, 0, 0.6, -HALL.depth / 2 + inset);
  add(plane(bw, 1.2, bw / 9.6, 1), band, 0, 0.6, HALL.depth / 2 - inset, 0, Math.PI);
  add(plane(bd, 1.2, bd / 9.6, 1), band, -HALL.width / 2 + inset, 0.6, 0, 0, Math.PI / 2);
  add(plane(bd, 1.2, bd / 9.6, 1), band, HALL.width / 2 - inset, 0.6, 0, 0, -Math.PI / 2);
  hall.add(
    instanced(box, edge, [
      [0, 1.21, -33.93, 105.6, 0.03, 0.09],
      [0, 1.21, 33.93, 105.6, 0.03, 0.09],
      [-52.93, 1.21, 0, 0.09, 0.03, 67.6],
      [52.93, 1.21, 0, 0.09, 0.03, 67.6],
    ]),
  );

  // Back wall LED strip: a ticker of one generic phrase, emissive so it reads in the dark.
  const led = new MeshBasicMaterial({ map: t.led, color: '#d8d8d0', toneMapped: false });
  if (t.led) t.led.magFilter = NearestFilter;
  const strip = add(new PlaneGeometry(21.3, 2.667), led, 0, 3.6, -HALL.depth / 2 + 0.1);
  strip.receiveShadow = false;
  hall.add(instanced(box, m.plastic_monitor, [[0, 3.6, -33.97, 21.7, 3.0, 0.06]], false));

  // Station lanes: black turf, lane paint and the station numbers.
  const turf = surface(t.turf, t.turfN, m.turf_black, '#ffffff'),
    length = LANE.z1 - LANE.z0,
    zc = (LANE.z0 + LANE.z1) / 2,
    floor = layout.map(([x]) => [x, 0.004, zc, LANE.width, length, 1, FLAT]);
  hall.add(instanced(plane(1, 1, 1, length / LANE.width), turf, floor));
  const paint = [];
  layout.forEach(([x], j) => {
    for (const z of [LANE.z1 - 1, LANE.z0 + 2])
      paint.push({ x, z, w: LANE.width - 0.1, d: 0.3, rect: LANE_CELLS.bar });
    for (const dx of [-1, 1])
      paint.push({
        x: x + (dx * (LANE.width - 0.16)) / 2,
        z: zc,
        w: 0.1,
        d: length,
        rect: LANE_CELLS.line,
        alongZ: true,
      });
    paint.push({ x, z: 15, w: 1.5, d: 1.5, rect: LANE_CELLS.chevron });
    paint.push({ x, z: 4.2, w: 1.5, d: 1.5, rect: LANE_CELLS.chevron });
    paint.push({ x, z: 16.4, w: 1.6, d: 0.8, rect: LANE_CELLS.num(j) });
  });
  // The 0.82 trim keeps ACES from washing the paint out to pale yellow under the spots.
  const lanePaint = new MeshStandardMaterial({
    map: t.lane,
    color: '#d1d1d1',
    transparent: true,
    roughness: 0.62,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    depthWrite: false,
  });
  const paintMesh = new Mesh(decals(paint, 0.011), lanePaint);
  paintMesh.receiveShadow = true;
  hall.add(paintMesh);

  // Timing mat of the finish straight.
  hall.add(
    instanced(
      new PlaneGeometry(1, 1),
      new MeshStandardMaterial({ color: '#5e5e5e', roughness: 0.6 }),
      [[40, 0.03, -20, 6.2, 0.45, 1, FLAT]],
    ),
  );

  // Wall ball target frame and landing mat on the last lane.
  const [tx, tz] = layout[7];
  hall.add(
    instanced(box, m.steel_black, [[tx, 2.25, tz - 0.7, 4.4, 4.5, 0.065]]),
    instanced(box, m.rubber_black, [[tx + 1.8, 0.024, tz + 2.5, 1, 0.02, 1.5]]),
  );

  if (!kit) return;
  buildKit(hall, m, t, kit);
}

function buildKit(hall, m, t, kit) {
  const { parts, maps } = kit,
    steel = new MeshStandardMaterial({ ...maps, roughness: 0.5, metalness: 0.45 }),
    barrierMat = new MeshStandardMaterial({ ...maps, roughness: 0.38, metalness: 0.6 }),
    lens = new MeshBasicMaterial({ color: '#ffe9c8', toneMapped: false }),
    face = (map, color = '#ffffff') => new MeshBasicMaterial({ map, color, toneMapped: false });

  // Truss rig: three lines across the lanes with a longer set running along them on top.
  const modules = [];
  for (const z of [20, 4, -12])
    for (let x = -38; x <= 38; x += 4) modules.push({ x, y: TRUSS_Y, z });
  const across = modules.length;
  for (const x of [-12, 12])
    for (let z = -30; z <= 22; z += 4) modules.push({ x, y: TRUSS_Y + 0.42, z, ry: Math.PI / 2 });
  hall.add(chunked(parts.get('truss'), steel, modules, 5));
  void across;

  // Fixtures hang under the lines over every lane; they look the part, the spots do the lighting.
  const fixtures = [];
  // Pairs on the near line, single lamps on the far one: the far ones are dots at that distance.
  for (const [z, offsets] of [
    [4, [-1.1, 1.1]],
    [-12, [0]],
  ])
    layout.forEach(([x], j) => {
      for (const dx of offsets)
        fixtures.push({ x: x + dx, y: CLAMP_Y, z, ry: (j + (dx > 0 ? 1 : 0)) % 2 ? Math.PI : 0 });
    });
  hall.add(
    chunked(parts.get('fixture_body'), steel, fixtures, 8),
    chunked(parts.get('fixture_lens'), lens, fixtures, 8),
  );

  // Station signs hang over every lane at the far end; the finish sign and the transition sign
  // reuse the same body.
  const signFace = quadOf(parts.get('sign_face')),
    signY = TRUSS_Y - 0.2 - 1.525 + 0.02,
    signs = layout.map(([x], j) => ({ x, y: signY, z: -12, rect: SIGN_CELL(j) }));
  signs.push({ x: 0, y: signY, z: 20, rect: CELLS.transition });
  const sign = (s) => ({
    c: turn(signFace.c, 0, [s.x, s.y, s.z]),
    w: signFace.w,
    h: signFace.h,
    rect: s.rect,
  });
  hall.add(
    chunked(parts.get('sign_body'), steel, signs, 12),
    new Mesh(faces(signs.map(sign)), face(t.signs)),
  );

  // Wall banners: frames on all four walls, two cloths.
  const frames = [],
    spots = [];
  for (let x = -45; x <= 45; x += 7.5) {
    spots.push([x, -HALL.depth / 2 + 0.035, 0], [x, HALL.depth / 2 - 0.035, Math.PI]);
  }
  for (let z = -24; z <= 24; z += 8)
    spots.push(
      [-HALL.width / 2 + 0.035, z, Math.PI / 2],
      [HALL.width / 2 - 0.035, z, -Math.PI / 2],
    );
  // spots are [a, b, ry]: a or b is the wall coordinate, so rebuild them explicitly
  const bannerFace = quadOf(parts.get('banner_fabric')),
    clothA = [],
    clothB = [];
  spots.forEach(([a, b, ry], i) => {
    const onX = ry === Math.PI / 2 || ry === -Math.PI / 2,
      p = onX ? { x: a, z: b } : { x: a, z: b };
    frames.push({ x: p.x, y: 4.6, z: p.z, ry });
    (i % 2 ? clothB : clothA).push({
      c: turn(bannerFace.c, ry, [p.x, 4.6, p.z]),
      w: bannerFace.w,
      h: bannerFace.h,
      ry,
      rect: i % 2 ? CELLS.clothB : CELLS.clothA,
    });
  });
  hall.add(
    chunked(parts.get('banner_frame'), steel, frames, 40),
    new Mesh(faces(clothA), face(t.signs, '#e8e8e0')),
    new Mesh(faces(clothB), face(t.signs, '#e8e8e0')),
  );

  // Station number posts at the near end of every lane.
  const markerFace = quadOf(parts.get('marker_face')),
    posts = layout.map(([x]) => ({ x: x + 2.15, y: 0, z: LANE.z1 + 0.6 }));
  hall.add(
    chunked(parts.get('marker_post'), steel, posts, 8),
    new Mesh(
      faces(
        posts.map((p, j) => ({
          c: turn(markerFace.c, 0, [p.x, p.y, p.z]),
          w: markerFace.w,
          h: markerFace.h,
          rect: CELLS.plate(j),
        })),
      ),
      face(t.signs),
    ),
  );

  // Finish straight: a truss arch over the line, the FINISH sign under it, barriers either side.
  const arch = [
    { x: 36.6, y: 2, z: -20, rz: Math.PI / 2 },
    { x: 43.4, y: 2, z: -20, rz: Math.PI / 2 },
    { x: 38, y: 4.1, z: -20 },
    { x: 42, y: 4.1, z: -20 },
  ];
  hall.add(chunked(parts.get('truss'), steel, arch, 4));
  const finish = { x: 40, y: 2.75, z: -19.7, rect: CELLS.finish };
  hall.add(
    chunked(parts.get('sign_body'), steel, [finish], 1),
    new Mesh(faces([sign(finish)]), face(t.signs)),
  );
  const barriers = [];
  for (const side of [-1, 1])
    for (let k = 0; k < 6; k++)
      barriers.push({ x: 40 + side * 3.5, y: 0, z: -10 - 1.2 - k * 2.4, ry: Math.PI / 2 });
  hall.add(chunked(parts.get('barrier'), barrierMat, barriers, 12));
  void m;
}

// Spots over the lane follow the player; one casts the shadow. Cheap pools on the floor under
// every lane stand in for the lights that are not real.
export function buildLights(scene, shadowSize = 2048) {
  scene.add(new HemisphereLight('#5a6068', '#0a0a0a', 0.3));
  const spots = SPOT_OFFSETS.map((_, i) => {
    const spot = new SpotLight('#fff1dc', 650, 40, 0.4, 0.9, 2);
    if (i === 0) {
      spot.castShadow = true;
      spot.shadow.mapSize.set(shadowSize, shadowSize);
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
      Array.from({ length: 8 }, (_, j) => [layout[j][0], 0.012, 6, 7, 14, 1, FLAT]),
      false,
    );
  scene.add(pools);
  return spots;
}
