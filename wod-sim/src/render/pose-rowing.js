import { Quaternion, Vector3 } from 'three';
import { ARM, HANDLE_SCALE_X, ROWING, rowingTargets, stretchChord } from '../data/poses/rowing.js';
import { solveTwoBone } from './ik.js';
import { resetPose, rotX } from './pose.js';

const RAD = Math.PI / 180;
const LEAN_SPLIT = { pelvis: 0.3, spine_01: 0.25, spine_02: 0.25, spine_03: 0.2 };
// 머신을 놓는 앞뒤 위치(월드 z). 스트로크 가운데에서 엉덩이가 월드 원점 근처에 오게 한다
export const MACHINE_Z = -1.1;
// 손은 손잡이 가운데에서 좌우로 ARM.gripX 벌어진다. 손잡이는 손목에서 아래팔 방향으로 ARM.fist,
// 손바닥 쪽(아래)으로 ARM.palm 떨어진 곳을 쥔다
// 플라이휠이 거리 1 m 당 도는 각도(rad). 보기 좋게 정한 값이다
const FLYWHEEL_RAD_PER_M = 10;
const CHAIN_ORIGIN = new Vector3(0, 0.34, 2.02);

// 엄지 세 마디가 굽는 각도(도)
const THUMB_CURL = [50, 50, 40];

const X_AXIS = new Vector3(1, 0, 0);
const NEG_Z = new Vector3(0, 0, -1);

// 발을 발판 기울기에 맞춰 눕힌다(발끝이 위로). 휴식 때의 월드 방향에 기울기를 더한다.
function tiltFoot(rig, side, rad) {
  const foot = rig.bones[`foot_${side}`];
  foot.parent.updateWorldMatrix(true, false);
  const parentQ = foot.parent.getWorldQuaternion(new Quaternion());
  const want = new Quaternion().setFromAxisAngle(X_AXIS, -rad).multiply(rig.footQuat[side]);
  foot.quaternion.copy(parentQ.invert().multiply(want));
  foot.updateMatrixWorld(true);
}

// 뼈를 월드 축 axis 로 angle 만큼 돌린다(자식은 따라온다)
function rollBone(bone, axis, angle) {
  bone.updateWorldMatrix(true, false);
  const world = bone.getWorldQuaternion(new Quaternion());
  world.premultiply(new Quaternion().setFromAxisAngle(axis, angle));
  bone.parent.updateWorldMatrix(true, false);
  const parentQ = bone.parent.getWorldQuaternion(new Quaternion());
  bone.quaternion.copy(parentQ.invert().multiply(world));
  bone.updateMatrixWorld(true);
}

// 손바닥이 아래를 보도록(왼손은 손뼈 로컬 +X, 오른손은 -X 가 손바닥이 향하는 쪽이다) 아래팔과 손을 비튼다.
// 돌려주는 값은 [손가락 방향(아래팔 축), 손바닥 방향] 월드 벡터다.
function palmDown(rig, side) {
  const hand = rig.bones[`hand_${side}`];
  const fore = rig.bones[`lowerarm_${side}`];
  const down = new Vector3(0, -1, 0);
  const axes = () => {
    hand.updateWorldMatrix(true, false);
    const q = hand.getWorldQuaternion(new Quaternion());
    const sx = side === 'l' ? 1 : -1;
    return [new Vector3(0, 1, 0).applyQuaternion(q), new Vector3(sx, 0, 0).applyQuaternion(q)];
  };
  const err = () => {
    const [a, n] = axes();
    const nn = n.clone().sub(a.clone().multiplyScalar(n.dot(a)));
    const dd = down.clone().sub(a.clone().multiplyScalar(down.dot(a)));
    return Math.atan2(a.dot(nn.clone().cross(dd)), nn.dot(dd));
  };
  rollBone(fore, axes()[0], err() * 0.5);
  rollBone(hand, axes()[0], err());
  const [a, n] = axes();
  return [a, n];
}

// 월드 이동량을 골반 부모(root) 로컬 이동량으로 바꾼다(root 가 x 축으로 -90도 돌아 있다)
function toLocalDelta(parent, delta) {
  parent.updateWorldMatrix(true, false);
  const inv = parent.getWorldQuaternion(new Quaternion()).invert();
  return delta.clone().applyQuaternion(inv);
}

// 로잉 상태(core/rowing.js)를 캐릭터 뼈와 머신 노드(Seat, Handle, Chain, Flywheel)에 적용한다.
// machine 은 rowing.glb 의 최상위 노드(Rower)이고 null 이면 선수만 그린다.
// 머신은 발판이 선수 발목 아래에 오도록 월드 (0, 0, MACHINE_Z) 에 둔다. 선수는 원점에 그대로 있다.
// 같은 상태면 같은 자세가 나온다(opts.time 은 쓰지 않는다).
export function applyRowing(rig, machine, state, opts = {}) {
  void opts;
  const b = rig.bones;
  const t = rowingTargets(state);
  resetPose(rig);
  if (machine) machine.position.set(0, 0, MACHINE_Z);
  const mz = MACHINE_Z;

  // 상체: 숙임을 척추 네 마디에 나눠 주고 고개는 앞을 본다
  const lean = t.lean * RAD;
  for (const [name, share] of Object.entries(LEAN_SPLIT)) rotX(b[name], rig, lean * share);
  rotX(b.neck_01, rig, -lean * 0.6);
  b.pelvis.updateMatrixWorld(true);

  // 골반: 두 엉덩이 관절의 가운데가 좌석 위 목표에 오게 옮긴다
  const hipMid = () =>
    b.thigh_l
      .getWorldPosition(new Vector3())
      .add(b.thigh_r.getWorldPosition(new Vector3()))
      .multiplyScalar(0.5);
  const hipWant = new Vector3(0, t.hip.y, mz + t.hip.z);
  const moved = toLocalDelta(b.pelvis.parent, hipWant.sub(hipMid()));
  b.pelvis.position.add(moved);
  b.pelvis.updateMatrixWorld(true);

  // 다리: 발목은 발판 위에 두고(IK) 발을 판 기울기에 맞춘다. 무릎은 위와 살짝 바깥으로 간다
  const ankle = {};
  for (const side of ['l', 'r']) {
    const sx = side === 'l' ? 1 : -1;
    ankle[side] = new Vector3(sx * ROWING.ankle.x, ROWING.ankle.y, mz + ROWING.ankle.z);
    solveTwoBone(
      b[`thigh_${side}`],
      b[`calf_${side}`],
      b[`foot_${side}`],
      ankle[side],
      new Vector3(sx * t.kneeOut, 1, 0.2),
    );
    tiltFoot(rig, side, ROWING.plateTilt * RAD);
  }

  // 팔: 손목을 손잡이 쥐는 자리로 뻗는다. 손바닥은 아래, 팔꿈치는 뒤와 아래로 접힌다(옆으로 벌어지지 않게).
  // 쥐는 자리는 손목에서 아래팔 방향으로 조금 나간 곳이라, 아래팔 방향을 알아낸 뒤 한 번 더 푼다.
  // 팔이 펴져야 할 때(arms 가 작을 때)는 목표를 팔 길이 끝까지 늘려 팔꿈치가 굽은 채 당기지 않게 한다.
  const handle = new Vector3(0, t.handle.y, mz + t.handle.z);
  const dirs = { l: new Vector3(0, 0, 1), r: new Vector3(0, 0, 1) };
  const down = new Vector3(0, -1, 0);
  let grip = handle.clone();
  for (let pass = 0; pass < 2; pass += 1) {
    const mine = new Vector3();
    for (const side of ['l', 'r']) {
      const sx = side === 'l' ? 1 : -1;
      const target = new Vector3(handle.x + sx * ARM.gripX, handle.y, handle.z)
        .addScaledVector(dirs[side], -ARM.fist)
        .addScaledVector(down, -ARM.palm);
      const shoulder = b[`upperarm_${side}`].getWorldPosition(new Vector3());
      const toTarget = target.clone().sub(shoulder);
      const chord = toTarget.length();
      target.copy(shoulder).addScaledVector(toTarget, stretchChord(chord, t.arms) / chord);
      solveTwoBone(
        b[`upperarm_${side}`],
        b[`lowerarm_${side}`],
        b[`hand_${side}`],
        target,
        new Vector3(sx * t.elbowPole.out, t.elbowPole.up, t.elbowPole.back),
      );
      const [a, n] = palmDown(rig, side);
      dirs[side].copy(a);
      mine.add(
        b[`hand_${side}`]
          .getWorldPosition(new Vector3())
          .addScaledVector(a, ARM.fist)
          .addScaledVector(n, ARM.palm),
      );
    }
    grip = mine.multiplyScalar(0.5);
  }
  // 손잡이는 손이 쥔 곳에 놓는다. 팔이 닿지 못해도 손이 핸들에서 떨어지지 않는다
  handle.copy(grip);
  handle.x = 0;

  // 손가락은 손잡이를 감아 쥔다
  for (const f of rig.fingers) rotX(f, rig, 70 * RAD);
  // 엄지도 손잡이를 반대쪽에서 감싼다(thumb_01 ~ 03 을 손뼈 로컬 X 로 굽힌다. 양손이 같은 부호다)
  for (const side of ['l', 'r']) {
    THUMB_CURL.forEach((deg, i) => {
      const bone = b[`thumb_0${i + 1}_${side}`];
      if (bone) rotX(bone, rig, deg * RAD);
    });
  }

  if (!machine) return;

  // 머신 노드. 모두 Rower 안의 로컬 좌표로 적는다
  machine.updateMatrixWorld(true);
  const seat = machine.getObjectByName('Seat');
  if (seat) seat.position.z = t.seatS;
  const handleLocal = machine.worldToLocal(handle.clone());
  const handleNode = machine.getObjectByName('Handle');
  if (handleNode) {
    handleNode.position.copy(handleLocal);
    handleNode.scale.set(HANDLE_SCALE_X, 1, 1);
  }
  const chain = machine.getObjectByName('Chain');
  if (chain) {
    const d = handleLocal.clone().sub(CHAIN_ORIGIN);
    const len = Math.max(0.03, d.length());
    chain.quaternion.setFromUnitVectors(NEG_Z, d.lengthSq() > 1e-9 ? d.normalize() : NEG_Z);
    chain.scale.set(1, 1, len);
  }
  const wheel = machine.getObjectByName('Flywheel');
  if (wheel) wheel.rotation.x = -(state.distance ?? 0) * FLYWHEEL_RAD_PER_M;
}
