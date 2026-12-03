// 사람과 강아지 빌더(src/render/people) 확인 페이지. 헤드리스 점검 스크립트(people-shots.mjs)가 window.__people 로 조종한다.
// 박스와 같은 조명(createScene)에 6명을 나란히 세우고, 비교용으로 기존 선수 GLB 를 옆에 세울 수 있다.
import * as THREE from 'three';
import { createScene, loadModel } from '/wod-sim/src/render/scene.js';
import { createRig } from '/wod-sim/src/render/pose.js';
import { applyWalk } from '/wod-sim/src/render/pose-walk.js';

const canvas = document.getElementById('stage');
const view = createScene(canvas);
const { renderer, scene, camera } = view;
view.mode = 'free';
const bright = new THREE.HemisphereLight(0xffffff, 0x555555, 0);
scene.add(bright);

const state = { people: [], athlete: null, t: 0 };
const mods = {};

async function loadMods() {
  try {
    const [data, person, dog] = await Promise.all([
      import('/wod-sim/src/data/people.js'),
      import('/wod-sim/src/render/people/person.js'),
      import('/wod-sim/src/render/people/dog.js'),
    ]);
    Object.assign(mods, { data, person, dog });
  } catch (e) {
    console.warn('빌더 없음', e.message);
  }
}
await loadMods();

function addAthlete(x = 0) {
  return loadModel(new URL('../public/models/athlete.glb', import.meta.url).href).then((g) => {
    if (!g) return;
    scene.add(g.scene);
    const rig = createRig(g.scene);
    state.athlete = { scene: g.scene, rig };
    applyWalk(rig, { moving: false, speed: 0, phase: 0, time: 0 });
    g.scene.position.x = x;
  });
}

function spawn(list, gap = 1.1) {
  for (const p of state.people) scene.remove(p.group);
  state.people = [];
  const n = list.length;
  list.forEach((spec, i) => {
    const b =
      spec.kind === 'dog' ? mods.dog.buildDog(THREE, spec) : mods.person.buildPerson(THREE, spec);
    b.group.position.x = (i - (n - 1) / 2) * gap;
    b.spec = spec;
    scene.add(b.group);
    state.people.push(b);
  });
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

function info() {
  const i = renderer.info;
  return { calls: i.render.calls, tris: i.render.triangles };
}
function render() {
  renderer.render(scene, camera);
}
function step(n = 1, dt = 1 / 30, pose) {
  for (let k = 0; k < n; k++) {
    state.t += dt;
    for (const p of state.people) p.update(dt, pose ?? p.pose ?? { anim: 'idle' });
  }
  render();
  return info();
}

window.__people = {
  THREE,
  mods,
  state,
  resize,
  cam,
  render,
  step,
  info,
  addAthlete,
  spawn,
  light(v) {
    bright.intensity = v;
  },
  setPose(pose) {
    for (const p of state.people) p.pose = pose;
  },
  clearAthlete() {
    if (state.athlete) scene.remove(state.athlete.scene);
    state.athlete = null;
  },
};
window.__peopleReady = true;
