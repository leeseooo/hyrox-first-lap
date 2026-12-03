// 선수 모델(src/render/player) 확인 페이지. 헤드리스 점검 스크립트(player-shots.mjs)가 window.__player 로 조종한다.
import * as THREE from 'three';
import { createScene, loadModel } from '/wod-sim/src/render/scene.js';
import { createRig, applyDeadlift, resetPose } from '/wod-sim/src/render/pose.js';
import { applyBurpee } from '/wod-sim/src/render/pose-burpee.js';
import { applyRowing } from '/wod-sim/src/render/pose-rowing.js';
import { applyWalk } from '/wod-sim/src/render/pose-walk.js';
import { bodyAt } from '/wod-sim/src/core/rowing.js';
import { createPlayer, applyLook, loadPlayerBase } from '/wod-sim/src/render/player/index.js';

const canvas = document.getElementById('stage');
const view = createScene(canvas);
const { renderer, scene, camera } = view;
view.mode = 'free';

const url = (n) => new URL(`../public/models/${n}.glb`, import.meta.url).href;
const [, barGltf, rowGltf] = await Promise.all([
  loadPlayerBase(url('athlete'), url('hair')),
  loadModel(url('barbell')),
  loadModel(url('rowing')),
]);
scene.add(barGltf.scene, rowGltf.scene);

const player = createPlayer({});
scene.add(player.scene);
const models = { new: { scene: player.scene, rig: createRig(player.scene) } };
// 옛 이름("old")으로 부르던 스크립트가 있어도 같은 선수를 쓴다
models.old = models.new;

function show(which) {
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

function look(next) {
  return applyLook(player, next);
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
