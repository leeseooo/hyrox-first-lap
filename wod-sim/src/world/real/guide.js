// 이정표 안내 계산: 실제 동네(TownData)에서 지금 서 있는 곳 기준으로 경로 진행, 다음 안내, 서 있는 도로 이름,
// 목적지(박스 문) 방향과 거리를 구한다. 순수 함수만 있다. DOM, 시계, Math.random 을 모른다.
//
// 쓰는 순서: idx = createGuideIndex(townData)  (장소마다 한 번)  ->  g = guideAt(idx, x, z)  (걸음마다)
//
// 좌표 약속은 map.js 와 같다: 단위 m, x = 동쪽(+), z = 남쪽(+).
// 방위각 compass 는 북쪽이 0 이고 시계 방향으로 늘어나는 라디안이다: 동 PI/2, 남 PI, 서 -PI/2(= 3PI/2 를 (-PI, PI] 로 맞춤).
//
// guideAt 이 돌려주는 값 g
//   off        경로 선까지 가장 짧은 거리(m)
//   along      경로 시작에서 그 가장 가까운 점까지 경로를 따라 간 거리(m)
//   length     경로 전체 길이(m)
//   progress   along / length (0..1)
//   remaining  경로를 따라 남은 거리(m)
//   back       경로 위 가장 가까운 점 { x, z, dist(= off), compass }  길을 벗어났을 때 돌아갈 곳
//   step       다음 꺾는 곳 { index, x, z, text, street, dist(경로 따라 거리) } 또는 null(다 지났다)
//   road       서 있는 길의 종류 글('큰길', '샛길', '골목', '보행로', '계단'. 실제 도로명은 내지 않는다). 길이 아니면 null
//   onRoad     차도나 보도 위인가
//   goal       목적지(박스 문) { x, z, dx, dz, dist(직선 m), compass, dir('서쪽' 같은 8방위 글) }

import { roadKindLabel } from './labels.js';

const SIDEWALK_M = 2.5; // 보도가 있는 큰 길에서 차도 가장자리 밖으로 보도가 차지하는 폭(m)
const SHOULDER_M = 1.0; // 보도가 없는 길의 갓길(m)
const ROAD_CELL = 24; // 도로 색인 격자 한 칸(m)
const STEP_PASSED_M = 1.0; // 안내 지점을 이만큼 지나면 다 지난 것으로 본다

const TWO_PI = Math.PI * 2;
const DIR8 = ['북쪽', '북동쪽', '동쪽', '남동쪽', '남쪽', '남서쪽', '서쪽', '북서쪽'];

// (-PI, PI] 로 맞춘 북 기준 시계 방향 방위각. 벡터 (dx, dz) 가 가리키는 방향
export function compassOf(dx, dz) {
  const a = Math.atan2(dx, -dz); // 북(-z)이 0, 동(+x)이 PI/2
  return a;
}

// 방위각을 8방위 글로
export function compassText(compass) {
  const turns = (((compass % TWO_PI) + TWO_PI) % TWO_PI) / (Math.PI / 4);
  return DIR8[Math.round(turns) % 8];
}

// 한 점에서 선분 a-b 까지 가장 가까운 점
function closestOnSegment(x, z, ax, az, bx, bz) {
  const ex = bx - ax;
  const ez = bz - az;
  const len2 = ex * ex + ez * ez;
  const t = len2 > 1e-12 ? Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / len2)) : 0;
  return { x: ax + ex * t, z: az + ez * t, t };
}

function routeIndexOf(route) {
  const pts = route?.pts ?? [];
  const cum = [0];
  for (let i = 1; i < pts.length; i += 1) {
    cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  }
  const length = cum.length ? cum[cum.length - 1] : 0;
  // 안내 지점마다 경로 위 자리(경로 따라 거리). 앞 안내보다 뒤쪽 선분에서만 찾는다.
  const stepAlong = [];
  let from = 0;
  for (const s of route?.steps ?? []) {
    let best = Infinity;
    let bestAlong = length;
    let bestSeg = from;
    for (let i = from; i < pts.length - 1; i += 1) {
      const q = closestOnSegment(s.x, s.z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
      const d = Math.hypot(s.x - q.x, s.z - q.z);
      if (d < best - 1e-9) {
        best = d;
        bestAlong = cum[i] + q.t * (cum[i + 1] - cum[i]);
        bestSeg = i;
      }
    }
    stepAlong.push(bestAlong);
    from = bestSeg;
  }
  return { pts, cum, length, steps: route?.steps ?? [], stepAlong };
}

// 도로 색인: 선분을 격자 칸에 넣어 가까운 길만 본다. 터널은 땅 위가 아니라서 뺀다.
function roadIndexOf(roads) {
  const cells = new Map();
  const key = (i, j) => (i + 50000) * 100003 + (j + 50000);
  const segs = [];
  for (const road of roads ?? []) {
    if (road.tunnel) continue;
    const reach = road.width / 2 + (road.sidewalk === 'none' ? SHOULDER_M : SIDEWALK_M);
    const half = reach;
    for (let k = 0; k < road.pts.length - 1; k += 1) {
      const [ax, az] = road.pts[k];
      const [bx, bz] = road.pts[k + 1];
      const n = segs.length;
      segs.push({ ax, az, bx, bz, road, reach: half });
      const i0 = Math.floor((Math.min(ax, bx) - half) / ROAD_CELL);
      const i1 = Math.floor((Math.max(ax, bx) + half) / ROAD_CELL);
      const j0 = Math.floor((Math.min(az, bz) - half) / ROAD_CELL);
      const j1 = Math.floor((Math.max(az, bz) + half) / ROAD_CELL);
      for (let j = j0; j <= j1; j += 1) {
        for (let i = i0; i <= i1; i += 1) {
          const kk = key(i, j);
          const list = cells.get(kk);
          if (list) list.push(n);
          else cells.set(kk, [n]);
        }
      }
    }
  }
  return { cells, segs, key };
}

// 장소마다 한 번 만든다
export function createGuideIndex(data) {
  const gym = data.gym;
  return {
    route: routeIndexOf(data.route),
    roads: roadIndexOf(data.roads),
    goal: { x: gym.doorX, z: gym.doorZ },
  };
}

// (x, z) 에 서 있는 길: 차도와 보도 안에 든 길 중 가장자리에 가장 깊이 든 길. 없으면 null
export function roadAt(idx, x, z) {
  const { cells, segs, key } = idx.roads;
  const list = cells.get(key(Math.floor(x / ROAD_CELL), Math.floor(z / ROAD_CELL)));
  if (!list) return null;
  let best = null;
  let bestScore = 0; // 0 이하(길 가장자리 안)만 받는다
  for (const n of list) {
    const s = segs[n];
    const q = closestOnSegment(x, z, s.ax, s.az, s.bx, s.bz);
    const score = Math.hypot(x - q.x, z - q.z) - s.reach;
    if (score <= bestScore) {
      bestScore = score;
      best = s.road;
    }
  }
  return best;
}

function nearestOnRoute(r, x, z) {
  const { pts, cum } = r;
  if (pts.length === 0) return { x, z, off: 0, along: 0 };
  if (pts.length === 1) {
    return { x: pts[0][0], z: pts[0][1], off: Math.hypot(x - pts[0][0], z - pts[0][1]), along: 0 };
  }
  let best = Infinity;
  let bx = pts[0][0];
  let bz = pts[0][1];
  let along = 0;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const q = closestOnSegment(x, z, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    const d = Math.hypot(x - q.x, z - q.z);
    if (d < best) {
      best = d;
      bx = q.x;
      bz = q.z;
      along = cum[i] + q.t * (cum[i + 1] - cum[i]);
    }
  }
  return { x: bx, z: bz, off: best, along };
}

export function guideAt(idx, x, z) {
  const r = idx.route;
  const q = nearestOnRoute(r, x, z);
  const along = q.along;
  let step = null;
  for (let i = 0; i < r.steps.length; i += 1) {
    if (r.stepAlong[i] > along + STEP_PASSED_M) {
      const s = r.steps[i];
      step = {
        index: i,
        x: s.x,
        z: s.z,
        text: s.text,
        street: s.street ?? null,
        dist: r.stepAlong[i] - along,
      };
      break;
    }
  }
  const road = roadAt(idx, x, z);
  const gdx = idx.goal.x - x;
  const gdz = idx.goal.z - z;
  const gc = compassOf(gdx, gdz);
  return {
    off: q.off,
    along,
    length: r.length,
    progress: r.length > 0 ? Math.min(1, along / r.length) : 0,
    remaining: Math.max(0, r.length - along),
    back: { x: q.x, z: q.z, dist: q.off, compass: compassOf(q.x - x, q.z - z) },
    step,
    road: road ? roadKindLabel(road.cls) : null,
    onRoad: !!road,
    goal: {
      x: idx.goal.x,
      z: idx.goal.z,
      dx: gdx,
      dz: gdz,
      dist: Math.hypot(gdx, gdz),
      compass: gc,
      dir: compassText(gc),
    },
  };
}
