// 사람 동작. THREE 를 쓰지 않는 순수 함수라서 가짜 뼈대로 시험할 수 있다.
// 동작 함수는 PoseBuf 에 관절별 회전(rad), 이동(m), 크기를 쌓는다. 호출 쪽(person.js)이 그것을 뼈에 쓴다.
//
// 회전 규칙(관절 로컬 축, 캐릭터는 +Z 를 본다):
//   x 축: 팔 다리는 음수가 앞으로, 무릎은 양수가 뒤로 접힘, 상체와 고개는 양수가 앞으로 숙임
//   z 축: 왼쪽 팔 다리는 양수가 바깥으로 벌어짐, 오른쪽은 음수가 바깥
//   y 축: 양수가 왼쪽으로 돎(정면이 +X 쪽으로)
// 발이 땅에 붙는 계산은 solveLegs 가 맡는다. 다음 단계의 스쿼트나 데드리프트도 이것으로 발을 붙인다.

import { clamp01, lerp, smooth01 } from './dims.js';

const TAU = Math.PI * 2;
const RAD = Math.PI / 180;

export class PoseBuf {
  constructor() {
    this.rot = new Map();
    this.pos = new Map();
    this.scl = new Map();
  }

  clear() {
    this.rot.clear();
    this.pos.clear();
    this.scl.clear();
    return this;
  }

  // 회전을 더한다
  r(name, x = 0, y = 0, z = 0) {
    const v = this.rot.get(name);
    if (v) {
      v[0] += x;
      v[1] += y;
      v[2] += z;
    } else this.rot.set(name, [x, y, z]);
    return this;
  }

  // 이동을 더한다
  p(name, x = 0, y = 0, z = 0) {
    const v = this.pos.get(name);
    if (v) {
      v[0] += x;
      v[1] += y;
      v[2] += z;
    } else this.pos.set(name, [x, y, z]);
    return this;
  }

  // 크기를 정한다(곱하지 않고 덮어쓴다)
  s(name, x = 1, y = 1, z = 1) {
    this.scl.set(name, [x, y, z]);
    return this;
  }
}

// 두 버퍼를 w(0~1)로 섞어 out 에 쓴다. 한쪽에 없는 관절은 0(회전, 이동) 또는 1(크기)로 본다.
export function blendBufs(a, b, w, out) {
  out.clear();
  const mix = (ma, mb, zero, set) => {
    const keys = new Set([...ma.keys(), ...mb.keys()]);
    for (const k of keys) {
      const va = ma.get(k) ?? zero;
      const vb = mb.get(k) ?? zero;
      set(k, [lerp(va[0], vb[0], w), lerp(va[1], vb[1], w), lerp(va[2], vb[2], w)]);
    }
  };
  mix(a.rot, b.rot, [0, 0, 0], (k, v) => out.rot.set(k, v));
  mix(a.pos, b.pos, [0, 0, 0], (k, v) => out.pos.set(k, v));
  mix(a.scl, b.scl, [1, 1, 1], (k, v) => out.scl.set(k, v));
  return out;
}

// ---- 다리 풀이 ----
// feet: { L: {z, h}, R: {z, h} }  z 는 엉덩이 관절에서 발목까지 앞쪽 거리(m), h 는 발목이 선 자세보다 뜬 높이(m).
// opts.hipDrop 이 있으면 골반 높이를 그 값(m, 음수가 낮춤)으로 고정하고, 없으면 발이 닿는 가장 높은 골반을 고른다.
// 골반 이동량(dy)을 돌려준다. 발은 항상 수평으로 둔다(발목 보정).
export function solveLegs(buf, d, feet, opts = {}) {
  const L1 = d.thigh;
  const L2 = d.shin;
  const legLen = L1 + L2;
  const maxLen = legLen * 0.998;
  let dy = opts.hipDrop;
  if (dy === undefined) {
    dy = 0;
    for (const f of Object.values(feet)) {
      const room = f.h - legLen + Math.sqrt(Math.max(0, maxLen * maxLen - f.z * f.z));
      dy = Math.min(dy, room);
    }
  }
  buf.p('pelvis', 0, dy, 0);
  const spread = d.posture.legSpread * RAD;
  const out = {};
  for (const side of ['L', 'R']) {
    const f = feet[side];
    const yv = legLen + dy - f.h;
    const D = Math.min(maxLen, Math.max(0.05, Math.hypot(f.z, yv)));
    const base = Math.atan2(f.z, yv);
    const alpha = Math.acos(clamp((L1 * L1 + D * D - L2 * L2) / (2 * L1 * D)));
    const a = base + alpha;
    const K = Math.acos(clamp((L1 * L1 + L2 * L2 - D * D) / (2 * L1 * L2)));
    const k = Math.PI - K;
    const sg = side === 'L' ? 1 : -1;
    buf.r(`hip${side}`, -a, 0, sg * spread);
    buf.r(`knee${side}`, k, 0, -sg * spread);
    buf.r(`ankle${side}`, a - k, 0, 0);
    out[side] = { a, k };
  }
  return { dy, ...out };
}

function clamp(v) {
  return Math.min(1, Math.max(-1, v));
}

// ---- 서 있기 (숨쉬기, 몸무게 옮기기, 둘러보기, 눈 깜빡임) ----
export function idleLayer(buf, c) {
  const { t, d, blink = 0 } = c;
  const P = d.posture;
  const seed = c.seed ?? 0;
  const breath = Math.sin(t * 0.27 * TAU + seed);
  const sway = Math.sin(t * 0.13 * TAU + seed * 1.7);
  const look = Math.sin(t * 0.09 * TAU + seed * 2.3) + 0.5 * Math.sin(t * 0.23 * TAU + seed);
  const lean = P.lean * RAD;

  buf.r('spine', lean * 0.5 + breath * 0.008, 0, 0);
  buf.r('chest', lean * 0.5 + breath * 0.014, 0, 0);
  buf.r('pelvis', 0, 0, sway * 0.012);
  buf.r('spine', 0, 0, -sway * 0.01);
  buf.p('pelvis', sway * 0.006 * d.H, 0, 0);
  buf.r('clavicleL', 0, -P.shoulderRoll * RAD, breath * 0.012);
  buf.r('clavicleR', 0, P.shoulderRoll * RAD, -breath * 0.012);
  buf.r('neck', -lean * 0.4, 0, 0);
  buf.r(
    'head',
    P.headPitch * RAD - lean * 0.2 + look * 0.01,
    look * 0.09,
    -P.headTilt * RAD + sway * 0.015,
  );
  // 팔은 살짝 굽혀 매달린다
  buf.r('elbowL', -0.16 - breath * 0.01, 0, 0);
  buf.r('elbowR', -0.16 - breath * 0.01, 0, 0);
  buf.r('shoulderL', sway * 0.02, 0, 0);
  buf.r('shoulderR', -sway * 0.02, 0, 0);
  buf.r('fingersL', -0.35, 0, 0);
  buf.r('fingersR', -0.35, 0, 0);
  buf.s('eyes', 1, 1 - 0.92 * blink, 1);
  buf.s('mouth', 1, 0.07, 1);
  if (!c.skipLegs) standLegs(buf, d);
}

// 두 발을 나란히 선 자세로 푼다
export function standLegs(buf, d) {
  solveLegs(buf, d, { L: { z: 0, h: 0 }, R: { z: 0, h: 0 } }, { hipDrop: 0 });
}

// ---- 걷기 ----
const STANCE = 0.58; // 한 발이 땅에 있는 비율
// 한 걸음의 반(앞발 닿는 자리에서 뒷발 떼는 자리까지의 반)
export const stepHalf = (d, gait = {}) => 0.215 * d.legLen * (gait.step ?? 1);
// 속도(m/s)에서 걸음 위상 진행 속도(주기/초). 지지 발이 땅에서 미끄러지지 않게 맞춘 값이다.
export const walkRate = (speed, d, gait = {}) => (STANCE * speed) / (2 * stepHalf(d, gait));

export function walkLayer(buf, c) {
  const { d, speed } = c;
  const gait = c.gait ?? {};
  const wf = smooth01(speed / 0.25);
  if (wf <= 0) {
    standLegs(buf, d);
    return;
  }
  const ws = smooth01(speed / 0.7);
  const gainArm = Math.min(1.35, 0.35 + speed / 2.4) * ws;
  const zS = stepHalf(d, gait) * wf;
  const lift = 0.06 * d.legLen * wf * (0.7 + 0.3 * Math.min(1, speed / 1.6));
  const feet = {};
  const pitch = {};
  for (const [side, off] of [
    ['L', 0],
    ['R', 0.5],
  ]) {
    const u = (((c.phase + off) % 1) + 1) % 1;
    let z;
    let h;
    let p;
    if (u < STANCE) {
      const s = u / STANCE;
      z = zS * (1 - 2 * s);
      h = 0;
      p = 0.22 * (1 - smooth01(s / 0.15)) - 0.5 * smooth01((s - 0.72) / 0.28);
    } else {
      const s = (u - STANCE) / (1 - STANCE);
      z = -zS + 2 * zS * smooth01(s);
      h = lift * Math.sin(Math.PI * s);
      p = lerp(-0.5, 0.22, smooth01(s * 1.6));
    }
    feet[side] = { z, h };
    pitch[side] = p * wf;
  }
  solveLegs(buf, d, feet);
  buf.r('ankleL', -pitch.L, 0, 0);
  buf.r('ankleR', -pitch.R, 0, 0);

  const th = c.phase * TAU;
  const cs = Math.cos(th);
  const sn = Math.sin(th);
  const arm = 0.5 * (gait.swing ?? 1) * gainArm;
  buf.r('shoulderL', arm * cs, 0, 0);
  buf.r('shoulderR', -arm * cs, 0, 0);
  // 팔은 뒤로 갈 때 덜 접히고 앞으로 올 때 더 접힌다
  const flexL = Math.max(0, -cs) * 0.35 * gainArm;
  const flexR = Math.max(0, cs) * 0.35 * gainArm;
  buf.r('elbowL', -(0.12 * gainArm + flexL), 0, 0);
  buf.r('elbowR', -(0.12 * gainArm + flexR), 0, 0);
  const twist = 0.09 * ws;
  buf.r('pelvis', 0, -twist * 0.7 * cs, 0.03 * ws * sn);
  buf.r('chest', 0, twist * cs, -0.02 * ws * sn);
  buf.r('head', 0, -twist * 0.5 * cs, 0);
  buf.r('spine', 0.05 * ws, 0, 0);
  buf.p('pelvis', 0.012 * d.H * ws * -sn, 0, 0);
}

// ---- 말하기 (고개 끄덕임, 입, 손짓) ----
export function talkLayer(buf, c) {
  const k = clamp01(c.talk ?? 0);
  if (k <= 0.001) return;
  const { t } = c;
  const open =
    k * (0.35 + 0.65 * Math.abs(Math.sin(t * 10.3))) * (0.55 + 0.45 * Math.sin(t * 3.1 + 1) ** 2);
  buf.s('mouth', 1, 0.07 + 0.93 * open, 1);
  buf.r(
    'head',
    0.05 * k * Math.sin(t * 5.1),
    0.09 * k * Math.sin(t * 2.3),
    0.03 * k * Math.sin(t * 1.9),
  );
  buf.r('neck', 0.02 * k * Math.sin(t * 5.1 + 0.6), 0, 0);
  buf.r('chest', 0.015 * k * Math.sin(t * 5.1 + 1), 0, 0);
  // 오른손이 올라와 흔들린다
  const g = smooth01((k - 0.15) / 0.5);
  buf.r('shoulderR', -(0.45 + 0.18 * Math.sin(t * 2.7)) * g, 0, -0.1 * g);
  buf.r('elbowR', -(0.95 + 0.3 * Math.sin(t * 4.1 + 0.5)) * g, 0, 0);
  buf.r('wristR', 0.25 * Math.sin(t * 4.1) * g, 0.2 * Math.sin(t * 3.3) * g, 0);
  buf.r('fingersR', 0.25 * g, 0, 0);
  const g2 = smooth01((k - 0.55) / 0.45);
  buf.r('shoulderL', -(0.2 + 0.12 * Math.sin(t * 3.4 + 2)) * g2, 0, 0);
  buf.r('elbowL', -(0.55 + 0.2 * Math.sin(t * 3.9 + 1)) * g2, 0, 0);
}

// ---- 손 흔들기 (오른손을 들어 좌우로) ----
export function waveLayer(buf, c) {
  const w = clamp01(c.wave ?? 0);
  if (w <= 0.001) return;
  const { t } = c;
  buf.r('shoulderR', -0.15 * w, 0, -2.25 * w);
  buf.r('elbowR', -0.35 * w, 0, -0.55 * w * Math.sin(t * 9));
  buf.r('wristR', 0, 0, -0.2 * w * Math.sin(t * 9 + 0.8));
  buf.r('fingersR', 0.5 * w, 0, 0);
  buf.r('head', 0, 0.12 * w, -0.06 * w);
}

// 기본 동작 표. 이름으로 부른다(다음 단계에서 같은 모양의 함수를 더 넣는다).
export const BASE_POSES = {
  idle: (buf, c) => {
    idleLayer(buf, c);
  },
  walk: (buf, c) => {
    idleLayer(buf, { ...c, skipLegs: true });
    walkLayer(buf, c);
  },
};

// 새 동작을 등록한다. fn(buf, ctx) 는 PoseBuf 에 값을 쌓는다(앉기, 스쿼트, 데드리프트 등은 다음 단계에서 이것으로 넣는다).
export function registerPose(name, fn) {
  BASE_POSES[name] = fn;
}

// 뼈 한 쌍 높이 점검용: 선 자세에서 발목과 발끝이 바닥에 닿는지 계산할 때 쓴다
export const FOOT = { toe: 0.2, heel: 0.06 };
