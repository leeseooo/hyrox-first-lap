import { describe, expect, it } from 'vitest';
import {
  collidesAt,
  normalizeAngle,
  SPEED_WALK,
  STRIDE_M,
  stepWalker,
  TURN_RATE,
  turnToward,
  WALKER_R,
} from './movement.js';

const BOUNDS = { minX: -10, maxX: 10, minZ: -10, maxZ: 10 };
const R = { x: 1, z: 0 };
const DOWN_RIGHT = { x: 1, z: 1 };

function walker(x = 0, z = 0, yaw = 0) {
  return { x, z, yaw, speed: 0, moving: false, walkPhase: 0, steps: 0 };
}

// 같은 입력을 dt 로 총 sec 초 돌린다. 매 걸음 충돌 밖인지 확인한다.
function run(w, dirAt, colliders, sec, dt, bounds = BOUNDS) {
  const n = Math.round(sec / dt);
  for (let i = 0; i < n; i += 1) {
    stepWalker(w, dirAt(i * dt), colliders, bounds, dt);
    expect(collidesAt(w.x, w.z, WALKER_R, colliders, bounds)).toBe(false);
  }
  return w;
}

describe('movement: 속도와 대각선', () => {
  it('직선은 초속 SPEED_WALK 로 간다', () => {
    const w = run(walker(), () => R, [], 1, 1 / 60);
    expect(w.x).toBeCloseTo(SPEED_WALK, 6);
    expect(w.z).toBeCloseTo(0, 9);
    expect(w.speed).toBeCloseTo(SPEED_WALK, 6);
    expect(w.moving).toBe(true);
  });

  it('대각선은 직선보다 빠르지 않다(길이 정규화)', () => {
    const d = run(walker(), () => DOWN_RIGHT, [], 1, 1 / 60);
    const s = run(walker(), () => R, [], 1, 1 / 60);
    expect(Math.hypot(d.x, d.z)).toBeLessThanOrEqual(Math.hypot(s.x, s.z) + 1e-9);
    expect(Math.hypot(d.x, d.z)).toBeCloseTo(SPEED_WALK, 6);
    expect(d.x).toBeCloseTo(d.z, 9);
  });

  it('입력이 없으면 멈추고 걸음 주기도 안 간다', () => {
    const w = walker(1, 2, 1);
    const moved = stepWalker(w, { x: 0, z: 0 }, [], BOUNDS, 1 / 60);
    expect(moved).toBe(0);
    expect([w.x, w.z, w.yaw, w.speed, w.moving, w.walkPhase]).toEqual([1, 2, 1, 0, false, 0]);
  });

  it('dt 0 이나 음수는 아무것도 바꾸지 않는다', () => {
    const w = walker();
    expect(stepWalker(w, R, [], BOUNDS, 0)).toBe(0);
    expect(stepWalker(w, R, [], BOUNDS, -1)).toBe(0);
    expect(w.x).toBe(0);
  });

  it('걸음 주기는 STRIDE_M 마다 한 바퀴, 걸은 거리는 steps 에 쌓인다', () => {
    const w = walker();
    stepWalker(w, R, [], BOUNDS, STRIDE_M / 2 / SPEED_WALK);
    expect(w.walkPhase).toBeCloseTo(0.5, 6);
    expect(w.steps).toBeCloseTo(STRIDE_M / 2, 6);
    run(w, () => R, [], 0.4, 1 / 60);
    expect(w.walkPhase).toBeGreaterThanOrEqual(0);
    expect(w.walkPhase).toBeLessThan(1);
    expect(w.steps).toBeCloseTo(STRIDE_M / 2 + 0.4 * SPEED_WALK, 4);
  });
});

describe('movement: 충돌', () => {
  const wall = [{ id: 'wall', x: 3, z: 0, w: 1, d: 20, h: 2 }]; // x 2.5 ~ 3.5

  it('벽을 뚫지 못하고 반지름만큼 떨어져 선다', () => {
    const w = run(walker(), () => R, wall, 3, 1 / 60);
    expect(w.x).toBeCloseTo(2.5 - WALKER_R, 6);
    expect(w.moving).toBe(false);
    expect(w.speed).toBeLessThan(0.01);
  });

  it('벽에 비스듬히 밀면 벽을 따라 미끄러진다(속도는 벽 방향 성분만)', () => {
    const w = run(walker(0, -5), () => DOWN_RIGHT, wall, 1, 1 / 60);
    // 먼저 벽에 닿을 때까지 가서
    run(w, () => DOWN_RIGHT, wall, 1, 1 / 60);
    const z0 = w.z;
    const x0 = w.x;
    run(w, () => DOWN_RIGHT, wall, 1, 1 / 60);
    expect(w.x).toBeCloseTo(x0, 6);
    expect(w.x).toBeCloseTo(2.5 - WALKER_R, 6);
    expect(w.z - z0).toBeCloseTo(SPEED_WALK * Math.SQRT1_2, 3);
  });

  it('dt 가 아주 커도 얇은 벽을 뚫지 않는다', () => {
    const thin = [{ id: 'thin', x: 3, z: 0, w: 0.4, d: 20, h: 2 }];
    for (const dt of [0.25, 0.5, 2, 5]) {
      const w = walker();
      stepWalker(w, R, thin, BOUNDS, dt);
      expect(w.x).toBeLessThanOrEqual(2.8 - WALKER_R + 1e-9);
      expect(collidesAt(w.x, w.z, WALKER_R, thin, BOUNDS)).toBe(false);
    }
  });

  it('상자 모서리를 정면으로 밀어도 파고들지 않는다', () => {
    const box = [{ id: 'box', x: 3, z: 0, w: 2, d: 2, h: 1 }]; // x 2~4, z -1~1
    run(walker(0, -3), () => DOWN_RIGHT, box, 3, 1 / 60);
  });

  it('상자 윗면에 비스듬히 닿으면 면을 따라 가다 모서리를 돌아 아래까지 지나간다', () => {
    const box = [{ id: 'box', x: 3, z: 0, w: 2, d: 2, h: 1 }];
    const w = run(walker(0, -3.4), () => DOWN_RIGHT, box, 6, 1 / 60);
    expect(w.z).toBeGreaterThan(1);
    expect(w.x).toBeGreaterThan(4);
  });

  it('두 박스 사이 좁은 틈(0.5 m, 반지름 0.3 보다 좁음)은 지나지 못한다', () => {
    const gap = [
      { id: 'a', x: 3, z: -3, w: 2, d: 5.75, h: 1 }, // z -5.875 ~ -0.125
      { id: 'b', x: 3, z: 3, w: 2, d: 5.75, h: 1 }, // z 0.125 ~ 5.875
    ];
    const w = run(walker(), () => R, gap, 3, 1 / 60);
    expect(w.x).toBeLessThan(2);
  });

  it('경계 밖으로 나가지 못한다', () => {
    const w = run(walker(9, 9), () => DOWN_RIGHT, [], 2, 1 / 60);
    expect(w.x).toBeCloseTo(BOUNDS.maxX - WALKER_R, 6);
    expect(w.z).toBeCloseTo(BOUNDS.maxZ - WALKER_R, 6);
    const v = run(walker(-9, -9), () => ({ x: -1, z: -1 }), [], 2, 1 / 60);
    expect(v.x).toBeCloseTo(BOUNDS.minX + WALKER_R, 6);
    expect(v.z).toBeCloseTo(BOUNDS.minZ + WALKER_R, 6);
  });

  it('충돌 속에서 시작해도 첫 걸음에 밖으로 밀려난다', () => {
    const box = [{ id: 'box', x: 0, z: 0, w: 2, d: 2, h: 1 }];
    const w = walker(0.2, 0.1);
    stepWalker(w, R, box, BOUNDS, 1 / 60);
    expect(collidesAt(w.x, w.z, WALKER_R, box, BOUNDS)).toBe(false);
  });
});

describe('movement: 방향 전환', () => {
  it('각도는 (-PI, PI] 로 맞춰진다', () => {
    expect(normalizeAngle(3 * Math.PI)).toBeCloseTo(Math.PI, 9);
    expect(normalizeAngle(-3 * Math.PI)).toBeCloseTo(Math.PI, 9);
    expect(normalizeAngle(0.5)).toBe(0.5);
    expect(normalizeAngle(-Math.PI - 0.1)).toBeCloseTo(Math.PI - 0.1, 9);
  });

  it('방향키 방향으로 몸이 돈다(위 = PI, 아래 = 0, 오른쪽 = PI/2, 왼쪽 = -PI/2)', () => {
    const cases = [
      [{ x: 0, z: -1 }, Math.PI],
      [{ x: 0, z: 1 }, 0],
      [{ x: 1, z: 0 }, Math.PI / 2],
      [{ x: -1, z: 0 }, -Math.PI / 2],
    ];
    for (const [dir, yaw] of cases) {
      const w = walker(0, 0, 0.7);
      run(w, () => dir, [], 0.5, 1 / 60);
      expect(Math.abs(normalizeAngle(w.yaw - yaw))).toBeLessThan(1e-6);
    }
  });

  it('한 걸음에 TURN_RATE * dt 보다 더 돌지 않는다', () => {
    const w = walker(0, 0, 0);
    stepWalker(w, { x: -1, z: 0 }, [], BOUNDS, 1 / 60);
    expect(Math.abs(w.yaw)).toBeCloseTo(TURN_RATE / 60, 9);
    expect(w.yaw).toBeLessThan(0); // -PI/2 쪽으로
  });

  it('최단 각도로 돈다(PI 근처를 넘을 때 0 쪽으로 크게 돌지 않는다)', () => {
    expect(turnToward(3.0, -3.0, 0.1)).toBeCloseTo(3.1, 9);
    const w = walker(0, 0, -3.0);
    stepWalker(w, { x: 0, z: -1 }, [], BOUNDS, 1 / 60); // 목표 PI(= -PI), 가까운 쪽은 -3.14 방향
    expect(Math.abs(normalizeAngle(w.yaw - Math.PI))).toBeLessThan(0.15 + 1e-9);
  });

  it('turnToward 는 목표를 넘어서 돌지 않는다', () => {
    expect(turnToward(0, 0.05, 1)).toBeCloseTo(0.05, 9);
    expect(turnToward(0, -0.05, 1)).toBeCloseTo(-0.05, 9);
  });
});

describe('movement: 프레임 분할', () => {
  const boxes = [
    { id: 'box', x: 3, z: 2, w: 2, d: 2, h: 1 },
    { id: 'wall', x: 8, z: 0, w: 1, d: 6, h: 2 },
  ];
  // 오른쪽 -> 대각선 아래(상자 모서리와 비빔) -> 오른쪽(벽에 막힘) -> 위 -> 왼쪽 위
  const schedule = (t) => {
    if (t < 0.9) return { x: 1, z: 0 };
    if (t < 2.7) return { x: 1, z: 1 };
    if (t < 4.0) return { x: 1, z: 0 };
    if (t < 4.7) return { x: 0, z: -1 };
    return { x: -1, z: -1 };
  };

  it('dt 1/30, 1/60, 1/120 으로 돌려도 같은 자리에 선다(오차 1 cm 이내)', () => {
    const end = [1 / 30, 1 / 60, 1 / 120].map((dt) => {
      const w = run(walker(0, 0), schedule, boxes, 6, dt);
      return { x: w.x, z: w.z, steps: w.steps };
    });
    for (const e of end.slice(1)) {
      expect(Math.abs(e.x - end[0].x)).toBeLessThan(0.01);
      expect(Math.abs(e.z - end[0].z)).toBeLessThan(0.01);
      expect(Math.abs(e.steps - end[0].steps)).toBeLessThan(0.02);
    }
  });

  it('큰 dt 한 번과 1/60 조각 여러 번이 같은 자리에 선다', () => {
    const a = walker();
    stepWalker(a, R, [], BOUNDS, 1);
    const b = run(walker(), () => R, [], 1, 1 / 60);
    expect(Math.abs(a.x - b.x)).toBeLessThan(0.01);
  });
});
