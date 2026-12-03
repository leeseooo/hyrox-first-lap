// 박스(걸어 다니는 체육관)의 가구와 장비 놓기.
//  1) buildBoxProps: 접수대, 노트북, 의자, 서류함을 기본 도형으로 만든다(box.glb 에 없는 것들). 자리는 world/box-place.js 의 충돌 상자와 같다.
//  2) createBoxStage: 운동 장면에서 쓰는 바벨, 로잉 머신, 플랫폼을 박스 안 제자리에 놓고, 운동 장면이 움직여 놓은 마디(의자, 손잡이, 원판)를 되돌린다.
// 접수대는 위판 아래가 비어 있다: 앉은 채원의 무릎이 앞판 뒤로 들어간다(앞판이 낮은 쪽을 가려 준다).

import { COUNTER } from '../world/box-place.js';
import { addBox, addCyl, mat, newGroup } from './world-kit.js';

const WOOD = '#c9b99a';
const PANEL = '#d8d2c4';
const DARK = '#2b2b30';
const STEEL = '#8a8f99';

// 접수대와 그 둘레. 반환: { group, laptopGlow } (모니터 불빛은 채원이 있을 때만 켜면 된다)
export function buildBoxProps() {
  const g = newGroup('box-props');
  const { x, z, w, d, h } = COUNTER;
  const top = 0.045;

  // 접수대: 위판 + 앞판 + 양옆 판(뒤는 열려 있다)
  addBox(g, { w: w + 0.06, h: top, d: d + 0.06, x, z, y: h - top, color: WOOD });
  addBox(g, { w, h: h - top, d: 0.04, x, z: z + d / 2 - 0.02, color: PANEL });
  for (const sx of [-1, 1]) {
    addBox(g, {
      w: 0.04,
      h: h - top,
      d: d - 0.04,
      x: x + sx * (w / 2 - 0.02),
      z: z - 0.02,
      color: PANEL,
    });
  }
  // 앞판 아래쪽 발광 띠(체육관 이름 대신 색 띠만)
  addBox(g, {
    w: w * 0.7,
    h: 0.05,
    d: 0.01,
    x,
    z: z + d / 2 + 0.005,
    y: 0.12,
    color: '#ffd23f',
    cast: false,
  });

  // 노트북: 받침, 화면(채원 쪽 -z 를 본다), 화면 불빛
  const lapZ = z + 0.02;
  addBox(g, { w: 0.34, h: 0.016, d: 0.24, x, z: lapZ, y: h, color: '#5a5d66' });
  const screen = addBox(g, {
    w: 0.34,
    h: 0.22,
    d: 0.012,
    x,
    z: lapZ + 0.12,
    y: h + 0.008,
    color: '#4a4d56',
  });
  screen.rotation.x = -0.28; // 위가 뒤(+z)로 눕는다
  const glow = addBox(g, {
    w: 0.3,
    h: 0.18,
    d: 0.004,
    x,
    z: lapZ + 0.111,
    y: h + 0.02,
    color: mat('#bfe6ff', { emissive: '#7fc4ff', emissiveIntensity: 0.9 }),
    cast: false,
  });
  glow.rotation.x = -0.28;
  glow.position.y += 0.008;
  glow.position.z -= 0.012;
  // 위 소품: 머그컵, 서류 더미
  addCyl(g, { r: 0.04, h: 0.09, x: x - 0.62, z: z - 0.02, y: h, color: '#e8e4da' });
  addBox(g, { w: 0.22, h: 0.04, d: 0.3, x: x + 0.62, z: z - 0.04, y: h, color: '#f1efe8' });
  addBox(g, { w: 0.2, h: 0.02, d: 0.28, x: x + 0.62, z: z - 0.04, y: h + 0.04, color: '#e6e1d3' });

  // 의자: 앉는 판, 받침대, 바퀴 받침, 등받이(벽 쪽)
  const s = COUNTER.seat;
  addBox(g, { w: 0.44, h: 0.06, d: 0.44, x: s.x, z: s.z, y: 0.42, color: DARK });
  addCyl(g, { r: 0.035, h: 0.4, x: s.x, z: s.z, color: STEEL });
  addCyl(g, { r: 0.24, h: 0.03, x: s.x, z: s.z, color: DARK, rTop: 0.2 });
  addBox(g, { w: 0.42, h: 0.5, d: 0.05, x: s.x, z: s.z - 0.21, y: 0.5, color: DARK });

  // 서류함(옆 칸막이 자리)
  const cab = { x: 0.3, z: -3.65, w: 0.2, d: 0.7, h: 1.0 };
  addBox(g, { w: cab.w, h: cab.h, d: cab.d, x: cab.x, z: cab.z, color: '#9aa0aa' });
  for (let i = 0; i < 3; i += 1) {
    addBox(g, {
      w: 0.008,
      h: 0.012,
      d: 0.2,
      x: cab.x + cab.w / 2 + 0.004,
      z: cab.z,
      y: 0.2 + i * 0.3,
      color: DARK,
      cast: false,
    });
  }
  return { group: g };
}

// 모든 마디의 로컬 위치, 회전, 크기를 적어 둔다(되돌릴 때 쓴다)
function snapshot(root) {
  const list = [];
  root.traverse((o) => {
    if (o === root) return;
    list.push({ o, p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() });
  });
  return list;
}

function restore(list) {
  for (const e of list) {
    e.o.position.copy(e.p);
    e.o.quaternion.copy(e.q);
    e.o.scale.copy(e.s);
  }
}

// 바벨과 로잉 머신이 놓일 자리(box-place.js 충돌 상자와 같다. 머신의 뿌리는 레일의 한쪽 끝이고 레일은 +z 로 2.44 m 뻗는다)
export const STAGE_AT = {
  barbell: { x: 0, z: 0 },
  rowing: { x: -3.2, z: -3.43 },
};

// 박스 안에서 쓰는 모델을 제자리에 둔다. 모델은 gym 장면과 나눠 쓰므로 들어올 때마다 마디를 되돌리고 놓는다.
export function createBoxStage() {
  const state = { models: null, snaps: new Map() };

  // models: { barbell, rowing, platform } 각각 GLTF scene 또는 null. 처음 한 번 부르면 마디를 적어 둔다.
  function setModels(models) {
    state.models = models;
    state.snaps.clear();
    for (const k of ['barbell', 'rowing']) {
      if (models[k]) state.snaps.set(k, snapshot(models[k]));
    }
  }

  // 박스에 들어온다(또는 운동 장면에서 돌아온다): 바벨, 머신, 플랫폼을 놓고 보인다. barY 는 바벨 가운데 높이.
  function enter(barY) {
    const m = state.models;
    if (!m) return;
    if (m.barbell) {
      restore(state.snaps.get('barbell'));
      m.barbell.position.set(STAGE_AT.barbell.x, barY, STAGE_AT.barbell.z);
      m.barbell.rotation.set(0, 0, 0);
      m.barbell.visible = true;
    }
    if (m.rowing) {
      restore(state.snaps.get('rowing'));
      m.rowing.position.set(STAGE_AT.rowing.x, 0, STAGE_AT.rowing.z);
      m.rowing.rotation.set(0, 0, 0);
      m.rowing.visible = true;
    }
    if (m.platform) m.platform.visible = true;
  }

  // 박스를 떠난다: 세 모델을 숨긴다. 운동 장면은 자기 규칙(운동마다 하나)으로 매 프레임 다시 켠다.
  function leave() {
    const m = state.models;
    if (!m) return;
    for (const k of ['barbell', 'rowing', 'platform']) if (m[k]) m[k].visible = false;
  }

  return { setModels, enter, leave };
}

// 천장에 매달린 것(조명 트러스와 등). 걷는 박스에서는 높은 카메라를 가려 숨긴다. 한 번 찾아 두고 쓴다.
export const CEILING_MIN_Y = 2.6;
export function findCeilingMeshes(THREE, root, minY = CEILING_MIN_Y) {
  const out = [];
  const box = new THREE.Box3();
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!o.isMesh) return;
    box.setFromObject(o);
    if (box.min.y > minY) out.push(o);
  });
  return out;
}

// 철제 뼈대(Steel)는 기둥과 천장 보가 한 덩어리라 숨길 수 없다. 천장 높이 위를 잘라 낸 재질로 바꿔 끼운다(되돌릴 수 있다).
export function createCeilingClip(THREE, root, name = 'Steel', y = CEILING_MIN_Y) {
  const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), y);
  const parts = [];
  root.traverse((o) => {
    if (!o.isMesh || (o.name !== name && o.parent?.name !== name)) return;
    const clipped = o.material.clone();
    clipped.clippingPlanes = [plane];
    parts.push({ mesh: o, normal: o.material, clipped });
  });
  return {
    set(on) {
      for (const p of parts) p.mesh.material = on ? p.clipped : p.normal;
    },
    count: parts.length,
  };
}
