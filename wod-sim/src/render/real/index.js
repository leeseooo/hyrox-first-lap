// 실제 동네 렌더러. createRealTown(THREE, data, opts) -> { group, update(player, camera, dt), setTimeOfDay(t), dispose(), stats }
// 청크(100m)마다 층별로 합친 메시를 만들고, 보이는 청크만 그린다. 텍스처는 전부 캔버스로 그린다.
import { buildBuildings } from './buildings.js';
import { chunkBox, chunkStats, ChunkSink, distToBox } from './chunks.js';
import { buildGround } from './ground.js';
import { createMaterials } from './materials.js';
import { createInstancedProps, emitProps } from './props.js';
import { planProps } from './props-plan.js';
import { createGym } from './gym.js';
import { createRoute } from './route.js';
import { Occluder } from './occluder.js';
import { buildRoads, sidewalkHeightAt } from './roads.js';
import { createSky, FOG_COLOR } from './sky.js';
import { SignBudget } from './signs.js';
import { toGeometry } from './to-geometry.js';

export { toGeometry };

// 층 이름 -> 재질 이름
export const LAYER_MAT = {
  asphalt: 'asphalt',
  alley: 'asphalt',
  gutter: 'asphalt',
  sidewalk: 'paving',
  curb: 'paving',
  tactile: 'paving',
  floor: 'floor',
  grass: 'grass',
  gravel: 'gravel',
  paint: 'paint',
  wear: 'paint',
  props: 'solid',
  solid: 'solid',
  facade: 'facade',
  roof: 'roof',
  roofTile: 'roofTile',
  signs: 'signs',
};
const SHADOW_LAYERS = new Set(['facade', 'roof', 'roofTile', 'solid']);
const ORDER = { paint: 2, signs: 1 };

export function createRealTown(THREE, data, opts = {}) {
  const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
  const group = new THREE.Group();
  group.name = 'real-town';
  const M = createMaterials(THREE, opts);
  const signs = new SignBudget(M.signAtlas);
  const sink = new ChunkSink();

  const roadRes = buildRoads(sink, data);
  buildGround(sink, data);
  const bres = buildBuildings(sink, data, { roadIndex: roadRes.index, signs });
  const heightAt = (x, z) => sidewalkHeightAt(roadRes.index, x, z);
  const plan = planProps(data, {
    roadIndex: roadRes.index,
    roads: roadRes.roads,
    grid: bres.grid,
    plans: bres.plans,
    junctions: roadRes.junctions,
  });
  emitProps(sink, plan, { signs, heightAt, kit: opts.kit });
  M.flushSigns();

  const stats = { ...chunkStats(sink), buildings: bres.list.length, buildMs: 0 };

  // 청크 메시
  const geos = [];
  const chunkList = [];
  const world = new THREE.Group();
  world.name = 'real-chunks';
  group.add(world);
  for (const c of sink.chunks.values()) {
    const box = chunkBox(c.cx, c.cz, sink.size);
    const entry = { box, key: c.key, meshes: [], visible: true };
    for (const [layer, md] of c.layers) {
      const matName = LAYER_MAT[layer];
      if (!matName || md.isEmpty()) continue;
      const geo = toGeometry(THREE, md);
      geos.push(geo);
      const mesh = new THREE.Mesh(geo, M.mats[matName]);
      mesh.name = `${c.key}:${layer}`;
      mesh.matrixAutoUpdate = false;
      mesh.renderOrder = ORDER[layer] ?? 0;
      if (SHADOW_LAYERS.has(layer)) mesh.castShadow = opts.shadows !== false;
      mesh.receiveShadow = layer !== 'paint';
      world.add(mesh);
      entry.meshes.push({ mesh, layer });
    }
    chunkList.push(entry);
  }

  const inst = createInstancedProps(THREE, plan, M.mats, heightAt, opts.kit);
  group.add(inst.group);
  let lastInst = [Infinity, Infinity];
  const camDir = new THREE.Vector3();
  const lastCamDir = new THREE.Vector3(0, -1, 0);
  let lastCamDist = 0;
  const occluder = new Occluder({
    grid: bres.grid,
    plans: bres.plans,
    materials: M,
    treeSets: inst.trees,
  });

  const gym = data.gym ? createGym(THREE, data.gym, M, signs, { heightAt }) : null;
  if (gym) {
    group.add(gym.group);
    M.setPit(gym.rect);
  }
  const route =
    opts.showRoute === false ? null : createRoute(THREE, data.route, heightAt, { pit: M.shared });
  if (route) group.add(route.group);
  M.flushSigns();

  // 하늘, 땅 가장자리
  const sky = createSky(THREE, data, M.mats, opts);
  group.add(sky.group);

  // 빛
  const hemi = new THREE.HemisphereLight(0xdcecff, 0x8d8a7c, 1.5);
  group.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
  sun.castShadow = opts.shadows !== false;
  const sh = 16;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -sh;
  sun.shadow.camera.right = sh;
  sun.shadow.camera.top = sh;
  sun.shadow.camera.bottom = -sh;
  sun.shadow.camera.near = 20;
  sun.shadow.camera.far = 330;
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.04;
  group.add(sun);
  group.add(sun.target);

  // 하루 시각 t(0..1, 0.5 가 한낮). 낮에는 하늘색 안개, 밤에는 어두운 남색으로 흐려진다.
  const fogDay = new THREE.Color(FOG_COLOR);
  const fogNight = new THREE.Color(0x0b1220);
  const fogNow = new THREE.Color(FOG_COLOR);
  function setTimeOfDay(t = 0.5) {
    const day = Math.min(1, Math.max(0, Math.sin(Math.PI * t) * 1.4 - 0.1));
    hemi.intensity = 0.35 + 1.15 * day;
    sun.intensity = 2.6 * day;
    fogNow.copy(fogNight).lerp(fogDay, day);
    const scene = group.parent;
    if (scene?.isScene) {
      scene.background = new THREE.Color().copy(fogNow);
      if (scene.fog) scene.fog.color.copy(fogNow);
    }
  }
  let time = 0;
  const drawDist = opts.drawDist ?? 135;
  let lastCull = [Infinity, Infinity];

  function cull(px, pz) {
    for (const c of chunkList) {
      const d = distToBox(px, pz, c.box);
      const vis = d < drawDist;
      if (vis !== c.visible) {
        c.visible = vis;
        for (const { mesh } of c.meshes) mesh.visible = vis;
      }
    }
  }

  function update(player, camera, dt = 0.016) {
    time += dt;
    M.shared.timeUniform.value = time;
    const px = player?.x ?? 0;
    const pz = player?.z ?? 0;
    if (Math.abs(px - lastCull[0]) > 2 || Math.abs(pz - lastCull[1]) > 2) {
      cull(px, pz);
      lastCull = [px, pz];
    }
    // 나무 묶음: 플레이어가 3m 움직이거나 카메라가 꽤 돌거나 멀어지면 다시 고른다
    let camMoved = false;
    if (camera) {
      camera.updateMatrixWorld?.();
      camera.getWorldDirection(camDir);
      const dist = Math.hypot(camera.position.x - px, camera.position.z - pz);
      camMoved = camDir.dot(lastCamDir) < 0.99 || Math.abs(dist - lastCamDist) > 3;
    }
    if (Math.abs(px - lastInst[0]) > 3 || Math.abs(pz - lastInst[1]) > 3 || camMoved) {
      inst.refresh(px, pz, drawDist + 10, camera);
      lastInst = [px, pz];
      if (camera) {
        lastCamDir.copy(camDir);
        lastCamDist = Math.hypot(camera.position.x - px, camera.position.z - pz);
      }
    }
    gym?.update(time);
    route?.update(time, { x: px, z: pz });
    sky.follow(px, pz);
    sun.position.set(px + sky.sun.x * 150, sky.sun.y * 150, pz + sky.sun.z * 150);
    sun.target.position.set(px, 0, pz);
    sun.target.updateMatrixWorld();
    M.flushSigns();
    const scene = group.parent;
    if (scene?.isScene) {
      if (!scene.fog) scene.fog = new THREE.Fog(fogNow, 120, 420);
      scene.fog.color.copy(fogNow);
      if (!scene.background?.isColor) scene.background = new THREE.Color();
      scene.background.copy(fogNow);
    }
    if (camera) {
      camera.updateMatrixWorld?.();
      occluder.update({ x: px, z: pz }, camera, dt);
    }
  }

  stats.buildMs = typeof performance !== 'undefined' ? performance.now() - t0 : 0;

  return {
    group,
    update,
    setTimeOfDay,
    stats,
    materials: M,
    sink,
    roads: roadRes,
    props: plan,
    buildings: bres,
    dispose() {
      for (const g of geos) g.dispose();
      gym?.dispose();
      route?.dispose();
      inst.dispose();
      sky.dispose();
      M.dispose();
      sun.shadow.map?.dispose?.();
      group.removeFromParent();
    },
  };
}
