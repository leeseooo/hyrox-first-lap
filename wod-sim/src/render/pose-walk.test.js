import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { applyWalk, STRIDE_M, walkPhaseRate } from './pose-walk.js';
import { THIGH_R, makeRig, segDist } from './rig-fixture.js';
import { STANCE_X, resetPose, rotX } from './pose.js';

const DEG = 180 / Math.PI;
const SPEEDS = [0.6, 1.4, 2.8, 3.6];
const SIDES = ['l', 'r'];
const DT = 1 / 240;

// 걷기 상태 하나를 적용하고, 몸 전체를 rootY 만큼 올린 월드 위치를 재는 도구를 돌려준다.
// travel 은 몸이 앞(+Z)으로 간 거리다(포즈 함수는 몸이 제자리인 채로 그리므로 시험이 직접 더한다).
function pose(m, state, travel = 0) {
  const out = applyWalk(m.rig, { moving: true, speed: 2.8, phase: 0, time: 0, ...state });
  // 뼈 위치를 그 순간 값으로 적어 둔다(다음 포즈를 적용해도 이 값은 그대로다)
  const shot = new Map();
  for (const name of Object.keys(m.rig.bones)) shot.set(name, m.at(name));
  const at = (name) =>
    shot
      .get(name)
      .clone()
      .add(new Vector3(0, out.rootY, travel));
  return { ...out, at };
}

// 발바닥의 뒤꿈치와 발볼 바닥점(월드). 휴식 발 방향 대비 얼마나 돌았는지로 휴식 때의 바닥점을 옮긴다.
function soles(m, side, rootY, travel) {
  const { rig } = m;
  const ankle = m.at(`foot_${side}`);
  const foot = rig.bones[`foot_${side}`];
  const turned = foot
    .getWorldQuaternion(new Quaternion())
    .multiply(rig.footQuat[side].clone().invert());
  const ankleH = rig.anklePos[side].y;
  const heel = new Vector3(0, -ankleH, -0.04).applyQuaternion(turned);
  const ballRest = rig.anklePos[side].clone();
  // 휴식 때 발볼 바닥점: 발목 앞 ballZ, 바닥
  ballRest.set(0, -ankleH, BALL_Z);
  const ball = ballRest.applyQuaternion(turned);
  const shift = new Vector3(0, rootY, travel);
  return {
    heel: ankle.clone().add(heel).add(shift),
    ball: ankle.clone().add(ball).add(shift),
  };
}

// 발목에서 발볼까지 앞으로(m): 휴식 때 ball_l 과 발목의 차이
const BALL_Z = (() => {
  const m = makeRig();
  resetPose(m.rig);
  return m.at('ball_l').z - m.rig.anklePos.l.z;
})();

// 무릎 굽힘(도). 양수는 앞으로 굽은 것(정상), 음수는 과신전이다.
function kneeBend(at, side) {
  const hip = at(`thigh_${side}`);
  const knee = at(`calf_${side}`);
  const ankle = at(`foot_${side}`);
  const up = knee.clone().sub(hip).normalize();
  const down = ankle.clone().sub(knee).normalize();
  return Math.atan2(up.clone().cross(down).x, up.dot(down)) * DEG;
}

// 시상면(앞뒤와 위아래)에서 수직선 대비 앞으로 기운 각도(도)
const swingAngle = (from, to) => Math.atan2(to.z - from.z, from.y - to.y) * DEG;

function sweep(m, speed, cycles, fn) {
  const rate = walkPhaseRate(speed);
  const steps = Math.round(cycles / rate / DT);
  for (let i = 0; i <= steps; i += 1) {
    const t = i * DT;
    fn(pose(m, { speed, phase: rate * t, time: t }, speed * t), t);
  }
}

describe('걷기: 기본', () => {
  it('걸음 주기: 한 주기에 STRIDE_M 만큼 간다', () => {
    expect(STRIDE_M).toBeGreaterThan(1.2);
    expect(STRIDE_M).toBeLessThan(1.6);
    expect(walkPhaseRate(STRIDE_M)).toBeCloseTo(1, 9);
    expect(walkPhaseRate(2.8)).toBeCloseTo(2.8 / STRIDE_M, 9);
    expect(walkPhaseRate(0)).toBe(0);
  });

  it('반환값: rootY 는 0 이하, lean 은 속도가 빠를수록 크다', () => {
    const m = makeRig();
    const slow = pose(m, { speed: 0.6 });
    const norm = pose(m, { speed: 2.8 });
    const fast = pose(m, { speed: 3.6 });
    for (const r of [slow, norm, fast]) expect(r.rootY).toBeLessThanOrEqual(0);
    expect(slow.lean).toBeLessThan(norm.lean);
    expect(norm.lean).toBeLessThan(fast.lean);
    expect(norm.lean * DEG).toBeGreaterThan(2);
    expect(fast.lean * DEG).toBeLessThan(10);
  });
});

describe('걷기: 서 있기', () => {
  it('speed 0 이면 moving 이 true 여도 서 있기와 같고, phase 는 영향이 없다', () => {
    const m = makeRig();
    const stand = pose(m, { moving: false, speed: 2.8, phase: 0.3 });
    const names = ['foot_l', 'foot_r', 'hand_l', 'hand_r', 'spine_03', 'Head', 'calf_l', 'calf_r'];
    const want = names.map((n) => stand.at(n));
    for (const phase of [0, 0.37, 0.8]) {
      const zero = pose(m, { moving: true, speed: 0, phase });
      expect(zero.rootY).toBeCloseTo(stand.rootY, 6);
      names.forEach((n, i) => expect(zero.at(n).distanceTo(want[i]), n).toBeLessThan(1e-5));
    }
  });

  it('서 있기: 발은 어깨너비, 몸은 곧게 서고 높이는 그대로다', () => {
    const m = makeRig();
    const s = pose(m, { moving: false });
    expect(Math.abs(s.rootY)).toBeLessThan(0.02);
    expect(s.at('foot_l').x).toBeCloseTo(STANCE_X, 1);
    expect(s.at('foot_r').x).toBeCloseTo(-STANCE_X, 1);
    expect(Math.abs(s.at('foot_l').z - s.at('foot_r').z)).toBeLessThan(0.01);
    expect(Math.abs(s.lean)).toBeLessThan(0.01);
  });

  it('서 있기: 팔은 몸 옆으로 내려가고 손이 허벅지에 파묻히지 않는다', () => {
    const m = makeRig();
    const s = pose(m, { moving: false });
    for (const side of SIDES) {
      const hand = s.at(`hand_${side}`);
      const shoulder = s.at(`upperarm_${side}`);
      expect(hand.y).toBeLessThan(shoulder.y - 0.45);
      expect(hand.y).toBeGreaterThan(0.6);
      for (const o of SIDES) {
        const d = segDist(hand, s.at(`thigh_${o}`), s.at(`calf_${o}`));
        expect(d, `${side} 손과 ${o} 허벅지`).toBeGreaterThan(THIGH_R + 0.02);
      }
    }
  });

  it('서 있기: 가슴이 천천히 숨 쉰다(위치가 바뀌되 아주 조금)', () => {
    const m = makeRig();
    const a = pose(m, { moving: false, time: 0 }).at('neck_01');
    const b = pose(m, { moving: false, time: 0.25 / 0.27 }).at('neck_01');
    const d = a.distanceTo(b);
    expect(d).toBeGreaterThan(0.001);
    expect(d).toBeLessThan(0.03);
    const same = pose(m, { moving: false, time: 1 / 0.27 }).at('neck_01');
    expect(same.distanceTo(a)).toBeLessThan(1e-5);
  });
});

describe('걷기: 지지 발이 땅에 붙는다', () => {
  // 땅에 닿은 점(y<=1.5mm)이 이어지는 동안 월드 앞뒤 위치가 움직인 최대 폭
  // (닿기 직전과 떼는 직후에는 바닥 가까이를 지나므로 문턱을 낮게 잡는다)
  function maxSlip(speed) {
    const m = makeRig();
    const groups = new Map();
    const open = new Map();
    let worst = 0;
    sweep(m, speed, 2, (p, t) => {
      const travel = speed * t;
      for (const side of SIDES) {
        const s = soles(m, side, p.rootY, travel);
        for (const [part, v] of [
          ['heel', s.heel],
          ['ball', s.ball],
        ]) {
          const key = `${side}${part}`;
          if (v.y <= 0.0015) {
            const g = open.get(key) ?? { min: v.z, max: v.z };
            g.min = Math.min(g.min, v.z);
            g.max = Math.max(g.max, v.z);
            open.set(key, g);
            groups.set(key, (groups.get(key) ?? 0) + 1);
            worst = Math.max(worst, g.max - g.min);
          } else {
            open.delete(key);
          }
        }
      }
    });
    return { worst, contacts: [...groups.values()].reduce((a, b) => a + b, 0) };
  }

  for (const speed of SPEEDS) {
    it(`속도 ${speed}: 지지 중 발은 2 cm 넘게 미끄러지지 않는다`, () => {
      const { worst, contacts } = maxSlip(speed);
      expect(contacts).toBeGreaterThan(100);
      expect(worst).toBeLessThan(0.02);
    });
  }

  it('스윙 발은 땅에서 뜬다(기본 걸음에서 발볼과 뒤꿈치 모두 3 cm 넘게)', () => {
    const m = makeRig();
    let lifted = 0;
    sweep(m, 2.8, 1, (p, t) => {
      const s = soles(m, 'l', p.rootY, 2.8 * t);
      if (Math.min(s.heel.y, s.ball.y) > 0.03) lifted += 1;
    });
    expect(lifted).toBeGreaterThan(20);
  });

  for (const speed of SPEEDS) {
    it(`속도 ${speed}: 발바닥이 바닥 밑으로 1 cm 이상 파고들지 않는다`, () => {
      const m = makeRig();
      let low = Infinity;
      sweep(m, speed, 2, (p, t) => {
        for (const side of SIDES) {
          const s = soles(m, side, p.rootY, speed * t);
          low = Math.min(low, s.heel.y, s.ball.y);
        }
      });
      expect(low).toBeGreaterThan(-0.01);
    });
  }
});

describe('걷기: 무릎과 다리', () => {
  for (const speed of SPEEDS) {
    it(`속도 ${speed}: 무릎은 한쪽으로만 굽는다(과신전 없음)`, () => {
      const m = makeRig();
      let min = Infinity;
      let max = -Infinity;
      sweep(m, speed, 1, (p) => {
        for (const side of SIDES) {
          const k = kneeBend(p.at, side);
          min = Math.min(min, k);
          max = Math.max(max, k);
        }
      });
      expect(min).toBeGreaterThan(-1);
      // 스윙에서는 확실히 굽는다
      expect(max).toBeGreaterThan(speed > 1 ? 30 : 5);
    });
  }

  it('기본 걸음: 지지 중간에는 무릎이 거의 펴지고 스윙 중간에는 크게 굽는다', () => {
    const m = makeRig();
    // 왼발 위상 0.28(지지 중간), 0.75(스윙 중간)
    const stance = kneeBend(pose(m, { phase: 0.28 }).at, 'l');
    const swing = kneeBend(pose(m, { phase: 0.78 }).at, 'l');
    expect(stance).toBeLessThan(20);
    expect(swing).toBeGreaterThan(stance + 25);
  });

  it('다리 길이: 걷는 동안 허벅지와 정강이 길이가 변하지 않는다', () => {
    const m = makeRig();
    const base = pose(m, { moving: false });
    const thigh = base.at('thigh_l').distanceTo(base.at('calf_l'));
    const shin = base.at('calf_l').distanceTo(base.at('foot_l'));
    for (let i = 0; i < 8; i += 1) {
      const p = pose(m, { phase: i / 8 });
      expect(p.at('thigh_l').distanceTo(p.at('calf_l'))).toBeCloseTo(thigh, 4);
      expect(p.at('calf_r').distanceTo(p.at('foot_r'))).toBeCloseTo(shin, 4);
    }
  });
});

describe('걷기: 팔다리가 엇갈린다', () => {
  it('왼발이 앞이면 왼팔은 뒤, 오른발이 앞이면 오른팔이 뒤다', () => {
    const m = makeRig();
    for (let i = 0; i < 16; i += 1) {
      const p = pose(m, { phase: i / 16 });
      const foot = p.at('foot_l').z - p.at('foot_r').z;
      const hand = p.at('hand_l').z - p.at('hand_r').z;
      if (Math.abs(foot) > 0.15 && Math.abs(hand) > 0.02) {
        expect(Math.sign(foot), `phase ${i}/16`).toBe(-Math.sign(hand));
      }
    }
    const a = pose(m, { phase: 0 });
    expect(a.at('foot_l').z).toBeGreaterThan(a.at('foot_r').z);
    expect(a.at('hand_l').z).toBeLessThan(a.at('hand_r').z);
    const b = pose(m, { phase: 0.5 });
    expect(b.at('foot_r').z).toBeGreaterThan(b.at('foot_l').z);
    expect(b.at('hand_r').z).toBeLessThan(b.at('hand_l').z);
  });

  it('팔 스윙 각도는 다리의 절반 안팎이다', () => {
    const m = makeRig();
    const range = (a, b) => {
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 0; i < 32; i += 1) {
        const p = pose(m, { phase: i / 32 });
        const v = swingAngle(p.at(a), p.at(b));
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
      return hi - lo;
    };
    const arm = range('upperarm_l', 'hand_l');
    const leg = range('thigh_l', 'foot_l');
    expect(arm / leg).toBeGreaterThan(0.35);
    expect(arm / leg).toBeLessThan(0.75);
  });

  it('속도가 빠를수록 팔 스윙이 커진다', () => {
    const m = makeRig();
    const arm = (speed) => {
      let lo = Infinity;
      let hi = -Infinity;
      for (let i = 0; i < 16; i += 1) {
        const p = pose(m, { speed, phase: i / 16 });
        const v = swingAngle(p.at('upperarm_l'), p.at('hand_l'));
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
      return hi - lo;
    };
    expect(arm(0.6)).toBeLessThan(arm(2.8));
    expect(arm(2.8)).toBeLessThan(arm(3.6));
  });

  for (const speed of SPEEDS) {
    it(`속도 ${speed}: 손이 몸통이나 허벅지를 파고들지 않는다`, () => {
      const m = makeRig();
      let torso = Infinity;
      let thigh = Infinity;
      for (let i = 0; i < 32; i += 1) {
        const p = pose(m, { speed, phase: i / 32 });
        for (const side of SIDES) {
          const hand = p.at(`hand_${side}`);
          torso = Math.min(torso, segDist(hand, p.at('pelvis'), p.at('spine_03')));
          for (const o of SIDES) {
            thigh = Math.min(thigh, segDist(hand, p.at(`thigh_${o}`), p.at(`calf_${o}`)));
          }
        }
      }
      expect(torso).toBeGreaterThan(0.15);
      expect(thigh).toBeGreaterThan(THIGH_R + 0.01);
    });
  }
});

describe('걷기: 몸통과 위아래 움직임', () => {
  it('상체는 앞으로 살짝 숙이고 어깨는 골반 반대로 비튼다', () => {
    const m = makeRig();
    const walk = pose(m, { phase: 0 });
    const lean = (p) => {
      const d = p.at('neck_01').sub(p.at('pelvis'));
      return Math.atan2(d.z, d.y) * DEG;
    };
    const stand = pose(m, { moving: false });
    expect(lean(walk)).toBeGreaterThan(lean(stand) + 1);
    // 위상 0: 왼발이 앞 -> 왼쪽 골반이 앞, 왼쪽 어깨는 뒤
    const hipTwist = walk.at('thigh_l').z - walk.at('thigh_r').z;
    const shoulderTwist = walk.at('upperarm_l').z - walk.at('upperarm_r').z;
    expect(hipTwist).toBeGreaterThan(0);
    expect(shoulderTwist).toBeLessThan(hipTwist);
  });

  it('몸의 오르내림: 두 발 지지에서 가장 낮고 지지 중간에서 가장 높으며 크기는 8 cm 이하다', () => {
    const m = makeRig();
    const y = (phase) => pose(m, { phase }).rootY;
    // 왼발 뒤꿈치 닿기(0)는 두 발 지지, 왼발 지지 중간(0.28)이 가장 높다
    expect(y(0)).toBeLessThan(y(0.28));
    expect(y(0.5)).toBeLessThan(y(0.78));
    expect(y(0.28) - y(0)).toBeLessThan(0.08);
    for (let i = 0; i < 32; i += 1) expect(y(i / 32)).toBeGreaterThan(-0.1);
  });

  it('반 주기 대칭: 왼발과 오른발을 바꾸면 rootY 가 같다', () => {
    const m = makeRig();
    for (const phase of [0, 0.1, 0.2, 0.33]) {
      const a = pose(m, { phase }).rootY;
      const b = pose(m, { phase: phase + 0.5 }).rootY;
      expect(a).toBeCloseTo(b, 4);
    }
  });
});

describe('걷기: 순환과 결정성', () => {
  const NAMES = ['foot_l', 'foot_r', 'calf_l', 'hand_l', 'hand_r', 'spine_03', 'Head'];

  it('위상 0 과 1 은 같은 자세다(주기가 이어진다)', () => {
    const m = makeRig();
    const a = pose(m, { phase: 0 });
    const b = pose(m, { phase: 1 });
    expect(a.rootY).toBeCloseTo(b.rootY, 9);
    for (const n of NAMES) expect(a.at(n).distanceTo(b.at(n)), n).toBeLessThan(1e-6);
  });

  it('주기 경계 앞뒤(0.9999 와 0.0001)에서 자세가 튀지 않는다', () => {
    const m = makeRig();
    const a = pose(m, { phase: 0.9999 });
    const b = pose(m, { phase: 0.0001 });
    for (const n of NAMES) expect(a.at(n).distanceTo(b.at(n)), n).toBeLessThan(0.005);
  });

  it('1/240초 사이에 어느 뼈도 몸 기준으로 4.5 cm 넘게 튀지 않는다(발 스윙이 가장 빠르다)', () => {
    for (const speed of SPEEDS) {
      const m = makeRig();
      const rate = walkPhaseRate(speed);
      let prev = null;
      let worst = 0;
      for (let i = 0; i < 480; i += 1) {
        const t = i * DT;
        const p = pose(m, { speed, phase: rate * t, time: t });
        const now = NAMES.map((n) => p.at(n));
        if (prev) now.forEach((v, k) => (worst = Math.max(worst, v.distanceTo(prev[k]))));
        prev = now;
      }
      expect(worst, `속도 ${speed}`).toBeLessThan(0.045);
    }
  });

  it('같은 상태는 같은 자세다(resetPose 뒤에도, 다른 포즈를 거쳐도)', () => {
    const m = makeRig();
    const state = { moving: true, speed: 2.1, phase: 0.37, time: 1.3 };
    const first = pose(m, state);
    const want = NAMES.map((n) => first.at(n));
    // 다른 상태와 손으로 비튼 자세를 거친다
    pose(m, { speed: 3.6, phase: 0.8, time: 9 });
    rotX(m.rig.bones.spine_01, m.rig, 0.7);
    resetPose(m.rig);
    const again = pose(m, state);
    expect(again.rootY).toBeCloseTo(first.rootY, 9);
    NAMES.forEach((n, i) => expect(again.at(n).distanceTo(want[i]), n).toBeLessThan(1e-6));
    // 새 리그에서도 같다
    const other = makeRig();
    const fresh = pose(other, state);
    expect(fresh.rootY).toBeCloseTo(first.rootY, 9);
    NAMES.forEach((n, i) => expect(fresh.at(n).distanceTo(want[i]), n).toBeLessThan(1e-6));
  });

  it('속도가 0 에 가까울수록 서 있기로 이어진다(작은 속도에서 자세가 크게 튀지 않는다)', () => {
    const m = makeRig();
    const stand = pose(m, { moving: false });
    const tiny = pose(m, { speed: 0.02, phase: 0.3 });
    for (const n of NAMES) expect(tiny.at(n).distanceTo(stand.at(n)), n).toBeLessThan(0.03);
    expect(Math.abs(tiny.rootY - stand.rootY)).toBeLessThan(0.01);
  });
});
