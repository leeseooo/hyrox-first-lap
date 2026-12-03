import { describe, expect, it } from 'vitest';
import { worldHudModel } from '../hud/world-model.js';
import { collidersOf, PLACES } from './map.js';
import { collidesAt, WALKER_R } from './movement.js';
import { findPath } from './pathfind.js';
import { createWorld, nearestStation, stepWorld, teleportWorld } from './world.js';

const DT = 1 / 60;
const NONE = { up: false, down: false, left: false, right: false, run: false, interact: false };
const home = PLACES.home;
const wardrobe = home.stations.find((s) => s.id === 'wardrobe');
const box = home.colliders.find((c) => c.id === 'wardrobe');
const door = home.doors[0];
const clear = (x, z) => !collidesAt(x, z, WALKER_R, collidersOf('home'), home.bounds);

describe('집 옷장 자리', () => {
  it('옷장은 충돌 상자이고 방 안에 든다', () => {
    expect(box).toBeTruthy();
    expect(box.x - box.w / 2).toBeGreaterThanOrEqual(home.bounds.minX);
    expect(box.x + box.w / 2).toBeLessThanOrEqual(home.bounds.maxX);
    expect(box.z - box.d / 2).toBeGreaterThanOrEqual(home.bounds.minZ);
  });

  it('옷장은 다른 가구와 겹치지 않는다', () => {
    const overlap = (a, b) =>
      Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.z - b.z) < (a.d + b.d) / 2;
    for (const c of home.colliders) if (c !== box) expect(overlap(box, c), c.id).toBe(false);
  });

  it('옷장은 문 앞(문 반경)을 막지 않는다', () => {
    const nearest = (x, z) =>
      Math.hypot(
        Math.max(Math.abs(door.x - x) - box.w / 2, 0),
        Math.max(Math.abs(door.z - z) - box.d / 2, 0),
      );
    expect(nearest(box.x, box.z)).toBeGreaterThan(door.r + WALKER_R);
  });

  it('스테이션 중심은 걸어 설 수 있는 빈자리이고 문과 반경이 겹치지 않는다', () => {
    expect(clear(wardrobe.x, wardrobe.z)).toBe(true);
    expect(Math.hypot(wardrobe.x - door.x, wardrobe.z - door.z)).toBeGreaterThan(
      wardrobe.r + door.r,
    );
  });

  it('스폰에서는 스테이션이 닿지 않는다(들어오자마자 안내가 뜨지 않는다)', () => {
    for (const s of Object.values(home.spawns))
      expect(Math.hypot(s.x - wardrobe.x, s.z - wardrobe.z)).toBeGreaterThan(wardrobe.r);
    expect(createWorld({ place: 'home' }).station).toBeNull();
    expect(createWorld({ place: 'home', spawn: 'door' }).station).toBeNull();
  });

  it('현관과 침대 옆 스폰에서 옷장 앞과 문까지 걸어갈 길이 있다', () => {
    for (const from of [home.spawns.door, home.spawns.bed]) {
      expect(findPath('home', from, wardrobe, { goalRadius: 0.2 }), 'wardrobe').not.toBeNull();
      expect(findPath('home', from, door), 'door').not.toBeNull();
    }
    // 옷장 앞에서도 문까지 돌아 나갈 수 있다
    expect(findPath('home', wardrobe, door)).not.toBeNull();
  });

  it('옷장 앞에 서면 station 이 잡히고 E 가 사건을 낸다', () => {
    const w = createWorld({ place: 'home' });
    teleportWorld(w, wardrobe.x, wardrobe.z);
    const ev = stepWorld(w, { ...NONE, interact: true }, DT);
    expect(w.station?.id).toBe('wardrobe');
    expect(w.near).toBeNull();
    expect(ev).toEqual([{ type: 'station', id: 'wardrobe', kind: 'wardrobe' }]);
    expect(w.place).toBe('home');
  });

  it('E 를 누르지 않으면 사건이 없다', () => {
    const w = createWorld({ place: 'home' });
    teleportWorld(w, wardrobe.x, wardrobe.z);
    expect(stepWorld(w, NONE, DT)).toEqual([]);
  });

  it('멀어지면 station 이 비고 E 는 아무 일도 없다', () => {
    const w = createWorld({ place: 'home', spawn: 'door' });
    expect(nearestStation('home', w.x, w.z)).toBeNull();
    expect(stepWorld(w, { ...NONE, interact: true }, DT).every((e) => e.type !== 'station')).toBe(
      true,
    );
  });

  it('문이 닿아 있으면 문이 먼저다(스테이션은 비고 E 는 문으로 간다)', () => {
    const fake = { id: 'fake', kind: 'wardrobe', x: door.x, z: door.z, r: 1.5, prompt: 'E 가짜' };
    home.stations.push(fake);
    try {
      const w = createWorld({ place: 'home', spawn: 'door' });
      teleportWorld(w, door.x, door.z);
      expect(w.near?.id).toBe('home-door');
      expect(w.station).toBeNull();
      const ev = stepWorld(w, { ...NONE, interact: true }, DT);
      expect(ev.map((e) => e.type)).toEqual(['travel']);
    } finally {
      home.stations.pop();
    }
  });

  it('스테이션이 없는 장소도 돈다(동네, 박스)', () => {
    expect(createWorld({ place: 'town' }).station).toBeNull();
    expect(createWorld({ place: 'box', spawn: 'entry' }).station).toBeNull();
  });
});

describe('월드 HUD 안내', () => {
  it('옷장 앞이면 "E 옷장 열기" 안내가 뜬다', () => {
    const w = createWorld({ place: 'home' });
    teleportWorld(w, wardrobe.x, wardrobe.z);
    const m = worldHudModel(w, 'world');
    expect(m.door).toEqual({ key: 'E', text: '옷장 열기' });
    expect(m.hintDim).toBe(true);
  });

  it('문 안내가 옷장 안내보다 먼저다', () => {
    const w = { place: 'home', near: door, station: wardrobe, guide: null };
    expect(worldHudModel(w, 'world').door.text).toBe('집에서 나가기');
  });

  it('아무 자리도 아니면 안내가 없다', () => {
    const w = createWorld({ place: 'home' });
    expect(worldHudModel(w, 'world').door).toBeNull();
  });
});
