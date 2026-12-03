import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PLACE_CHIP, WALK_HINT, splitPrompt, worldHudModel } from './world-model.js';
import { PLACES } from '../world/map.js';
import { createWorld, teleportWorld } from '../world/world.js';
import { makeFixtureTown } from '../world/real/fixture.js';
import { installTownData, uninstallTownData } from '../world/real/town-place.js';
import { MAP_HINT } from './world-model.js';
import { SKIP_HINT, skipPlan, createWalkSkip } from '../world/walk-skip.js';

describe('월드 HUD 모델', () => {
  it('문구를 키 글자와 설명으로 나눈다', () => {
    expect(splitPrompt('E 크로스핏 박스 들어가기')).toEqual({
      key: 'E',
      text: '크로스핏 박스 들어가기',
    });
    expect(splitPrompt('그냥 글')).toEqual({ key: '', text: '그냥 글' });
  });

  it('집 안에서 시작하면 장소 칩은 집이고 문 문구는 없다', () => {
    const m = worldHudModel(createWorld(), 'world');
    expect(m.visible).toBe(true);
    expect(m.place).toBe('집');
    expect(m.hint).toBe(WALK_HINT);
    expect(m.door).toBeNull();
    expect(m.hintDim).toBe(false);
  });

  it('동네의 박스 문 앞에서는 문 문구가 나오고 걷기 안내는 물러난다', () => {
    const w = createWorld({ place: 'town', spawn: 'gym-door' });
    const door = PLACES.town.doors.find((d) => d.to.gym);
    w.x = door.x;
    w.z = door.z;
    w.near = door;
    const m = worldHudModel(w, 'world');
    expect(m.place).toBe('동네');
    expect(m.door.key).toBe('E');
    expect(m.door.text).toContain('박스');
    expect(m.hintDim).toBe(true);
  });

  it('박스 장면에서는 월드 HUD 를 가린다', () => {
    const m = worldHudModel(createWorld(), 'gym');
    expect(m.visible).toBe(false);
    expect(m.door).toBeNull();
  });

  it('로우폴리 동네와 집에서는 이정표가 없다', () => {
    expect(worldHudModel(createWorld({ place: 'town' }), 'world').nav).toBeNull();
    expect(worldHudModel(createWorld(), 'world').nav).toBeNull();
  });

  it('걷기 안내에 뛰기(Shift)가 있다', () => {
    expect(WALK_HINT).toContain('Shift');
  });

  it('장소 칩 이름과 모든 문 문구에 가운뎃점과 줄표가 없다', () => {
    const texts = [...Object.values(PLACE_CHIP), WALK_HINT, MAP_HINT];
    for (const p of Object.values(PLACES)) for (const d of p.doors) texts.push(d.prompt);
    for (const t of texts) expect(t).not.toMatch(/[·—]/);
  });
});

describe('월드 HUD 모델: 걷기 건너뛰기', () => {
  const plan = (place) => skipPlan(createWalkSkip(), createWorld({ place }));

  it('동네에서는 건너뛰기 단추와 안내 문구가 붙는다', () => {
    const w = createWorld({ place: 'town', spawn: 'home-door' });
    const m = worldHudModel(w, 'world', plan('town'));
    expect(m.skip).toEqual({ key: 'T', text: '박스 앞으로 건너뛰기' });
    expect(m.hint).toBe(WALK_HINT + SKIP_HINT);
    expect(m.hint).toContain('T');
  });

  it('계획이 없으면(집, 박스) 단추도 문구도 없다', () => {
    const m = worldHudModel(createWorld(), 'world', plan('home'));
    expect(m.skip).toBeNull();
    expect(m.hint).toBe(WALK_HINT);
    expect(worldHudModel(createWorld(), 'world').skip).toBeNull();
  });

  it('박스 장면이거나 문 앞이면 숨긴다', () => {
    const w = createWorld({ place: 'town', spawn: 'gym-door' });
    expect(worldHudModel(w, 'gym', plan('town')).skip).toBeNull();
    const door = PLACES.town.doors.find((d) => d.to.gym);
    w.near = door;
    const m = worldHudModel(w, 'world', plan('town'));
    expect(m.skip).toBeNull();
    expect(m.hint).toBe(WALK_HINT);
  });

  it('건너뛰기 문구에 가운뎃점과 줄표가 없다', () => {
    expect(SKIP_HINT).not.toMatch(/[·—]/);
  });
});

describe('월드 HUD 모델: 실제 동네', () => {
  beforeAll(() => installTownData(makeFixtureTown()));
  afterAll(() => uninstallTownData());

  it('이정표 모델이 붙고 걷기 안내에 지도 키가 나온다', () => {
    const w = createWorld({ place: 'town' });
    const m = worldHudModel(w, 'world');
    expect(m.nav).not.toBeNull();
    expect(m.nav.line.kind).toBe('route');
    expect(m.nav.waypoint.visible).toBe(true);
    expect(m.hint).toBe(MAP_HINT);
    expect(m.hint).toContain('N');
  });

  it('박스 장면에서는 이정표도 숨긴다', () => {
    expect(worldHudModel(createWorld({ place: 'town' }), 'gym').nav).toBeNull();
  });

  it('길 이름과 도착 문구가 상태에 따라 바뀐다', () => {
    const w = createWorld({ place: 'town' });
    teleportWorld(w, -30, -33);
    expect(worldHudModel(w, 'world').nav.street).toBe('큰길');
    teleportWorld(w, -30, -20);
    expect(worldHudModel(w, 'world').nav.line.kind).toBe('route');
    teleportWorld(w, -30, 1);
    expect(worldHudModel(w, 'world').nav.line.kind).toBe('off');
  });
});
