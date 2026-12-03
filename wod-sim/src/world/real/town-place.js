// 실제 동네 데이터(TownData, schema.js)를 월드 코어가 쓰는 장소(map.js 의 PLACES.town 모양)로 만든다.
// DOM, 시계, Math.random 을 모른다. 실제 좌표를 코드에 두지 않는다(데이터는 바깥에서 들어온다).
//
// 만든 장소 place = {
//   id:'town', label, bounds, defaultSpawn:'home-door',
//   spawns:{ 'home-door', 'gym-door' }   집 문 앞, 박스 문 앞(박스에서 나오면 여기로 돌아온다)
//   ground, colliders:[], props:[],       (로우폴리 동네 모양을 맞추려고 둔 빈 값. 충돌은 grid 가 한다)
//   doors:[ town-home-door, town-gym-door ]
//   real: TownData        그리는 쪽이 읽는다(건물, 도로, 경로 ...). PLACES.town.real 이 있으면 실제 동네다
//   grid: 건물 충돌 격자   collidersOf('town') 이 이것을 돌려준다
//   guideIndex            guideAt 이 쓰는 색인
// }
//
// 건물은 테두리 다각형 그대로 충돌 도형이다(걷는 사람은 반지름 0.3 m 원). 차도, 공원, 나무, 가로등은 걸어 지난다.
// 문 앞, 스폰, 안내 선이 건물 테두리 안이나 바로 곁을 지나면(예: 박스 지하 계단은 건물 테두리 안쪽에 있다)
// 그 자리 둘레에만 길을 터 준다(exempt 원). 그래서 안내 선을 따라 걸으면 늘 문에 닿는다.

import { setTownPlace, resetTownPlace } from '../map.js';
import { WALKER_R } from '../movement.js';
import { circleHitsPolygon, createColliderGrid, polygonCollider } from './grid.js';
import { createGuideIndex } from './guide.js';

export const GRID_CELL = 16; // 충돌 격자 한 칸(m)
const DOOR_R_MAX = 1.2; // 문에 닿는 반경 상한(m)
const DOOR_OPEN_R = 3; // 문 둘레에서 건물이 비켜 주는 반경(m)
const SPAWN_OPEN_R = 1.5; // 스폰 둘레에서 비켜 주는 반경(m)
const ROUTE_OPEN_R = 1.6; // 안내 선 둘레에서 비켜 주는 반경(m)
const ROUTE_SAMPLE_M = 1.5; // 안내 선을 이 간격으로 훑는다

export const HOME_PROMPT = 'E 집으로 들어가기';
export const GYM_PROMPT = 'E 지하 계단으로 내려가기';

// 문 반경: 스폰이 반경 밖에 있어야 해서(문을 열자마자 다시 걸리지 않게) 스폰과 문 사이보다 작게 잡는다
function doorRadius(spawn, doorX, doorZ) {
  const gap = Math.hypot(spawn.x - doorX, spawn.z - doorZ);
  return Math.max(0.3, Math.min(DOOR_R_MAX, gap * 0.7));
}

// 걷는 사람이 이 자리에 서면 건물 c 에 걸리는가(안이거나 바로 곁)
function trapped(c, x, z) {
  return circleHitsPolygon(x, z, WALKER_R, c);
}

function openAt(c, x, z, r) {
  if (!c.exempt) c.exempt = [];
  c.exempt.push({ x, z, r });
}

// 안내 선이 지나는 길에 건물이 걸리면 그 둘레를 터 준다
function openAlongRoute(colliders, pts) {
  for (let i = 0; i < pts.length - 1; i += 1) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(len / ROUTE_SAMPLE_M));
    for (let k = 0; k <= n; k += 1) {
      const x = ax + ((bx - ax) * k) / n;
      const z = az + ((bz - az) * k) / n;
      for (const c of colliders) if (trapped(c, x, z)) openAt(c, x, z, ROUTE_OPEN_R);
    }
  }
}

export function makeTownPlace(data) {
  const { home, gym, bounds } = data;
  const colliders = data.buildings.map((b) => polygonCollider(b.id, b.pts, { kind: b.kind }));

  const homeSpawn = { x: home.x, z: home.z, yaw: home.yaw };
  const gymSpawn = { x: gym.x, z: gym.z, yaw: gym.yaw };
  for (const c of colliders) {
    for (const [x, z, r] of [
      [home.doorX, home.doorZ, DOOR_OPEN_R],
      [gym.doorX, gym.doorZ, DOOR_OPEN_R],
      [home.x, home.z, SPAWN_OPEN_R],
      [gym.x, gym.z, SPAWN_OPEN_R],
    ]) {
      if (trapped(c, x, z)) openAt(c, x, z, r);
    }
  }
  if (data.route?.pts?.length > 1) openAlongRoute(colliders, data.route.pts);

  return {
    id: 'town',
    label: '동네',
    bounds: { ...bounds },
    defaultSpawn: 'home-door',
    spawns: { 'home-door': homeSpawn, 'gym-door': gymSpawn },
    ground: { color: '#c9c4b4' },
    colliders: [],
    props: [],
    doors: [
      {
        id: 'town-home-door',
        x: home.doorX,
        z: home.doorZ,
        r: doorRadius(homeSpawn, home.doorX, home.doorZ),
        prompt: HOME_PROMPT,
        to: { place: 'home', spawn: 'door' },
      },
      {
        id: 'town-gym-door',
        x: gym.doorX,
        z: gym.doorZ,
        r: doorRadius(gymSpawn, gym.doorX, gym.doorZ),
        prompt: GYM_PROMPT,
        to: { gym: true },
      },
    ],
    real: data,
    grid: createColliderGrid(colliders, GRID_CELL),
    guideIndex: createGuideIndex(data),
  };
}

// 실제 동네를 PLACES.town 으로 건다. 그리는 쪽(월드 뷰)을 만들기 전에 불러야 한다.
export function installTownData(data) {
  const place = makeTownPlace(data);
  setTownPlace(place);
  return place;
}

// 로우폴리 동네로 되돌린다(시험이 쓴다)
export function uninstallTownData() {
  resetTownPlace();
}
