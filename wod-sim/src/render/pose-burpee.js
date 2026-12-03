import { Quaternion, Vector3 } from 'three';
import { burpeePoseAt } from '../data/poses/burpee.js';
import { solveTwoBone } from './ik.js';
import { resetPose, rotX } from './pose.js';

const RAD = Math.PI / 180;
// 손바닥을 바닥에 댈 때 손을 굴리는 각도(도, 왼손 기준). 엄지는 손바닥 면보다 아래에 붙어 있어, 엄지 쪽을 들어 올려야 바닥을 안 뚫는다.
const HAND_ROLL = -22;
const SPINE_SPLIT = { spine_01: 0.3, spine_02: 0.35, spine_03: 0.35 };
const X_AXIS = new Vector3(1, 0, 0);
const Y_AXIS = new Vector3(0, 1, 0);
const Z_AXIS = new Vector3(0, 0, 1);

// 휴식 자세에서 한 번만 재 두는 값(리그마다). 포즈는 항상 휴식에서 다시 만든다.
const restCache = new WeakMap();

function restInfo(rig) {
  let info = restCache.get(rig);
  if (info) return info;
  resetPose(rig);
  rig.bones.pelvis.parent.updateMatrixWorld(true);
  info = { pelvis: rig.bones.pelvis.getWorldPosition(new Vector3()), side: {} };
  for (const s of ['l', 'r']) {
    const ballPos = rig.bones[`ball_${s}`].getWorldPosition(new Vector3());
    info.side[s] = {
      // 발목에서 발볼까지의 월드 벡터(휴식)
      ballOffset: ballPos.clone().sub(rig.anklePos[s]),
      handQuat: rig.bones[`hand_${s}`].getWorldQuaternion(new Quaternion()),
    };
  }
  restCache.set(rig, info);
  return info;
}

// 뼈의 월드 방향을 정한다(부모의 현재 월드 방향을 반영해 로컬 값을 구한다).
function setWorldQuat(bone, worldQ) {
  bone.parent.updateWorldMatrix(true, false);
  const parentQ = bone.parent.getWorldQuaternion(new Quaternion());
  bone.quaternion.copy(parentQ.invert().multiply(worldQ));
  bone.updateMatrixWorld(true);
}

// 버피 상태(core/burpee.js)를 캐릭터 뼈에 적용한다.
// state: { phase, progress, landing, chestDepth }. 같은 상태면 같은 자세가 나온다.
// 손은 바닥에 평평하게 짚고, 발은 IK 로 정한 자리에 둔다(플랭크에서 발끝, 서 있을 땐 발바닥).
export function applyBurpee(rig, state, opts = {}) {
  const k = opts.pose ?? burpeePoseAt(state);
  const b = rig.bones;
  const info = restInfo(rig);
  resetPose(rig);

  // 골반: 로컬 Z 가 월드 위, 로컬 Y 가 월드 뒤. 월드 높이와 앞뒤를 그대로 지정한다.
  const pr = rig.rest.get(b.pelvis).p;
  b.pelvis.position.set(pr.x, pr.y - (k.hipZ - info.pelvis.z), pr.z + (k.hipY - info.pelvis.y));
  rotX(b.pelvis, rig, k.pitch * RAD);
  for (const [name, share] of Object.entries(SPINE_SPLIT))
    rotX(b[name], rig, k.spine * RAD * share);
  rotX(b.neck_01, rig, k.neck * RAD);
  b.pelvis.updateMatrixWorld(true);

  // 다리: 발볼을 정한 자리에 두고, 발목은 거기서 거꾸로 구한다
  for (const s of ['l', 'r']) {
    const sx = s === 'l' ? 1 : -1;
    const toe = k.toe * RAD;
    const off = info.side[s].ballOffset.clone().applyAxisAngle(X_AXIS, toe);
    const ball = new Vector3(sx * Math.abs(rig.anklePos[s].x), k.ballY, k.ballZ);
    solveTwoBone(
      b[`thigh_${s}`],
      b[`calf_${s}`],
      b[`foot_${s}`],
      ball.sub(off),
      new Vector3(sx * k.kneeOut, k.kneeUp, k.kneeFwd),
    );
    // 발은 휴식 방향에서 발끝을 toe 만큼 내린다. 발볼 뼈는 같은 각도로 되접어 발가락이 바닥에 눕는다.
    const q = new Quaternion().setFromAxisAngle(X_AXIS, toe).multiply(rig.footQuat[s]);
    setWorldQuat(b[`foot_${s}`], q);
    // 바닥에 닿은 발만 발가락을 눕힌다. 공중에서는 발가락을 발과 한 줄로 둔다(바닥에서 0.12m 위면 0).
    const grounded = 1 - Math.min(1, Math.max(0, (k.ballY - 0.02) / 0.1));
    if (b[`ball_${s}`]) rotX(b[`ball_${s}`], rig, toe * grounded);
  }

  // 팔: 손목을 정한 자리로 뻗는다
  for (const s of ['l', 'r']) {
    const sx = s === 'l' ? 1 : -1;
    solveTwoBone(
      b[`upperarm_${s}`],
      b[`lowerarm_${s}`],
      b[`hand_${s}`],
      new Vector3(sx * k.handX, k.handY, k.handZ),
      new Vector3(sx * k.elbowOut, k.elbowUp, -k.elbowBack),
    );
    // 손바닥을 바닥에 평평하게: 휴식 때 손가락은 좌우(±X)다. 앞(+Z)으로 돌린다.
    if (k.handFlat > 0) {
      const flat = new Quaternion()
        .setFromAxisAngle(Z_AXIS, sx * HAND_ROLL * RAD)
        .multiply(new Quaternion().setFromAxisAngle(Y_AXIS, -sx * 90 * RAD))
        .multiply(info.side[s].handQuat);
      const hand = b[`hand_${s}`];
      setWorldQuat(hand, hand.getWorldQuaternion(new Quaternion()).slerp(flat, k.handFlat));
    }
    // 박수: 손가락을 위로 세우고 손바닥이 서로 마주 보게 한다
    if (k.handClap > 0) {
      const clap = new Quaternion()
        .setFromAxisAngle(Y_AXIS, Math.PI)
        .multiply(new Quaternion().setFromAxisAngle(Z_AXIS, sx * 90 * RAD))
        .multiply(info.side[s].handQuat);
      const hand = b[`hand_${s}`];
      setWorldQuat(hand, hand.getWorldQuaternion(new Quaternion()).slerp(clap, k.handClap));
    }
  }

  for (const f of rig.fingers) rotX(f, rig, k.curl * RAD);
}
