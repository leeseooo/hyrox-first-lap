// 바벨 원판(src/render/barbell-plates.js) 확인 페이지. 헤드리스 점검 스크립트(plates-shots.mjs)가 window.__plates 로 조종한다.
// 박스와 같은 조명(createScene)에 바벨 GLB 를 놓고 원판을 끼운다. 선수는 필요할 때만 세운다.
import * as THREE from 'three';
import { createScene, loadModel, frameCamera } from '/wod-sim/src/render/scene.js';
import { createRig, applyDeadlift } from '/wod-sim/src/render/pose.js';
import { createBarbellPlates } from '/wod-sim/src/render/barbell-plates.js';
import { createBarbell } from '/wod-sim/src/core/plates.js';

const canvas = document.getElementById('stage');
const view = createScene(canvas);
const { renderer, scene, camera } = view;
view.mode = 'free';

const url = (n) => new URL(`../public/models/${n}.glb`, import.meta.url).href;
const [barGltf, athGltf] = await Promise.all([
  loadModel(url('barbell')),
  loadModel(url('athlete')),
]);
scene.add(barGltf.scene);
const plates = createBarbellPlates(THREE, barGltf.scene);
let athlete = null;
if (athGltf) {
  athlete = { scene: athGltf.scene, rig: createRig(athGltf.scene) };
  athlete.scene.visible = false;
  scene.add(athlete.scene);
}

function cam(pos, look, fov = 38) {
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
  return { calls: i.render.calls, tris: i.render.triangles, own: plates.stats() };
}
// 선수를 세우고 데드리프트 진행도로 자세를 맞춘다(바벨이 같이 올라온다). null 이면 선수를 숨기고 바벨을 제자리에 둔다.
function lift(progress) {
  if (athlete && progress !== null) {
    athlete.scene.visible = true;
    applyDeadlift(athlete.rig, barGltf.scene, { progress, loadRel: 0.3 }, { time: 0 });
  } else {
    if (athlete) athlete.scene.visible = false;
    barGltf.scene.position.set(0, 0.225, 0);
  }
}

window.__plates = {
  THREE,
  view,
  plates,
  barbell: barGltf.scene,
  resize,
  cam,
  frame: () => frameCamera(camera),
  render,
  lift,
  setState(list, barId) {
    return plates.setState(createBarbell({ barId, plates: list }));
  },
  setStateRaw: (s) => plates.setState(s),
};
window.__platesReady = true;
