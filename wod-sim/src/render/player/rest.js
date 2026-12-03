// 선수 뼈대: athlete.glb 와 같은 뼈 이름, 같은 부모 관계, 같은 로컬 방향(T 포즈)으로 맨 뼈를 세운다.
// 포즈 코드(pose*.js)는 뼈 이름과 휴식(rest) 방향만 믿고 돌아가므로, 이 표가 같으면 코드를 고치지 않고 그대로 쓴다.
// 뼈 위치는 GLB 와 같은 값(m)이고, 여자 체형은 shape 로 키와 어깨, 골반 간격만 바꾼다.
//
// 메시는 팔을 내린 A 포즈로 묶는다(T 포즈로 묶으면 겨드랑이가 무너진다). 묶는 순간에만 팔 뼈를 내리고,
// 묶은 뒤에는 휴식(T 포즈)으로 되돌린다. 포즈 코드가 늘 휴식에서 다시 만드니 묶는 자세와 상관없이 같은 결과가 난다.
// 팔을 휴식에서 A 포즈로 돌리는 회전을 R 이라 하면 휴식 자세 메시는 R 로 돌아간 팔이 되고,
// 어떤 포즈에서도 T 포즈로 묶은 메시와 같은 모양이 나온다(팔 전체가 같은 R 로 돌기 때문).
import * as THREE from 'three';

// [이름, 부모, 위치(부모 로컬, m), 회전(xyzw)]
// prettier-ignore
export const REST_TABLE = [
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
  // 손가락: 네 손가락을 한 줄로 묶은 세 마디(GLB 는 손가락마다 세 마디). 이름에 middle 이 들어가야 포즈 코드가 쥐는 손으로 굽힌다.
  ['middle_01_l', 'hand_l', [0.00468, 0.11544, 0.01511], [0.0051, 0.7068, -0.022, 0.7071]],
  ['middle_02_l', 'middle_01_l', [0, 0.0375, 0], [0, 0, 0, 1]],
  ['middle_03_l', 'middle_02_l', [0, 0.0301, 0], [0, 0, 0, 1]],
  ['middle_01_r', 'hand_r', [-0.00468, 0.11544, 0.01511], [0.0051, -0.7068, 0.022, 0.7071]],
  ['middle_02_r', 'middle_01_r', [0, 0.0375, 0], [0, 0, 0, 1]],
  ['middle_03_r', 'middle_02_r', [0, 0.0301, 0], [0, 0, 0, 1]],
  // 엄지(로잉에서 손잡이를 감싼다)
  ['thumb_01_l', 'hand_l', [0.0275, 0.0338, 0.0411], [-0.2445, -0.9436, -0.2161, 0.0569]],
  ['thumb_02_l', 'thumb_01_l', [0, 0.0395, 0], [0, 0, 0, 1]],
  ['thumb_03_l', 'thumb_02_l', [0, 0.0355, 0], [0, 0, 0, 1]],
  ['thumb_01_r', 'hand_r', [-0.0275, 0.0338, 0.0411], [-0.2445, 0.9436, 0.2161, 0.0569]],
  ['thumb_02_r', 'thumb_01_r', [0, 0.0395, 0], [0, 0, 0, 1]],
  ['thumb_03_r', 'thumb_02_r', [0, 0.0355, 0], [0, 0, 0, 1]],
];

export const BONE_NAMES = REST_TABLE.map((r) => r[0]);

// 뼈대 모양(shape): scale 은 전체 배율, shoulderK 는 어깨 간격 배율, hipK 는 엉덩이 간격 배율.
export const MALE_SHAPE = Object.freeze({ scale: 1, shoulderK: 1, hipK: 1 });

// 부모 로컬 위치에 곱하는 축별 배율. 어깨 간격은 쇄골의 x 와 위팔의 로컬 Y(바깥쪽)에, 엉덩이 간격은 허벅지 x 에 걸린다.
function offsetOf(name, p, shape) {
  const s = shape.scale;
  const k = [s, s, s];
  if (name.startsWith('clavicle')) k[0] *= shape.shoulderK;
  else if (name.startsWith('upperarm')) k[1] *= shape.shoulderK;
  else if (name.startsWith('thigh')) k[0] *= shape.hipK;
  return [p[0] * k[0], p[1] * k[1], p[2] * k[2]];
}

// 휴식(T 포즈) 뼈대를 세운다. 돌려주는 root 를 SkinnedMesh 에 붙이면 된다.
export function buildBones(shape = MALE_SHAPE) {
  const bones = {};
  for (const [name, parent, p, q] of REST_TABLE) {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.set(...offsetOf(name, p, shape));
    bone.quaternion.set(...q);
    bones[name] = bone;
    if (parent) bones[parent].add(bone);
  }
  return { bones, root: bones.root, list: BONE_NAMES.map((n) => bones[n]) };
}

// 이미 세운 뼈대를 shape 에 맞는 휴식 자세로 되돌린다(성별을 바꿀 때, 포즈로 움직인 뒤에도 쓴다).
export function reshapeBones(bones, shape) {
  for (const [name, , p, q] of REST_TABLE) {
    bones[name].position.set(...offsetOf(name, p, shape));
    bones[name].quaternion.set(...q);
  }
}

const Y = new THREE.Vector3(0, 1, 0);

// 묶는 자세용: 팔을 몸에서 out(rad) 만큼 벌려 내리고 팔꿈치와 손목을 곧게 편다. 돌려주는 값은 되돌릴 휴식 회전들이다.
export function poseArmsDown(bones, out) {
  const saved = [];
  for (const side of ['l', 'r']) {
    const sx = side === 'l' ? 1 : -1;
    const up = bones[`upperarm_${side}`];
    const fore = bones[`lowerarm_${side}`];
    const hand = bones[`hand_${side}`];
    saved.push([up, up.quaternion.clone()], [fore, fore.quaternion.clone()]);
    saved.push([hand, hand.quaternion.clone()]);
    up.updateWorldMatrix(true, false);
    const world = up.getWorldQuaternion(new THREE.Quaternion());
    const cur = Y.clone().applyQuaternion(world);
    const want = new THREE.Vector3(sx * Math.sin(out), -Math.cos(out), 0);
    const R = new THREE.Quaternion().setFromUnitVectors(cur, want);
    const parentQ = up.parent.getWorldQuaternion(new THREE.Quaternion());
    up.quaternion.copy(parentQ.invert().multiply(R.multiply(world)));
    fore.quaternion.identity();
    hand.quaternion.identity();
    up.updateMatrixWorld(true);
  }
  return saved;
}

export function restoreRest(saved) {
  for (const [bone, q] of saved) bone.quaternion.copy(q);
}
