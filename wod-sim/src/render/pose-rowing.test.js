import { describe, expect, it } from 'vitest';
import { bodyAt } from '../core/rowing.js';
import {
  ARM,
  ARM_STRAIGHT_END,
  armPlan,
  ELBOW_BACK_KEYS,
  ELBOW_OUT_KEYS,
  ELBOW_UP_KEYS,
  FIST_HALF_WIDTH,
  HANDLE_HALF_WIDTH,
  HANDLE_SCALE_X,
  HIP,
  KNEE_OUT_KEYS,
  LEAN_KEYS,
  RECOVERY_LIFT,
  ROWING,
  rowingTargets,
  sampleCurve,
  shoulderOffset,
  stretchChord,
} from '../data/poses/rowing.js';

const STEPS = 400;
const RAD = Math.PI / 180;

// pos 0..1 을 촘촘히 훑으며 코어 입력(legs, body, arms)으로 목표를 만든다
function sweep() {
  const out = [];
  for (let i = 0; i <= STEPS; i += 1) {
    const pos = i / STEPS;
    out.push({ pos, t: rowingTargets(bodyAt(pos)) });
  }
  return out;
}

// 목표를 숫자 한 줄로 편다(연속성 검사용)
const flat = (t) => [
  t.seatS,
  t.hip.y,
  t.hip.z,
  t.lean,
  t.kneeOut,
  t.elbowPole.out,
  t.elbowPole.up,
  t.elbowPole.back,
  t.handle.y,
  t.handle.z,
];

describe('로잉 포즈 표', () => {
  it('캐치에서 좌석은 1.24, 피니시에서는 0.74 이다', () => {
    expect(rowingTargets(bodyAt(0)).seatS).toBeCloseTo(1.24, 6);
    expect(rowingTargets(bodyAt(1)).seatS).toBeCloseTo(0.74, 6);
  });

  it('좌석 위치는 레일 범위 0.74 ~ 1.24 를 벗어나지 않는다', () => {
    for (const { t } of sweep()) {
      expect(t.seatS).toBeGreaterThanOrEqual(0.74 - 1e-9);
      expect(t.seatS).toBeLessThanOrEqual(1.24 + 1e-9);
    }
  });

  it('좌석은 드라이브에서 줄기만 하고 회복에서 늘기만 한다', () => {
    const rows = sweep();
    for (let i = 1; i < rows.length; i += 1) {
      expect(rows[i].t.seatS).toBeLessThanOrEqual(rows[i - 1].t.seatS + 1e-9);
    }
  });

  it('표의 값은 허용 범위 안에 있다', () => {
    for (const { t } of sweep()) {
      expect(t.hip.y).toBeGreaterThan(ROWING.seatTop);
      expect(t.hip.y).toBeLessThan(ROWING.seatTop + 0.2);
      expect(t.hip.z).toBeCloseTo(t.seatS + HIP.forward, 9);
      expect(t.handle.y).toBeGreaterThanOrEqual(0.45);
      expect(t.handle.y).toBeLessThanOrEqual(0.8);
      expect(t.handle.z).toBeGreaterThanOrEqual(0.9);
      expect(t.handle.z).toBeLessThanOrEqual(1.9);
      expect(Math.abs(t.kneeOut)).toBeLessThanOrEqual(0.5);
      for (const k of Object.values(t.elbowPole)) expect(Math.abs(k)).toBeLessThanOrEqual(1);
    }
  });

  it('몸통 각도는 앞 35도, 뒤 35도를 넘지 않는다', () => {
    for (const { t } of sweep()) {
      expect(t.lean).toBeLessThanOrEqual(35);
      expect(t.lean).toBeGreaterThanOrEqual(-35);
    }
    for (const [, deg] of LEAN_KEYS) expect(Math.abs(deg)).toBeLessThanOrEqual(35);
  });

  it('캐치는 앞으로 숙이고 피니시는 뒤로 젖힌다', () => {
    expect(rowingTargets(bodyAt(0)).lean).toBeGreaterThan(15);
    expect(rowingTargets(bodyAt(1)).lean).toBeLessThan(-10);
  });

  it('캐치 손 위치는 rowing.md 의 값과 5cm 안에서 맞다', () => {
    const h = rowingTargets(bodyAt(0)).handle;
    expect(Math.abs(h.z - 1.85)).toBeLessThan(0.05);
    expect(Math.abs(h.y - 0.5)).toBeLessThan(0.05);
  });

  it('피니시 손 위치는 rowing.md 의 값과 5cm 안에서 맞다', () => {
    const h = rowingTargets(bodyAt(1)).handle;
    expect(Math.abs(h.z - 0.95)).toBeLessThan(0.05);
    expect(Math.abs(h.y - 0.74)).toBeLessThan(0.05);
  });

  it('손잡이는 드라이브에서 플라이휠에서 멀어지기만 한다', () => {
    const rows = sweep();
    for (let i = 1; i < rows.length; i += 1) {
      expect(rows[i].t.handle.z).toBeLessThanOrEqual(rows[i - 1].t.handle.z + 1e-9);
    }
  });

  it('손잡이 이동 거리의 몫을 합치면 캐치에서 피니시까지와 같다', () => {
    const T = ROWING.handleTravel;
    const total = T.legs + T.body + T.arms;
    expect(total).toBeCloseTo(ROWING.handleCatch.z - ROWING.handleFinish.z, 6);
  });

  it('단계가 이어지는 곳에서 목표가 튀지 않는다', () => {
    const rows = sweep();
    // 한 걸음(1/400)에 움직일 수 있는 최대치. 각도는 도, 나머지는 m 나 무차원
    const cap = [0.01, 0.005, 0.01, 0.6, 0.01, 0.01, 0.04, 0.02, 0.01, 0.01];
    for (let i = 1; i < rows.length; i += 1) {
      const a = flat(rows[i - 1].t);
      const b = flat(rows[i].t);
      for (let k = 0; k < a.length; k += 1) {
        expect(Math.abs(b[k] - a[k]), `pos ${rows[i].pos} 칸 ${k}`).toBeLessThanOrEqual(cap[k]);
      }
    }
  });

  it('곡선은 키 값에서 정확히 맞고 범위 밖은 끝값으로 막는다', () => {
    for (const keys of [LEAN_KEYS, KNEE_OUT_KEYS, ELBOW_OUT_KEYS, ELBOW_UP_KEYS, ELBOW_BACK_KEYS]) {
      for (const [x, y] of keys) expect(sampleCurve(keys, x)).toBeCloseTo(y, 9);
      expect(sampleCurve(keys, -5)).toBeCloseTo(keys[0][1], 9);
      expect(sampleCurve(keys, 5)).toBeCloseTo(keys[keys.length - 1][1], 9);
    }
  });

  it('어깨에서 손목까지 거리가 팔 길이 안이다(순방향 계산)', () => {
    for (const { pos, t } of sweep()) {
      const { S, W } = armPlan(t);
      const d = Math.hypot(W[0] - S[0], W[1] - S[1], W[2] - S[2]);
      expect(d, `pos ${pos}`).toBeLessThanOrEqual((ARM.upper + ARM.lower) * 0.999 + 1e-9);
    }
  });
});

// 어깨, 팔꿈치, 손목의 순방향 계산으로 팔 모양을 잰다
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// 어깨와 손목을 잇는 선에서 팔꿈치가 몸 바깥(x)으로 얼마나 나갔는지
function lateralFlare(S, E, W) {
  const sw = [W[0] - S[0], W[1] - S[1], W[2] - S[2]];
  const se = [E[0] - S[0], E[1] - S[1], E[2] - S[2]];
  const k =
    (se[0] * sw[0] + se[1] * sw[1] + se[2] * sw[2]) / (sw[0] ** 2 + sw[1] ** 2 + sw[2] ** 2);
  return E[0] - (S[0] + sw[0] * k);
}

// 위팔이 세로에서 옆으로 벌어진 각(도). 몸통 옆면(x-y)에서 잰다
const upperAbduction = (S, E) => Math.atan2(Math.abs(E[0] - S[0]), S[1] - E[1]) / RAD;

describe('로잉 팔 모양', () => {
  it('팔꿈치가 펴지는 쪽으로 꺾이지 않는다(굽힘 0 이상)', () => {
    for (const { pos, t } of sweep()) {
      for (const sx of [1, -1]) {
        expect(armPlan(t, sx).flexion, `pos ${pos} 쪽 ${sx}`).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('팔꿈치는 어깨 손목 선에서 바깥으로 5cm 이상 벌어지지 않는다', () => {
    for (const { pos, t } of sweep()) {
      for (const sx of [1, -1]) {
        const { S, E, W } = armPlan(t, sx);
        // 부호를 왼쪽 기준으로 맞춰 바깥이 양수가 되게 한다
        expect(sx * lateralFlare(S, E, W), `pos ${pos} 쪽 ${sx}`).toBeLessThanOrEqual(0.05);
        expect(sx * lateralFlare(S, E, W), `pos ${pos} 쪽 ${sx}`).toBeGreaterThanOrEqual(-0.05);
      }
    }
  });

  it('팔을 펴고 가는 구간(arms 0 근처)에서는 거의 곧게 편다', () => {
    for (const { pos, t } of sweep()) {
      if (t.arms > 0.02) continue;
      expect(armPlan(t).flexion, `pos ${pos}`).toBeLessThan(15);
    }
  });

  it('캐치부터 드라이브 초반까지 팔이 펴진 채로 간다', () => {
    for (const pos of [0, 0.1, 0.3, 0.5, 0.6]) {
      const t = rowingTargets(bodyAt(pos));
      expect(armPlan(t).flexion, `pos ${pos}`).toBeLessThan(15);
    }
    expect(ARM_STRAIGHT_END).toBeGreaterThan(0);
  });

  it('피니시에서 팔꿈치가 접힌다(손잡이를 갈비뼈 높이로 당긴다)', () => {
    const t = rowingTargets(bodyAt(1));
    const { S, E, W, flexion } = armPlan(t);
    expect(flexion).toBeGreaterThan(90);
    expect(flexion).toBeLessThan(150);
    // 위팔은 몸통 옆에 붙고 뒤로 간다: 팔꿈치가 어깨보다 아래, 같거나 뒤
    expect(E[1]).toBeLessThan(S[1] - 0.2);
    expect(E[2]).toBeLessThanOrEqual(S[2] + 0.01);
    // 아래팔은 앞으로 나와 손목이 팔꿈치보다 앞
    expect(W[2]).toBeGreaterThan(E[2] + 0.1);
  });

  it('피니시 근처(arms 0.5 이상)에서 위팔은 몸통에서 15도 넘게 벌어지지 않는다', () => {
    for (const { pos, t } of sweep()) {
      if (t.arms < 0.5) continue;
      const { S, E } = armPlan(t);
      expect(upperAbduction(S, E), `pos ${pos}`).toBeLessThanOrEqual(15);
    }
  });

  it('위팔 길이와 아래팔 길이가 순방향 계산에서 변하지 않는다', () => {
    for (const { pos, t } of sweep()) {
      const { S, E, W } = armPlan(t);
      expect(dist3(S, E), `pos ${pos}`).toBeCloseTo(ARM.upper, 3);
      expect(dist3(E, W), `pos ${pos}`).toBeCloseTo(ARM.lower, 3);
    }
  });

  it('팔을 펴는 구간에서 손잡이 거리는 팔 길이만큼 늘려 준다', () => {
    const reach = (ARM.upper + ARM.lower) * 0.999;
    expect(stretchChord(0.5, 0)).toBeCloseTo(reach, 6);
    // 팔을 당기는 구간에서는 그대로 둔다
    expect(stretchChord(0.3, 1)).toBeCloseTo(0.3, 6);
    // 이미 팔 길이 이상이면 건드리지 않는다
    expect(stretchChord(reach + 0.1, 0)).toBeCloseTo(reach + 0.1, 6);
  });

  it('어깨 위치 표는 몸통을 숙일수록 앞으로 나가고 값이 이어진다', () => {
    let prev = shoulderOffset(-20);
    for (let d = -19; d <= 28; d += 1) {
      const cur = shoulderOffset(d);
      expect(cur.fwd).toBeGreaterThan(prev.fwd);
      expect(Math.abs(cur.up - prev.up)).toBeLessThan(0.02);
      prev = cur;
    }
  });

  it('주먹 중심 기준 손잡이 위치는 캐치 1.85, 피니시 0.95 에서 10cm 안이다', () => {
    const c = armPlan(rowingTargets(bodyAt(0)));
    const f = armPlan(rowingTargets(bodyAt(1)));
    // 손목에서 주먹 중심까지 0.075 m 앞에 손잡이가 있다
    expect(Math.abs(c.W[2] + ARM.fist - ROWING.handleCatch.z)).toBeLessThan(0.1);
    expect(Math.abs(f.W[2] + ARM.fist - ROWING.handleFinish.z)).toBeLessThan(0.1);
  });

  it('회복에서는 손잡이가 드라이브 길보다 살짝 떠서 지나간다', () => {
    expect(RECOVERY_LIFT).toBeGreaterThan(0.02);
    expect(RECOVERY_LIFT).toBeLessThan(0.08);
    for (const pos of [0, 0.5, 1]) {
      const st = bodyAt(pos);
      const drive = rowingTargets({ ...st, phase: 'drive', pos });
      const rec = rowingTargets({ ...st, phase: 'recovery', pos });
      const lift = rec.handle.y - drive.handle.y;
      if (pos === 0 || pos === 1) expect(lift, `pos ${pos}`).toBeCloseTo(0, 9);
      else expect(lift, `pos ${pos}`).toBeCloseTo(RECOVERY_LIFT, 9);
    }
    // 올라가는 만큼만 가고 좌우 앞뒤 위치는 같다
    const st = bodyAt(0.3);
    const a = rowingTargets({ ...st, phase: 'drive', pos: 0.3 });
    const b = rowingTargets({ ...st, phase: 'recovery', pos: 0.3 });
    expect(b.handle.z).toBeCloseTo(a.handle.z, 9);
  });
});

describe('로잉 손잡이 쥐기', () => {
  it('손 간격은 40 ~ 50cm 이고 어깨 너비 안팎이다', () => {
    const gap = ARM.gripX * 2;
    expect(gap).toBeGreaterThanOrEqual(0.4);
    expect(gap).toBeLessThanOrEqual(0.5);
    expect(Math.abs(gap - ROWING.shoulderX * 2)).toBeLessThan(0.05);
  });

  it('늘린 손잡이 안에 두 주먹이 다 들어간다(주먹이 손잡이 끝 밖으로 나가지 않는다)', () => {
    expect(HANDLE_SCALE_X).toBeGreaterThanOrEqual(1);
    expect(HANDLE_SCALE_X).toBeLessThan(1.6);
    expect(HANDLE_HALF_WIDTH * HANDLE_SCALE_X).toBeGreaterThanOrEqual(
      ARM.gripX + FIST_HALF_WIDTH - 1e-9,
    );
  });
});
