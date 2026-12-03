import { describe, expect, it } from 'vitest';
import { splitDt } from '../core/clock.js';
import { collidersOf, PLACES } from './map.js';
import { collidesAt, SPEED_WALK, WALKER_R } from './movement.js';
import { findPath } from './pathfind.js';
import { arriveFromGym, createWorld, stepWorld } from './world.js';

const DT = 1 / 60;
const NONE = { up: false, down: false, left: false, right: false, interact: false };
const press = (o) => ({ ...NONE, ...o });

function walk(w, input, sec) {
  const events = [];
  for (let i = 0; i < Math.round(sec / DT); i += 1) events.push(...stepWorld(w, input, DT));
  return events;
}

// 걷는 사람의 자리가 충돌과 경계 밖인지
function isClear(placeId, x, z) {
  return !collidesAt(x, z, WALKER_R, collidersOf(placeId), PLACES[placeId].bounds);
}

const doorNamed = (placeId, id) => PLACES[placeId].doors.find((d) => d.id === id);

describe('world: 만들기', () => {
  it('기본은 집의 침대 옆에서 시작한다', () => {
    const w = createWorld();
    expect(w.place).toBe('home');
    expect(w.x).toBe(PLACES.home.spawns.bed.x);
    expect(w.z).toBe(PLACES.home.spawns.bed.z);
    expect(w.moving).toBe(false);
    expect(w.speed).toBe(0);
    expect(w.walkPhase).toBe(0);
    expect(w.steps).toBe(0);
    expect(w.near).toBeNull();
  });

  it('장소와 스폰을 고를 수 있고 모르는 이름은 던진다', () => {
    const w = createWorld({ place: 'town', spawn: 'gym-door' });
    expect([w.place, w.x, w.z]).toEqual(['town', 14, 7.5]);
    expect(createWorld({ place: 'town' }).x).toBe(PLACES.town.spawns['home-door'].x);
    expect(() => createWorld({ place: 'mars' })).toThrow();
    expect(() => createWorld({ place: 'home', spawn: 'nope' })).toThrow();
  });
});

describe('world: 방향키', () => {
  function inTown() {
    const w = createWorld({ place: 'town' });
    w.x = 0;
    w.z = 0; // 공원 줄 한가운데 빈 곳
    return w;
  }

  it('up 은 -z, down 은 +z, left 는 -x, right 는 +x', () => {
    const a = inTown();
    walk(a, press({ up: true }), 0.3);
    expect(a.z).toBeLessThan(-0.5);
    expect(Math.abs(a.x)).toBeLessThan(1e-9);
    const b = inTown();
    walk(b, press({ down: true }), 0.3);
    expect(b.z).toBeGreaterThan(0.5);
    const c = inTown();
    walk(c, press({ left: true }), 0.3);
    expect(c.x).toBeLessThan(-0.5);
    const d = inTown();
    walk(d, press({ right: true }), 0.3);
    expect(d.x).toBeGreaterThan(0.5);
  });

  it('반대 키를 같이 누르면 상쇄되고 대각선은 직선보다 빠르지 않다', () => {
    const a = inTown();
    walk(a, press({ left: true, right: true }), 0.5);
    expect(a.x).toBe(0);
    expect(a.moving).toBe(false);
    const d = inTown();
    walk(d, press({ right: true, up: true }), 1);
    expect(Math.hypot(d.x, d.z)).toBeCloseTo(SPEED_WALK, 4);
    expect(d.steps).toBeCloseTo(SPEED_WALK, 4);
    expect(d.moving).toBe(true);
    expect(d.speed).toBeCloseTo(SPEED_WALK, 4);
  });

  it('걸음 주기는 걸을수록 돈다', () => {
    const w = inTown();
    walk(w, press({ right: true }), 0.25);
    expect(w.walkPhase).toBeCloseTo(((0.25 * SPEED_WALK) / 1.4) % 1, 4);
  });

  it('입력이 비어 있어도(undefined) 던지지 않는다', () => {
    const w = inTown();
    expect(stepWorld(w, undefined, DT)).toEqual([]);
  });

  it('dt 를 1/30, 1/60, 1/120 으로 나눠 걸어도 같은 자리에 선다(1 cm 이내)', () => {
    const route = (t) => (t < 1 ? press({ right: true }) : press({ down: true, right: true }));
    const ends = [1 / 30, 1 / 60, 1 / 120].map((dt) => {
      const w = createWorld({ place: 'town', spawn: 'home-door' });
      const frames = Math.round(8 / dt);
      for (let i = 0; i < frames; i += 1) {
        for (const part of splitDt(dt)) stepWorld(w, route(i * dt), part);
      }
      return w;
    });
    for (const e of ends.slice(1)) {
      expect(Math.abs(e.x - ends[0].x)).toBeLessThan(0.01);
      expect(Math.abs(e.z - ends[0].z)).toBeLessThan(0.01);
    }
  });
});

describe('world: 문과 장소 이동', () => {
  it('문에 닿으면 near 가 문이 되고 멀어지면 null 이 된다', () => {
    const w = createWorld({ place: 'home', spawn: 'door' });
    expect(w.near).toBeNull();
    walk(w, press({ down: true }), 0.6);
    expect(w.near?.id).toBe('home-door');
    expect(w.near.prompt).toBe('E 집에서 나가기');
    walk(w, press({ up: true }), 1.0);
    expect(w.near).toBeNull();
  });

  it('닿지 않았을 때의 E 는 아무 일도 없다', () => {
    const w = createWorld();
    const x = w.x;
    expect(stepWorld(w, press({ interact: true }), DT)).toEqual([]);
    expect(w.place).toBe('home');
    expect(w.x).toBe(x);
  });

  it('닿았지만 E 를 안 누르면 이동하지 않는다', () => {
    const w = createWorld({ place: 'home', spawn: 'door' });
    walk(w, press({ down: true }), 1.0);
    expect(w.near).not.toBeNull();
    expect(w.place).toBe('home');
  });

  it('집 현관에서 E 를 누르면 동네의 집 문 앞으로 나간다', () => {
    const w = createWorld({ place: 'home', spawn: 'door' });
    walk(w, press({ down: true }), 1.0);
    const ev = stepWorld(w, press({ interact: true }), DT);
    expect(ev).toEqual([{ type: 'travel', from: 'home', to: 'town', spawn: 'home-door' }]);
    const s = PLACES.town.spawns['home-door'];
    expect([w.place, w.x, w.z, w.yaw]).toEqual(['town', s.x, s.z, s.yaw]);
    expect(w.near).toBeNull();
    expect(w.moving).toBe(false);
    expect(w.speed).toBe(0);
  });

  it('E 를 계속 눌러도 연속으로 이동하지 않는다(스폰이 문 반경 밖)', () => {
    const w = createWorld({ place: 'home', spawn: 'door' });
    walk(w, press({ down: true }), 1.0);
    const events = walk(w, press({ interact: true }), 1.0);
    expect(events.filter((e) => e.type === 'travel')).toHaveLength(1);
    expect(w.place).toBe('town');
  });

  it('동네 집 문에서 E 를 누르면 집 현관 안쪽으로 들어간다', () => {
    const w = createWorld({ place: 'town', spawn: 'home-door' });
    const door = doorNamed('town', 'town-home-door');
    w.x = door.x;
    w.z = door.z;
    const ev = stepWorld(w, press({ interact: true }), DT);
    expect(ev).toEqual([{ type: 'travel', from: 'town', to: 'home', spawn: 'door' }]);
    const s = PLACES.home.spawns.door;
    expect([w.place, w.x, w.z]).toEqual(['home', s.x, s.z]);
    expect(w.near).toBeNull();
  });

  it('박스 문에서 E 를 누르면 enterGym 사건만 나오고 위치는 그대로다', () => {
    const w = createWorld({ place: 'town', spawn: 'gym-door' });
    const door = doorNamed('town', 'town-gym-door');
    w.x = door.x;
    w.z = door.z;
    const ev = stepWorld(w, press({ interact: true }), DT);
    expect(ev).toEqual([{ type: 'enterGym' }]);
    expect(w.place).toBe('town');
    expect([w.x, w.z]).toEqual([door.x, door.z]);
    expect(w.near?.id).toBe('town-gym-door');
  });

  it('박스에서 나오면 동네 박스 문 앞 스폰으로 옮기고 문에는 닿지 않는다', () => {
    const w = createWorld({ place: 'town', spawn: 'home-door' });
    arriveFromGym(w);
    const s = PLACES.town.spawns['gym-door'];
    expect([w.place, w.x, w.z, w.yaw]).toEqual(['town', s.x, s.z, s.yaw]);
    expect(w.near).toBeNull();
    // 나오자마자 E 를 눌러도 다시 들어가지 않는다
    expect(stepWorld(w, press({ interact: true }), DT)).toEqual([]);
  });

  it('두 문이 겹쳐 닿으면 더 가까운 문이 near 가 된다', () => {
    const w = createWorld({ place: 'town', spawn: 'home-door' });
    const a = doorNamed('town', 'town-home-door');
    w.x = a.x + 0.2;
    w.z = a.z;
    stepWorld(w, NONE, DT);
    expect(w.near?.id).toBe('town-home-door');
  });
});

describe('map: 데이터 점검', () => {
  const overlapOk = new Set(); // 겹쳐도 되는 쌍("id1|id2"). 지금은 없다.

  for (const id of Object.keys(PLACES)) {
    const p = PLACES[id];
    const list = collidersOf(id);

    it(`${id}: 충돌 박스끼리 겹치지 않는다(허용 목록 ${overlapOk.size}쌍)`, () => {
      for (let i = 0; i < list.length; i += 1) {
        for (let j = i + 1; j < list.length; j += 1) {
          const a = list[i];
          const b = list[j];
          const hit =
            Math.abs(a.x - b.x) < (a.w + b.w) / 2 - 1e-9 &&
            Math.abs(a.z - b.z) < (a.d + b.d) / 2 - 1e-9;
          if (hit)
            expect(overlapOk.has(`${a.id}|${b.id}`), `${a.id} 와 ${b.id} 가 겹침`).toBe(true);
        }
      }
    });

    it(`${id}: 충돌 박스는 경계 안에 있고 id 가 겹치지 않는다`, () => {
      const ids = new Set();
      for (const c of list) {
        expect(ids.has(c.id), `중복 id ${c.id}`).toBe(false);
        ids.add(c.id);
        expect(c.x - c.w / 2).toBeGreaterThanOrEqual(p.bounds.minX - 1e-9);
        expect(c.x + c.w / 2).toBeLessThanOrEqual(p.bounds.maxX + 1e-9);
        expect(c.z - c.d / 2).toBeGreaterThanOrEqual(p.bounds.minZ - 1e-9);
        expect(c.z + c.d / 2).toBeLessThanOrEqual(p.bounds.maxZ + 1e-9);
        expect(c.w).toBeGreaterThan(0);
        expect(c.d).toBeGreaterThan(0);
        expect(c.h).toBeGreaterThan(0);
      }
    });

    it(`${id}: 모든 스폰은 충돌 밖이고 모든 문 반경 밖이다`, () => {
      expect(p.spawns[p.defaultSpawn]).toBeDefined();
      for (const [name, s] of Object.entries(p.spawns)) {
        expect(isClear(id, s.x, s.z), `스폰 ${name} 이 충돌 안`).toBe(true);
        for (const d of p.doors) {
          expect(Math.hypot(s.x - d.x, s.z - d.z), `스폰 ${name} 이 문 ${d.id} 안`).toBeGreaterThan(
            d.r,
          );
        }
      }
    });

    it(`${id}: 문 자리는 비어 있고 도착 장소와 스폰이 실제로 있다`, () => {
      for (const d of p.doors) {
        expect(isClear(id, d.x, d.z), `문 ${d.id} 가 충돌 안`).toBe(true);
        expect(d.prompt).toMatch(/^E /);
        if (d.to.gym) continue;
        expect(PLACES[d.to.place]?.spawns[d.to.spawn], `문 ${d.id} 의 도착지`).toBeDefined();
      }
    });
  }

  it('집은 약 6 x 5 m, 동네는 약 44 x 30 m 다', () => {
    const size = (b) => [b.maxX - b.minX, b.maxZ - b.minZ];
    expect(size(PLACES.home.bounds)).toEqual([6, 5]);
    expect(size(PLACES.town.bounds)).toEqual([44, 30]);
  });

  it('집에는 침대, 소파, 싱크대가 있고 요가 매트는 solid 가 아니다', () => {
    const ids = collidersOf('home').map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(['bed', 'sofa', 'sink']));
    expect(PLACES.home.props.find((q) => q.id === 'yoga-mat').solid).toBe(false);
    expect(ids).not.toContain('yoga-mat');
  });

  it('solid props 는 충돌에 들고 아닌 props 는 안 든다', () => {
    const ids = new Set(collidersOf('town').map((c) => c.id));
    for (const q of PLACES.town.props) expect(ids.has(q.id)).toBe(q.solid);
  });
});

describe('길 찾기와 도보 시간', () => {
  const { town, home } = PLACES;
  const goalOf = (d) => ({ goal: { x: d.x, z: d.z }, goalRadius: d.r * 0.9 });

  function walkSeconds(placeId, from, door) {
    const { goal, goalRadius } = goalOf(door);
    const path = findPath(placeId, from, goal, { goalRadius, knight: true });
    return path && { sec: path.length / SPEED_WALK, length: path.length };
  }

  it('동네: 집 문 앞에서 박스 문까지 갈 수 있고 도보 25~60초다', () => {
    const t = walkSeconds('town', town.spawns['home-door'], doorNamed('town', 'town-gym-door'));
    expect(t).not.toBeNull();
    expect(t.sec).toBeGreaterThanOrEqual(25);
    expect(t.sec).toBeLessThanOrEqual(60);
  });

  it('동네: 집 문 중심에서 박스 문 중심까지도 25~60초다', () => {
    const a = doorNamed('town', 'town-home-door');
    const b = doorNamed('town', 'town-gym-door');
    const path = findPath('town', a, b, { goalRadius: 0.3, knight: true });
    expect(path).not.toBeNull();
    expect(path.length / SPEED_WALK).toBeGreaterThanOrEqual(25);
    expect(path.length / SPEED_WALK).toBeLessThanOrEqual(60);
  });

  it('동네: 박스 문 앞에서 집 문까지 돌아올 수도 있다', () => {
    const t = walkSeconds('town', town.spawns['gym-door'], doorNamed('town', 'town-home-door'));
    expect(t).not.toBeNull();
    expect(t.sec).toBeGreaterThanOrEqual(25);
    expect(t.sec).toBeLessThanOrEqual(60);
  });

  it('길이 울타리로 꺾여 있다(곧장 가는 거리보다 길어야 한다)', () => {
    const a = doorNamed('town', 'town-home-door');
    const b = doorNamed('town', 'town-gym-door');
    const straight = Math.hypot(a.x - b.x, a.z - b.z);
    const t = walkSeconds('town', town.spawns['home-door'], b);
    expect(t.length).toBeGreaterThan(straight * 2.5);
  });

  it('집: 침대 옆에서 현관문까지, 현관에서 침대 옆까지 갈 수 있다', () => {
    const door = doorNamed('home', 'home-door');
    const there = walkSeconds('home', home.spawns.bed, door);
    expect(there).not.toBeNull();
    expect(there.sec).toBeLessThan(5);
    const back = findPath('home', home.spawns.door, home.spawns.bed, { goalRadius: 0.3 });
    expect(back).not.toBeNull();
  });

  it('길 찾기가 쓰는 부풀린 충돌은 실제 이동과 같은 기준이다(지나는 점마다 충돌 없음)', () => {
    const b = doorNamed('town', 'town-gym-door');
    const path = findPath('town', town.spawns['home-door'], b, { goalRadius: 0.9 });
    for (const pt of path.points) expect(isClear('town', pt.x, pt.z)).toBe(true);
  });
});
