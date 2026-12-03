// 박스 NPC 동작. 스쿼트(월볼 같은 반복), 숨 고르기, 앉아서 타자 치기.
// THREE 를 쓰지 않는 순수 함수라서 poses.test.js 처럼 가짜 뼈대로 시험할 수 있다.
// 반복 동작은 ctx.u(0~1, 한 번 반복의 진행)로 움직인다. person.update 의 pose.u 로 들어온다.
// 회전 규칙은 poses.js 머리말과 같다. 팔 앞쪽 = x 음수, 상체 숙임 = x 양수, 왼쪽 팔 바깥 = z 양수.

import { smooth01 } from './dims.js';
import { idleLayer, registerPose, solveLegs } from './poses.js';

const TAU = Math.PI * 2;
const wrap01 = (u) => ((u % 1) + 1) % 1;

// 하체를 굽혀 골반이 내려가고 뒤로 빠지게 한다. depth 0~1.
function squatLegs(buf, d, depth, drop, back) {
  const L = d.legLen;
  const z = back * L * depth;
  solveLegs(
    buf,
    d,
    { L: { z, h: 0 }, R: { z, h: 0 } },
    {
      hipDrop: -drop * L * depth,
    },
  );
  buf.p('pelvis', 0, 0, -z);
}

// ---- 스쿼트 + 던지기(월볼 느낌) ----
// u: 0~0.35 앉는다, 0.35~0.6 일어서며 공을 위로 밀어 올린다, 0.6~0.8 팔을 내려 받는다, 이후 잠깐 선다.
export function squatPose(buf, c) {
  const { d } = c;
  const u = wrap01(c.u ?? 0);
  idleLayer(buf, { ...c, skipLegs: true });
  const down = u < 0.35 ? smooth01(u / 0.35) : u < 0.6 ? 1 - smooth01((u - 0.35) / 0.25) : 0;
  const up = smooth01((u - 0.5) / 0.12) * (1 - smooth01((u - 0.62) / 0.18));
  squatLegs(buf, d, down, 0.4, 0.26);
  buf.r('spine', 0.28 * down, 0, 0);
  buf.r('chest', 0.12 * down, 0, 0);
  buf.r('head', -0.2 * down, 0, 0);
  // 공은 가슴 앞에서 두 손으로 든다. 던질 때 두 팔이 머리 위로 간다.
  for (const [side, sg] of [
    ['L', 1],
    ['R', -1],
  ]) {
    buf.r(`shoulder${side}`, -(0.8 + 2.0 * up), 0, -sg * (0.28 - 0.2 * up));
    buf.r(`elbow${side}`, -(1.65 - 1.55 * up), 0, 0);
  }
  buf.r('chest', -0.14 * up, 0, 0);
  buf.r('head', -0.1 * up, 0, 0);
}

// ---- 숨 고르기: 허리에 손을 얹고 고개를 들어 크게 숨 쉰다 ----
export function restPose(buf, c) {
  const { t, d } = c;
  idleLayer(buf, c);
  const breath = Math.sin(t * 0.9 * TAU * 0.5 + (c.seed ?? 0));
  for (const [side, sg] of [
    ['L', 1],
    ['R', -1],
  ]) {
    buf.r(`shoulder${side}`, 0.1, 0, sg * 0.62);
    buf.r(`elbow${side}`, -1.35, 0, 0);
    buf.r(`wrist${side}`, 0.2, 0, 0);
  }
  buf.r('chest', -0.1 + breath * 0.05, 0, 0);
  buf.r('spine', breath * 0.02, 0, 0);
  buf.r('head', -0.28 + breath * 0.03, 0, 0);
  buf.r('neck', -0.08, 0, 0);
  // 숨이 가쁘니 어깨가 오르내린다
  buf.p('chest', 0, breath * 0.006 * d.H, 0);
}

// ---- 앉아서 노트북 타자 치기 ----
// 골반이 의자 앉는 면 높이에 오도록 내려 가고, 허벅지는 앞으로, 정강이는 아래로 둔다.
export function sitTypePose(buf, c) {
  const { t, d } = c;
  idleLayer(buf, { ...c, skipLegs: true });
  const seatY = 0.52; // 골반 관절이 있는 높이(앉는 면 0.44 위)
  buf.p('pelvis', 0, -(d.hipY - seatY), 0);
  for (const side of ['L', 'R']) {
    buf.r(`hip${side}`, -1.52, 0, 0);
    buf.r(`knee${side}`, 1.5, 0, 0);
    buf.r(`ankle${side}`, 0.0, 0, 0);
  }
  const type = Math.sin(t * 9.5);
  const type2 = Math.sin(t * 7.3 + 1.2);
  buf.r('spine', 0.05, 0, 0);
  buf.r('chest', 0.05, 0, 0);
  // 화면을 내려다본다
  buf.r('head', 0.3 + Math.sin(t * 0.7) * 0.04, Math.sin(t * 0.31) * 0.08, 0);
  buf.r('neck', 0.1, 0, 0);
  buf.r('shoulderL', -0.62, 0, -0.1);
  buf.r('shoulderR', -0.62, 0, 0.1);
  buf.r('elbowL', -0.95 + type * 0.05, 0, 0);
  buf.r('elbowR', -0.95 + type2 * 0.05, 0, 0);
  buf.r('wristL', 0.28 + type * 0.06, 0, 0);
  buf.r('wristR', 0.28 + type2 * 0.06, 0, 0);
  buf.r('fingersL', -0.2 + type * 0.12, 0, 0);
  buf.r('fingersR', -0.2 + type2 * 0.12, 0, 0);
}

// 이름 → 함수. registerBoxPoses 가 한 번만 넣는다.
export const BOX_POSES = {
  squat: squatPose,
  rest: restPose,
  sitType: sitTypePose,
};

let done = false;
export function registerBoxPoses() {
  if (done) return;
  done = true;
  for (const [name, fn] of Object.entries(BOX_POSES)) registerPose(name, fn);
}
