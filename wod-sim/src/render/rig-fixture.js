import { Bone, Object3D, Vector3 } from 'three';
import { BAR_R } from '../data/poses/deadlift.js';
import { createRig } from './pose.js';

export { BAR_R };

// 캐릭터(athlete.glb)의 뼈 휴식 값 사본: [이름, 부모, 위치, 회전(xyzw)].
// GLB 를 읽지 않고 같은 뼈대를 맨 뼈로 세워 포즈 함수를 순방향 계산으로 잰다(시험 전용).
// prettier-ignore
export const REST_BONES = [
  ['root', null, [0, 0, 0], [-0.707107, 0, 0, 0.707107]],
  ['pelvis', 'root', [0, 0.043, 0.9491], [0.800571, 0, 0, 0.599238]],
  ['thigh_r', 'pelvis', [-0.114305, 0.023177, 0.000488], [0.989831, 0, 0, 0.142248]],
  ['calf_r', 'thigh_r', [0, 0.4288, 0], [0.055989, 0, 0, 0.998431]],
  ['foot_r', 'calf_r', [0, 0.458789, 0], [-0.572168, 0, 0, 0.820136]],
  ['ball_r', 'foot_r', [0, 0.159074, 0], [0, -0.97312, 0.2303, 0]],
  ['thigh_l', 'pelvis', [0.114305, 0.023177, 0.000488], [0.989831, 0, 0, 0.142248]],
  ['calf_l', 'thigh_l', [0, 0.4288, 0], [0.055989, 0, 0, 0.998431]],
  ['foot_l', 'calf_l', [0, 0.458789, 0], [-0.572168, 0, 0, 0.820136]],
  ['ball_l', 'foot_l', [0, 0.159074, 0], [0, 0.97312, -0.2303, 0]],
  ['ball_leaf_l', 'ball_l', [0, 0.0789, 0], [0, 0, 0, 1]],
  ['spine_01', 'pelvis', [0, 0.128092, 0], [-0.091856, 0, 0, 0.995772]],
  ['spine_02', 'spine_01', [0, 0.10635, 0], [-0.039585, 0, 0, 0.999216]],
  ['spine_03', 'spine_02', [0, 0.133134, 0], [-0.124189, 0, 0, 0.992259]],
  ['neck_01', 'spine_03', [0, 0.215093, 0], [0.257259, 0, 0, 0.966342]],
  ['Head', 'neck_01', [0, 0.082852, 0], [-0.13207, 0, 0, 0.99124]],
  ['clavicle_r', 'spine_03', [-0.0314, 0.173718, 0.067328], [-0.528737, 0.329102, 0.413808, 0.663997]],
  ['upperarm_r', 'clavicle_r', [0.009136, 0.205739, -0.039671], [0.149803, -0.691131, 0.149388, 0.691072]],
  ['lowerarm_r', 'upperarm_r', [0, 0.284513, 0], [0.030732, -0.000042, 0.000001, 0.999528]],
  ['hand_r', 'lowerarm_r', [0, 0.275992, 0], [-0.015602, 0, 0, 0.999878]],
  ['clavicle_l', 'spine_03', [0.0314, 0.173718, 0.067328], [-0.528737, -0.329102, -0.413808, 0.663997]],
  ['upperarm_l', 'clavicle_l', [-0.009136, 0.205739, -0.039671], [0.149803, 0.691131, -0.149388, 0.691072]],
  ['lowerarm_l', 'upperarm_l', [0, 0.284513, 0], [0.030732, 0.000042, -0.000001, 0.999528]],
  ['hand_l', 'lowerarm_l', [0, 0.275992, 0], [-0.015602, 0, 0, 0.999878]],
  ['thumb_01_l', 'hand_l', [0.027481, 0.033813, 0.041063], [-0.244463, -0.943568, -0.216061, 0.05688]],
  ['thumb_02_l', 'thumb_01_l', [0, 0.03952, 0], [0, 0.000005, -0.000004, 1]],
  ['thumb_03_l', 'thumb_02_l', [0, 0.035491, 0], [0, -0.00003, 0.000002, 1]],
  ['thumb_04_leaf_l', 'thumb_03_l', [0, 0.034558, 0], [0, 0.382709, 0, 0.923869]],
];

// 맨 뼈대와 rig 를 만든다. at(name) 은 그 뼈의 지금 월드 위치다.
export function makeRig() {
  const nodes = {};
  for (const [name, parent, p, q] of REST_BONES) {
    const bone = new Bone();
    bone.name = name;
    bone.position.set(...p);
    bone.quaternion.set(...q);
    nodes[name] = bone;
    if (parent) nodes[parent].add(bone);
  }
  const scene = new Object3D();
  scene.add(nodes.root);
  const rig = createRig(scene);
  const at = (name) => {
    scene.updateMatrixWorld(true);
    return rig.bones[name].getWorldPosition(new Vector3());
  };
  return { rig, at, scene };
}

// ---- 데드리프트 계측 ----
const DEG = 180 / Math.PI;
export const ARM_LENGTH = 0.28451 + 0.27599; // 위팔 + 아래팔(m)
// 허벅지, 정강이를 굵기 있는 선분(캡슐)으로 본 반지름(m). athlete.glb 의 피부 꼭짓점에서 잰 값이다.
export const THIGH_R = 0.11;
export const SHIN_R = 0.05;

const angleBetween = (a, b) => Math.acos(Math.min(1, Math.max(-1, a.dot(b)))) * DEG;

// 팔꿈치 굽힘(도). 0 이면 곧게 편 것이다.
export function elbowBend(m, side) {
  const s = m.at(`upperarm_${side}`);
  const e = m.at(`lowerarm_${side}`);
  const w = m.at(`hand_${side}`);
  return angleBetween(e.clone().sub(s).normalize(), w.clone().sub(e).normalize());
}

// 어깨에서 손목까지 거리(m)
export const reach = (m, side) => m.at(`upperarm_${side}`).distanceTo(m.at(`hand_${side}`));

// 몸통이 수직에서 앞으로 숙은 각도(도): 골반에서 목뿌리까지 선의 기울기
export function trunkLean(m) {
  const d = m.at('neck_01').sub(m.at('pelvis'));
  return Math.atan2(d.z, d.y) * DEG;
}

// 등 말림(도): 골반-척추1 선분에 대한 척추3-목 선분의 앞으로 꺾임. 휴식(서 있기) 값을 뺀다.
// 양수는 등이 앞으로 말린 것, 음수는 젖힌 것이다.
export function spineFlexion(m) {
  const seg = (a, b) => {
    const d = m.at(b).sub(m.at(a));
    return Math.atan2(d.z, d.y) * DEG;
  };
  return seg('spine_03', 'neck_01') - seg('pelvis', 'spine_01');
}

// 점 p 에서 선분 ab 까지 거리
export function segDist(p, a, b) {
  const ab = b.clone().sub(a);
  const t = Math.min(1, Math.max(0, p.clone().sub(a).dot(ab) / ab.lengthSq()));
  return p.distanceTo(a.clone().addScaledVector(ab, t));
}
