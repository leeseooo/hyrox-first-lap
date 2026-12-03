// 월드 지도 데이터: 집(home)과 동네(town). 코드는 없고 값만 있다(collidersOf 만 예외).
// DOM, 시계, Math.random 을 모른다.
//
// 좌표 약속(화면과 입력을 붙이는 쪽이 지킨다)
//   단위는 m. 바닥은 xz 평면이고 바닥 위가 +y.
//   카메라는 남쪽(+z)에서 북쪽(-z)을 비스듬히 내려다보는 고정 쿼터뷰다.
//   화면 위 = -z, 화면 아래 = +z, 화면 오른쪽 = +x, 화면 왼쪽 = -x.
//   yaw 는 three.js 약속이다. 모델 앞이 yaw 0 일 때 +z(화면 아래)를 본다.
//   앞 방향 벡터 = (sin yaw, cos yaw). 위(-z)를 보면 yaw = PI, 오른쪽(+x)이면 PI/2, 왼쪽이면 -PI/2.
//
// 장소 모양: { id, label, bounds:{minX,maxX,minZ,maxZ}, defaultSpawn, spawns:{이름:{x,z,yaw}},
//              ground:{color}, colliders:[...], props:[...], doors:[...] }
//   colliders: { id, x, z, w, d, h, color, label? }  중심 (x,z), 크기 w(x방향) d(z방향) h(높이).
//              전부 통과 못 한다. 장소 경계(bounds) 밖으로도 못 나간다.
//   props:     { id, kind, x, z, solid, ... 그리기 값(w, d, h, color, crown, label 등) }
//              kind 는 tree, lamp, bench, sign, rug, flowerbed, hedge.
//              solid 가 true 인 props 는 충돌에도 든다. 충돌용 모양을 따로 두지 않고
//              props 자체가 w, d, h 를 가진다(colliders 와 같은 모양). collidersOf(placeId) 가
//              colliders 와 solid props 를 합쳐 돌려준다. 이동 코드는 항상 collidersOf 를 쓴다.
//              solid 가 false 인 것(요가 매트, 길 바닥, 안내판)은 그리기만 한다.
//   stations:  (선택) { id, kind, x, z, r, prompt }  문은 아니지만 E 로 무언가 여는 자리(집의 옷장). 닿는 규칙은 문과 같다.
//              문이 먼저다: 문과 스테이션이 함께 닿으면 E 는 문으로 간다. 스테이션 중심은 충돌 밖이어야 한다.
//   doors:     { id, x, z, r, prompt, to:{place, spawn} 또는 to:{gym:true} }
//              걷는 사람의 중심이 문 중심에서 r 안이면 닿은 것이다. 닿고 E 를 누르면 간다.
//              문 중심과 문 앞은 비어 있어야 한다(충돌 없음). 스폰은 문 반경 밖에 둔다.
//
// 동네는 44 x 30 m 한 블록이다. 집 문에서 박스 문까지 곧바로는 약 28 m 지만
// 산책로를 세 줄로 접어 걷는 거리를 늘렸다(걷는 속도 2.8 m/s 기준 약 35초).
//
//        -z (화면 위)
//   x=-22                                       x=+22
//   +--------------------------------------------+  z=-15
//   | [집]          [편의점]   나무, 가로수     |  줄 A: 건물 앞 보도 (z -9 ~ -5.4)
//   |  ==================================== 틈   |  울타리 1 (동쪽이 열림)
//   |   공원: 나무, 화단, 벤치 (잔디)          |  줄 B (z -4.6 ~ 4.6)
//   |  틈  ==================================    |  울타리 2 (서쪽이 열림)
//   | [꽃집]        보도         [크로스핏 박스] |  줄 C: 박스 앞 보도 (z 5.4 ~ 10)
//   +--------------------------------------------+  z=+15
//        +z (화면 아래)
//   길: 집 문 -> 동쪽 틈 -> 공원을 서쪽으로 -> 서쪽 틈 -> 동쪽 박스 문 (ㄹ 모양)
//
// 고양이 자리(나중에): 줄 A 동쪽 나무 옆 약 (9, -7.6). 지금은 안 만든다.
// 편의점, 꽃집은 겉모습만 있고 문 트리거는 없다(상호작용은 나중에).
import { box } from './box-place.js';

const PI = Math.PI;

const hedge = (id, x, z, w) => ({
  id,
  kind: 'hedge',
  x,
  z,
  w,
  d: 0.8,
  h: 0.9,
  color: '#3f7d4a',
  solid: true,
});
// 나무: 충돌은 줄기(0.6 m 사각)만, crown 은 그리기용 잎 반지름이다
const tree = (id, x, z, h = 3.2) => ({
  id,
  kind: 'tree',
  x,
  z,
  w: 0.6,
  d: 0.6,
  h,
  crown: 1.4,
  color: '#2f6b3a',
  solid: true,
});
const lamp = (id, x, z) => ({
  id,
  kind: 'lamp',
  x,
  z,
  w: 0.3,
  d: 0.3,
  h: 3.2,
  color: '#3a3d45',
  solid: true,
});
const bench = (id, x, z) => ({
  id,
  kind: 'bench',
  x,
  z,
  w: 1.6,
  d: 0.6,
  h: 0.5,
  color: '#9a6b3f',
  solid: true,
});
const flowerbed = (id, x, z, color) => ({
  id,
  kind: 'flowerbed',
  x,
  z,
  w: 3.2,
  d: 1.2,
  h: 0.4,
  color,
  solid: true,
});

const home = {
  id: 'home',
  label: '우리 집',
  bounds: { minX: -3, maxX: 3, minZ: -2.5, maxZ: 2.5 }, // 6 x 5 m 원룸
  defaultSpawn: 'bed',
  spawns: {
    bed: { x: -0.7, z: -0.9, yaw: 0 }, // 침대 오른쪽 옆
    door: { x: 0, z: 0.9, yaw: PI }, // 현관 안쪽, 방을 보고 선다
  },
  ground: { color: '#c9a37a' },
  colliders: [
    // 가구 크기와 자리는 public/models/home.glb 의 가구(Kenney Furniture Kit)에 맞췄다.
    // render/home.js 가 이 상자의 뒷면(북쪽, 동쪽 벽 쪽)에 가구 뒷면을 붙여 놓는다.
    { id: 'bed', x: -2.04, z: -1.375, w: 1.91, d: 2.25, h: 0.55, color: '#e8e2d6', label: '침대' },
    { id: 'sofa', x: 1.5, z: -2.07, w: 2.06, d: 0.86, h: 0.8, color: '#5b7fa8', label: '소파' },
    // 서랍장(옷장): 북쪽 창 밑(침대와 소파 사이)
    {
      id: 'wardrobe',
      x: -0.31,
      z: -2.24,
      w: 1.52,
      d: 0.48,
      h: 0.59,
      color: '#9a6b3f',
      label: '옷장',
    },
    // 주방 네 칸(냉장고, 서랍장, 싱크, 인덕션)이 동쪽 벽에 등을 대고 북쪽에서 남쪽으로 늘어선다(칸 폭 0.86)
    {
      id: 'sink',
      x: 2.55,
      z: 0.37,
      w: 0.9,
      d: 3.44,
      h: 0.9,
      color: '#d9d9d6',
      label: '주방 싱크대',
    },
  ],
  props: [
    // 요가 매트와 현관 매트는 밟고 지나간다(solid 아님)
    {
      id: 'yoga-mat',
      kind: 'rug',
      x: -0.2,
      z: 0.8,
      w: 0.8,
      d: 1.8,
      color: '#8a5fb5',
      label: '요가 매트',
      solid: false,
    },
    { id: 'door-mat', kind: 'rug', x: 0, z: 2.1, w: 1.0, d: 0.6, color: '#6b5a48', solid: false },
  ],
  stations: [
    // 옷장 앞(남쪽). 침대 옆 스폰(-0.7, -0.9)은 반경 밖이다
    { id: 'wardrobe', kind: 'wardrobe', x: -0.31, z: -1.7, r: 0.72, prompt: 'E 옷장 열기' },
  ],
  doors: [
    {
      id: 'home-door',
      x: 0,
      z: 1.9,
      r: 0.7,
      prompt: 'E 집에서 나가기',
      to: { place: 'town', spawn: 'home-door' },
    },
  ],
};

const town = {
  id: 'town',
  label: '동네',
  bounds: { minX: -22, maxX: 22, minZ: -15, maxZ: 15 }, // 44 x 30 m 한 블록
  defaultSpawn: 'home-door',
  spawns: {
    'home-door': { x: -16.5, z: -6.6, yaw: 0 }, // 집 문 앞 보도, 문에서 1.6 m
    'gym-door': { x: 14, z: 7.5, yaw: PI }, // 박스 문 앞 보도, 문에서 1.7 m
  },
  ground: { color: '#c9c4b4' }, // 보도 색. 공원 줄은 잔디 rug 를 덮는다
  colliders: [
    { id: 'house', x: -16.5, z: -12, w: 9, d: 6, h: 4.5, color: '#d98a6c', label: '집' },
    { id: 'store', x: 0, z: -12, w: 10, d: 6, h: 4, color: '#6aa3d9', label: '편의점' },
    { id: 'florist', x: -15, z: 12.5, w: 8, d: 5, h: 3.8, color: '#e6c36a', label: '꽃집' },
    { id: 'gym', x: 14, z: 12.5, w: 12, d: 5, h: 5, color: '#4b4f58', label: '크로스핏 박스' },
  ],
  props: [
    // 바닥 띠(그리는 순서대로 덮는다)
    { id: 'park-lawn', kind: 'rug', x: 0, z: 0, w: 44, d: 9.2, color: '#86b06f', solid: false },
    { id: 'park-path', kind: 'rug', x: 0, z: 0, w: 44, d: 1.6, color: '#d8cfae', solid: false },
    {
      id: 'house-path',
      kind: 'rug',
      x: -16.5,
      z: -7.6,
      w: 1.6,
      d: 3.4,
      color: '#b8b2a0',
      solid: false,
    },
    { id: 'gym-path', kind: 'rug', x: 14, z: 8.2, w: 2.4, d: 3.6, color: '#b8b2a0', solid: false },

    // 줄 사이를 막는 울타리(낮은 산울타리). 동쪽 틈 x 16~22, 서쪽 틈 x -22~-16
    hedge('hedge-1', -3, -5, 38),
    hedge('hedge-2', 3, 5, 38),

    // 안내판(글씨만, 충돌 없음)
    { id: 'sign-store', kind: 'sign', x: 0, z: -8.7, label: '편의점', solid: false },
    { id: 'sign-gym', kind: 'sign', x: 10.6, z: 9.4, label: '크로스핏 박스', solid: false },

    // 줄 A: 건물 앞 보도와 동쪽 가로수
    lamp('lamp-a1', -9, -6.4),
    lamp('lamp-a2', 6.5, -6.4),
    bench('bench-a', 10.5, -6.3),
    tree('tree-a1', 9.5, -12.5),
    tree('tree-a2', 13.5, -13),
    tree('tree-a3', 19, -12),
    tree('tree-a4', 8, -8.2),

    // 줄 B: 작은 공원
    tree('tree-b1', -13, -2.8),
    tree('tree-b2', -7, 2.9),
    tree('tree-b3', -1, -3),
    tree('tree-b4', 7, 3),
    tree('tree-b5', 13, -2.5),
    tree('tree-b6', 18.5, 2.5),
    flowerbed('bed-b1', -4, 2.4, '#e08fb0'),
    flowerbed('bed-b2', 10, -2.2, '#f0b84a'),
    bench('bench-b', 3.5, 3.9),
    lamp('lamp-b1', 0.5, -3.9),
    lamp('lamp-b2', -10, 3.9),

    // 줄 C: 박스 앞 보도
    lamp('lamp-c1', 0, 6.4),
    lamp('lamp-c2', 8.2, 6.4),
    tree('tree-c1', -4, 13.2),
    tree('tree-c2', 2, 12.6),
    tree('tree-c3', -8, 7.0),
    flowerbed('bed-c1', -8, 13.8, '#d86f6f'),
  ],
  doors: [
    {
      id: 'town-home-door',
      x: -16.5,
      z: -8.2,
      r: 1.0,
      prompt: 'E 집으로 들어가기',
      to: { place: 'home', spawn: 'door' },
    },
    {
      id: 'town-gym-door',
      x: 14,
      z: 9.2,
      r: 1.0,
      prompt: 'E 크로스핏 박스 들어가기',
      to: { gym: true },
    },
  ],
};

export const PLACES = { home, town, box };

// 실제 동네 데이터가 있으면 town 을 그것으로 바꾼다(src/world/real/town-place.js 가 부른다). 모양은 같은 장소 약속에
// real(TownData), grid(건물 충돌 격자), guideIndex(안내 계산용 색인)가 더 붙는다. 데이터가 없으면 위의 로우폴리 동네 그대로다.
// 그리기 쪽은 PLACES.town.real 이 있는지로 실제 동네와 로우폴리 동네를 가른다(장면을 만들기 전에 정해 둔다).
const LOWPOLY_TOWN = town;
export function setTownPlace(place) {
  PLACES.town = place ?? LOWPOLY_TOWN;
  cache.delete('town');
}
export function resetTownPlace() {
  setTownPlace(null);
}

export function getPlace(id) {
  const p = PLACES[id];
  if (!p) throw new Error(`알 수 없는 장소: ${id}`);
  return p;
}

// 충돌에 드는 모든 박스: colliders + solid props. 장소마다 한 번만 만들어 돌려준다.
// 실제 동네는 건물이 수백 개라 균일 격자(grid)를 돌려준다. 격자는 near(x, z, r) 로 가까운 것만 꺼내 주고,
// movement.js 의 충돌 함수는 배열과 격자를 똑같이 받는다.
const cache = new Map();
export function collidersOf(placeId) {
  let list = cache.get(placeId);
  if (!list) {
    const p = getPlace(placeId);
    if (p.grid) {
      list = p.grid;
    } else {
      const solids = p.props
        .filter((q) => q.solid)
        .map(({ id, x, z, w, d, h, color }) => ({ id, x, z, w, d, h, color }));
      list = [...p.colliders, ...solids];
    }
    cache.set(placeId, list);
  }
  return list;
}
