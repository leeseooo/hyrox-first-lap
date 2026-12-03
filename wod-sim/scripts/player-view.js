// 선수 모델(src/render/player) 확인 페이지. 헤드리스 점검 스크립트(player-shots.mjs)가 window.__player 로 조종한다.
// 옛 GLB 선수와 새 선수를 같은 조명, 같은 포즈 코드로 보여 준다(한 번에 하나만 보인다).
import * as THREE from 'three';
import { createScene, loadModel } from '/wod-sim/src/render/scene.js';
import { createRig, applyDeadlift, resetPose } from '/wod-sim/src/render/pose.js';
import { applyBurpee } from '/wod-sim/src/render/pose-burpee.js';
import { applyRowing } from '/wod-sim/src/render/pose-rowing.js';
import { applyWalk } from '/wod-sim/src/render/pose-walk.js';
import { bodyAt } from '/wod-sim/src/core/rowing.js';
import { createPlayer, applyLook } from '/wod-sim/src/render/player/index.js';

const canvas = document.getElementById('stage');
const view = createScene(canvas);
const { renderer, scene, camera } = view;
view.mode = 'free';

const url = (n) => new URL(`../public/models/${n}.glb`, import.meta.url).href;
const [athGltf, barGltf, rowGltf] = await Promise.all([
  loadModel(url('athlete')),
  loadModel(url('barbell')),
  loadModel(url('rowing')),
]);
scene.add(athGltf.scene, barGltf.scene, rowGltf.scene);

const player = createPlayer({});
scene.add(player.scene);
const models = {
  old: { scene: athGltf.scene, rig: createRig(athGltf.scene) },
  new: { scene: player.scene, rig: createRig(player.scene) },
};

function show(which) {
  models.old.scene.visible = which === 'old';
  models.new.scene.visible = which === 'new';
  return models[which];
}

// ex: deadlift { progress } | burpee { phase, progress, landing, chestDepth } | rowing { pos, phase } | walk { speed, phase } | stand
function pose(which, ex, p = {}) {
  const m = show(which);
  m.scene.position.y = 0;
  barGltf.scene.visible = ex === 'deadlift';
  rowGltf.scene.visible = ex === 'rowing';
  scene.updateMatrixWorld(true);
  if (ex === 'deadlift') {
    applyDeadlift(
      m.rig,
      barGltf.scene,
      { progress: p.progress ?? 0, loadRel: 0.3 },
      { time: 0, restY: p.restY },
    );
  } else if (ex === 'burpee') {
    applyBurpee(m.rig, { phase: 'stand', progress: 0, ...p }, { time: 0 });
  } else if (ex === 'rowing') {
    applyRowing(
      m.rig,
      rowGltf.scene,
      { ...bodyAt(p.pos ?? 0), phase: p.phase ?? 'drive', pos: p.pos ?? 0 },
      {},
    );
  } else if (ex === 'walk' || ex === 'stand') {
    const out = applyWalk(m.rig, {
      moving: ex === 'walk' && (p.speed ?? 0) > 0,
      speed: p.speed ?? 0,
      phase: p.phase ?? 0,
      time: 0,
    });
    m.scene.position.y = out?.rootY ?? 0;
  } else {
    resetPose(m.rig);
  }
  scene.updateMatrixWorld(true);
}

// 새 선수의 look 을 바꾼다. 성별이 바뀌면 뼈대가 달라져 리그를 다시 만든다.
function look(next) {
  const r = applyLook(player, next);
  if (r.rigChanged) models.new.rig = createRig(player.scene);
  return r;
}

function cam(pos, look, fov = 32) {
  camera.fov = fov;
  camera.position.set(...pos);
  camera.lookAt(...look);
  camera.updateProjectionMatrix();
}
function resize(w, h) {
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
function render() {
  renderer.render(scene, camera);
  const i = renderer.info;
  return { calls: i.render.calls, tris: i.render.triangles };
}

window.__player = {
  THREE,
  view,
  models,
  player,
  barbell: barGltf.scene,
  pose,
  cam,
  resize,
  render,
  look,
  applyLook,
  createRig,
  stats: () => ({ tris: player.triangles, verts: player.vertices }),
};
window.__playerReady = true;
