// 월드 장면(집 안, 동네)을 화면에 올린다. 한 번 만들어 두고 장소가 바뀌면 visible, 조명, 배경만 바꾼다(새로 만들거나 해제하지 않는다).
// 순수 계산은 follow-camera.js 와 occlusion.js 에 있고, 이 파일은 그것을 three.js 객체에 옮기는 얇은 접착이다.

import * as THREE from 'three';
import {
  Color,
  ConeGeometry,
  DirectionalLight,
  Fog,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  PointLight,
  RingGeometry,
  Vector3,
} from 'three';
import { PLACES } from '../world/map.js';
import { followCamera } from './follow-camera.js';
import {
  buildBoxProps,
  createBoxStage,
  createCeilingClip,
  findCeilingMeshes,
} from './box-props.js';
import { buildHome, furnishHome, setHomeTextures } from './home.js';
import { fadeToward, segmentHitsBox } from './occlusion.js';
import { applyWalk } from './pose-walk.js';
import { buildTown } from './town.js';
import { createRealTown } from './real/index.js';
import { newGroup } from './world-kit.js';

// 장소마다 분위기: 배경, 안개, 해(방향 광), 하늘빛(반구), 그림자 범위
const LOOK = {
  town: {
    background: '#a8dcf7',
    fog: { color: '#c4e6f8', near: 38, far: 85 },
    sun: { color: '#fff1d6', intensity: 2.6, offset: [-8, 14, 6] },
    hemi: { sky: '#d6ecff', ground: '#92a070', intensity: 1.15 },
    shadowHalf: 8,
    far: 140,
  },
  // 실제 동네(OSM 데이터): 멀리까지 보이고 안개가 먼 곳을 가린다
  realTown: {
    background: '#c6dcee',
    fog: { color: '#c6dcee', near: 110, far: 330 },
    sun: { color: '#fff1d6', intensity: 2.4, offset: [-14, 24, 10] },
    hemi: { sky: '#d6ecff', ground: '#9a9a88', intensity: 1.2 },
    shadowHalf: 16,
    far: 520,
  },
  home: {
    background: '#2b1f26',
    fog: null,
    sun: { color: '#ffb877', intensity: 1.15, offset: [-3, 6, -4] },
    hemi: { sky: '#ffe6cb', ground: '#6a4a3a', intensity: 0.85 },
    shadowHalf: 5,
    far: 80,
  },
};

const BODY_Y = [1.7, 0.9, 0.15]; // 가림 판정에서 선수 머리, 몸통, 발 높이: 어느 하나라도 가려지면 가린 것으로 본다
const FADE_ALPHA = 0.22;
const SHADOW_MAP = 2048;

function makeMarkers(place) {
  const group = newGroup(`markers-${place.id}`);
  const list = [];
  for (const door of place.doors) {
    const ring = new Mesh(
      new RingGeometry(door.r * 0.72, door.r * 0.9, 40),
      new MeshBasicMaterial({
        color: '#ffd23f',
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(door.x, 0.03, door.z);
    group.add(ring);
    const lift = 2.5;
    const arrow = new Mesh(
      new ConeGeometry(0.2, 0.42, 4),
      new MeshBasicMaterial({ color: '#ffb300' }),
    );
    arrow.rotation.x = Math.PI; // 끝이 아래를 본다
    arrow.rotation.y = Math.PI / 4;
    arrow.position.set(door.x, lift, door.z);
    group.add(arrow);
    list.push({ door, ring, arrow, lift });
  }
  return { group, list };
}

export function createWorldView(view, { kit = null } = {}) {
  const { scene, camera } = view;
  const gymBackground = scene.background;
  const gymFog = scene.fog;
  const gymFar = camera.far;

  const real = PLACES.town.real ? createRealTown(THREE, PLACES.town.real, { kit }) : null;
  const town = real ? { group: real.group, occluders: [] } : buildTown(PLACES.town);
  const lookOf = (id) => (id === 'town' && real ? LOOK.realTown : LOOK[id]);
  const home = buildHome();
  const boxProps = buildBoxProps();
  const markers = {
    town: makeMarkers(PLACES.town),
    home: makeMarkers(PLACES.home),
    box: makeMarkers(PLACES.box),
  };
  const groups = { town: town.group, home: home.group, box: boxProps.group };
  const occluders = { town: town.occluders, home: [], box: [] };
  const stage = createBoxStage();
  const gymShadow = view.key
    ? {
        l: view.key.shadow.camera.left,
        r: view.key.shadow.camera.right,
        t: view.key.shadow.camera.top,
        b: view.key.shadow.camera.bottom,
      }
    : null;
  let getBarY = () => 0.05;
  for (const [id, g] of Object.entries(groups)) {
    g.visible = false;
    markers[id].group.visible = false;
    scene.add(g);
    scene.add(markers[id].group);
  }

  const sun = new DirectionalLight('#ffffff', 1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 60;
  const hemi = new HemisphereLight('#ffffff', '#888888', 1);
  const lamp = new PointLight('#ffcf9a', 13, 0, 2);
  lamp.position.set(0.3, 2.3, 0.2);
  const lights = [sun, hemi, lamp];
  for (const l of lights) {
    l.visible = false;
    scene.add(l);
  }
  scene.add(sun.target);

  const state = {
    place: null,
    cam: null, // 카메라가 보는 점(부드럽게 따라간다)
    alpha: new Map(),
    lastLook: null,
    box: false, // 박스 안인가(박스 장면의 조명과 방, 바벨과 로잉 머신을 쓴다)
    athlete: null, // 선수 모델(scene)과 뼈대: 모델을 다 읽은 뒤 setAthlete 로 알려 준다
    rig: null,
  };
  const eye = new Vector3();
  const head = { x: 0, y: 0, z: 0 };
  const bg = new Color();

  function applyLook(id) {
    const look = lookOf(id);
    bg.set(look.background);
    scene.background = bg.clone();
    scene.fog = look.fog ? new Fog(look.fog.color, look.fog.near, look.fog.far) : null;
    sun.color.set(look.sun.color);
    sun.intensity = look.sun.intensity;
    hemi.color.set(look.hemi.sky);
    hemi.groundColor.set(look.hemi.ground);
    hemi.intensity = look.hemi.intensity;
    const s = sun.shadow.camera;
    s.left = -look.shadowHalf;
    s.right = look.shadowHalf;
    s.top = look.shadowHalf;
    s.bottom = -look.shadowHalf;
    s.updateProjectionMatrix();
    camera.far = look.far;
    camera.updateProjectionMatrix();
    state.lastLook = look;
  }

  // 박스 안은 박스 장면의 방(env)과 조명을 그대로 쓰되 걷는 범위에 맞게 그림자를 넓힌다.
  let ceilingClip = null;
  let ceiling = null; // 박스에서 숨길 천장 장비(처음 켤 때 찾는다)
  function setBoxLook(on) {
    state.box = on;
    view.env.visible = on;
    for (const l of view.gymLights) l.visible = on;
    ceiling ??= findCeilingMeshes(THREE, view.env);
    for (const m of ceiling) m.visible = !on;
    ceilingClip ??= createCeilingClip(THREE, view.env);
    ceilingClip.set(on);
    if (view.key && gymShadow) {
      const s = view.key.shadow.camera;
      const k = on ? 6.5 : 0;
      s.left = on ? -k : gymShadow.l;
      s.right = on ? k : gymShadow.r;
      s.top = on ? k : gymShadow.t;
      s.bottom = on ? -k : gymShadow.b;
      s.updateProjectionMatrix();
    }
    if (on) stage.enter(getBarY());
    else stage.leave();
  }

  // 장소를 보인다(없으면 켜기, 있으면 바꾸기)
  function show(id) {
    state.place = id;
    state.cam = null;
    for (const key of Object.keys(groups)) {
      groups[key].visible = key === id;
      markers[key].group.visible = key === id;
    }
    const inBox = id === 'box';
    if (inBox !== state.box || inBox) setBoxLook(inBox);
    if (inBox) {
      for (const l of lights) l.visible = false;
      scene.background = gymBackground;
      scene.fog = null;
      camera.far = gymFar;
      camera.updateProjectionMatrix();
      state.lastLook = null;
      return;
    }
    sun.visible = true;
    hemi.visible = true;
    lamp.visible = id === 'home';
    sun.castShadow = true;
    applyLook(id);
  }

  // 운동 장면에서 쓰는 모델(바벨, 로잉 머신, 플랫폼)을 알려 준다. getBarY 는 바벨이 플랫폼 위에 놓이는 높이를 돌려준다.
  function setGym(models, barYOf) {
    stage.setModels(models);
    if (barYOf) getBarY = barYOf;
    if (state.box) stage.enter(getBarY());
  }

  // 집 가구(home.glb)와 벽, 바닥 질감을 읽은 뒤 알려 준다. 없으면 null 로 두면 된다.
  function setHome(gltf, textures) {
    furnishHome(home, gltf);
    if (textures) setHomeTextures(textures);
  }

  function setAthlete(scene3d, rig) {
    state.athlete = scene3d;
    state.rig = rig;
  }

  // 월드를 완전히 숨기고 박스 장면의 배경과 안개를 되돌린다
  function hide() {
    state.place = null;
    if (state.box) setBoxLook(false);
    for (const key of Object.keys(groups)) {
      groups[key].visible = false;
      markers[key].group.visible = false;
    }
    for (const l of lights) l.visible = false;
    scene.background = gymBackground;
    scene.fog = gymFog;
    camera.far = gymFar;
    camera.updateProjectionMatrix();
    if (state.athlete) {
      state.athlete.position.set(0, 0, 0);
      state.athlete.rotation.y = 0;
    }
  }

  function updateMarkers(w, time) {
    const set = markers[state.place];
    if (!set) return;
    for (const m of set.list) {
      const near = w.near === m.door;
      const pulse = 0.5 + 0.5 * Math.sin(time * 3.2);
      m.ring.material.opacity = near ? 0.95 : 0.55 + 0.3 * pulse;
      const s = (near ? 1.08 : 1) * (1 + 0.06 * pulse);
      m.ring.scale.set(s, s, 1);
      m.arrow.position.y = m.lift + 0.22 * Math.sin(time * 3.2 + 1);
      m.arrow.rotation.y += 0.02;
    }
  }

  function updateOcclusion(dt) {
    const list = occluders[state.place] ?? [];
    for (const o of list) {
      const hit = BODY_Y.some((y) => {
        head.y = y;
        return segmentHitsBox(eye, head, o.box);
      });
      const cur = state.alpha.get(o.id) ?? 1;
      const next = fadeToward(cur, hit ? FADE_ALPHA : 1, dt, 9);
      const snapped =
        Math.abs(next - (hit ? FADE_ALPHA : 1)) < 0.01 ? (hit ? FADE_ALPHA : 1) : next;
      state.alpha.set(o.id, snapped);
      o.fade.setAlpha(snapped);
    }
  }

  // 한 프레임: 카메라, 해(그림자 범위), 선수 자세, 문 표시, 가림 처리. dt 는 실제 경과 시간(초).
  function update(w, dt, time, aspect) {
    if (!state.place) return;
    const place = PLACES[state.place];
    state.cam = followCamera(state.cam, w, {
      aspect,
      place: real && state.place === 'town' ? 'realTown' : state.place,
      bounds: place.bounds,
      dt,
    });
    const c = state.cam;
    camera.position.set(c.pos.x, c.pos.y, c.pos.z);
    camera.lookAt(c.tx, 0, c.tz);
    camera.updateMatrixWorld();

    // 선수
    if (state.athlete && state.rig) {
      // 포즈 계산은 모델이 원점에 정면(+Z)으로 서 있다고 보고 월드 좌표로 푼다: 먼저 원점으로 되돌리고 자세를 만든 뒤에 옮긴다
      state.athlete.position.set(0, 0, 0);
      state.athlete.rotation.y = 0;
      state.athlete.updateMatrixWorld(true);
      const pose = applyWalk(state.rig, {
        moving: w.moving,
        speed: w.speed,
        phase: w.walkPhase,
        time,
      });
      state.athlete.position.set(w.x, pose.rootY, w.z);
      state.athlete.rotation.y = w.yaw;
      state.athlete.updateMatrixWorld(true);
    }

    // 해: 집 안은 방 가운데에 고정, 동네는 선수를 따라간다(그림자 한 칸 크기로 맞춰 흔들림을 막는다). 박스는 해를 쓰지 않는다.
    if (!state.box) {
      const look = lookOf(state.place);
      let cx = 0;
      let cz = 0;
      if (state.place === 'town') {
        const texel = (look.shadowHalf * 2) / SHADOW_MAP;
        cx = Math.round(w.x / texel) * texel;
        cz = Math.round(w.z / texel) * texel;
      }
      sun.target.position.set(cx, 0, cz);
      sun.position.set(cx + look.sun.offset[0], look.sun.offset[1], cz + look.sun.offset[2]);
      sun.target.updateMatrixWorld();
    }

    eye.copy(camera.position);
    head.x = w.x;
    head.z = w.z;
    updateMarkers(w, time);
    updateOcclusion(dt);
    if (real && state.place === 'town') real.update({ x: w.x, z: w.z }, camera, dt);
  }

  return { show, hide, update, setAthlete, setGym, setHome, place: () => state.place };
}
