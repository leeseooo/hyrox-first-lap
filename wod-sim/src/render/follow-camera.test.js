import { describe, expect, it } from 'vitest';
import { CAMERA_CFG, cameraSpec, clampTarget, followCamera } from './follow-camera.js';
import { boxOf, fadeToward, segmentHitsBox } from './occlusion.js';
import { PLACES } from '../world/map.js';

const TOWN = PLACES.town.bounds;
const HOME = PLACES.home.bounds;

describe('추적 카메라 제원', () => {
  it('가로로 넓은 화면은 기본 거리다', () => {
    const s = cameraSpec(16 / 9, CAMERA_CFG.town);
    expect(s.dist).toBeCloseTo(CAMERA_CFG.town.base, 6);
  });

  it('세로 폰은 더 멀어지고 상한을 넘지 않는다', () => {
    const wide = cameraSpec(16 / 9, CAMERA_CFG.town);
    const phone = cameraSpec(390 / 844, CAMERA_CFG.town);
    expect(phone.dist).toBeGreaterThan(wide.dist);
    expect(phone.dist).toBeLessThanOrEqual(CAMERA_CFG.town.max);
  });

  it('비율이 좁을수록 거리가 줄어들지 않는다(단조)', () => {
    let prev = 0;
    for (const a of [2.2, 1.78, 1.33, 1, 0.75, 0.46]) {
      const d = cameraSpec(a, CAMERA_CFG.town).dist;
      expect(d).toBeGreaterThanOrEqual(prev);
      prev = d;
    }
  });

  it('카메라는 보는 점의 남쪽(+z) 위에 있다', () => {
    const c = followCamera(
      null,
      { x: 0, z: 0 },
      { aspect: 1.78, place: 'town', bounds: TOWN, dt: 0 },
    );
    expect(c.pos.z).toBeGreaterThan(c.tz);
    expect(c.pos.y).toBeGreaterThan(5);
  });

  it('세로 폰에서도 선수 좌우로 최소 반폭이 보인다', () => {
    const s = cameraSpec(390 / 844, CAMERA_CFG.town);
    expect(s.half).toBeGreaterThanOrEqual(CAMERA_CFG.town.minHalfW * 0.75);
  });
});

describe('경계 clamp', () => {
  it('동네 서쪽 끝(집 문 앞)에서 보는 점이 맵 밖으로 나가지 않는다', () => {
    const spec = cameraSpec(16 / 9, CAMERA_CFG.town);
    const t = clampTarget(-21, 0, spec, TOWN);
    expect(t.x).toBeGreaterThan(TOWN.minX);
    expect(t.x - spec.half * 0.85).toBeGreaterThanOrEqual(TOWN.minX - 1e-9);
  });

  it('동네 북쪽과 남쪽 끝에서도 안쪽으로 당긴다', () => {
    const spec = cameraSpec(16 / 9, CAMERA_CFG.town);
    expect(clampTarget(0, -14.5, spec, TOWN).z).toBeGreaterThan(-14.5);
    expect(clampTarget(0, 14.5, spec, TOWN).z).toBeLessThan(14.5);
  });

  it('맵 안쪽 가운데에서는 선수를 그대로 따라간다', () => {
    const spec = cameraSpec(16 / 9, CAMERA_CFG.town);
    const t = clampTarget(2, 1, spec, TOWN);
    expect(t).toEqual({ x: 2, z: 1 });
  });

  it('화면이 맵보다 넓은 집 안에서는 보는 점이 맵 가운데에 고정된다', () => {
    const spec = cameraSpec(16 / 9, CAMERA_CFG.home);
    const a = clampTarget(-2.5, -2, spec, HOME);
    const b = clampTarget(2.5, 2, spec, HOME);
    expect(a.x).toBeCloseTo(b.x, 6);
    expect(a.x).toBeCloseTo((HOME.minX + HOME.maxX) / 2, 6);
  });
});

describe('따라가기', () => {
  const base = { aspect: 1.78, place: 'town', bounds: TOWN };

  it('처음(prev 없음)은 바로 붙는다', () => {
    const c = followCamera(null, { x: 5, z: 0 }, { ...base, dt: 0.016 });
    expect(c.tx).toBeCloseTo(5, 6);
  });

  it('박스는 pad 덕에 뒤쪽 벽 가까이 가면 보는 점이 더 북쪽까지 간다', () => {
    const b = PLACES.box.bounds;
    const at = { x: 1.35, z: -2 };
    const withPad = followCamera(null, at, { aspect: 1.78, place: 'box', bounds: b, dt: 0 });
    const noPad = clampTarget(
      at.x,
      at.z + CAMERA_CFG.box.shiftZ,
      cameraSpec(1.78, CAMERA_CFG.box),
      b,
    );
    expect(CAMERA_CFG.box.pad).toBeGreaterThan(0);
    expect(withPad.tz).toBeLessThan(noPad.z);
  });

  it('선수가 움직이면 한 걸음에는 일부만 따라가고 계속하면 붙는다', () => {
    let c = followCamera(null, { x: 0, z: 0 }, { ...base, dt: 0 });
    const goalX = 6;
    c = followCamera(c, { x: goalX, z: 0 }, { ...base, dt: 1 / 60 });
    expect(c.tx).toBeGreaterThan(0);
    expect(c.tx).toBeLessThan(goalX);
    for (let i = 0; i < 300; i += 1)
      c = followCamera(c, { x: goalX, z: 0 }, { ...base, dt: 1 / 60 });
    expect(c.tx).toBeCloseTo(goalX, 2);
  });

  it('dt 가 크면 한 번에 거의 다 붙고 넘치지는 않는다', () => {
    let c = followCamera(null, { x: 0, z: 0 }, { ...base, dt: 0 });
    c = followCamera(c, { x: 4, z: 0 }, { ...base, dt: 5 });
    expect(c.tx).toBeLessThanOrEqual(4 + 1e-9);
    expect(c.tx).toBeGreaterThan(3.9);
  });

  it('같은 시간을 잘게 나눠도 크게 다르지 않다(프레임 속도에 덜 민감)', () => {
    const a0 = followCamera(null, { x: 0, z: 0 }, { ...base, dt: 0 });
    let a = a0;
    for (let i = 0; i < 60; i += 1) a = followCamera(a, { x: 6, z: 0 }, { ...base, dt: 1 / 60 });
    let b = a0;
    for (let i = 0; i < 30; i += 1) b = followCamera(b, { x: 6, z: 0 }, { ...base, dt: 1 / 30 });
    expect(a.tx).toBeCloseTo(b.tx, 6);
  });

  it('집 문 앞과 박스 문 앞 모두에서 보는 점이 맵 안이다', () => {
    for (const name of ['home-door', 'gym-door']) {
      const s = PLACES.town.spawns[name];
      const c = followCamera(null, s, { ...base, dt: 0 });
      expect(c.tx).toBeGreaterThan(TOWN.minX);
      expect(c.tx).toBeLessThan(TOWN.maxX);
      expect(c.tz).toBeGreaterThan(TOWN.minZ);
      expect(c.tz).toBeLessThan(TOWN.maxZ);
    }
  });
});

describe('가림 판정', () => {
  const house = boxOf({ x: 0, z: 0, w: 4, d: 4, h: 4 });

  it('선분이 상자를 지나면 가린다', () => {
    expect(segmentHitsBox({ x: 0, y: 8, z: 8 }, { x: 0, y: 1, z: -4 }, house)).toBe(true);
  });

  it('상자 위로 지나가면 가리지 않는다', () => {
    expect(segmentHitsBox({ x: 0, y: 12, z: 8 }, { x: 0, y: 6, z: -4 }, house)).toBe(false);
  });

  it('옆으로 비켜 가면 가리지 않는다', () => {
    expect(segmentHitsBox({ x: 6, y: 8, z: 8 }, { x: 6, y: 1, z: -4 }, house)).toBe(false);
  });

  it('선분이 상자에 닿기 전에 끝나면 가리지 않는다', () => {
    expect(segmentHitsBox({ x: 0, y: 4.5, z: 8 }, { x: 0, y: 3, z: 3 }, house)).toBe(false);
  });

  it('투명도는 목표로 부드럽게 다가가고 넘치지 않는다', () => {
    let v = 1;
    for (let i = 0; i < 6; i += 1) {
      const next = fadeToward(v, 0.25, 1 / 60);
      expect(next).toBeLessThan(v);
      expect(next).toBeGreaterThanOrEqual(0.25);
      v = next;
    }
    expect(fadeToward(1, 0.25, 10)).toBeCloseTo(0.25, 3);
  });

  it('남쪽 줄 건물(박스)이 문 앞의 선수를 가린다', () => {
    const gym = PLACES.town.colliders.find((c) => c.id === 'gym');
    const door = PLACES.town.doors.find((d) => d.to.gym);
    const cam = followCamera(null, door, { aspect: 1.78, place: 'town', bounds: TOWN, dt: 0 });
    const head = { x: door.x, y: 1.0, z: door.z };
    expect(segmentHitsBox(cam.pos, head, boxOf(gym))).toBe(true);
  });
});
