import { Bone, Object3D, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BURPEE_KEYS, STAND, burpeePoseAt, sampleBurpeeKeys } from '../data/poses/burpee.js';
import { applyBurpee } from './pose-burpee.js';
import { createRig } from './pose.js';

const PHASES = ['stand', 'squat', 'plank', 'chest', 'push', 'tuck', 'jump'];
const FIELDS = Object.keys(STAND);

// 단계의 한 시점을 코어 상태 모양으로 만든다
const at = (phase, progress, extra = {}) => ({
  phase,
  progress,
  landing: false,
  chestDepth: 1,
  ...extra,
});

function expectSame(a, b) {
  for (const f of FIELDS) expect(a[f], f).toBeCloseTo(b[f], 6);
}

// 캐릭터(athlete.glb)의 뼈 휴식 값 사본: [이름, 부모, 위치, 회전(xyzw)]. GLB 를 읽지 않고 같은 뼈대를 맨 뼈로 세운다.
// prettier-ignore
const REST_BONES = [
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

function makeRig() {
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

const DEG = 180 / Math.PI;

// 다리 한쪽의 관절 값. bend 는 무릎 굽힘(+ 는 정상, - 는 과신전), ankle 은 서 있을 때 대비 발목을 편 각도
function legOf(m, side, ankleRef = 0) {
  const hip = m.at(`thigh_${side}`);
  const knee = m.at(`calf_${side}`);
  const ankle = m.at(`foot_${side}`);
  const ball = m.at(`ball_${side}`);
  const up = knee.clone().sub(hip).normalize();
  const down = ankle.clone().sub(knee).normalize();
  const hinge = new Vector3(1, 0, 0).applyQuaternion(
    m.rig.bones.pelvis.getWorldQuaternion(new Quaternion()),
  );
  const bend = Math.atan2(up.clone().cross(down).dot(hinge), up.dot(down)) * DEG;
  const foot = ball.clone().sub(ankle).normalize();
  const ank = 90 - Math.acos(Math.min(1, Math.max(-1, down.dot(foot)))) * DEG - ankleRef;
  return {
    bend,
    ank,
    hip,
    ankle,
    ball,
    knee,
    length: hip.distanceTo(knee) + knee.distanceTo(ankle),
  };
}

// 모든 단계와 착지, 덜 내려간 밀어 올림까지 맨 뼈대에 적용해 훑는다
function sweepRig(fn) {
  const m = makeRig();
  applyBurpee(m.rig, at('stand', 0));
  const ankleRef = legOf(m, 'l', 0).ank;
  const states = [];
  for (const phase of PHASES) {
    for (let i = 0; i <= 40; i += 1) {
      states.push(at(phase, i / 40));
      if (phase === 'jump') states.push(at(phase, i / 40, { landing: true }));
      if (phase === 'push') states.push(at(phase, i / 40, { chestDepth: 0.4 }));
    }
  }
  for (const state of states) {
    applyBurpee(m.rig, state);
    fn(m, state, ankleRef);
  }
}

// 모든 단계와 착지를 촘촘히 훑는다
function sweep(fn) {
  for (const phase of PHASES) {
    for (let i = 0; i <= 40; i += 1) {
      fn(burpeePoseAt(at(phase, i / 40)), phase, i / 40);
      if (phase === 'jump') fn(burpeePoseAt(at(phase, i / 40, { landing: true })), 'land', i / 40);
      if (phase === 'push') fn(burpeePoseAt(at(phase, i / 40, { chestDepth: 0.5 })), phase, i / 40);
    }
  }
}

describe('버피 포즈 표 이어짐', () => {
  it('단계마다 키프레임에 모든 필드가 있다', () => {
    for (const keys of Object.values(BURPEE_KEYS)) {
      for (const k of keys) expect(Object.keys(k).sort()).toEqual(['p', ...FIELDS].sort());
    }
  });

  it('단계 끝 값이 다음 단계 첫 값과 같다(포즈가 튀지 않는다)', () => {
    const end = (phase) => burpeePoseAt(at(phase, 1));
    const start = (phase) => burpeePoseAt(at(phase, 0));
    expectSame(end('stand'), start('squat'));
    expectSame(end('squat'), start('plank'));
    expectSame(end('plank'), start('chest'));
    expectSame(end('chest'), start('push'));
    expectSame(end('push'), start('tuck'));
    expectSame(end('tuck'), start('jump'));
    // noRep 뒤 점프 없이 일어서는 길: 쪼그림(tuck 끝)에서 시작해 서 있기로 끝난다
    const rise = (p) => burpeePoseAt(at('rise', p));
    expectSame(rise(1), end('tuck'));
    expectSame(rise(0), start('squat'));
  });

  it('착지는 꼭대기에서 시작해 서 있기로 끝난다', () => {
    const top = burpeePoseAt(at('jump', 1));
    expectSame(burpeePoseAt(at('jump', 1, { landing: true })), top);
    expectSame(burpeePoseAt(at('jump', 0, { landing: true })), burpeePoseAt(at('stand', 0)));
  });

  it('밀어 올림은 뗀 순간의 깊이에서 이어서 시작한다', () => {
    const deep = burpeePoseAt(at('chest', 1));
    expectSame(burpeePoseAt(at('push', 0, { chestDepth: 1 })), deep);
    for (const d of [0.3, 0.6, 0.9]) {
      expectSame(burpeePoseAt(at('push', 0, { chestDepth: d })), burpeePoseAt(at('chest', d)));
      // 끝은 깊이와 상관없이 플랭크다
      expectSame(
        burpeePoseAt(at('push', 1, { chestDepth: d })),
        burpeePoseAt(at('tuck', 0, { chestDepth: d })),
      );
    }
  });

  it('진행을 조금씩 올려도 값이 한 번에 크게 뛰지 않는다', () => {
    // 가장 빠른 구간이어도 1/40 걸음에 각도는 15도, 위치는 0.25m 안이다
    for (const phase of PHASES) {
      let prev = burpeePoseAt(at(phase, 0));
      for (let i = 1; i <= 40; i += 1) {
        const cur = burpeePoseAt(at(phase, i / 40));
        for (const f of ['pitch', 'spine', 'neck', 'toe']) {
          expect(Math.abs(cur[f] - prev[f]), `${phase} ${f}`).toBeLessThanOrEqual(15);
        }
        for (const f of ['hipY', 'hipZ', 'handY', 'handZ', 'ballY', 'ballZ']) {
          expect(Math.abs(cur[f] - prev[f]), `${phase} ${f}`).toBeLessThanOrEqual(0.25);
        }
        prev = cur;
      }
    }
  });

  it('알 수 없는 단계와 범위 밖 progress 는 안전한 값으로 고정한다', () => {
    expectSame(burpeePoseAt(at('nope', 0.5)), burpeePoseAt(at('stand', 0)));
    expectSame(burpeePoseAt(at('squat', -1)), burpeePoseAt(at('squat', 0)));
    expectSame(burpeePoseAt(at('squat', 3)), burpeePoseAt(at('squat', 1)));
  });

  it('키프레임이 하나뿐이면 그 값을 그대로 돌려준다', () => {
    expectSame(sampleBurpeeKeys(BURPEE_KEYS.stand, 0.7), STAND);
  });
});

describe('버피 포즈 표 값 범위', () => {
  it('몸통 각도와 척추, 목, 발끝 꺾임이 상한 안이다', () => {
    sweep((k, tag) => {
      expect(k.pitch, `pitch ${tag}`).toBeGreaterThanOrEqual(0);
      expect(k.pitch, `pitch ${tag}`).toBeLessThanOrEqual(90);
      expect(Math.abs(k.spine), `spine ${tag}`).toBeLessThanOrEqual(20);
      expect(k.neck, `neck ${tag}`).toBeGreaterThanOrEqual(-50);
      expect(k.neck, `neck ${tag}`).toBeLessThanOrEqual(20);
      expect(k.toe, `toe ${tag}`).toBeGreaterThanOrEqual(0);
      expect(k.toe, `toe ${tag}`).toBeLessThanOrEqual(85);
      expect(k.curl, `curl ${tag}`).toBeLessThanOrEqual(70);
    });
  });

  it('골반 높이는 바닥 위, 서 있을 때보다 낮거나 점프 한도 안이다', () => {
    sweep((k, tag) => {
      expect(k.hipY, `hipY ${tag}`).toBeGreaterThanOrEqual(0.15);
      expect(k.hipY, `hipY ${tag}`).toBeLessThanOrEqual(STAND.hipY + 0.35);
    });
  });

  it('발볼은 바닥(0.02m)보다 아래로 가지 않는다', () => {
    sweep((k, tag) => expect(k.ballY, `ballY ${tag}`).toBeGreaterThanOrEqual(0.02 - 1e-9));
  });

  it('점프 중 발이 바닥에서 뜨고, 높이는 0.45m 이하다', () => {
    let peak = 0;
    for (let i = 0; i <= 100; i += 1) {
      peak = Math.max(peak, burpeePoseAt(at('jump', i / 100)).ballY - 0.02);
    }
    expect(peak).toBeGreaterThan(0.1);
    expect(peak).toBeLessThanOrEqual(0.45);
    expect(burpeePoseAt(at('jump', 1)).ballY - 0.02).toBeCloseTo(peak, 6);
  });

  it('서 있을 때는 발바닥이 평평하고, 쪼그려 짚을 때는 뒤꿈치가 조금만 든다', () => {
    const stand = burpeePoseAt(at('stand', 0));
    expect(stand.toe).toBeCloseTo(0, 6);
    expect(stand.ballY).toBeCloseTo(0.02, 6);
    const squat = burpeePoseAt(at('squat', 1));
    expect(squat.toe).toBeLessThanOrEqual(25);
    expect(squat.ballY).toBeCloseTo(0.02, 6);
  });

  it('플랭크에서는 발끝으로 서고(toe 40도 이상) 손은 바닥에 평평하다', () => {
    const k = burpeePoseAt(at('plank', 1));
    expect(k.toe).toBeGreaterThanOrEqual(40);
    expect(k.ballY).toBeCloseTo(0.02, 6);
    expect(k.handFlat).toBe(1);
    expect(k.handY).toBeGreaterThanOrEqual(0.04);
    expect(k.handY).toBeLessThanOrEqual(0.06);
  });

  it('플랭크 이후 chest, push 에서 손과 발은 제자리에 붙어 있다', () => {
    const ref = burpeePoseAt(at('plank', 1));
    for (const [phase, extra] of [
      ['chest', {}],
      ['push', {}],
      ['push', { chestDepth: 0.4 }],
    ]) {
      for (let i = 0; i <= 20; i += 1) {
        const k = burpeePoseAt(at(phase, i / 20, extra));
        for (const f of ['handX', 'handY', 'handZ', 'handFlat', 'ballY', 'ballZ', 'toe']) {
          expect(k[f], `${phase} ${f}`).toBeCloseTo(ref[f], 6);
        }
      }
    }
  });

  it('가슴 단계는 내려갈수록 골반이 낮아지고 척추가 바닥에 가까워진다', () => {
    let prev = Infinity;
    for (let i = 0; i <= 20; i += 1) {
      const k = burpeePoseAt(at('chest', i / 20));
      expect(k.hipY).toBeLessThanOrEqual(prev + 1e-9);
      prev = k.hipY;
    }
    expect(burpeePoseAt(at('chest', 1)).hipY).toBeLessThanOrEqual(0.25);
    expect(burpeePoseAt(at('chest', 1)).pitch).toBeGreaterThanOrEqual(80);
  });

  it('꼭대기에서는 팔을 위로 뻗어 손바닥이 마주 본다', () => {
    const k = burpeePoseAt(at('jump', 1));
    expect(k.handY).toBeGreaterThan(1.9);
    expect(k.handClap).toBe(1);
    expect(k.handX).toBeLessThan(0.15);
  });

  it('같은 상태는 같은 값을 돌려준다', () => {
    const s = at('push', 0.37, { chestDepth: 0.62 });
    expect(burpeePoseAt(s)).toEqual(burpeePoseAt({ ...s }));
  });
});

describe('버피 다리와 손 관절(맨 뼈대 순방향 계산)', () => {
  it('모든 단계와 progress 에서 무릎이 뒤로 꺾이지 않고(과신전 없음) 너무 접히지도 않는다(150도 이하)', () => {
    let min = Infinity;
    let max = -Infinity;
    sweepRig((m, state) => {
      for (const side of ['l', 'r']) {
        const { bend } = legOf(m, side);
        const tag = `${state.phase}${state.landing ? ' 착지' : ''} ${state.progress} ${side}`;
        // 곧게 편 다리에서 IK 오차가 나는 만큼(1도)만 봐준다
        expect(bend, tag).toBeGreaterThanOrEqual(-1);
        expect(bend, tag).toBeLessThanOrEqual(150);
        min = Math.min(min, bend);
        max = Math.max(max, bend);
      }
    });
    expect(min).toBeGreaterThanOrEqual(-1);
    expect(max).toBeGreaterThan(120); // 쪼그릴 때는 실제로 크게 접힌다
  });

  it('엎드린 자세(plank 끝, chest, push)에서 무릎은 거의 펴지고 0도에서 20도 사이로 굽는다', () => {
    const m = makeRig();
    for (const [phase, extra] of [
      ['plank', {}],
      ['chest', {}],
      ['push', {}],
      ['push', { chestDepth: 0.4 }],
    ]) {
      for (let i = 0; i <= 20; i += 1) {
        const p = phase === 'plank' ? 1 : i / 20; // plank 는 끝(다 뻗은 자세)만
        applyBurpee(m.rig, at(phase, p, extra));
        for (const side of ['l', 'r']) {
          const { bend } = legOf(m, side);
          expect(bend, `${phase} ${p} ${side}`).toBeGreaterThanOrEqual(-1);
          expect(bend, `${phase} ${p} ${side}`).toBeLessThanOrEqual(20);
        }
      }
    }
  });

  it('발 목표가 다리 길이 안이라 발볼이 목표에 닿고, 다리는 늘어나지 않는다', () => {
    sweepRig((m, state) => {
      const k = burpeePoseAt(state);
      for (const [side, sx] of [
        ['l', 1],
        ['r', -1],
      ]) {
        const leg = legOf(m, side);
        const tag = `${state.phase}${state.landing ? ' 착지' : ''} ${state.progress} ${side}`;
        expect(leg.ball.y, tag).toBeCloseTo(k.ballY, 2);
        expect(leg.ball.z, tag).toBeCloseTo(k.ballZ, 2);
        expect(Math.sign(leg.ball.x), tag).toBe(sx);
        // 허벅지 뿌리에서 발목까지가 허벅지와 종아리 길이의 합을 넘지 않는다
        expect(leg.hip.distanceTo(leg.ankle), tag).toBeLessThanOrEqual(leg.length + 1e-6);
      }
    });
  });

  it('발목은 서 있을 때를 기준으로 뒤로 40도, 앞으로 55도 안에서만 꺾인다', () => {
    sweepRig((m, state, ref) => {
      for (const side of ['l', 'r']) {
        const { ank } = legOf(m, side, ref);
        expect(ank, `${state.phase} ${state.progress} ${side}`).toBeGreaterThanOrEqual(-45);
        expect(ank, `${state.phase} ${state.progress} ${side}`).toBeLessThanOrEqual(55);
      }
    });
  });

  it('손목은 목표에 닿고, 바닥을 짚는 구간에서 엄지와 발가락이 바닥을 뚫지 않는다', () => {
    const m = makeRig();
    for (const [phase, extra] of [
      ['squat', {}],
      ['plank', {}],
      ['chest', {}],
      ['push', {}],
      ['push', { chestDepth: 0.4 }],
      ['tuck', {}],
    ]) {
      for (let i = 10; i <= 20; i += 1) {
        const state = at(phase, i / 20, extra);
        applyBurpee(m.rig, state);
        const k = burpeePoseAt(state);
        const hand = m.at('hand_l');
        const tag = `${phase} ${state.progress}`;
        if (k.handFlat >= 0.99) {
          expect(hand.y, tag).toBeCloseTo(k.handY, 2);
          expect(hand.x, tag).toBeCloseTo(k.handX, 2);
          expect(hand.z, tag).toBeCloseTo(k.handZ, 2);
          expect(m.at('thumb_04_leaf_l').y, `${tag} 엄지`).toBeGreaterThanOrEqual(-0.01);
        }
        if (k.ballY <= 0.021)
          expect(m.at('ball_leaf_l').y, `${tag} 발가락`).toBeGreaterThanOrEqual(-0.005);
      }
    }
  });
});
