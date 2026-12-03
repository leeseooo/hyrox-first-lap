import { describe, expect, it } from 'vitest';
import { CHAEWON, DOG_R, DUO, NPC_R, SANGHYUN, TALK } from '../data/box-npcs.js';
import { ALL_NPCS } from '../data/people.js';
import { BOX_BOUNDS, COUNTER, LANES, LANE_HALF, PLATFORM, PLATFORM_CLEAR } from './box-place.js';
import { cashewSpot } from './npc-brain.js';
import { collidersOf, PLACES } from './map.js';
import { collidesAt, WALKER_R } from './movement.js';
import { findPath } from './pathfind.js';

const box = PLACES.box;
const colliders = collidersOf('box');
const sp = (n) => box.spawns[n];

function segDist(p, a, b) {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.z - (a.z + t * dz));
}
const laneDist = (p) => Math.min(...LANES.map((l) => segDist(p, l.a, l.b)));
const platformDist = (p) => {
  const dx = Math.max(Math.abs(p.x - PLATFORM.x) - PLATFORM.half, 0);
  const dz = Math.max(Math.abs(p.z - PLATFORM.z) - PLATFORM.half, 0);
  return Math.hypot(dx, dz);
};
const npcClear = (p) => !collidesAt(p.x, p.z, NPC_R, colliders, BOX_BOUNDS);

// 선분을 0.05 m 간격으로 훑어 NPC 몸이 충돌과 길을 침범하지 않는지 본다
function segmentOk(a, b) {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.05));
  for (let i = 0; i <= n; i += 1) {
    const p = { x: a.x + ((b.x - a.x) * i) / n, z: a.z + ((b.z - a.z) * i) / n };
    if (!npcClear(p)) return false;
    if (laneDist(p) < LANE_HALF + NPC_R) return false;
    if (platformDist(p) < PLATFORM_CLEAR) return false;
  }
  return true;
}

describe('박스: 장소 데이터', () => {
  it('동네 체육관 문에서 이어지고 나가는 문은 동네의 체육관 앞으로 간다', () => {
    const exit = box.doors.find((d) => d.id === 'box-exit');
    expect(exit.to).toEqual({ place: 'town', spawn: 'gym-door' });
    expect(PLACES.town.spawns['gym-door']).toBeDefined();
    const start = box.doors.find((d) => d.to?.gym);
    expect(start.prompt).toMatch(/^E /);
  });

  it('들어온 자리와 운동 장면에서 나온 자리에서 두 문 모두에 걸어갈 수 있다', () => {
    for (const from of [sp('entry'), sp('platform')]) {
      for (const door of box.doors) {
        const path = findPath('box', from, door, { goalRadius: door.r * 0.8 });
        expect(path, `${door.id} 로 길이 없다`).not.toBeNull();
      }
    }
  });

  it('걷는 길 가운뎃선은 막히지 않고 이어진다', () => {
    for (const lane of LANES) {
      expect(findPath('box', lane.a, lane.b, { goalRadius: 0.3 })).not.toBeNull();
      const n = 40;
      for (let i = 0; i <= n; i += 1) {
        const x = lane.a.x + ((lane.b.x - lane.a.x) * i) / n;
        const z = lane.a.z + ((lane.b.z - lane.a.z) * i) / n;
        expect(collidesAt(x, z, WALKER_R, colliders, BOX_BOUNDS), `${lane.id} ${i}`).toBe(false);
      }
    }
  });

  it('운동 자리 앞(문 근처)에서 바벨 둘레를 한 바퀴 돌 수 있다', () => {
    const r = findPath('box', { x: -1.8, z: 0 }, { x: 1.8, z: 0 }, { goalRadius: 0.3 });
    expect(r).not.toBeNull();
  });
});

describe('박스: NPC 자리가 길과 운동 자리를 막지 않는다', () => {
  const spots = [];
  for (const id of DUO.ids) {
    spots.push([`${id} 일하는 자리`, DUO.stations[id].work]);
    spots.push([`${id} 쉬는 자리`, DUO.stations[id].rest]);
  }
  SANGHYUN.stops.forEach((s, i) => spots.push([`상현 멈춤 ${i}`, s]));

  for (const [name, p] of spots) {
    it(`${name}: 충돌 밖, 걷는 길 밖, 운동 자리 밖이다`, () => {
      expect(npcClear(p)).toBe(true);
      expect(laneDist(p)).toBeGreaterThanOrEqual(LANE_HALF + NPC_R);
      expect(platformDist(p)).toBeGreaterThanOrEqual(PLATFORM_CLEAR);
      for (const d of box.doors) {
        expect(Math.hypot(p.x - d.x, p.z - d.z), `${d.id} 문 앞`).toBeGreaterThan(d.r + 0.2);
      }
    });
  }

  it('승우와 정아가 자리를 바꾸는 길이 비어 있다', () => {
    for (const id of DUO.ids) {
      const s = DUO.stations[id];
      expect(segmentOk(s.work, s.rest)).toBe(true);
    }
    // 두 줄은 평행해서 서로 지나치지 않는다(NPC 둘 사이가 몸 둘레보다 넓다)
    const a = DUO.stations[DUO.ids[0]];
    const b = DUO.stations[DUO.ids[1]];
    expect(Math.abs(a.work.x - b.work.x)).toBeGreaterThan(NPC_R * 2 + 0.1);
    expect(Math.abs(a.work.x - a.rest.x)).toBeLessThan(1e-9);
    expect(Math.abs(b.work.x - b.rest.x)).toBeLessThan(1e-9);
  });

  it('상현이 걷는 구간이 모두 비어 있다', () => {
    const { stops } = SANGHYUN;
    for (let i = 0; i + 1 < stops.length; i += 1) {
      expect(segmentOk(stops[i], stops[i + 1]), `${i} -> ${i + 1}`).toBe(true);
    }
  });

  it('승우 스쿼트 자리와 정아 사이가 이야기하기 좋은 거리다', () => {
    const s = DUO.stations.seungwoo.work;
    const j = DUO.stations.jeonga.work;
    expect(Math.hypot(s.x - j.x, s.z - j.z)).toBeLessThan(1.2);
  });

  it('모든 걸음 상태(상현이 서 있는 자리에서 문까지)에서 길이 열려 있다', () => {
    for (const s of SANGHYUN.stops) {
      expect(findPath('box', sp('entry'), s, { goalRadius: 0.6 })).not.toBeNull();
    }
    for (const id of DUO.ids) {
      for (const k of ['work', 'rest']) {
        expect(
          findPath('box', sp('entry'), DUO.stations[id][k], { goalRadius: 0.8 }),
        ).not.toBeNull();
      }
    }
  });
});

describe('박스: 채원과 캐슈', () => {
  it('채원 자리는 접수대 뒤 의자 위이고 노트북을 앞에 둔다', () => {
    expect(CHAEWON.seat.x).toBeCloseTo(COUNTER.seat.x, 6);
    expect(CHAEWON.seat.z).toBeCloseTo(COUNTER.seat.z, 6);
    expect(CHAEWON.seat.z).toBeLessThan(COUNTER.z - COUNTER.d / 2);
    expect(colliders.some((c) => c.id === 'counter')).toBe(true);
  });

  it('접수대 뒤 틈에는 걷는 사람이 못 들어간다', () => {
    const r = findPath('box', sp('entry'), { x: 0.75, z: -3.65 }, { goalRadius: 0.3 });
    expect(r).toBeNull();
  });

  it('캐슈 자리는 접수대 앞쪽 눈에 띄는 곳이고 막히지 않고 채원에게서 가깝다', () => {
    const s = cashewSpot();
    // 높은 카메라(남쪽)에서 접수대에 가려지지 않는다: 접수대 왼쪽 옆이거나 앞쪽
    const left = COUNTER.x - COUNTER.w / 2;
    const front = COUNTER.z + COUNTER.d / 2;
    expect(s.x < left || s.z > front).toBe(true);
    expect(Math.hypot(s.x - CHAEWON.seat.x, s.z - CHAEWON.seat.z)).toBeLessThan(2);
    expect(collidesAt(s.x, s.z, DOG_R, colliders, BOX_BOUNDS)).toBe(false);
    expect(laneDist(s)).toBeGreaterThanOrEqual(LANE_HALF + DOG_R);
    expect(platformDist(s)).toBeGreaterThanOrEqual(PLATFORM_CLEAR);
    expect(findPath('box', sp('entry'), s, { goalRadius: 0.6 })).not.toBeNull();
  });

  it('캐슈 자리는 상현이 서는 자리와 겹치지 않는다', () => {
    const s = cashewSpot();
    for (const st of SANGHYUN.stops) {
      expect(Math.hypot(s.x - st.x, s.z - st.z)).toBeGreaterThan(NPC_R + DOG_R);
    }
  });
});

describe('박스: 말 걸기 값', () => {
  it('모든 NPC 에 말 걸 수 있는 거리가 있다', () => {
    for (const n of ALL_NPCS) {
      expect(TALK.radius[n.id], n.id).toBeGreaterThan(0.8);
    }
  });

  it('접수대 앞 걷는 곳에서 채원에게 말을 걸 수 있다', () => {
    // 접수대 바로 앞(접수대에 막혀 설 수 있는 가장 가까운 자리)
    const stand = { x: COUNTER.x, z: COUNTER.z + COUNTER.d / 2 + WALKER_R + 0.05 };
    expect(Math.hypot(stand.x - CHAEWON.seat.x, stand.z - CHAEWON.seat.z)).toBeLessThan(
      TALK.radius.chaewon,
    );
  });
});
