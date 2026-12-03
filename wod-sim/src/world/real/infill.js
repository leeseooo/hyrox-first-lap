// OSM 에 건물이 적은 곳을 길 모양에 맞춰 채우는 가짜 건물(한국 주택가의 빌라, 단독, 1층 가게).
// 같은 입력이면 같은 결과가 나온다(결정적 난수).
import {
  Grid,
  bbox,
  boxAround,
  convexOverlap,
  dist,
  hashString,
  mulberry32,
  polygonSegDist,
  polygonsOverlap,
  rectAt,
  signedArea,
} from './geom.js';

const FILL_CLASSES = new Set(['service', 'residential', 'tertiary']);
const SKIP_SERVICE = new Set(['parking_aisle', 'driveway', 'drive-through', 'emergency_access']);
const AVOID_AREAS = new Set([
  'park',
  'wood',
  'parking',
  'railway',
  'water',
  'school',
  'construction',
]);
const SIDE_GAP = 1.5; // 도로 가장자리에서 건물까지 띄울 거리 (m)

function randIn(rand, lo, hi) {
  return lo + rand() * (hi - lo);
}

function inRegion(poly, r) {
  return poly.every((p) => p[0] >= r.minX && p[0] <= r.maxX && p[1] >= r.minZ && p[1] <= r.maxZ);
}

function segIndex(roads) {
  const grid = new Grid(40);
  for (const r of roads) {
    const half = r.width / 2;
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const a = r.pts[i];
      const b = r.pts[i + 1];
      grid.add(
        { a, b, road: r },
        {
          minX: Math.min(a[0], b[0]) - half - 2,
          maxX: Math.max(a[0], b[0]) + half + 2,
          minZ: Math.min(a[1], b[1]) - half - 2,
          maxZ: Math.max(a[1], b[1]) + half + 2,
        },
      );
    }
  }
  return grid;
}

/**
 * @param {{roads:object[], buildings:object[], areas:object[], region:{minX:number,maxX:number,minZ:number,maxZ:number}, seed?:number}} input
 * @returns {object[]} Building[] (source 'infill')
 */
export function makeInfill({ roads, buildings, areas, region, seed = 1 }) {
  const roadGrid = segIndex(roads);
  const bGrid = new Grid(40);
  for (const b of buildings) bGrid.add(b, bbox(b.pts));
  const avoid = areas.filter((a) => AVOID_AREAS.has(a.kind)).map((a) => ({ a, box: bbox(a.pts) }));
  const apartments = buildings.filter((b) => b.kind === 'apartment');
  const aptGrid = new Grid(60);
  for (const b of apartments) aptGrid.add(b, bbox(b.pts));

  const placed = [];
  const clearOfRoads = (rect) => {
    const box = bbox(rect);
    const pad = 1.2;
    for (const s of roadGrid.query({
      minX: box.minX - pad - 12,
      maxX: box.maxX + pad + 12,
      minZ: box.minZ - pad - 12,
      maxZ: box.maxZ + pad + 12,
    })) {
      const r = s.road;
      const foot = r.cls === 'footway' || r.cls === 'steps' || r.cls === 'pedestrian';
      const need = r.width / 2 + (foot ? 0.8 : SIDE_GAP - 0.3);
      if (polygonSegDist(rect, s.a, s.b) < need) return false;
    }
    return true;
  };
  const clearOfBuildings = (rect) => {
    const box = bbox(rect);
    for (const b of bGrid.query(
      boxAround([(box.minX + box.maxX) / 2, (box.minZ + box.maxZ) / 2], 40),
    )) {
      const bb = bbox(b.pts);
      if (
        bb.maxX < box.minX - 1 ||
        bb.minX > box.maxX + 1 ||
        bb.maxZ < box.minZ - 1 ||
        bb.minZ > box.maxZ + 1
      ) {
        continue;
      }
      if (b.source === 'infill') {
        if (convexOverlap(rect, b.pts, 0.4)) return false;
      } else if (polygonsOverlap(rect, b.pts, 0.8)) return false;
    }
    return true;
  };
  const clearOfAreas = (rect) => {
    const box = bbox(rect);
    for (const { a, box: ab } of avoid) {
      if (ab.maxX < box.minX || ab.minX > box.maxX || ab.maxZ < box.minZ || ab.minZ > box.maxZ)
        continue;
      if (polygonsOverlap(rect, a.pts, 0)) return false;
    }
    return true;
  };
  const clearOfApartments = (rect) => {
    const c = [(rect[0][0] + rect[2][0]) / 2, (rect[0][1] + rect[2][1]) / 2];
    for (const b of aptGrid.query(boxAround(c, 14))) {
      if (
        polygonSegDist(b.pts, rect[0], rect[1]) < 9 ||
        polygonSegDist(b.pts, rect[2], rect[3]) < 9
      )
        return false;
      if (polygonSegDist(b.pts, c, c) < 10) return false;
    }
    return true;
  };

  // 같은 입력이면 같은 순서: id 로 정렬
  const sorted = [...roads].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  let counter = 0;
  for (const road of sorted) {
    if (!FILL_CLASSES.has(road.cls) || road.link) continue;
    if (road.cls === 'service' && SKIP_SERVICE.has(road.service)) continue;
    if (road.tunnel || road.bridge) continue;
    // 총 길이
    let total = 0;
    const cum = [0];
    for (let i = 0; i + 1 < road.pts.length; i++) {
      total += dist(road.pts[i], road.pts[i + 1]);
      cum.push(total);
    }
    if (total < 12) continue;
    const rand = mulberry32((hashString(road.id) ^ seed) >>> 0);
    for (const side of [1, -1]) {
      let s = randIn(rand, 0, 3);
      while (s < total - 6) {
        const w = randIn(rand, 8, 14);
        const d = randIn(rand, 9, 12);
        const gap = randIn(rand, 0.5, 1.8);
        const mid = s + w / 2;
        const at = pointAt(road.pts, cum, mid);
        s += w + gap;
        if (!at) continue;
        const off = road.width / 2 + SIDE_GAP + d / 2;
        const cx = at.p[0] + side * at.t[1] * off;
        const cz = at.p[1] - side * at.t[0] * off;
        const yaw = Math.atan2(at.t[1], at.t[0]);
        let rect = rectAt(cx, cz, w, d, yaw);
        if (signedArea(rect) < 0) rect = rect.reverse();
        if (!inRegion(rect, region)) continue;
        if (!clearOfRoads(rect)) continue;
        if (!clearOfAreas(rect)) continue;
        if (!clearOfApartments(rect)) continue;
        if (!clearOfBuildings(rect)) continue;
        // 모양 고르기
        const roll = rand();
        const shopChance = road.cls === 'tertiary' ? 0.25 : 0.08;
        let kind;
        let levels;
        let roof = 'flat';
        if (roll < shopChance) {
          kind = 'shop';
          levels = 1;
        } else if (roll < shopChance + 0.12) {
          kind = 'house';
          levels = 2;
          roof = 'gable';
        } else {
          kind = 'villa';
          levels = 3 + Math.floor(rand() * 3);
        }
        const id = `i-${++counter}`;
        const b = {
          id,
          pts: rect,
          levels,
          h: levels * 3 + 1,
          kind,
          roof,
          seed: hashString(`${id}:${road.id}`),
          name: null,
          source: 'infill',
          basement: false,
        };
        placed.push(b);
        bGrid.add(b, bbox(rect));
      }
    }
  }
  return placed;
}

function pointAt(pts, cum, s) {
  for (let i = 0; i + 1 < pts.length; i++) {
    if (s <= cum[i + 1] || i + 2 === pts.length) {
      const l = cum[i + 1] - cum[i];
      if (l <= 0) return null;
      const k = Math.min(1, Math.max(0, (s - cum[i]) / l));
      return {
        p: [
          pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k,
          pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k,
        ],
        t: [(pts[i + 1][0] - pts[i][0]) / l, (pts[i + 1][1] - pts[i][1]) / l],
      };
    }
  }
  return null;
}
