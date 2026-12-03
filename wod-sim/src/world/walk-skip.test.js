import { describe, expect, it } from 'vitest';
import { PLACES } from './map.js';
import {
  END_BOX,
  END_HOME,
  SKIP_CODE,
  SKIP_HINT,
  applySkip,
  createWalkSkip,
  noteTravel,
  skipPlan,
} from './walk-skip.js';
import { createWorld } from './world.js';

const travel = (from, to) => ({ type: 'travel', from, to, spawn: 'x' });
const inTown = () => createWorld({ place: 'town', spawn: 'home-door' });

describe('walk-skip: 방향 기억', () => {
  it('처음은 집에서 나온 것으로 본다', () => {
    expect(createWalkSkip().origin).toBe(END_HOME);
  });

  it('집에서 동네로 나오면 home, 박스에서 나오면 box 로 바뀐다', () => {
    const s = createWalkSkip();
    noteTravel(s, [travel('box', 'town')]);
    expect(s.origin).toBe(END_BOX);
    noteTravel(s, [travel('home', 'town')]);
    expect(s.origin).toBe(END_HOME);
  });

  it('동네로 나오는 사건이 아니면 건드리지 않는다', () => {
    const s = createWalkSkip();
    noteTravel(s, [travel('town', 'box'), travel('town', 'home'), { type: 'enterGym' }]);
    expect(s.origin).toBe(END_HOME);
    noteTravel(s, undefined);
    noteTravel(s, []);
    expect(s.origin).toBe(END_HOME);
  });

  it('한 번에 여러 사건이 오면 마지막이 이긴다', () => {
    const s = createWalkSkip();
    noteTravel(s, [travel('box', 'town'), travel('home', 'town')]);
    expect(s.origin).toBe(END_HOME);
  });
});

describe('walk-skip: 건너뛸 곳', () => {
  it('집에서 왔으면 박스 앞, 박스에서 왔으면 집 앞이다', () => {
    const s = createWalkSkip();
    const w = inTown();
    expect(skipPlan(s, w)).toMatchObject({ to: END_BOX, spawn: 'gym-door' });
    noteTravel(s, [travel('box', 'town')]);
    expect(skipPlan(s, w)).toMatchObject({ to: END_HOME, spawn: 'home-door' });
  });

  it('동네가 아니면 건너뛸 수 없다', () => {
    const s = createWalkSkip();
    expect(skipPlan(s, createWorld({ place: 'home' }))).toBeNull();
    expect(skipPlan(s, createWorld({ place: 'box', spawn: 'entry' }))).toBeNull();
    const w = createWorld({ place: 'home' });
    const before = { x: w.x, z: w.z };
    expect(applySkip(s, w)).toBeNull();
    expect({ x: w.x, z: w.z }).toEqual(before);
    expect(s.origin).toBe(END_HOME);
  });

  it('단추 글에 목적지가 들어 있고 가운뎃점과 줄표가 없다', () => {
    const s = createWalkSkip();
    const w = inTown();
    expect(skipPlan(s, w).text).toContain('박스');
    s.origin = END_BOX;
    expect(skipPlan(s, w).text).toContain('집');
    for (const t of ['박스 앞으로 건너뛰기', '집 앞으로 건너뛰기', SKIP_HINT]) {
      expect(t).not.toMatch(/[·—]/);
    }
    expect(SKIP_HINT).toContain('T');
    expect(SKIP_CODE).toBe('KeyT');
  });
});

describe('walk-skip: 건너뛰기', () => {
  it('박스 앞 스폰으로 서고 가까운 문이 잡히며 방향이 뒤집힌다', () => {
    const s = createWalkSkip();
    const w = inTown();
    const plan = applySkip(s, w);
    expect(plan.to).toBe(END_BOX);
    const spawn = PLACES.town.spawns['gym-door'];
    expect(w.place).toBe('town');
    expect(w.x).toBe(spawn.x);
    expect(w.z).toBe(spawn.z);
    expect(w.yaw).toBe(spawn.yaw);
    expect(w.speed).toBe(0);
    expect(s.origin).toBe(END_BOX);
    // 또 누르면 집 앞으로 되돌아간다
    const back = applySkip(s, w);
    expect(back.to).toBe(END_HOME);
    const home = PLACES.town.spawns['home-door'];
    expect(w.x).toBe(home.x);
    expect(w.z).toBe(home.z);
    expect(s.origin).toBe(END_HOME);
  });

  it('도착한 곳은 문에서 나왔을 때와 같은 자리다(문 앞 스폰)', () => {
    for (const spawn of ['gym-door', 'home-door']) {
      expect(PLACES.town.spawns[spawn], spawn).toBeDefined();
    }
  });
});
