import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeFixtureTown } from './fixture.js';
import { pointInPolygon, isExempt } from './grid.js';
import {
  GYM_PROMPT,
  HOME_PROMPT,
  GRID_CELL,
  installTownData,
  makeTownPlace,
  uninstallTownData,
} from './town-place.js';
import { PLACES, collidersOf, getPlace } from '../map.js';
import {
  SPEED_RUN,
  SPEED_WALK,
  WALKER_R,
  collidesAt,
  resolveCircle,
  stepWalker,
} from '../movement.js';
import { arriveFromGym, createWorld, nearestDoor, stepWorld, teleportWorld } from '../world.js';

// 결정적인 난수(시험이 매번 같은 값을 보게)
function rng(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const data = makeFixtureTown();
const place = makeTownPlace(data);
const linear = place.grid.colliders;
const { bounds } = place;

describe('실제 동네 장소 만들기', () => {
  it('장소 모양이 기존 약속(스폰, 문, 경계)을 따른다', () => {
    expect(place.id).toBe('town');
    expect(place.defaultSpawn).toBe('home-door');
    expect(Object.keys(place.spawns).sort()).toEqual(['gym-door', 'home-door']);
    expect(place.doors.map((d) => d.id)).toEqual(['town-home-door', 'town-gym-door']);
    expect(place.real).toBe(data);
    expect(place.grid.cell).toBe(GRID_CELL);
    expect(place.grid.colliders.length).toBe(data.buildings.length);
  });

  it('집 문은 집 안으로, 박스 문은 박스 장면으로 보낸다', () => {
    const [home, gym] = place.doors;
    expect(home.to).toEqual({ place: 'home', spawn: 'door' });
    expect(home.prompt).toBe(HOME_PROMPT);
    expect(gym.to).toEqual({ gym: true });
    expect(gym.prompt).toBe(GYM_PROMPT);
    expect(gym.prompt).toContain('지하 계단');
  });

  it('스폰은 충돌 밖이고 어느 문의 반경에도 들지 않는다', () => {
    for (const s of Object.values(place.spawns)) {
      expect(collidesAt(s.x, s.z, WALKER_R, linear, bounds)).toBe(false);
      for (const d of place.doors) expect(Math.hypot(s.x - d.x, s.z - d.z)).toBeGreaterThan(d.r);
    }
  });

  it('문 중심에 서도 걸리지 않고 문에 닿는다', () => {
    for (const d of place.doors) {
      expect(collidesAt(d.x, d.z, WALKER_R, linear, bounds)).toBe(false);
    }
  });

  it('건물 안쪽 점은 막히고 노출된 자리(문, 스폰)만 열린다', () => {
    const apt = data.buildings.find((b) => b.id === 'b-apt');
    const cx = apt.pts.reduce((s, p) => s + p[0], 0) / apt.pts.length;
    const cz = apt.pts.reduce((s, p) => s + p[1], 0) / apt.pts.length;
    expect(collidesAt(cx, cz, WALKER_R, linear, bounds)).toBe(true);
    const gymB = linear.find((c) => c.id === 'b-gym');
    expect(gymB.exempt?.length).toBeGreaterThan(0);
  });

  it('데이터에 실제 좌표 표기가 없는 시험 데이터를 쓴다', () => {
    expect(data.gym.estimated).toBe(true);
  });
});

describe('격자와 선형 검사가 같다', () => {
  it('무작위 600곳에서 밀어내기 결과가 같다', () => {
    const rand = rng(7);
    for (let i = 0; i < 600; i += 1) {
      const x = bounds.minX + rand() * (bounds.maxX - bounds.minX);
      const z = bounds.minZ + rand() * (bounds.maxZ - bounds.minZ);
      const a = resolveCircle(x, z, WALKER_R, place.grid, bounds);
      const b = resolveCircle(x, z, WALKER_R, linear, bounds);
      expect(a.x).toBeCloseTo(b.x, 9);
      expect(a.z).toBeCloseTo(b.z, 9);
      expect(collidesAt(x, z, WALKER_R, place.grid, bounds)).toBe(
        collidesAt(x, z, WALKER_R, linear, bounds),
      );
    }
  });

  it('건물 가장자리 가까이(0~2 m)의 무작위 점에서도 같다', () => {
    const rand = rng(11);
    let hits = 0;
    for (let i = 0; i < 400; i += 1) {
      const b = data.buildings[Math.floor(rand() * data.buildings.length)];
      const p = b.pts[Math.floor(rand() * b.pts.length)];
      const x = p[0] + (rand() - 0.5) * 4;
      const z = p[1] + (rand() - 0.5) * 4;
      const a = resolveCircle(x, z, WALKER_R, place.grid, bounds);
      const c = resolveCircle(x, z, WALKER_R, linear, bounds);
      if (a.x !== x || a.z !== z) hits += 1;
      expect(a).toEqual(c);
    }
    expect(hits).toBeGreaterThan(50);
  });

  it('무작위 걷기 한 판의 자취가 같다', () => {
    const rand = rng(21);
    const a = { x: 0, z: 0, yaw: 0, speed: 0, moving: false, walkPhase: 0, steps: 0 };
    const b = { ...a };
    let dir = { x: 1, z: 0 };
    for (let i = 0; i < 4000; i += 1) {
      if (i % 40 === 0) {
        dir = { x: Math.floor(rand() * 3) - 1, z: Math.floor(rand() * 3) - 1 };
      }
      stepWalker(a, dir, place.grid, bounds, 1 / 60, i % 200 > 100);
      stepWalker(b, dir, linear, bounds, 1 / 60, i % 200 > 100);
      expect(a.x).toBeCloseTo(b.x, 9);
      expect(a.z).toBeCloseTo(b.z, 9);
    }
  });
});

describe('건물에 들어가지 못한다', () => {
  it('무작위로 뛰고 걸어 6만 걸음을 돌아도 건물 안에 서지 않는다', () => {
    const rand = rng(99);
    const w = { x: 0, z: 0, yaw: 0, speed: 0, moving: false, walkPhase: 0, steps: 0 };
    let dir = { x: 0, z: -1 };
    let inside = 0;
    for (let i = 0; i < 60000; i += 1) {
      if (i % 30 === 0) dir = { x: Math.floor(rand() * 3) - 1, z: Math.floor(rand() * 3) - 1 };
      stepWalker(w, dir, place.grid, bounds, 1 / 60, rand() < 0.5);
      for (const c of linear) {
        if (c.exempt && isExempt(c, w.x, w.z)) continue;
        if (pointInPolygon(w.x, w.z, c.pts)) inside += 1;
      }
      expect(w.x).toBeGreaterThanOrEqual(bounds.minX);
      expect(w.x).toBeLessThanOrEqual(bounds.maxX);
      expect(w.z).toBeGreaterThanOrEqual(bounds.minZ);
      expect(w.z).toBeLessThanOrEqual(bounds.maxZ);
    }
    expect(inside).toBe(0);
  });

  it('건물 옆 벽을 따라 미끄러진다(막혀서 멈추지 않는다)', () => {
    // 상가 아래쪽 벽을 위로 밀면서 동쪽으로 걷는다
    const shop = data.buildings.find((b) => b.id === 'b-shop1');
    const zs = Math.max(...shop.pts.map((p) => p[1]));
    const xs = Math.min(...shop.pts.map((p) => p[0]));
    const w = {
      x: xs + 2,
      z: zs + WALKER_R + 0.01,
      yaw: 0,
      speed: 0,
      moving: false,
      walkPhase: 0,
      steps: 0,
    };
    const x0 = w.x;
    for (let i = 0; i < 60; i += 1) stepWalker(w, { x: 1, z: -1 }, place.grid, bounds, 1 / 60);
    expect(w.x).toBeGreaterThan(x0 + 1);
    expect(w.z).toBeGreaterThanOrEqual(zs + WALKER_R - 1e-6);
  });
});

describe('걷기와 뛰기', () => {
  it('걸으면 2.8 m/s, Shift 로 뛰면 5.5 m/s', () => {
    const w = createWorld({ place: 'home' });
    expect(w.running).toBe(false);
    // 평지(동네 안 빈 곳)에서 시험한다
    const t = { x: -40, z: 30, yaw: 0, speed: 0, moving: false, walkPhase: 0, steps: 0 };
    for (let i = 0; i < 30; i += 1) stepWalker(t, { x: 1, z: 0 }, place.grid, bounds, 1 / 60);
    expect(t.speed).toBeCloseTo(SPEED_WALK, 5);
    expect(t.running).toBe(false);
    for (let i = 0; i < 30; i += 1) stepWalker(t, { x: 1, z: 0 }, place.grid, bounds, 1 / 60, true);
    expect(t.speed).toBeCloseTo(SPEED_RUN, 5);
    expect(t.running).toBe(true);
  });

  it('서 있으면 Shift 를 눌러도 뛰지 않고 대각선도 더 빠르지 않다', () => {
    const t = { x: -40, z: 30, yaw: 0, speed: 0, moving: false, walkPhase: 0, steps: 0 };
    stepWalker(t, { x: 0, z: 0 }, place.grid, bounds, 1 / 60, true);
    expect(t.running).toBe(false);
    for (let i = 0; i < 30; i += 1) stepWalker(t, { x: 1, z: 1 }, place.grid, bounds, 1 / 60, true);
    expect(t.speed).toBeCloseTo(SPEED_RUN, 5);
  });

  it('뛸 때 걸음 주기가 더 느리게 돈다(보폭이 길다)', () => {
    const a = { x: -40, z: 30, yaw: 0, speed: 0, moving: false, walkPhase: 0, steps: 0 };
    const b = { ...a };
    for (let i = 0; i < 20; i += 1) {
      stepWalker(a, { x: 1, z: 0 }, place.grid, bounds, 1 / 60, false);
      stepWalker(b, { x: 1, z: 0 }, place.grid, bounds, 1 / 60, true);
    }
    // 같은 걸음 수에서 뛴 거리는 늘어도 걸음 주기 한 바퀴당 거리가 길다
    expect(b.steps).toBeGreaterThan(a.steps * 1.8);
  });
});

describe('설치와 되돌리기', () => {
  beforeAll(() => {
    installTownData(data);
  });
  afterAll(() => {
    uninstallTownData();
  });

  it('PLACES.town 이 실제 동네가 되고 충돌은 격자로 돌려준다', () => {
    expect(PLACES.town.real).toBe(data);
    expect(collidersOf('town')).toBe(PLACES.town.grid);
    expect(getPlace('town').guideIndex).toBeTruthy();
  });

  it('집 문(동네)에서 E 로 집에 들어가고, 집을 나오면 집 스폰에 선다', () => {
    const w = createWorld({ place: 'town' });
    expect(w.x).toBe(data.home.x);
    const door = PLACES.town.doors[0];
    teleportWorld(w, door.x, door.z);
    expect(w.near).toBe(door);
    const ev = stepWorld(w, { interact: true }, 1 / 60);
    expect(ev).toEqual([{ type: 'travel', from: 'town', to: 'home', spawn: 'door' }]);
    expect(w.place).toBe('home');
    // 집 현관에서 나가면 동네 집 문 앞 스폰
    const homeDoor = PLACES.home.doors.find((d) => d.to.place === 'town');
    teleportWorld(w, homeDoor.x, homeDoor.z);
    const out = stepWorld(w, { interact: true }, 1 / 60);
    expect(out[0]).toMatchObject({ type: 'travel', to: 'town' });
    expect(w.x).toBeCloseTo(data.home.x, 6);
    expect(w.z).toBeCloseTo(data.home.z, 6);
  });

  it('박스에서 나오면 박스 문 앞 스폰에 서고 문에는 닿지 않는다', () => {
    const w = createWorld({ place: 'town' });
    arriveFromGym(w);
    expect(w.x).toBe(data.gym.x);
    expect(w.z).toBe(data.gym.z);
    expect(nearestDoor('town', w.x, w.z)).toBeNull();
  });

  it('박스 문 앞에서 E 는 enterGym 이다', () => {
    const w = createWorld({ place: 'town' });
    const door = PLACES.town.doors[1];
    teleportWorld(w, door.x, door.z);
    expect(w.near).toBe(door);
    expect(stepWorld(w, { interact: true }, 1 / 60)).toEqual([{ type: 'enterGym' }]);
  });

  it('이정표 값이 실제 동네에서만 따라붙는다', () => {
    expect(createWorld({ place: 'town' }).guide).toBeTruthy();
    expect(createWorld({ place: 'home' }).guide).toBeNull();
  });

  it('teleportWorld 는 건물 안과 범위 밖을 걸을 수 있는 곳으로 밀어낸다', () => {
    const w = createWorld({ place: 'town' });
    teleportWorld(w, 9999, 9999);
    expect(w.x).toBeLessThanOrEqual(bounds.maxX);
    expect(collidesAt(w.x, w.z, WALKER_R, collidersOf('town'), bounds)).toBe(false);
    const apt = data.buildings.find((b) => b.id === 'b-apt');
    const cx = apt.pts.reduce((s, p) => s + p[0], 0) / apt.pts.length;
    const cz = apt.pts.reduce((s, p) => s + p[1], 0) / apt.pts.length;
    teleportWorld(w, cx, cz);
    expect(collidesAt(w.x, w.z, WALKER_R, collidersOf('town'), bounds)).toBe(false);
  });
});

describe('안내 선을 따라 걷는 봇', () => {
  beforeAll(() => {
    installTownData(data);
  });
  afterAll(() => {
    uninstallTownData();
  });

  // 목표 점 쪽으로 8방향 키를 누른다(대각선은 두 키를 함께)
  function keysToward(w, tx, tz) {
    const dx = tx - w.x;
    const dz = tz - w.z;
    const a = Math.atan2(dz, dx); // x 동쪽, z 남쪽(아래)
    const step = Math.PI / 8;
    const right = Math.abs(a) < 3 * step;
    const left = Math.abs(a) > 5 * step;
    const down = a > step && a < 7 * step;
    const up = a < -step && a > -7 * step;
    return { up, down, left, right };
  }

  function followRoute(run) {
    const w = createWorld({ place: 'town' });
    const pts = data.route.pts;
    let i = 1;
    let t = 0;
    let travelled = 0;
    let px = w.x;
    let pz = w.z;
    let events = [];
    let maxOff = 0;
    while (t < 300) {
      const [tx, tz] = i < pts.length ? pts[i] : [data.gym.doorX, data.gym.doorZ];
      if (i < pts.length && Math.hypot(tx - w.x, tz - w.z) < 1.2) {
        i += 1;
        continue;
      }
      const keys = keysToward(w, tx, tz);
      const near = w.near && w.near.to.gym;
      events = stepWorld(w, { ...keys, run, interact: !!near }, 1 / 60);
      t += 1 / 60;
      travelled += Math.hypot(w.x - px, w.z - pz);
      px = w.x;
      pz = w.z;
      maxOff = Math.max(maxOff, w.guide.off);
      if (events.length) break;
    }
    return { t, events, travelled, maxOff, w };
  }

  it('집 문 앞에서 박스 문까지 걸어 enterGym 이 나온다(걷기 25~120초)', () => {
    const r = followRoute(false);
    console.log(`봇 도보 ${r.t.toFixed(1)}초, 걸은 거리 ${r.travelled.toFixed(0)} m`);
    expect(r.events).toEqual([{ type: 'enterGym' }]);
    expect(r.t).toBeGreaterThan(25);
    expect(r.t).toBeLessThan(120);
    expect(r.maxOff).toBeLessThan(6);
  });

  it('뛰면 걷기보다 훨씬 빨리 닿는다', () => {
    const walk = followRoute(false);
    const run = followRoute(true);
    console.log(`봇 달리기 ${run.t.toFixed(1)}초`);
    expect(run.events).toEqual([{ type: 'enterGym' }]);
    expect(run.t).toBeLessThan(walk.t * 0.7);
  });
});
