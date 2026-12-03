// 시험용 가짜 동네(schema.js 모양). 실제 좌표가 아니다. 큰 길 하나, 골목 둘, 건물 몇 채, 횡단보도, 박스 건물.
//
//   북(-z)
//   z=-60  ┌──────────────────────────────────────────┐
//          │ [아파트]      [상가]     [상가]           │
//   z=-40  ════════ 큰 길(secondary, 동서) ═══════════  횡단보도 x=-12
//          │ [박스빌딩]  골목B         골목A   [빌라]   │
//          │   x=-110     x=-60      x=0     [집]      │
//   z=+40  ┌──────────────────────────────────────────┐
//   서(-x)                                      동(+x)
//   집 문(0,0)에서 골목A 로 북쪽으로 올라가 큰 길을 서쪽으로 걸어 박스 건물 지하 계단(-110,-33).

export function makeFixtureTown() {
  const rect = (cx, cz, w, d) => [
    [cx - w / 2, cz - d / 2],
    [cx + w / 2, cz - d / 2],
    [cx + w / 2, cz + d / 2],
    [cx - w / 2, cz + d / 2],
  ];
  const b = (id, cx, cz, w, d, levels, kind, extra = {}) => ({
    id,
    pts: rect(cx, cz, w, d),
    levels,
    h: levels * 3 + 1,
    kind,
    roof: 'flat',
    seed: id.length * 7 + levels,
    name: null,
    source: 'osm',
    basement: false,
    ...extra,
  });
  return {
    version: 1,
    attribution: '© OpenStreetMap contributors',
    bounds: { minX: -170, maxX: 90, minZ: -90, maxZ: 70 },
    home: { x: 0, z: 0, yaw: Math.PI, doorX: 0, doorZ: 6 },
    gym: {
      x: -110,
      z: -31,
      yaw: Math.PI,
      doorX: -110,
      doorZ: -33,
      buildingId: 'b-gym',
      estimated: true,
      floor: 'B1',
      name: '시험 박스',
    },
    roads: [
      {
        id: 'r-main',
        name: '가짜대로',
        cls: 'secondary',
        width: 14,
        lanes: 4,
        oneway: false,
        sidewalk: 'both',
        bridge: false,
        tunnel: false,
        pts: [
          [-170, -40],
          [-60, -40],
          [90, -42],
        ],
      },
      {
        id: 'r-a',
        name: '가짜대로1번길',
        cls: 'service',
        width: 5,
        lanes: 0,
        oneway: false,
        sidewalk: 'none',
        bridge: false,
        tunnel: false,
        pts: [
          [0, 40],
          [0, 0],
          [0, -34],
        ],
      },
      {
        id: 'r-b',
        name: '가짜대로2번길',
        cls: 'service',
        width: 5,
        lanes: 0,
        oneway: false,
        sidewalk: 'none',
        bridge: false,
        tunnel: false,
        pts: [
          [-60, 40],
          [-60, -34],
        ],
      },
      {
        id: 'r-foot',
        name: null,
        cls: 'footway',
        width: 2,
        lanes: 0,
        oneway: false,
        sidewalk: 'none',
        bridge: false,
        tunnel: false,
        pts: [
          [-60, 20],
          [-30, 20],
          [0, 20],
        ],
      },
    ],
    buildings: [
      b('b-apt', -30, -70, 40, 18, 15, 'apartment', { name: '시험아파트' }),
      b('b-shop1', 20, -55, 14, 12, 4, 'shop'),
      b('b-shop2', 40, -55, 14, 12, 3, 'shop'),
      b('b-gym', -110, -28, 16, 12, 5, 'office', { name: '시험빌딩', basement: true }),
      b('b-villa', 14, 10, 10, 10, 4, 'villa', { source: 'infill' }),
      b('b-house', -16, 8, 8, 9, 2, 'house', { source: 'infill', roof: 'gable' }),
      b('b-villa2', -74, 4, 10, 12, 4, 'villa', { source: 'infill' }),
      b('b-villa3', -46, 6, 10, 12, 5, 'villa', { source: 'infill' }),
    ],
    areas: [
      { kind: 'residential', pts: rect(-40, 10, 200, 60) },
      { kind: 'park', pts: rect(-85, 30, 30, 20) },
    ],
    trees: [
      [-20, -46, 5],
      [-30, -46, 5],
      [-40, -46, 5],
      [-85, 30, 6],
      [-90, 28, 5],
      [-80, 34, 6],
    ],
    lamps: [
      [-20, -33],
      [-50, -33],
      [-80, -33],
      [5, 0],
      [5, 25],
    ],
    crossings: [{ x: -12, z: -40, yaw: Math.PI / 2, signal: true, w: 14 }],
    busStops: [{ x: -90, z: -33, yaw: 0, name: null }],
    pois: [
      { x: 20, z: -48, name: '시험편의점', kind: 'convenience', buildingId: 'b-shop1' },
      { x: 40, z: -48, name: '시험약국', kind: 'pharmacy', buildingId: 'b-shop2' },
    ],
    streetSigns: [
      { x: 3, z: -33, yaw: 0, name: '가짜대로1번길', kind: 'alley' },
      { x: -10, z: -33, yaw: 0, name: 'ROAD', kind: 'road' },
    ],
    route: {
      pts: [
        [0, 0],
        [0, -33],
        [-12, -33],
        [-60, -33],
        [-110, -33],
      ],
      length: 143,
      steps: [
        { x: 0, z: -33, text: '큰길로 나가 서쪽으로', street: '큰길' },
        { x: -110, z: -33, text: '지하 계단으로 내려가기', street: null },
      ],
    },
  };
}
