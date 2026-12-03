// 실제 동네 렌더러(src/render/real) 시험 페이지. 헤드리스 점검 스크립트(real-shots.mjs)가 window.__real 로 조종한다.
// 데이터는 local/town-data.json 이 있으면 그것을, 없으면 시험용 가짜 동네를 쓴다.
import * as THREE from 'three';
import { CAMERA_CFG, cameraSpec, FOV_DEG } from '/wod-sim/src/render/follow-camera.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadTownKit } from '/wod-sim/src/render/real/kit.js';
import { createRealTown } from '/wod-sim/src/render/real/index.js';
import { makeFixtureTown } from '/wod-sim/src/world/real/fixture.js';

const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

async function loadData() {
  try {
    const r = await fetch('/wod-sim/local/town-data.json');
    if (r.ok && (r.headers.get('content-type') ?? '').includes('json'))
      return { data: await r.json(), source: 'local' };
  } catch {
    // 파일이 없으면 가짜 동네
  }
  return { data: makeFixtureTown(), source: 'fixture' };
}

const { data, source } = await loadData();
// 점검 스크립트가 나무를 더 심고 싶을 때(window.__extraTrees = [[x, z, h], ...])
if (window.__extraTrees) data.trees = [...(data.trees ?? []), ...window.__extraTrees];
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(FOV_DEG, 1, 0.5, 1500);
const t0 = performance.now();
// window.__noKit 이 참이면(점검 스크립트가 미리 넣는다) 외부 모델 묶음 없이 코드로 만든 모양으로 그린다(전후 비교용)
const kit = !window.__noKit
  ? await loadTownKit(THREE, new GLTFLoader(), {
      trees: '/wod-sim/public/models/town-trees.glb',
      props: '/wod-sim/public/models/town-props.glb',
    })
  : null;
const town = createRealTown(THREE, data, { kit });
const buildMs = performance.now() - t0;
scene.add(town.group);

// 비교용 사람(키 1.7m)
const person = new THREE.Group();
const body = new THREE.Mesh(
  new THREE.CapsuleGeometry(0.26, 1.0, 4, 10),
  new THREE.MeshLambertMaterial({ color: 0xff7a1a }),
);
body.position.y = 0.85;
person.add(body);
scene.add(person);

const player = { x: data.home?.x ?? 0, z: data.home?.z ?? 0 };
let view = {
  elev: CAMERA_CFG.town.elev,
  dist: CAMERA_CFG.town.base,
  yaw: 0,
  shiftZ: CAMERA_CFG.town.shiftZ,
};

function resize(w, h) {
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
function placeCamera() {
  const spec = cameraSpec(camera.aspect, {
    ...CAMERA_CFG.town,
    base: view.dist,
    max: Math.max(view.dist, CAMERA_CFG.town.max),
    elev: view.elev,
  });
  const tx = player.x;
  const tz = player.z + view.shiftZ;
  camera.position.set(
    tx + Math.sin(view.yaw) * spec.back,
    spec.height,
    tz + Math.cos(view.yaw) * spec.back,
  );
  camera.lookAt(tx, view.lookY ?? 0, tz);
  camera.updateMatrixWorld();
}
function step(dt = 1 / 60) {
  person.position.set(player.x, 0, player.z);
  placeCamera();
  town.update(player, camera, dt);
  if (window.__real?.layerOff?.length) {
    town.group.traverse((o) => {
      if (o.userData.forceOff) o.visible = false;
    });
  }
  renderer.render(scene, camera);
}

// 장면 고르기(데이터 모양만 보고 자리를 찾는다)
function pickScenes() {
  const out = {};
  const home = data.home ?? { x: 0, z: 0 };
  out.alley = { x: home.x, z: home.z };
  const big = data.roads
    .filter((r) => ['trunk', 'primary', 'secondary'].includes(r.cls) && r.sidewalk !== 'none')
    .map((r) => ({
      r,
      len: r.pts.reduce(
        (s, p, i) => (i ? s + Math.hypot(p[0] - r.pts[i - 1][0], p[1] - r.pts[i - 1][1]) : 0),
        0,
      ),
    }))
    .sort((a, b) => b.len - a.len)[0];
  if (big) {
    const p = big.r.pts;
    const i = Math.floor(p.length / 2);
    const a = p[Math.max(0, i - 1)];
    const b = p[Math.min(p.length - 1, i)];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const dx = (b[0] - a[0]) / L;
    const dz = (b[1] - a[1]) / L;
    const off = big.r.width / 2 + 1.6;
    out.sidewalk = { x: (a[0] + b[0]) / 2 + dz * off, z: (a[1] + b[1]) / 2 - dx * off };
  }
  const cr = (data.crossings ?? [])[0];
  if (cr) out.crosswalk = { x: cr.x, z: cr.z };
  if (data.gym) out.gym = { x: data.gym.x, z: data.gym.z };
  const apts = data.buildings.filter((b) => b.kind === 'apartment');
  const area = (pts) =>
    Math.abs(
      pts.reduce(
        (s, [x, z], i) => s + x * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * z,
        0,
      ) / 2,
    );
  const bigApt = apts.sort((a, b) => area(b.pts) - area(a.pts))[0];
  if (bigApt) {
    const xs = bigApt.pts.map((p) => p[0]);
    const zs = bigApt.pts.map((p) => p[1]);
    out.apartment = { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: Math.max(...zs) + 6.5 };
  }
  const tall = data.buildings
    .filter((b) => b.h >= 12 && area(b.pts) > 80 && b.id !== data.gym?.buildingId)
    .sort((a, b) => area(b.pts) - area(a.pts))[0];
  if (tall) {
    const xs = tall.pts.map((p) => p[0]);
    const zs = tall.pts.map((p) => p[1]);
    out.occlude = { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: Math.min(...zs) - 2.4 };
  }
  const dense = (list, r) => {
    let best = null;
    let bn = -1;
    for (const a of list) {
      let n = 0;
      for (const b of list) if (Math.hypot(a.x - b.x, a.z - b.z) < r) n++;
      if (n > bn) {
        bn = n;
        best = a;
      }
    }
    return best;
  };
  const pr = town.props;
  if (pr?.cars?.length) {
    const c = dense(pr.cars, 12);
    out.cars = { x: c.x, z: c.z + 3 };
  }
  if (pr?.lamps?.length) {
    const l = dense(pr.lamps, 25);
    out.lamps = { x: l.x, z: l.z + 4 };
  }
  if (pr?.signals?.length) {
    const g = dense(pr.signals, 25);
    out.signals = { x: g.x, z: g.z + 5 };
  }
  if (pr?.trees?.length) {
    const t = dense(pr.trees, 10);
    out.trees = { x: t.x, z: t.z + 3 };
  }
  if (data.busStops?.[0]) out.busstop = { x: data.busStops[0].x, z: data.busStops[0].z + 2 };
  if (pr?.poles?.length) out.poles = { x: pr.poles[0].x, z: pr.poles[0].z + 3 };
  return out;
}
const scenes = pickScenes();

function info() {
  const i = renderer.info;
  return {
    source,
    calls: i.render.calls,
    triangles: i.render.triangles,
    textures: i.memory.textures,
    geometries: i.memory.geometries,
    buildMs: Math.round(buildMs),
    town: town.stats,
  };
}

window.__real = {
  source,
  scenes: Object.keys(scenes),
  counts: {
    buildings: data.buildings.length,
    roads: data.roads.length,
    areas: data.areas.length,
    trees: data.trees?.length ?? 0,
    lamps: data.lamps?.length ?? 0,
  },
  resize,
  goto(name) {
    const s = scenes[name];
    if (!s) return false;
    player.x = s.x;
    player.z = s.z;
    return true;
  },
  setPlayer(x, z) {
    player.x = x;
    player.z = z;
  },
  setView(v) {
    view = { ...view, ...v };
  },
  step(n = 1, dt = 1 / 60) {
    for (let i = 0; i < n; i++) step(dt);
    return info();
  },
  info,
  // 평균 프레임 시간(ms). 플레이어가 조금씩 걷는 것처럼 움직인다.
  bench(frames = 120) {
    const x0 = player.x;
    const z0 = player.z;
    const ts = [];
    for (let i = 0; i < frames; i++) {
      player.x = x0 + i * 0.05;
      player.z = z0 - i * 0.03;
      const a = performance.now();
      step(1 / 60);
      renderer.getContext().finish();
      ts.push(performance.now() - a);
    }
    player.x = x0;
    player.z = z0;
    ts.sort((a, b) => a - b);
    const mean = ts.reduce((s, v) => s + v, 0) / ts.length;
    return {
      mean: +mean.toFixed(2),
      p95: +ts[Math.floor(ts.length * 0.95)].toFixed(2),
      max: +ts[ts.length - 1].toFixed(2),
      info: info(),
    };
  },
  // 점검용: 층 이름(asphalt, floor ...)별로 켜고 끈다
  layers(off = []) {
    town.group.traverse((o) => {
      const layer = o.name?.split(':')[1];
      if (layer) o.userData.forceOff = off.includes(layer);
    });
    window.__real.layerOff = off;
  },
  town,
  THREE,
  scene,
  camera,
};
resize(innerWidth, innerHeight);
step(0.016);
window.__realReady = true;
