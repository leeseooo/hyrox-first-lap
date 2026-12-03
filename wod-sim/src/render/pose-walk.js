import { Quaternion, Vector3 } from 'three';
import { solveTwoBone } from './ik.js';
import { STANCE_X, resetPose, rotX } from './pose.js';

// 걷기와 서 있기 포즈(집에서 박스로 걸어가는 월드용). 다른 applyXxx 와 같은 틀이다:
// 호출 쪽이 resetPose 를 부르고(여기서도 부른다), 뼈 회전은 휴식 값에서 다시 만든다. 같은 상태면 같은 자세가 나온다.
// 방향: 선수는 월드 +Z 를 보고, 왼쪽이 +X, 위가 +Y 다(다른 포즈 파일과 같다). 원점은 발 가운데 바닥이다.
// 몸 전체의 위아래(rootY)는 반환값으로 돌려준다. 호출 쪽이 모델 전체를 rootY 만큼 옮기면 된다.
// 발목 목표는 그 이동을 이미 감안해 잡으므로, 옮기고 나면 지지 발은 바닥(y=0)에 붙고 스윙 발은 위로 뜬다.
//
// 걸음 모델: 왼발이 뒤꿈치로 닿는 순간이 위상 0 이다(오른발은 반 주기 늦다).
// 한 발의 주기는 지지(뒤꿈치 구르기, 발바닥 평평, 앞꿈치 박차기)와 스윙으로 나뉜다.
// 지지 중에는 발이 땅에 고정이고 몸이 앞으로 가므로, 몸 기준으로 보면 발은 STRIDE_M 만큼 뒤로 밀려난다.
// 그래서 호출 쪽이 phase 를 walkPhaseRate(speed) 로 진행시키면 발이 미끄러지지 않는다.
// 스윙 발은 땅 기준으로 부드럽게 앞으로 나아가(양 끝 속도 0) 다음 뒤꿈치 닿기 자리에 내려앉는다.
// 속도에 따라 커지는 것은 팔 스윙, 상체 숙임, 골반 비틂, 발 들림이다. 다리 보폭은 STRIDE_M 로 정해진다.

const RAD = Math.PI / 180;
const X_AXIS = new Vector3(1, 0, 0);
const Y_AXIS = new Vector3(0, 1, 0);
const TAU = Math.PI * 2;

// 한 걸음 주기(왼발 한 번, 오른발 한 번) 동안 이동하는 거리(m)
export const STRIDE_M = 1.4;
// 속도(m/s)를 위상 진행 속도(주기/초)로 바꾼다
export const walkPhaseRate = (speed) => speed / STRIDE_M;

// ---- 한 발의 주기 ----
const STANCE = 0.56; // 지지 비율. 나머지는 스윙
const HEEL_END = 0.1; // 뒤꿈치 구르기가 끝나고 발바닥이 평평해지는 위상
const TOE_START = 0.38; // 발바닥이 뜨기 시작하는(앞꿈치 박차기) 위상
const HEEL_UP = 14 * RAD; // 뒤꿈치로 닿을 때 발끝이 드는 각도
const TOE_DOWN = 22 * RAD; // 박찰 때 뒤꿈치가 드는 각도
const HEEL_BACK = 0.04; // 발목에서 뒤꿈치 바닥점까지 뒤로(m)
const TOE_LEN = 0.073; // 발볼에서 발끝까지(m)
const TOE_OUT_IDLE = 8 * RAD;
const TOE_OUT_WALK = 4 * RAD;
const WALK_X = 0.1; // 걸을 때 발목의 좌우(m). 서 있을 때는 어깨너비(STANCE_X)
const ZC_SHIFT = 0.03; // 지지 발이 휴식 때보다 엉덩이 쪽으로 오는 앞뒤 보정(m)
const KNEE_FIT = 0.996; // 다리 길이 대비 엉덩이와 발목 거리의 한계. 1 이면 완전히 편 것(과신전 없이 거의 곧게)
const CLEAR = 0.075; // 스윙 발이 기본 걸음에서 들리는 높이(m)

// ---- 몸통 ----
const ARM_SWING = 15 * RAD; // 기본 걸음의 팔 스윙(앞뒤 각도). 다리 스윙의 반 정도다
const ARM_BIAS = 6 * RAD; // 팔이 늘 조금 앞으로
const ARM_SPLAY = 5 * RAD; // 팔이 몸에서 벌어진 각도
const ARM_FIT_IDLE = 0.99; // 팔 길이 대비 어깨와 손목 거리
const ARM_BEND = 0.045; // 팔을 앞으로 뻗을 때 더 굽는 정도(팔 길이 비율)
const LEAN_WALK = 4.5 * RAD; // 기본 걸음의 상체 숙임
const PELVIS_YAW = 4 * RAD;
const SHOULDER_YAW = 5.5 * RAD; // 어깨는 골반 반대로 비튼다
const PELVIS_ROLL = 3 * RAD; // 스윙 쪽 골반이 내려간다
const SWAY_X = 0.022; // 골반이 지지 발 쪽으로 가는 거리(m)
const FINGER_CURL = 20 * RAD;
const BREATH_HZ = 0.27;
const BREATH_RAD = 0.014;
const SPINE_NAMES = ['spine_01', 'spine_02', 'spine_03'];

const clamp01 = (t) => Math.min(1, Math.max(0, t));
const smooth = (t) => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};
const lerp = (a, b, t) => a + (b - a) * t;
const frac = (x) => x - Math.floor(x);

// 휴식 자세에서 한 번만 재 두는 값(리그마다). 포즈는 항상 휴식에서 다시 만든다.
const restCache = new WeakMap();

function restInfo(rig) {
  let info = restCache.get(rig);
  if (info) return info;
  resetPose(rig);
  rig.bones.pelvis.parent.updateMatrixWorld(true);
  const b = rig.bones;
  const pos = (n) => b[n].getWorldPosition(new Vector3());
  const hip = pos('thigh_l');
  const legLen = hip.distanceTo(pos('calf_l')) + pos('calf_l').distanceTo(pos('foot_l'));
  const ballOff = b.ball_l ? pos('ball_l').sub(rig.anklePos.l) : new Vector3(0, -0.071, 0.143);
  info = {
    hip, // 왼쪽 엉덩이 관절(월드, 휴식)
    legLen,
    ankleH: rig.anklePos.l.y, // 발이 평평할 때 발목 높이(바닥에서)
    ankleZ: rig.anklePos.l.z,
    ballZ: ballOff.z, // 발목에서 발볼까지 앞으로(m)
    ballY: ballOff.y,
  };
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

// 휴식 방향에 월드 축 회전 delta 를 곱한다(부모가 이미 돌아간 만큼은 그대로 이어받는다).
function turn(rig, name, delta) {
  const bone = rig.bones[name];
  bone.parent.updateWorldMatrix(true, false);
  const parentQ = bone.parent.getWorldQuaternion(new Quaternion());
  bone.quaternion.copy(
    parentQ.clone().invert().multiply(delta).multiply(parentQ).multiply(rig.rest.get(bone).q),
  );
  bone.updateMatrixWorld(true);
}

// 월드 축 y(고개 돌림), z(좌우 기울임), x(숙임) 회전을 한 번에 만든다
function worldRot(yaw, roll, pitch) {
  const q = new Quaternion().setFromAxisAngle(Y_AXIS, yaw);
  q.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), roll));
  q.multiply(new Quaternion().setFromAxisAngle(X_AXIS, pitch));
  return q;
}

// 발의 기울기 p(rad, 양수는 발끝이 내려감)를 평면(앞 z, 위 y)에서 돌린다
const rotY = (z, y, p) => y * Math.cos(p) - z * Math.sin(p);
const rotZ = (z, y, p) => y * Math.sin(p) + z * Math.cos(p);

// 발 하나의 한 주기. psi(0~1)는 그 발의 위상이다.
// 돌려주는 값: z, y 는 "발바닥이 평평하게 놓인 자리"(땅에 고정) 기준 발목의 앞뒤와 높이(땅 기준, 몸 이동은 빼기 전),
// p 는 발 기울기, c 는 발가락 뼈를 되접는 각도(박찰 때 발가락은 바닥에 눕는다).
// 지지 중에는 땅에 닿은 점(뒤꿈치나 발볼)이 제자리이고, 발목은 그 점을 축으로 돈다.
function footCycle(psi, geo, clear) {
  const { ankleH, ballZ } = geo;
  // 발목에서 뒤꿈치 바닥점, 발볼 바닥점까지(앞 z, 위 y)
  const heel = [-HEEL_BACK, -ankleH];
  const ball = [ballZ, -ankleH];
  // 축 점에서 발목까지를 p 만큼 돌린 값 빼기 원래 값 = 발목이 평평할 때 자리에서 움직인 양
  const around = (pivot, p) => {
    const dz = -pivot[0];
    const dy = -pivot[1];
    return { z: rotZ(dz, dy, p) - dz, y: rotY(dz, dy, p) - dy };
  };
  const stanceAt = (pp) => {
    const o = around(pp < 0 ? heel : ball, pp);
    return { z: o.z, y: ankleH + o.y, p: pp, c: pp > 0 ? pp : 0 };
  };
  if (psi < STANCE) {
    let p = 0;
    if (psi < HEEL_END) p = -HEEL_UP * (1 - smooth(psi / HEEL_END));
    else if (psi >= TOE_START) p = TOE_DOWN * smooth((psi - TOE_START) / (STANCE - TOE_START));
    return stanceAt(p);
  }
  // 스윙: 땅 기준으로 박찬 자리에서 다음 뒤꿈치 닿기 자리(STRIDE_M 앞)까지
  const u = (psi - STANCE) / (1 - STANCE);
  const e = smooth(u);
  const from = stanceAt(TOE_DOWN);
  const to = stanceAt(-HEEL_UP);
  const p = lerp(TOE_DOWN, -HEEL_UP, e);
  const c = TOE_DOWN * (1 - e);
  const z = lerp(from.z, STRIDE_M + to.z, e);
  let y = lerp(from.y, to.y, e) + clear * Math.sin(Math.PI * e) ** 1.2;
  // 어느 점도 바닥 밑으로 가지 않게 한다(앞뒤 끝은 지지 자세와 같은 값으로 이어진다)
  const toeY = ballY(y, p, geo) + rotZ(TOE_LEN, 0, p - c);
  const low = Math.min(y + rotY(heel[0], heel[1], p), ballY(y, p, geo), toeY);
  const floor = 0.015 * Math.sin(Math.PI * u);
  if (low < floor) y += floor - low;
  return { z, y, p, c };
}

// 발목 높이 y, 기울기 p 일 때 발볼 바닥점의 높이
function ballY(y, p, geo) {
  return y + rotY(geo.ballZ, -geo.ankleH, p);
}

// 부드러운 최댓값과 최솟값(꺾이는 곳을 둥글게)
const EPS = 0.006;
const smoothMin = (a, b) => (a + b) / 2 - Math.sqrt(((a - b) / 2) ** 2 + EPS * EPS);

// 월드 이동량을 골반 부모(root)의 로컬 이동량으로 바꾼다(root 가 x 축으로 -90도 돌아 있다)
function toLocalDelta(parent, delta) {
  parent.updateWorldMatrix(true, false);
  const inv = parent.getWorldQuaternion(new Quaternion()).invert();
  return delta.clone().applyQuaternion(inv);
}

// 속도에 따른 크기: 기본 걸음(2.8 m/s)이 1, 빠른 걸음(3.6)이 1.3, 느린 걸음(0.6)이 0.4 정도
const gainOf = (speed) => (speed <= 2.8 ? 0.2 + (0.8 * speed) / 2.8 : 1 + 0.375 * (speed - 2.8));

// 걷기 또는 서 있기 상태를 캐릭터 뼈에 적용한다.
// state: { moving, speed(m/s, 0~3.6), phase(0~1 걸음 주기 위상), time(초, 숨쉬기) }.
// 서 있을 때(moving false)는 어깨너비로 서서 팔을 내리고 천천히 숨 쉰다. speed 가 작을수록 걷기가 서 있기에 가까워진다.
// 돌려주는 값: { rootY(m, 몸 전체를 옮길 높이, 0 이하), lean(rad, 상체 숙임) }.
export function applyWalk(rig, state, opts = {}) {
  void opts;
  const b = rig.bones;
  const geo = restInfo(rig);
  resetPose(rig);

  const speed = state.moving ? Math.min(3.6, Math.max(0, state.speed ?? 0)) : 0;
  const wf = smooth(speed / 0.3); // 발: 느려도 발은 제 걸음을 한다(미끄러지지 않게). 거의 멈췄을 때만 서 있기로
  const ws = smooth(speed / 0.8); // 팔과 몸통: 천천히 걸음으로 번진다
  const g = gainOf(speed) * ws;
  const phase = frac(state.phase ?? 0);
  const time = state.time ?? 0;
  const cyc = Math.cos(phase * TAU);
  const sin = Math.sin(phase * TAU);

  // ---- 몸통 ----
  const yawP = -PELVIS_YAW * g * cyc; // 왼발이 앞일 때 왼쪽 골반이 앞
  const yawS = SHOULDER_YAW * g * cyc; // 어깨는 반대(왼팔이 뒤)
  const rollP = PELVIS_ROLL * g * sin; // 스윙 쪽이 내려간다
  const lean = LEAN_WALK * g;
  const breath = Math.sin(time * BREATH_HZ * TAU) * BREATH_RAD * (1 - 0.7 * ws);
  const swayX = SWAY_X * g * sin;

  const pr = rig.rest.get(b.pelvis).p;
  b.pelvis.position.copy(pr).add(toLocalDelta(b.pelvis.parent, new Vector3(swayX, 0, 0)));
  b.pelvis.updateMatrixWorld(true);
  turn(rig, 'pelvis', worldRot(yawP, rollP, lean * 0.3));
  // 척추 세 마디: 어깨 비틂은 골반 대비 상대값, 기울임은 골반 몫을 뺀 나머지, 좌우 기울임은 어느 정도 되돌린다
  const spineYaw = (yawS - yawP) / 3;
  const spineRoll = (-rollP * 0.8) / 3;
  SPINE_NAMES.forEach((name, i) => {
    const pitch = (lean * 0.7) / 3 + (i === 2 ? breath : i === 1 ? breath * 0.4 : 0);
    turn(rig, name, worldRot(spineYaw, spineRoll, pitch));
  });
  // 고개는 정면을 본다: 어깨 비틂과 숙임을 되돌린다
  turn(rig, 'neck_01', worldRot(-yawS * 0.8, rollP * 0.2, -lean * 0.6 - breath * 0.5));
  b.pelvis.updateMatrixWorld(true);

  // ---- 발 ----
  const toeYaw = lerp(TOE_OUT_IDLE, TOE_OUT_WALK, wf);
  const footX = lerp(STANCE_X, WALK_X, wf);
  const clear = CLEAR * Math.min(1.4, 0.6 + 0.4 * gainOf(speed)); // 빠르면 더 든다
  const half = STANCE / 2;
  const feet = {};
  const needRoot = [];
  for (const side of ['l', 'r']) {
    const sx = side === 'l' ? 1 : -1;
    const psi = frac(phase + (side === 'l' ? 0 : 0.5));
    const f = footCycle(psi, geo, clear);
    // 땅 기준 -> 몸 기준: 발목 자리는 몸이 STRIDE_M * (psi - 가운데) 만큼 앞서 간 것을 뺀다
    const walkZ = geo.ankleZ + ZC_SHIFT + f.z - STRIDE_M * (psi - half);
    const z = lerp(geo.ankleZ, walkZ, wf);
    const yG = lerp(geo.ankleH, f.y, wf); // 땅 기준 발목 높이
    const x = sx * footX;
    const p = f.p * wf;
    const c = f.c * wf;
    // 엉덩이 관절이 이 발에 닿으려면 몸이 얼마나 내려와야 하나(근사: 골반 회전과 흔들림 반영)
    const hipX = sx * geo.hip.x * Math.cos(yawP) + swayX;
    const hipZ = geo.hip.z - sx * geo.hip.x * Math.sin(yawP);
    const hipY = geo.hip.y + sx * geo.hip.x * Math.sin(rollP);
    const reach = KNEE_FIT * geo.legLen;
    const horizontal = (z - hipZ) ** 2 + (x - hipX) ** 2;
    needRoot.push(yG + Math.sqrt(Math.max(0, reach * reach - horizontal)) - hipY);
    feet[side] = { x, z, yG, p, c, sx };
  }
  const rootY = Math.min(0, smoothMin(needRoot[0], needRoot[1]));

  for (const side of ['l', 'r']) {
    const { x, z, yG, p, c, sx } = feet[side];
    solveTwoBone(
      b[`thigh_${side}`],
      b[`calf_${side}`],
      b[`foot_${side}`],
      new Vector3(x, yG - rootY, z),
      new Vector3(sx * 0.06, 0, 1),
    );
    // 발: 평평한 휴식 방향에서 발끝을 p 만큼 내리고(양수), 발끝은 바깥으로 돌린다
    const q = new Quaternion().setFromAxisAngle(Y_AXIS, sx * toeYaw);
    q.multiply(new Quaternion().setFromAxisAngle(X_AXIS, p)).multiply(rig.footQuat[side]);
    setWorldQuat(b[`foot_${side}`], q);
    // 박찰 때 발가락은 바닥에 눕는다(발가락 뼈를 되접는다)
    if (b[`ball_${side}`]) rotX(b[`ball_${side}`], rig, c);
  }

  // ---- 팔: 어깨에서 손목까지를 목표로 뻗는다(어깨는 몸통이 돌아간 자리) ----
  for (const side of ['l', 'r']) {
    const sx = side === 'l' ? 1 : -1;
    // 반대 다리와 같이 간다: 왼팔은 오른발이 앞일 때(위상 0.5) 앞
    const swing = -sx * ARM_SWING * g * cyc;
    const forward = ARM_BIAS * ws + swing;
    // 앞으로 뻗을수록 팔꿈치가 더 굽는다(nf: 뒤 -1, 앞 +1)
    const nf = -sx * cyc;
    const bend = ARM_BEND * ws * Math.min(1, g) * (0.5 + 0.5 * nf);
    const r = rig.armLen * (ARM_FIT_IDLE - bend);
    const dir = new Vector3(
      sx * Math.sin(ARM_SPLAY),
      -Math.cos(forward) * Math.cos(ARM_SPLAY),
      Math.sin(forward) * Math.cos(ARM_SPLAY),
    );
    const shoulder = b[`upperarm_${side}`].getWorldPosition(new Vector3());
    solveTwoBone(
      b[`upperarm_${side}`],
      b[`lowerarm_${side}`],
      b[`hand_${side}`],
      shoulder.addScaledVector(dir, r),
      new Vector3(sx * 0.25, 0, -1),
    );
  }
  // 손가락은 편하게 말아 쥔다
  for (const f of rig.fingers) rotX(f, rig, FINGER_CURL);

  return { rootY, lean };
}
