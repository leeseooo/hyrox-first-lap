import { describe, expect, it } from 'vitest';
import { PEOPLE } from '../../data/people.js';
import { bodyDims } from './dims.js';
import { BASE_POSES, PoseBuf } from './poses.js';
import { BOX_POSES, registerBoxPoses, restPose, sitTypePose, squatPose } from './poses-box.js';

const ctxOf = (spec, over = {}) => ({
  t: 3.1,
  dt: 1 / 60,
  d: bodyDims(spec),
  phase: 0,
  speed: 0,
  gait: spec.gait,
  talk: 0,
  wave: 0,
  blink: 0,
  seed: 1,
  u: 0,
  ...over,
});

const run = (fn, spec, over) => {
  const buf = new PoseBuf();
  fn(buf, ctxOf(spec, over));
  return buf;
};

const allFinite = (buf) => {
  for (const m of [buf.rot, buf.pos, buf.scl]) {
    for (const v of m.values()) for (const n of v) if (!Number.isFinite(n)) return false;
  }
  return true;
};

describe('박스 동작 등록', () => {
  it('registerBoxPoses 는 여러 번 불러도 같은 동작을 넣는다', () => {
    registerBoxPoses();
    registerBoxPoses();
    for (const [name, fn] of Object.entries(BOX_POSES)) expect(BASE_POSES[name]).toBe(fn);
    expect(Object.keys(BOX_POSES).sort()).toEqual(['rest', 'sitType', 'squat']);
  });
});

describe('박스 동작 값', () => {
  const fns = { squatPose, restPose, sitTypePose };

  for (const spec of PEOPLE) {
    it(`${spec.id}: 모든 동작이 한 바퀴 내내 유한한 값을 낸다`, () => {
      for (const fn of Object.values(fns)) {
        for (let i = 0; i <= 20; i += 1) {
          expect(allFinite(run(fn, spec, { u: i / 20, t: i * 0.37 }))).toBe(true);
        }
      }
    });
  }

  it('스쿼트: 앉을 때 골반이 내려가고 무릎이 접히며, 선 자세로 돌아온다', () => {
    const spec = PEOPLE[0];
    const stand = run(squatPose, spec, { u: 0.9 });
    const low = run(squatPose, spec, { u: 0.35 });
    expect(low.pos.get('pelvis')[1]).toBeLessThan(stand.pos.get('pelvis')[1] - 0.25);
    expect(low.rot.get('kneeL')[0]).toBeGreaterThan(1.2);
    expect(stand.rot.get('kneeL')[0]).toBeLessThan(0.3);
    // 골반이 뒤로 빠져 발이 제자리다
    expect(low.pos.get('pelvis')[2]).toBeLessThan(-0.1);
  });

  it('스쿼트: 공을 던질 때 두 팔이 머리 위로 올라간다', () => {
    const spec = PEOPLE[0];
    const chest = run(squatPose, spec, { u: 0.2 });
    const top = run(squatPose, spec, { u: 0.62 });
    expect(top.rot.get('shoulderR')[0]).toBeLessThan(chest.rot.get('shoulderR')[0] - 1.5);
    expect(top.rot.get('shoulderL')[0]).toBeLessThan(-2.4);
  });

  it('앉아 타자: 골반이 의자 높이까지 내려가고 허벅지가 앞을 향한다', () => {
    const spec = PEOPLE[3];
    const buf = run(sitTypePose, spec);
    const d = bodyDims(spec);
    expect(d.hipY + buf.pos.get('pelvis')[1]).toBeCloseTo(0.52, 2);
    expect(buf.rot.get('hipL')[0]).toBeLessThan(-1.3);
    expect(buf.rot.get('kneeL')[0]).toBeGreaterThan(1.3);
  });

  it('타자 치는 손가락은 시간에 따라 움직인다', () => {
    const a = run(sitTypePose, PEOPLE[3], { t: 1 }).rot.get('fingersL')[0];
    const b = run(sitTypePose, PEOPLE[3], { t: 1.07 }).rot.get('fingersL')[0];
    expect(a).not.toBeCloseTo(b, 3);
  });
});
