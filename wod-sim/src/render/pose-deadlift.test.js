import { Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { DEADLIFT_KEYS, LEG_R } from '../data/poses/deadlift.js';
import { GRIP_X, WRIST_LIFT, applyDeadlift, resetPose } from './pose.js';
import {
  ARM_LENGTH,
  BAR_R,
  THIGH_R,
  elbowBend,
  makeRig,
  reach,
  segDist,
  spineFlexion,
  trunkLean,
} from './rig-fixture.js';

// 맨 뼈대에서 진짜 applyDeadlift 를 순방향으로 계산해 자세를 잰다.
const PROGRESS = Array.from({ length: 21 }, (_, i) => i / 20);
const LOADS = [0, 0.5, 1];

const m = makeRig();
const bar = new Object3D();

// 서 있는 휴식 자세의 등 굽힘과 숙임. 뺄셈의 기준이다.
resetPose(m.rig);
m.scene.updateMatrixWorld(true);
const rest = { flex: spineFlexion(m), lean: trunkLean(m) };

function pose(progress, loadRel) {
  const lean = applyDeadlift(m.rig, bar, { progress, loadRel }, { time: 0 });
  m.scene.updateMatrixWorld(true);
  return lean;
}

// 높이 y, 앞뒤 z 평면(바는 x 로 길어서 옆에서 본 2차원)에서 점과 선분 사이 거리
const flat = (v) => new Vector3(0, v.y, v.z);
const dist2D = (p, a, b) => segDist(flat(p), flat(a), flat(b));

describe('데드리프트: 곧은 팔', () => {
  for (const load of LOADS) {
    it(`모든 진행에서 팔꿈치 굽힘이 5도 이하다 (무게 ${load})`, () => {
      for (const p of PROGRESS) {
        pose(p, load);
        expect(elbowBend(m, 'l'), `l p=${p}`).toBeLessThanOrEqual(5);
        expect(elbowBend(m, 'r'), `r p=${p}`).toBeLessThanOrEqual(5);
      }
    });

    it(`어깨에서 손목까지가 팔 길이와 같다 (무게 ${load})`, () => {
      for (const p of PROGRESS) {
        pose(p, load);
        expect(reach(m, 'l'), `p=${p}`).toBeGreaterThan(ARM_LENGTH * 0.995);
      }
    });
  }
});

describe('데드리프트: 손이 바를 쥔다', () => {
  for (const load of LOADS) {
    // 쥐는 자리는 pose.js 의 GRIP_X 다. 바 GLB 의 Grip 노드(x ±0.27)는 어깨너비 손 간격(약 0.48m)보다 넓어서
    // 노드 자리를 쥐면 발이 어깨너비일 때 손이 정강이와 겹친다. 바는 거친 면 어디를 쥐어도 되므로 노드 대신 이 자리를 기준으로 삼는다.
    it(`손목이 쥐는 자리 1.5cm 안이다 (무게 ${load})`, () => {
      for (const p of PROGRESS) {
        pose(p, load);
        const grip = (sx) =>
          bar.position.clone().add(new Vector3(sx * GRIP_X, BAR_R + WRIST_LIFT, 0));
        expect(m.at('hand_l').distanceTo(grip(1)), `l p=${p}`).toBeLessThan(0.015);
        expect(m.at('hand_r').distanceTo(grip(-1)), `r p=${p}`).toBeLessThan(0.015);
      }
    });
  }
});

describe('데드리프트: 쥐는 자리', () => {
  it('쥐는 자리는 바 거친 면(0.18~0.52) 안이고 원판 안쪽(0.685)이다', () => {
    expect(GRIP_X).toBeGreaterThanOrEqual(0.18);
    expect(GRIP_X).toBeLessThanOrEqual(0.52);
    expect(GRIP_X).toBeLessThan(0.685);
  });

  it('두 손 간격은 45~48cm다 (어깨너비 가까이)', () => {
    pose(0, 0);
    const gap = m.at('hand_l').distanceTo(m.at('hand_r'));
    expect(gap).toBeGreaterThanOrEqual(0.45);
    expect(gap).toBeLessThanOrEqual(0.485);
  });

  // 다리를 굵기 있는 캡슐로 보고 손목 중심에서 표면까지 거리를 잰다. 손 반지름의 절반 정도는 남아야 한다.
  const surface = (pt, a, b, [ra, rb]) => {
    const ab = b.clone().sub(a);
    const t = Math.min(1, Math.max(0, pt.clone().sub(a).dot(ab) / ab.lengthSq()));
    return pt.distanceTo(a.clone().addScaledVector(ab, t)) - (ra + (rb - ra) * t);
  };
  for (const load of LOADS) {
    it(`손이 정강이와 허벅지 표면에서 2cm 이상 떨어진다 (무게 ${load})`, () => {
      for (const p of PROGRESS) {
        pose(p, load);
        for (const s of ['l', 'r']) {
          const h = m.at(`hand_${s}`);
          const thigh = surface(h, m.at(`thigh_${s}`), m.at(`calf_${s}`), LEG_R.thigh);
          const shin = surface(h, m.at(`calf_${s}`), m.at(`foot_${s}`), LEG_R.shin);
          expect(thigh, `thigh ${s} p=${p}`).toBeGreaterThanOrEqual(0.02);
          expect(shin, `shin ${s} p=${p}`).toBeGreaterThanOrEqual(0.02);
        }
      }
    });
  }
});

describe('데드리프트: 중립 등', () => {
  for (const load of LOADS) {
    it(`등 말림이 4도 이하다 (무게 ${load})`, () => {
      for (const p of PROGRESS) {
        pose(p, load);
        const flex = spineFlexion(m) - rest.flex;
        expect(Math.abs(flex), `p=${p}`).toBeLessThanOrEqual(4);
      }
    });
  }

  it('락아웃의 상체 숙임은 ±5도 안이다', () => {
    for (const load of LOADS) {
      pose(1, load);
      expect(Math.abs(trunkLean(m) - rest.lean)).toBeLessThanOrEqual(5);
    }
  });

  it('시작에서는 상체가 45~58도 숙고, 정강이는 거의 수직이다', () => {
    pose(0, 0);
    expect(trunkLean(m) - rest.lean).toBeGreaterThan(45);
    expect(trunkLean(m) - rest.lean).toBeLessThan(58);
    const knee = m.at('calf_l');
    const ankle = m.at('foot_l');
    const shin = Math.atan2(knee.z - ankle.z, knee.y - ankle.y) * (180 / Math.PI);
    expect(Math.abs(shin)).toBeLessThan(15);
  });
});

// 무릎 굽힘(도): 넓적다리와 정강이가 이루는 각이 곧게 선 것에서 얼마나 접혔는가
const kneeFlex = () => {
  const hip = m.at('thigh_l');
  const knee = m.at('calf_l');
  const ankle = m.at('foot_l');
  return 180 - hip.clone().sub(knee).angleTo(ankle.clone().sub(knee)) * (180 / Math.PI);
};

describe('데드리프트: 무릎 펴짐', () => {
  for (const load of LOADS) {
    it(`무릎은 올라가는 동안 다시 접히지 않고(0.3도 안) 급하게 꺾이지 않는다 (무게 ${load})`, () => {
      let prev = Infinity;
      let worst = 0;
      for (let i = 0; i <= 200; i += 1) {
        pose(i / 200, load);
        const flex = kneeFlex();
        expect(flex, `p=${i / 200}`).toBeLessThanOrEqual(prev + 0.3);
        if (i > 0) worst = Math.max(worst, prev - flex);
        prev = flex;
      }
      // 한 걸음(0.005)에 2도 넘게 펴지면 락아웃 직전에 급하게 접히는 모양이다
      expect(worst).toBeLessThan(2);
    });
  }
});

describe('데드리프트: 바 경로', () => {
  it('바는 바닥(0.225)에서 시작하고 한 번도 내려가지 않는다', () => {
    pose(0, 0);
    expect(bar.position.y).toBeCloseTo(0.225, 6);
    let prev = -Infinity;
    for (const p of PROGRESS) {
      pose(p, 0);
      expect(bar.position.y, `p=${p}`).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = bar.position.y;
    }
  });

  it('바는 올라가는 동안 뒤로 물러나지 않는다 (키 사이 보간은 몸에 스쳐 오르는 3cm 안)', () => {
    let prev = -Infinity;
    for (const p of PROGRESS) {
      pose(p, 0.5);
      expect(bar.position.z, `p=${p}`).toBeGreaterThanOrEqual(prev - 0.005);
      prev = bar.position.z;
    }
  });

  it('바는 거의 수직으로 올라온다: 진행 내내 뒤로 5mm 넘게 물러나지 않고 앞으로도 10cm 안이다', () => {
    for (const load of LOADS) {
      let peak = -Infinity;
      let first = null;
      for (let i = 0; i <= 200; i += 1) {
        pose(i / 200, load);
        const z = bar.position.z;
        first ??= z;
        peak = Math.max(peak, z);
        expect(peak - z, `load=${load} p=${i / 200}`).toBeLessThanOrEqual(0.005);
        expect(z - first, `load=${load} p=${i / 200}`).toBeLessThan(0.1);
      }
    }
  });

  it('바는 정강이와 허벅지를 뚫지 않는다', () => {
    for (const load of LOADS) {
      for (const p of PROGRESS) {
        pose(p, load);
        const hip = m.at('thigh_l');
        const knee = m.at('calf_l');
        const ankle = m.at('foot_l');
        const bp = bar.position;
        // 반지름은 가장 가는 값(무릎 쪽)으로 보수적으로 잡는다
        expect(dist2D(bp, knee, ankle), `shin p=${p}`).toBeGreaterThanOrEqual(0.04 + BAR_R - 0.005);
        expect(dist2D(bp, hip, knee), `thigh p=${p}`).toBeGreaterThanOrEqual(0.085 + BAR_R - 0.005);
      }
    }
  });

  it('락아웃에서 바가 허벅지 중심선보다 허벅지 반지름 + 바 반지름 이상 떨어져 있다', () => {
    for (const load of LOADS) {
      pose(1, load);
      const d = dist2D(bar.position, m.at('thigh_l'), m.at('calf_l'));
      expect(d).toBeGreaterThanOrEqual(THIGH_R + BAR_R);
    }
  });

  it('락아웃에서 바가 허벅지 앞에 붙어 있다 (5cm 안)', () => {
    pose(1, 0);
    const d = dist2D(bar.position, m.at('thigh_l'), m.at('calf_l'));
    expect(d).toBeLessThan(THIGH_R + BAR_R + 0.05);
  });
});

describe('데드리프트: 발과 손 너비', () => {
  it('발 간격은 어깨너비의 95~105%다', () => {
    pose(0, 0);
    const feet = Math.abs(m.at('foot_l').x - m.at('foot_r').x);
    const shoulders = Math.abs(m.at('upperarm_l').x - m.at('upperarm_r').x);
    expect(feet / shoulders).toBeGreaterThanOrEqual(0.95);
    expect(feet / shoulders).toBeLessThanOrEqual(1.05);
  });

  it('손은 어깨보다 바깥, 다리 바깥쪽을 쥔다', () => {
    for (const p of PROGRESS) {
      pose(p, 0);
      expect(Math.abs(m.at('hand_l').x)).toBeGreaterThan(Math.abs(m.at('foot_l').x));
      expect(Math.abs(m.at('hand_l').x)).toBeGreaterThan(Math.abs(m.at('upperarm_l').x));
    }
  });

  it('발 간격은 진행 내내 같다', () => {
    pose(0, 0);
    const a = m.at('foot_l').x;
    pose(0.6, 1);
    expect(m.at('foot_l').x).toBeCloseTo(a, 3);
  });
});

describe('데드리프트: 되돌려 내리기와 키', () => {
  it('같은 진행과 시간이면 같은 자세다 (무작위, 시계 없음)', () => {
    pose(0.5, 1);
    const a = m.at('hand_l').clone();
    pose(0.5, 1);
    expect(m.at('hand_l').distanceTo(a)).toBeLessThan(1e-9);
  });

  it('구한 상체 숙임은 키의 예상값에서 25도 넘게 벗어나지 않는다', () => {
    for (const k of DEADLIFT_KEYS) {
      const lean = pose(k.p, 0);
      expect(Math.abs(lean - k.lean), `p=${k.p}`).toBeLessThan(25);
    }
  });
});
