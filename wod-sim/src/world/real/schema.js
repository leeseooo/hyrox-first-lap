// 실제 동네 맵 데이터 약속. 값과 설명만 있고 코드는 없다.
// 데이터 파일(wod-sim/local/town-data.json)은 개인 위치 정보라 git 에 올리지 않는다.
// 이 파일과 fixture.js 에는 실제 좌표를 쓰지 않는다(가짜 동네만).
//
// 좌표: 단위 m, x = 동쪽(+), z = 남쪽(+). 그러니까 화면 위(방향키 위) = 북쪽 = -z. 기존 월드와 같다.
// 원점 (0,0) 은 집 문 앞이다.
//
// @typedef {[number, number]} Pt                         [x, z]
// @typedef {'trunk'|'primary'|'secondary'|'tertiary'|'residential'|'service'|'footway'|'steps'|'pedestrian'} RoadClass
//
// @typedef {Object} Road
//   id: string, name: string|null, cls: RoadClass
//   width: number          차도 폭(m). 차도가 없는 footway, steps, pedestrian 은 보행 폭
//   lanes: number          차선 수(합계). 차선이 없으면 0
//   oneway: boolean
//   sidewalk: 'both'|'left'|'right'|'none'   pts 진행 방향 기준. 큰 길만 보도가 있다
//   bridge: boolean, tunnel: boolean
//   pts: Pt[]
//
// @typedef {Object} Building
//   id: string, pts: Pt[]  닫힌 바깥 테두리(처음 점을 끝에 반복하지 않는다)
//   levels: number, h: number   층수와 지붕 높이(m)
//   kind: 'apartment'|'villa'|'house'|'shop'|'office'|'public'|'church'|'station'|'other'
//   roof: 'flat'|'gable', seed: number   같은 건물은 늘 같은 모양(외벽 색, 창 배치)
//   name: string|null
//   source: 'osm'|'infill'    infill 은 OSM 에 건물이 없는 곳을 길 모양에 맞춰 채운 가짜 건물
//   basement: boolean         지하층 있음(박스가 있는 건물)
//
// @typedef {Object} Area
//   kind: 'residential'|'industrial'|'commercial'|'retail'|'railway'|'park'|'wood'|'parking'|'school'|'construction'|'water'
//   pts: Pt[]
//
// @typedef {Object} Poi        가게, 음식점 같은 간판 자리
//   x, z, name: string, kind: string, buildingId: string|null
//
// @typedef {Object} TownData
//   version: 1
//   attribution: '© OpenStreetMap contributors'
//   bounds: { minX, maxX, minZ, maxZ }   걸어 다닐 수 있는 범위(밖은 막는다)
//   home: { x, z, yaw, doorX, doorZ }    집 문 앞(스폰)과 문
//   gym:  { x, z, yaw, doorX, doorZ, buildingId, estimated: boolean, floor: string, name: string }
//         x,z 는 지하 계단 입구 앞, door 는 계단이 내려가는 자리. estimated 면 위치가 추정값이다
//   roads: Road[]
//   buildings: Building[]
//   areas: Area[]
//   trees: [x, z, h][]                   가로수, 공원 나무
//   lamps: Pt[]
//   crossings: { x, z, yaw, signal: boolean, w: number }[]   yaw 는 건너는 방향, w 는 차도 폭
//   busStops: { x, z, yaw, name: null }[]   정류장 이름은 데이터에 담지 않는다
//   pois: Poi[]
//   streetSigns: { x, z, yaw, name: 'ROAD'|'ALLEY', kind: 'road'|'alley' }[]   도로명판(실제 도로명은 담지 않는다)
//   route: { pts: Pt[], length: number, steps: { x, z, text: string, street: '큰길'|'샛길'|'골목'|'보행로'|'계단'|null }[] }
//          집 문에서 박스 문까지 걷는 안내 선과 꺾이는 곳 안내
//
// 데이터가 없으면(파일 없음) 게임은 기존 로우폴리 동네로 돌아간다.

export const TOWN_DATA_VERSION = 1;
export const ROAD_CLASSES = [
  'trunk',
  'primary',
  'secondary',
  'tertiary',
  'residential',
  'service',
  'footway',
  'steps',
  'pedestrian',
];
