// Hall dressing around the finish straight and the burpee lane: stepped stands, advertising boards
// with changing faces, fences, an LED screen and the burpee broad jump mat with its distance marks.
// The frames, stands, fences and mats are one baked kit (public/models/boards, built by
// art/p4-crowd/10_model.py to 12_export.py) drawn as instances; the lit faces are drawn here.
//
// Cost: seven instanced draws, about 4,000 triangles, no shadow casters but the stands, one
// 1024 canvas for every face and a 192x72 canvas for the screen, redrawn five times a second and
// only while the screen is in view. The file loads after the first frames.
import {
  CanvasTexture,
  DoubleSide,
  Box3,
  Frustum,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NearestFilter,
  Object3D,
  PlaneGeometry,
  Quaternion,
  SRGBColorSpace,
  Vector3,
  Euler,
} from 'three';
import { STAND } from './crowd.js';
import { noPrepare } from './prepare.js';

const LOAD_AFTER = 1500;
const LED_SIZE = [192, 72];
const SCREEN_RANGE = 70;

// Dimensions of the kit (art/p4-crowd/boardslib.py).
const AD = { w: 2.4, h: 0.9, d: 0.07, lift: 0.16, face: [2.32, 0.82] };
const FENCE_W = 2.4;
const MAT = { l: 2.35, w: 1.6, t: 0.03 };
export const LANE = {
  x: -4, // the burpee station (layout[3] of race/pose.js)
  start: 17.4, // world z of the near edge of the mat
  rep: 2.35, // metres per jump, the pose.js broad jump step
  mats: 12,
  athleteZ: 16, // where the athlete's feet stand at the first rep
};
export const SCREEN = { x: 40, y: 3.7, z: -33.88, w: 8.0, h: 3.2 };
const FINISH_END = -30.4;

// Where everything stands. Pure data, shared with the tests.
export function boardsLayout() {
  const stands = [],
    ads = [],
    fences = [],
    mats = [],
    marks = [];
  for (const side of [-1, 1])
    for (let m = 0; m < STAND.modules; m++) {
      const z = STAND.z + (m - (STAND.modules - 1) / 2) * STAND.length,
        yaw = -side * (Math.PI / 2);
      stands.push({ x: STAND.x + side * STAND.front, y: 0, z, yaw });
      ads.push({
        x: STAND.x + side * (STAND.front - AD.d / 2 - 0.03),
        y: 0,
        z,
        yaw,
        ad: (m * 3 + (side > 0 ? 1 : 5)) % 8,
        period: 5 + (m % 3),
        phase: m * 1.7 + (side > 0 ? 0 : 2.3),
      });
    }
  // the barrier of the finish straight goes on to the end wall, with a gate end
  for (const side of [-1, 1])
    for (let i = 0; i < 3; i++)
      fences.push({ x: STAND.x + side * 3.5, z: -24.4 - i * 2.4, yaw: Math.PI / 2, sx: 1 });
  for (let i = 0; i < 3; i++)
    fences.push({ x: STAND.x + (i - 1) * (7 / 3), z: FINISH_END, yaw: 0, sx: 7 / 3 / FENCE_W });
  for (let k = 0; k < LANE.mats; k++)
    mats.push({ x: LANE.x, z: LANE.start - MAT.l / 2 - k * MAT.l });
  // distance numerals beside the mat, upright for a runner coming from behind, and the start line
  [5, 10, 15, 20, 25].forEach((d, i) => {
    for (const s of [-1, 1])
      marks.push({ x: LANE.x + s * 1.3, z: LANE.athleteZ - d, cell: i, w: 0.8, l: 1.2 });
  });
  marks.push({ x: LANE.x, z: LANE.athleteZ + 0.3, cell: 5, w: 1.6, l: 0.12 });
  return { stands, ads, fences, mats, marks };
}

// ---- the face atlas: eight board designs on top, the distance numerals under them ------------
const ADS = [
  ['#ffed00', '#111111', 'RUN. WORK. REPEAT.'],
  ['#15171a', '#f2f2ee', 'PUSH  PULL  CARRY'],
  ['#d9d9d5', '#15171a', 'TRAIN TOGETHER'],
  ['#202328', '#ffed00', 'ALL EIGHT. ALL YOU.'],
  ['#d9d9d5', '#15171a', 'FINISH STRONG'],
  ['#15171a', '#f2f2ee', 'STAY HYDRATED'],
  ['#ffed00', '#111111', 'NO SHORTCUTS'],
  ['#202328', '#f2f2ee', 'KEEP MOVING'],
];
const CELL = { w: 512, h: 180 };
const MARK_Y = 720;

function fitText(ctx, text, maxWidth, size, family) {
  ctx.font = `${size}px ${family}`;
  const w = ctx.measureText(text).width;
  if (w > maxWidth) ctx.font = `${Math.floor((size * maxWidth) / w)}px ${family}`;
}

function paintAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const ctx = canvas.getContext('2d'),
    family = '"Arial Black", Impact, "Helvetica Neue", Arial, sans-serif';
  ADS.forEach(([bg, fg, text], i) => {
    const x = (i % 2) * CELL.w,
      y = Math.floor(i / 2) * CELL.h;
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, CELL.w, CELL.h);
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    fitText(ctx, text, CELL.w - 70, 78, family);
    ctx.fillText(text, x + CELL.w / 2, y + CELL.h / 2 + 3);
    // a stripe of chevrons at both ends, the board's only ornament
    ctx.fillStyle = bg === '#ffed00' ? '#111111' : '#ffed00';
    for (let k = 0; k < 3; k++) {
      for (const side of [0, 1]) {
        const cx = side ? x + CELL.w - 14 - k * 10 : x + 14 + k * 10;
        ctx.beginPath();
        ctx.moveTo(cx, y + 62);
        ctx.lineTo(cx + (side ? -8 : 8), y + CELL.h / 2);
        ctx.lineTo(cx, y + CELL.h - 62);
        ctx.lineTo(cx + (side ? 2 : -2), y + CELL.h - 62);
        ctx.lineTo(cx + (side ? -6 : 6), y + CELL.h / 2);
        ctx.lineTo(cx + (side ? 2 : -2), y + 62);
        ctx.closePath();
        ctx.fill();
      }
    }
  });
  // distance numerals on transparent ground, six columns of 170 x 256
  const mw = 1024 / 6;
  ['5', '10', '15', '20', '25'].forEach((text, i) => {
    const cx = (i + 0.5) * mw;
    ctx.fillStyle = '#ffed00';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    fitText(ctx, text, mw - 16, 170, family);
    ctx.fillText(text, cx, MARK_Y + 100);
    ctx.font = `46px ${family}`;
    ctx.fillText('M', cx, MARK_Y + 206);
  });
  ctx.fillStyle = '#ffed00';
  ctx.fillRect(5 * mw, MARK_Y, mw, 256);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

const AD_COMMON = /* glsl */ `
attribute vec3 aAd;
uniform float uTime;
varying float vFlash;
`;
const AD_UV = /* glsl */ `
#include <uv_vertex>
float adIdx = mod(floor(aAd.x + (uTime + aAd.z) / aAd.y), 8.0);
float adCol = mod(adIdx, 2.0), adRow = floor(adIdx / 2.0);
vMapUv = vec2((adCol + uv.x) * 0.5, 1.0 - (adRow + 1.0 - uv.y) * 0.17578125);
vFlash = 1.0 + 0.9 * (1.0 - smoothstep(0.0, 0.06, fract((uTime + aAd.z) / aAd.y)));
`;

// The advertising boards are light panels: the face changes every few seconds, with a short flash.
function adMaterial(map) {
  const material = new MeshBasicMaterial({ map, color: '#d6d6d0', toneMapped: false });
  const uniforms = { uTime: { value: 0 } };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${AD_COMMON}`)
      .replace('#include <uv_vertex>', AD_UV);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vFlash;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb *= vFlash;');
  };
  material.customProgramCacheKey = () => 'ad-face-v1';
  material.uniformsRef = uniforms;
  return material;
}

// Lane graphics: painted on the floor, so lit like it.
function markMaterial(map) {
  const material = new MeshStandardMaterial({
    map,
    alphaTest: 0.5,
    roughness: 0.8,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aCell;')
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
vMapUv = vec2((aCell + uv.x) / 6.0, 1.0 - (${MARK_Y / 1024} + 0.25 * (1.0 - uv.y)));`,
      );
  };
  material.customProgramCacheKey = () => 'lane-mark-v1';
  return material;
}

// ---- the LED screen: a handful of small animated scenes on a 192 x 72 canvas -------------------
const LED_SCENES = 5;
const SCENE_SECONDS = 5;
function ledCanvas() {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = LED_SIZE;
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = texture.magFilter = NearestFilter;
  texture.generateMipmaps = false;
  return { canvas, ctx: canvas.getContext('2d'), texture };
}

export function drawLed(ctx, t) {
  const [W, H] = LED_SIZE,
    scene = Math.floor(t / SCENE_SECONDS) % LED_SCENES,
    f = (t % SCENE_SECONDS) / SCENE_SECONDS,
    family = '"Arial Black", Impact, Arial, sans-serif',
    text = (s, x, y, size, color, align = 'center') => {
      ctx.font = `${size}px ${family}`;
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      ctx.fillText(s, x, y);
    };
  ctx.fillStyle = '#0b0c0e';
  ctx.fillRect(0, 0, W, H);
  if (scene === 0) {
    // the slogan over scrolling chevrons
    ctx.fillStyle = '#ffed00';
    for (let i = -2; i < 12; i++) {
      const x = ((i * 22 + t * 30) % (W + 44)) - 22;
      for (const y of [4, H - 12]) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + 8, y + 4);
        ctx.lineTo(x, y + 8);
        ctx.lineTo(x + 4, y + 8);
        ctx.lineTo(x + 12, y + 4);
        ctx.lineTo(x + 4, y);
        ctx.fill();
      }
    }
    text('RUN. WORK.', W / 2, 26, 22, '#f2f2ee');
    text('REPEAT.', W / 2, 49, 22, '#ffed00');
  } else if (scene === 1) {
    // eight stations lighting up one after the other
    text('ALL EIGHT', W / 2, 14, 15, '#f2f2ee');
    const lit = Math.min(8, Math.floor(f * 9));
    for (let i = 0; i < 8; i++) {
      const x = 12 + i * 22;
      ctx.fillStyle = i < lit ? '#ffed00' : '#2a2d33';
      ctx.fillRect(x, 28, 18, 26);
      if (i === lit) {
        ctx.fillStyle = `rgba(255,237,0,${0.4 + 0.4 * Math.sin(t * 12)})`;
        ctx.fillRect(x, 28, 18, 26);
      }
      text(String(i + 1), x + 9, 41, 12, i < lit ? '#111111' : '#6d7178');
    }
    ctx.fillStyle = '#ffed00';
    ctx.fillRect(12, 60, Math.floor(f * 168), 4);
  } else if (scene === 2) {
    // a field of runners crossing the line
    ctx.fillStyle = '#1b1d21';
    for (let l = 0; l < 4; l++) ctx.fillRect(0, 10 + l * 15, W, 1);
    const line = W - 28;
    ctx.fillStyle = '#f2f2ee';
    for (let i = 0; i < 9; i++) ctx.fillRect(line, 10 + i * 6, 3, 3);
    const colors = ['#ffed00', '#f2f2ee', '#8a8d91', '#ffed00'];
    for (let l = 0; l < 4; l++) {
      const x = ((f * 1.15 - 0.15 + l * 0.04 * ((l % 2) - 0.5)) * (W - 14) * (0.9 + l * 0.05)) | 0;
      ctx.fillStyle = colors[l];
      ctx.fillRect(Math.max(2, x - 14), 17 + l * 15, 12, 2);
      ctx.fillRect(x, 13 + l * 15, 6, 8);
    }
    text('FINISH', W / 2, H - 8, 13, Math.sin(t * 10) > 0 ? '#ffed00' : '#f2f2ee');
  } else if (scene === 3) {
    // level bars for the noise of the hall
    for (let i = 0; i < 24; i++) {
      const hgt =
        6 + 28 * (0.5 + 0.5 * Math.sin(t * 6 + i * 0.7)) * (0.6 + 0.4 * Math.sin(i * 1.9 + t));
      ctx.fillStyle = i % 5 === 2 ? '#ffed00' : '#d6d6d0';
      ctx.fillRect(6 + i * 7.5, 54 - hgt, 5, hgt);
    }
    text("LET'S GO", W / 2, 12, 15, '#ffed00');
  } else {
    // a running clock
    const s = 754 + t,
      mm = String(Math.floor(s / 60)).padStart(2, '0'),
      ss = String(Math.floor(s % 60)).padStart(2, '0'),
      d = Math.floor((s % 1) * 10);
    text(`${mm}:${ss}`, W / 2 - 10, 30, 40, '#f2f2ee');
    text(`.${d}`, W - 28, 38, 22, '#ffed00');
    ctx.fillStyle = '#ffed00';
    ctx.fillRect(10, 58, W - 20, 2);
    text('FINISH LINE', W / 2, 9, 11, '#8a8d91');
  }
  // the pixel grid of an LED wall
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  for (let y = 0; y < H; y += 2) ctx.fillRect(0, y, W, 1);
}

const tmpObj = new Object3D(),
  euler = new Euler(),
  quat = new Quaternion(),
  scaleV = new Vector3(),
  posV = new Vector3(),
  mat4 = new Matrix4(),
  frustum = new Frustum(),
  projView = new Matrix4(),
  box = new Box3();

function placed(geometry, material, items, { shadow = false, receive = true } = {}) {
  const mesh = new InstancedMesh(geometry, material, items.length);
  items.forEach((it, i) => {
    posV.set(it.x, it.y ?? 0, it.z);
    euler.set(it.pitch ?? 0, it.yaw ?? 0, 0);
    quat.setFromEuler(euler);
    scaleV.set(it.sx ?? 1, it.sy ?? 1, it.sz ?? 1);
    mesh.setMatrixAt(i, mat4.compose(posV, quat, scaleV));
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = shadow;
  mesh.receiveShadow = receive;
  mesh.computeBoundingSphere();
  return mesh;
}

export class Boards {
  constructor(scene, assets, onChange = () => {}, prepare = noPrepare) {
    this.scene = scene;
    this.assets = assets;
    this.onChange = onChange;
    this.prepare = prepare;
    this.layout = boardsLayout();
    this.group = null;
    this.timer = 0;
    this.freeze = null;
    this.screenOn = false;
    if (import.meta.env?.DEV) window.__boards = this;
    if (assets) setTimeout(() => this.load(), LOAD_AFTER);
  }
  async load() {
    let gltf;
    try {
      gltf = await this.assets.loader.loadAsync('/models/boards/boards.glb');
    } catch (error) {
      console.error('boards failed to load', error);
      return;
    }
    this.build(gltf.scene);
    // the group joins the scene only once its shaders are linked and its textures are on the GPU
    await this.prepare([this.group]);
    this.scene.add(this.group);
    this.onChange();
  }
  build(root) {
    const part = (name) => root.getObjectByName(name),
      group = new Object3D(),
      L = this.layout,
      kit = part('stand').material;
    group.name = 'boards';
    const atlas = paintAtlas();
    this.atlas = atlas;
    // stepped stands, ad frames, fences, the screen's frame and the mats
    group.add(placed(part('stand').geometry, kit, L.stands, { shadow: true }));
    group.add(placed(part('ad_frame').geometry, kit, L.ads));
    group.add(placed(part('fence').geometry, kit, L.fences));
    group.add(placed(part('led_frame').geometry, kit, [{ ...SCREEN, yaw: 0 }]));
    group.add(
      placed(
        part('mat').geometry,
        kit,
        L.mats.map((m) => ({ ...m, y: MAT.t })),
      ),
    );
    // advertising faces
    const plane = new PlaneGeometry(AD.face[0], AD.face[1]),
      faceGeometry = plane.clone();
    this.adMaterial = adMaterial(atlas);
    faceGeometry.setAttribute(
      'aAd',
      new InstancedBufferAttribute(
        new Float32Array(L.ads.flatMap((a) => [a.ad, a.period, a.phase])),
        3,
      ),
    );
    const faces = placed(
      faceGeometry,
      this.adMaterial,
      L.ads.map((a) => ({
        ...a,
        // a hair in front of the recess, along the board's own facing
        x: a.x + Math.sin(a.yaw) * (AD.d / 2 - 0.008),
        z: a.z + Math.cos(a.yaw) * (AD.d / 2 - 0.008),
        y: AD.lift + AD.h / 2 - 0.02,
      })),
      { receive: false },
    );
    group.add(faces);
    // floor lane graphics
    const markGeometry = new PlaneGeometry(1, 1);
    markGeometry.setAttribute(
      'aCell',
      new InstancedBufferAttribute(new Float32Array(L.marks.map((m) => m.cell)), 1),
    );
    group.add(
      placed(
        markGeometry,
        markMaterial(atlas),
        L.marks.map((m) => ({
          x: m.x,
          y: MAT.t + 0.002,
          z: m.z,
          pitch: -Math.PI / 2,
          sx: m.w,
          sy: m.l,
        })),
      ),
    );
    // the screen
    const led = ledCanvas();
    this.led = led;
    drawLed(led.ctx, 0);
    led.texture.needsUpdate = true;
    const screen = new InstancedMesh(
      new PlaneGeometry(SCREEN.w - 0.3, SCREEN.h - 0.3),
      new MeshBasicMaterial({
        map: led.texture,
        color: '#e6e6de',
        toneMapped: false,
        side: DoubleSide,
      }),
      1,
    );
    tmpObj.position.set(SCREEN.x, SCREEN.y + SCREEN.h / 2, SCREEN.z + 0.07);
    tmpObj.updateMatrix();
    screen.setMatrixAt(0, tmpObj.matrix);
    screen.receiveShadow = false;
    screen.computeBoundingSphere();
    group.add(screen);
    box.setFromCenterAndSize(
      new Vector3(SCREEN.x, SCREEN.y + SCREEN.h / 2, SCREEN.z),
      new Vector3(SCREEN.w, SCREEN.h, 1),
    );
    this.screenBox = box.clone();
    this.screen = screen;
    this.group = group;
  }
  // Moves the face clock on and keeps the screen alive while it is in view.
  update(camera, now = performance.now() / 1000) {
    if (!this.group?.parent) return;
    const t = this.freeze ?? now;
    this.adMaterial.uniformsRef.uTime.value = t;
    camera.updateMatrixWorld();
    projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projView);
    const near = camera.position.distanceTo(this.screenBox.getCenter(posV)) < SCREEN_RANGE;
    this.screenOn = near && frustum.intersectsBox(this.screenBox);
    if (this.screenOn) this.paint(t);
    this.ambient(this.screenOn);
  }
  // LED scenes run at about five frames a second.
  paint(t) {
    const step = Math.floor(t * 5);
    if (step === this.lastStep) return;
    this.lastStep = step;
    drawLed(this.led.ctx, step / 5);
    this.led.texture.needsUpdate = true;
  }
  ambient(on) {
    if (on && !this.timer) this.timer = setInterval(() => this.onChange(), 200);
    else if (!on && this.timer) {
      clearInterval(this.timer);
      this.timer = 0;
    }
  }
}
