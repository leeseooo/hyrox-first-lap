// OSM 원본(Overpass out geom) -> TownData(schema.js). 전부 순수 함수다(파일 · 네트워크 없음).
import { TOWN_DATA_VERSION } from './schema.js';
import { makeProjection, round2 } from './geo.js';
import {
  Grid,
  bbox,
  boxAround,
  centroid,
  clipPolylineToRect,
  closestOnPolyline,
  closestOnRing,
  dist,
  distToPolygon,
  hashString,
  mulberry32,
  pointInPolygon,
  polygonSegDist,
  polygonsOverlap,
  polylineLength,
  rectAt,
  signedArea,
} from './geom.js';
import { findWalkPath } from './graph.js';
import { findBigRoadCrossings, makeSteps, tidyPoints, toLabeledPoints } from './route.js';
import { makeInfill } from './infill.js';
import { PLATE_ALLEY, PLATE_ROAD } from './labels.js';

export const WALK_SPEED = 2.8; // m/s

/** highway 값 -> [등급, link 여부] */
const HIGHWAY = {
  trunk: ['trunk', false],
  trunk_link: ['trunk', true],
  primary: ['primary', false],
  primary_link: ['primary', true],
  secondary: ['secondary', false],
  secondary_link: ['secondary', true],
  tertiary: ['tertiary', false],
  tertiary_link: ['tertiary', true],
  residential: ['residential', false],
  unclassified: ['residential', false],
  living_street: ['residential', false],
  service: ['service', false],
  footway: ['footway', false],
  path: ['footway', false],
  cycleway: ['footway', false],
  steps: ['steps', false],
  pedestrian: ['pedestrian', false],
};

export const DEFAULT_WIDTH = {
  trunk: 20,
  primary: 16,
  secondary: 14,
  tertiary: 10,
  residential: 7,
  service: 4.5,
  footway: 2,
  steps: 2,
  pedestrian: 4,
};
const DEFAULT_LANES = {
  trunk: 4,
  primary: 4,
  secondary: 4,
  tertiary: 2,
  residential: 2,
  service: 0,
  footway: 0,
  steps: 0,
  pedestrian: 0,
};
const SIDEWALK_CLASSES = new Set(['trunk', 'primary', 'secondary', 'tertiary']);
export const BIG = new Set(['trunk', 'primary', 'secondary']);
const VEHICLE = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'residential', 'service']);

const num = (v) => {
  if (v === undefined || v === null) return null;
  const n = parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

const sameLatLon = (a, b) => a.lat === b.lat && a.lon === b.lon;

/** Overpass 결과를 로컬 m 좌표의 점과 선으로 바꾼다. */
export function parseOsm(raw, proj) {
  const nodes = [];
  const ways = [];
  for (const e of raw.elements || []) {
    if (e.type === 'node' && typeof e.lat === 'number') {
      nodes.push({ id: e.id, tags: e.tags || {}, p: proj.toLocal(e.lat, e.lon) });
    } else if (e.type === 'way' && Array.isArray(e.geometry) && e.geometry.length >= 2) {
      const g = e.geometry;
      const closed = g.length >= 4 && sameLatLon(g[0], g[g.length - 1]);
      const pts = [];
      const body = closed ? g.slice(0, -1) : g;
      for (const q of body) {
        const p = proj.toLocal(q.lat, q.lon);
        if (!pts.length || dist(pts[pts.length - 1], p) > 1e-6) pts.push(p);
      }
      ways.push({ id: e.id, tags: e.tags || {}, pts, closed });
    }
  }
  return { nodes, ways };
}

/** 원본 way 하나를 Road 로. 도로가 아니면 null. */
export function roadFromWay(way, region) {
  const hw = way.tags.highway;
  const def = HIGHWAY[hw];
  if (!def) return [];
  const [cls, link] = def;
  const t = way.tags;
  const lanesTag = num(t.lanes);
  let width = num(t.width);
  if (width === null) {
    if (lanesTag !== null && lanesTag > 0 && VEHICLE.has(cls)) width = Math.max(3, lanesTag * 3.3);
    else width = DEFAULT_WIDTH[cls];
    if (link) width = Math.min(width, Math.max(5, DEFAULT_WIDTH[cls] * 0.5));
  }
  const lanes = lanesTag !== null ? Math.round(lanesTag) : link ? 1 : DEFAULT_LANES[cls];
  const oneway = t.oneway === 'yes' || t.oneway === '1' || t.oneway === '-1' || link;
  let pts = way.pts;
  if (t.oneway === '-1') pts = [...pts].reverse();
  const pieces = region ? clipPolylineToRect(pts, region) : [pts];
  return pieces.map((piece, i) => ({
    id: pieces.length > 1 ? `r-${way.id}-${i}` : `r-${way.id}`,
    name: t.name || null,
    cls,
    link,
    width: round2(width),
    lanes,
    oneway,
    sidewalk: !link && SIDEWALK_CLASSES.has(cls) ? 'both' : 'none',
    bridge: !!t.bridge && t.bridge !== 'no',
    tunnel: !!t.tunnel && t.tunnel !== 'no',
    service: t.service || null,
    pts: piece,
  }));
}

export function buildRoads(ways, region) {
  const roads = [];
  for (const w of ways) {
    if (!w.tags.highway) continue;
    for (const r of roadFromWay(w, region)) roads.push(r);
  }
  return roads;
}

const DEFAULT_LEVELS = { apartments: 12, residential: 2, house: 2, detached: 2 };
const SKIP_BUILDING = new Set(['roof', 'shed', 'garage', 'garages', 'carport', 'kiosk', 'hut']);

function buildingKind(tags, inResidential) {
  const b = tags.building;
  const name = tags.name || '';
  if (b === 'apartments') return 'apartment';
  if (b === 'house' || b === 'detached') return 'house';
  if (b === 'retail' || b === 'commercial' || tags.shop) return 'shop';
  if (b === 'office') return 'office';
  if (b === 'train_station' || tags.public_transport === 'station') return 'station';
  if (b === 'church' || tags.amenity === 'place_of_worship') {
    return /교회|성당/.test(name) || b === 'church' ? 'church' : 'other';
  }
  if (
    [
      'school',
      'university',
      'college',
      'kindergarten',
      'townhall',
      'public',
      'government',
      'civic',
    ].includes(b) ||
    [
      'school',
      'university',
      'college',
      'kindergarten',
      'townhall',
      'post_office',
      'police',
      'fire_station',
    ].includes(tags.amenity)
  ) {
    return 'public';
  }
  if (b === 'residential') return 'villa';
  if (inResidential) return 'villa';
  return 'other';
}

export function buildBuildings(ways, areas) {
  const res = areas.filter((a) => a.kind === 'residential');
  const out = [];
  for (const w of ways) {
    const t = w.tags;
    if (!t.building || t.building === 'no' || SKIP_BUILDING.has(t.building)) continue;
    if (!w.closed || w.pts.length < 3) continue;
    let pts = w.pts.map((p) => [p[0], p[1]]);
    if (Math.abs(signedArea(pts)) < 6) continue;
    if (signedArea(pts) < 0) pts = pts.reverse();
    const c = centroid(pts);
    const inRes = res.some((a) => pointInPolygon(c, a.pts));
    const kind = buildingKind(t, inRes);
    let levels = num(t['building:levels']);
    if (levels === null || levels < 1) {
      levels = DEFAULT_LEVELS[t.building] ?? (kind === 'villa' ? 4 : 3);
      if (t.building === 'residential') levels = 2;
    }
    levels = Math.min(60, Math.max(1, Math.round(levels)));
    const id = `b-${w.id}`;
    out.push({
      id,
      pts,
      levels,
      h: levels * 3 + 1,
      kind,
      roof: /gabled|hipped/.test(t['roof:shape'] || '') ? 'gable' : 'flat',
      seed: hashString(id),
      name: t.name || null,
      source: 'osm',
      basement: false,
    });
  }
  return out;
}

function areaKind(t) {
  if (
    t.natural === 'water' ||
    t.waterway === 'riverbank' ||
    t.waterway === 'dock' ||
    t.landuse === 'reservoir'
  ) {
    return 'water';
  }
  if (['park', 'garden', 'pitch', 'playground', 'recreation_ground'].includes(t.leisure))
    return 'park';
  if (['grass', 'recreation_ground', 'village_green', 'meadow'].includes(t.landuse)) return 'park';
  if (t.natural === 'wood' || t.landuse === 'forest') return 'wood';
  if (t.amenity === 'parking') return 'parking';
  if (['school', 'university', 'college', 'kindergarten'].includes(t.amenity)) return 'school';
  if (
    ['residential', 'industrial', 'commercial', 'retail', 'railway', 'construction'].includes(
      t.landuse,
    )
  ) {
    return t.landuse;
  }
  return null;
}

export function buildAreas(ways) {
  const out = [];
  for (const w of ways) {
    if (!w.closed || w.pts.length < 3) continue;
    if (w.tags.building) continue; // 건물이 학교 태그를 겸한 경우는 건물로만
    const kind = areaKind(w.tags);
    if (!kind) continue;
    let pts = w.pts.map((p) => [p[0], p[1]]);
    if (signedArea(pts) < 0) pts = pts.reverse();
    out.push({ kind, pts });
  }
  return out;
}

/** 길 조각 검색용 격자 */
export function makeRoadIndex(roads) {
  const grid = new Grid(40);
  for (const r of roads) {
    const half = r.width / 2;
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const a = r.pts[i];
      const b = r.pts[i + 1];
      const box = {
        minX: Math.min(a[0], b[0]) - half,
        maxX: Math.max(a[0], b[0]) + half,
        minZ: Math.min(a[1], b[1]) - half,
        maxZ: Math.max(a[1], b[1]) + half,
      };
      grid.add({ a, b, road: r }, box);
    }
  }
  return {
    /** p 에서 margin 안에 있는 길(차도 폭 포함) 가운데 skipId 가 아닌 것이 있는가 */
    blocked(p, margin, skipId) {
      for (const s of grid.query(boxAround(p, margin + 12))) {
        if (skipId && s.road.id === skipId) continue;
        const d = closestOnPolyline(p, [s.a, s.b]).d;
        if (d < s.road.width / 2 + margin) return true;
      }
      return false;
    },
  };
}

export function makeBuildingIndex(buildings) {
  const grid = new Grid(40);
  for (const b of buildings) grid.add(b, bbox(b.pts));
  return {
    inside(p, margin = 0) {
      for (const b of grid.query(boxAround(p, margin + 1))) {
        if (pointInPolygon(p, b.pts) || (margin > 0 && closestOnRing(p, b.pts).d < margin))
          return true;
      }
      return false;
    },
    nearest(p, maxD) {
      let best = null;
      for (const b of grid.query(boxAround(p, maxD + 1))) {
        const d = distToPolygon(p, b.pts);
        if (d <= maxD && (!best || d < best.d)) best = { b, d };
      }
      return best;
    },
  };
}

function randIn(rand, lo, hi) {
  return lo + rand() * (hi - lo);
}

/** 가로수, 공원 나무, OSM 나무. [x, z, h][] */
export function buildTrees({ nodes, roads, areas, buildings, crossings = [] }) {
  const rand = mulberry32(0x7ee5);
  const bIndex = makeBuildingIndex(buildings);
  const rIndex = makeRoadIndex(roads);
  const trees = [];
  for (const n of nodes) {
    if (n.tags.natural === 'tree') {
      const h = num(n.tags.height) ?? randIn(rand, 4, 7);
      trees.push([n.p[0], n.p[1], h]);
    }
  }
  for (const r of roads) {
    if (!['trunk', 'primary', 'secondary'].includes(r.cls) || r.link || r.tunnel) continue;
    const rr = mulberry32(hashString(r.id) ^ 0x51ee);
    for (const side of [1, -1]) {
      let s = rr() * 6;
      const total = polylineLength(r.pts);
      while (s < total) {
        const q = pointAtLength(r.pts, s);
        const off = r.width / 2 + 1.2;
        const p = [q.p[0] + side * q.t[1] * off, q.p[1] - side * q.t[0] * off];
        const near = crossings.some((c) => dist([c.x, c.z], p) < c.w / 2 + 2);
        if (!near && !bIndex.inside(p, 1) && !rIndex.blocked(p, 0.8, r.id)) {
          trees.push([p[0], p[1], randIn(rr, 5, 7)]);
        }
        s += randIn(rr, 12, 16);
      }
    }
  }
  for (const a of areas) {
    if (a.kind !== 'wood' && a.kind !== 'park') continue;
    const box = bbox(a.pts);
    const area = Math.abs(signedArea(a.pts));
    const want = Math.min(
      a.kind === 'wood' ? 45 : 25,
      Math.max(3, Math.round(area / (a.kind === 'wood' ? 150 : 400))),
    );
    let got = 0;
    for (let tries = 0; tries < want * 25 && got < want; tries++) {
      const p = [randIn(rand, box.minX, box.maxX), randIn(rand, box.minZ, box.maxZ)];
      if (!pointInPolygon(p, a.pts) || bIndex.inside(p, 1) || rIndex.blocked(p, 1)) continue;
      trees.push([p[0], p[1], randIn(rand, 5, 8)]);
      got++;
    }
  }
  return trees;
}

function pointAtLength(pts, s) {
  let acc = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const l = dist(pts[i], pts[i + 1]);
    if (acc + l >= s || i + 2 === pts.length) {
      const k = l > 0 ? Math.min(1, (s - acc) / l) : 0;
      const t = l > 0 ? [(pts[i + 1][0] - pts[i][0]) / l, (pts[i + 1][1] - pts[i][1]) / l] : [1, 0];
      return {
        p: [
          pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k,
          pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k,
        ],
        t,
      };
    }
    acc += l;
  }
  return { p: pts[0], t: [1, 0] };
}

/** 가로등: OSM street_lamp 노드 + 큰 길 양쪽 25m 간격 */
export function buildLamps({ nodes, roads, buildings, trees, crossings = [] }) {
  const bIndex = makeBuildingIndex(buildings);
  const rIndex = makeRoadIndex(roads);
  const lamps = [];
  for (const n of nodes) if (n.tags.highway === 'street_lamp') lamps.push([n.p[0], n.p[1]]);
  for (const r of roads) {
    if (!['trunk', 'primary', 'secondary'].includes(r.cls) || r.link || r.tunnel) continue;
    const total = polylineLength(r.pts);
    for (const side of [1, -1]) {
      for (let s = side === 1 ? 12.5 : 0; s <= total; s += 25) {
        const q = pointAtLength(r.pts, s);
        const off = r.width / 2 + 0.6;
        const p = [q.p[0] + side * q.t[1] * off, q.p[1] - side * q.t[0] * off];
        if (crossings.some((c) => dist([c.x, c.z], p) < c.w / 2 + 2)) continue;
        if (bIndex.inside(p, 0.8) || rIndex.blocked(p, 0.4, r.id)) continue;
        if (trees.some((t) => Math.hypot(t[0] - p[0], t[1] - p[1]) < 2.5)) continue;
        lamps.push(p);
      }
    }
  }
  return lamps;
}

/** 길 위 점 p 의 가장 가까운 차도(도보 길 제외) */
function nearestVehicleRoad(p, roads, maxD) {
  let best = null;
  for (const r of roads) {
    if (!VEHICLE.has(r.cls)) continue;
    const c = closestOnPolyline(p, r.pts);
    if (
      c.d <= maxD &&
      (!best || r.width > best.road.width || (r.width === best.road.width && c.d < best.d))
    ) {
      best = { road: r, ...c };
    }
  }
  return best;
}

function segTangent(road, i) {
  const a = road.pts[i];
  const b = road.pts[Math.min(i + 1, road.pts.length - 1)];
  const l = dist(a, b) || 1;
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
}

export function buildCrossings(nodes, roads) {
  const signals = nodes.filter((n) => n.tags.highway === 'traffic_signals');
  const out = [];
  const make = (p, signal) => {
    const hit = nearestVehicleRoad(p, roads, 8);
    if (!hit || hit.road.cls === 'service') return;
    const t = segTangent(hit.road, hit.i);
    // 건너는 방향 = 도로의 수직. 앞 벡터 (sin yaw, cos yaw) = (-t.z, t.x)
    const yaw = Math.atan2(-t[1], t[0]);
    out.push({ x: hit.q[0], z: hit.q[1], yaw, signal, w: hit.road.width });
  };
  for (const n of nodes) {
    if (n.tags.highway === 'crossing' || n.tags.crossing) {
      const sig = n.tags.crossing === 'traffic_signals' || signals.some((s) => dist(s.p, n.p) < 15);
      make(n.p, sig);
    }
  }
  for (const s of signals) {
    if (!out.some((c) => dist([c.x, c.z], s.p) < 12)) make(s.p, true);
  }
  return dedupeByDistance(out, 6);
}

function dedupeByDistance(items, d) {
  const out = [];
  for (const it of items) {
    if (!out.some((o) => dist([o.x, o.z], [it.x, it.z]) < d)) out.push(it);
  }
  return out;
}

export function buildBusStops(nodes, roads) {
  const out = [];
  for (const n of nodes) {
    if (
      n.tags.highway !== 'bus_stop' &&
      !(n.tags.public_transport === 'platform' && n.tags.bus === 'yes')
    ) {
      continue;
    }
    const hit = nearestVehicleRoad(n.p, roads, 40);
    let yaw = 0;
    if (hit) yaw = Math.atan2(hit.q[0] - n.p[0], hit.q[1] - n.p[1]); // 차도를 바라본다
    out.push({ x: n.p[0], z: n.p[1], yaw, name: null }); // 정류장 이름은 화면에 내지 않는다
  }
  return out;
}

const POI_SKIP = new Set([
  'bench',
  'waste_basket',
  'parking',
  'parking_entrance',
  'bicycle_parking',
  'toilets',
  'shelter',
  'bus_station',
]);

export function buildPois(nodes, buildings) {
  const bIndex = makeBuildingIndex(buildings);
  const out = [];
  for (const n of nodes) {
    const t = n.tags;
    if (!t.name || (!t.shop && !t.amenity)) continue;
    if (t.amenity && POI_SKIP.has(t.amenity)) continue;
    const near = bIndex.nearest(n.p, 5);
    out.push({
      x: n.p[0],
      z: n.p[1],
      name: t.name,
      kind: t.shop || t.amenity,
      buildingId: near ? near.b.id : null,
    });
  }
  return out;
}

/** 번길이 큰 길과 만나는 곳마다 도로명판, 큰 길 교차로마다 큰 길 이름판 */
export function buildStreetSigns(roads, buildings) {
  const bIndex = makeBuildingIndex(buildings);
  const rIndex = makeRoadIndex(roads);
  const bigRoads = roads.filter((r) => BIG.has(r.cls) && !r.link && r.name);
  const signs = [];
  const place = (anchor, bigRoad, bigIdx, alley) => {
    const t = segTangent(bigRoad, bigIdx);
    // 골목이 있는 쪽(법선 방향)
    const left = [t[1], -t[0]];
    const side =
      Math.sign((alley.far[0] - anchor[0]) * left[0] + (alley.far[1] - anchor[1]) * left[1]) || 1;
    const nrm = [left[0] * side, left[1] * side];
    const edge = bigRoad.width / 2 + 0.8;
    const alongOff = alley.road.width / 2 + 1.2;
    const p = [
      anchor[0] + nrm[0] * edge + t[0] * alongOff,
      anchor[1] + nrm[1] * edge + t[1] * alongOff,
    ];
    return { p, nrm };
  };
  const ok = (p) => !bIndex.inside(p, 0.6);
  for (const r of roads) {
    if (!r.name || !/번길$/.test(r.name) || (r.cls !== 'service' && r.cls !== 'residential'))
      continue;
    for (const end of [0, r.pts.length - 1]) {
      const e = r.pts[end];
      const far = r.pts[end === 0 ? Math.min(3, r.pts.length - 1) : Math.max(0, r.pts.length - 4)];
      for (const big of bigRoads) {
        const c = closestOnPolyline(e, big.pts);
        if (c.d > 2.5) continue;
        const { p, nrm } = place(c.q, big, c.i, { far, road: r });
        if (!ok(p)) break;
        // 골목 쪽을 향한 판
        signs.push({
          x: p[0],
          z: p[1],
          yaw: Math.atan2(nrm[0], nrm[1]),
          name: PLATE_ALLEY,
          kind: 'alley',
        });
        break;
      }
    }
  }
  // 큰 길 교차로: 큰 길 점에 다른 도로(보행로 제외)가 같은 좌표로 붙은 곳
  const key = (p) => `${Math.round(p[0] * 20)},${Math.round(p[1] * 20)}`;
  const touch = new Map();
  for (const r of roads) {
    if (!VEHICLE.has(r.cls) || r.link) continue;
    for (const p of r.pts) {
      const k = key(p);
      if (!touch.has(k)) touch.set(k, new Set());
      touch.get(k).add(r.id);
    }
  }
  const seenBig = [];
  for (const big of bigRoads) {
    for (let i = 0; i < big.pts.length; i++) {
      const ids = touch.get(key(big.pts[i]));
      if (!ids || ids.size < 2) continue;
      if (seenBig.some((s) => s.name === big.name && dist(s.p, big.pts[i]) < 60)) continue;
      const other = roads.find((r) => r.id !== big.id && ids.has(r.id));
      if (!other) continue;
      const j = Math.min(i, big.pts.length - 2);
      const t = segTangent(big, j);
      const left = [t[1], -t[0]];
      // 교차로 모서리, 큰 길 바깥쪽
      const side = other.pts.some(
        (q) => (q[0] - big.pts[i][0]) * left[0] + (q[1] - big.pts[i][1]) * left[1] > 0,
      )
        ? 1
        : -1;
      const p = [
        big.pts[i][0] + left[0] * side * (big.width / 2 + 0.8) - t[0] * (other.width / 2 + 1.2),
        big.pts[i][1] + left[1] * side * (big.width / 2 + 0.8) - t[1] * (other.width / 2 + 1.2),
      ];
      if (!ok(p) || rIndex.blocked(p, 0.3, big.id)) continue;
      seenBig.push({ name: big.name, p: big.pts[i] });
      signs.push({
        x: p[0],
        z: p[1],
        yaw: Math.atan2(left[0] * side, left[1] * side),
        name: PLATE_ROAD,
        kind: 'road',
      });
    }
  }
  return signs;
}

/** 박스 건물(20x14)을 놓을 자리: 추정 위치에서 가까우면서 어떤 길과도 겹치지 않는 곳 */
function findGymSpot({ gymLocal, walk, roads, buildings }) {
  const clear = (rect) => {
    for (const r of roads) {
      if (r.tunnel) continue;
      const need =
        r.width / 2 +
        (r.cls === 'footway' || r.cls === 'steps' ? 0.8 : r.sidewalk === 'none' ? 1.5 : 3);
      for (let i = 0; i + 1 < r.pts.length; i++) {
        if (polygonSegDist(rect, r.pts[i], r.pts[i + 1]) < need) return false;
      }
    }
    for (const b of buildings) if (polygonsOverlap(rect, b.pts, 0.8)) return false;
    return true;
  };
  let best = null;
  for (const r of walk) {
    const c = closestOnPolyline(gymLocal, r.pts);
    if (c.d > 80) continue;
    let arc = 0;
    for (let i = 0; i < c.i; i++) arc += dist(r.pts[i], r.pts[i + 1]);
    arc += dist(r.pts[c.i], c.q);
    const total = polylineLength(r.pts);
    const walkW = r.sidewalk === 'none' ? 1.6 : 3.2;
    for (let slide = -48; slide <= 48; slide += 4) {
      const s = arc + slide;
      if (s < 0 || s > total) continue;
      const at = pointAtLength(r.pts, s);
      const yaw = Math.atan2(at.t[1], at.t[0]);
      for (const side of [1, -1]) {
        for (let extra = 0; extra <= 14; extra += 2) {
          const dc = r.width / 2 + walkW + 7 + extra;
          const center = [at.p[0] + side * at.t[1] * dc, at.p[1] - side * at.t[0] * dc];
          const cost = dist(center, gymLocal) + extra * 0.3;
          if (best && cost >= best.cost) continue;
          const rect = rectAt(center[0], center[1], 20, 14, yaw);
          if (clear(rect)) best = { cost, center, yaw };
        }
      }
    }
  }
  return best;
}

/** 박스 건물 찾기/만들기와 입구. */
export function placeGym({ gymLocal, cfg, buildings, roads }) {
  let building;
  let mapped = 'osm';
  let best = null;
  for (const b of buildings) {
    const d = distToPolygon(gymLocal, b.pts);
    if (!best || d < best.d) best = { b, d };
  }
  if (best && best.d <= 25) {
    building = best.b;
  } else {
    mapped = 'made';
    const walk = roads.filter((r) =>
      ['service', 'residential', 'tertiary', 'secondary', 'primary'].includes(r.cls),
    );
    let near = null;
    for (const r of walk) {
      const c = closestOnPolyline(gymLocal, r.pts);
      if (!near || c.d < near.d) near = { ...c, road: r };
    }
    let yaw = 0;
    let center = gymLocal;
    const spot = findGymSpot({ gymLocal, walk, roads, buildings });
    if (spot) {
      yaw = spot.yaw;
      center = spot.center;
    }
    building = {
      id: 'b-gym',
      pts: rectAt(center[0], center[1], 20, 14, yaw),
      levels: 5,
      h: 16,
      kind: 'office',
      roof: 'flat',
      seed: hashString('b-gym'),
      name: null,
      source: 'infill',
      basement: true,
    };
    if (signedArea(building.pts) < 0) building.pts.reverse();
    buildings.push(building);
  }
  building.basement = true;
  // 도로 쪽 외곽선 점
  const walk = roads.filter((r) =>
    [
      'service',
      'residential',
      'tertiary',
      'secondary',
      'primary',
      'footway',
      'pedestrian',
    ].includes(r.cls),
  );
  const ring = building.pts;
  let pick = null;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const l = dist(a, b);
    const n = Math.max(1, Math.floor(l / 0.5));
    for (let k = 0; k <= n; k++) {
      const p = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
      let nr = null;
      for (const r of walk) {
        const c = closestOnPolyline(p, r.pts);
        const gap = c.d - r.width / 2;
        if (!nr || gap < nr.gap) nr = { gap, q: c.q };
      }
      if (!nr) continue;
      const vertexPenalty = Math.min(dist(p, a), dist(p, b)) < 1.5 ? 3 : 0;
      const cost = nr.gap + vertexPenalty + 0.02 * dist(p, gymLocal);
      if (!pick || cost < pick.cost) pick = { cost, p, q: nr.q };
    }
  }
  const P = pick ? pick.p : centroid(ring);
  let dir = pick ? [pick.q[0] - P[0], pick.q[1] - P[1]] : [0, 1];
  const dl = Math.hypot(dir[0], dir[1]) || 1;
  dir = [dir[0] / dl, dir[1] / dl];
  const gym = {
    x: P[0] + dir[0] * 1.5,
    z: P[1] + dir[1] * 1.5,
    yaw: Math.atan2(-dir[0], -dir[1]),
    doorX: P[0],
    doorZ: P[1],
    buildingId: building.id,
    estimated: !!cfg.estimated,
    floor: cfg.floor || '지하1층',
    name: cfg.label || '박스',
  };
  return { gym, building, mapped };
}

/** 집: 집 문 앞은 원점. 도로 위가 아니면 가까운 길가로 옮긴다. */
export function placeHome({ roads, buildings }) {
  const origin = [0, 0];
  const walk = roads.filter((r) =>
    ['service', 'residential', 'tertiary', 'secondary', 'primary'].includes(r.cls),
  );
  let near = null;
  for (const r of walk) {
    const c = closestOnPolyline(origin, r.pts);
    if (!near || c.d < near.d) near = { ...c, road: r };
  }
  let p = origin;
  if (near && near.d > near.road.width / 2 + 1) {
    const n = [(origin[0] - near.q[0]) / near.d, (origin[1] - near.q[1]) / near.d];
    const edge = near.road.width / 2 + (near.road.sidewalk === 'none' ? 0.5 : 1.5);
    p = [near.q[0] + n[0] * edge, near.q[1] + n[1] * edge];
  }
  const bIndex = makeBuildingIndex(buildings);
  const nb = bIndex.nearest(p, 25);
  let door;
  if (nb) door = closestOnRing(p, nb.b.pts).q;
  return { p, door, snappedRoad: near ? near.road : null };
}

function fixYaw(a) {
  let v = a;
  while (v > Math.PI) v -= Math.PI * 2;
  while (v <= -Math.PI) v += Math.PI * 2;
  return v;
}

/** 내부용 속성(link, service)을 뺀 Road */
function toRoad(r) {
  const out = { ...r };
  delete out.link;
  delete out.service;
  return out;
}

/**
 * 메인. raw = Overpass JSON, config = route.config.json
 * @param {object} raw
 * @param {{origin:{lat:number,lon:number}, gym:object, bbox:number[]}} config
 */
export function buildTown(raw, config, opt = {}) {
  const proj = makeProjection(config.origin);
  const { nodes, ways } = parseOsm(raw, proj);
  const [s, w, n, e] = config.bbox; // 남, 서, 북, 동
  const sw = proj.toLocal(s, w);
  const ne = proj.toLocal(n, e);
  const region = { minX: sw[0], maxX: ne[0], minZ: ne[1], maxZ: sw[1] };

  const roads = buildRoads(ways, region);
  const areas = buildAreas(ways);
  const buildings = buildBuildings(ways, areas);
  const warnings = [];

  const gymLocal = proj.toLocal(config.gym.lat, config.gym.lon);
  const placed = placeGym({ gymLocal, cfg: config.gym, buildings, roads });
  const gymBuilding = placed.building;

  const infill = makeInfill({ roads, buildings, areas, region, seed: opt.seed ?? 20261202 });
  const infillCount = infill.length;
  buildings.push(...infill);

  // 집과 경로
  const home = placeHome({ roads, buildings });
  const gymTarget = [placed.gym.x, placed.gym.z];
  const found = findWalkPath(roads, home.p, gymTarget);
  let route = { pts: [], length: 0, steps: [] };
  let routeError = null;
  let bigCrossings = [];
  if (found.ok) {
    let labeled = toLabeledPoints(found.segs);
    labeled[labeled.length - 1].road = null; // 길 끝에서 박스 문까지는 연결 구간
    labeled = [
      { p: home.p, road: labeled[0].road },
      ...labeled,
      { p: gymTarget, road: null },
      { p: [placed.gym.doorX, placed.gym.doorZ], road: null },
    ];
    labeled = tidyPoints(labeled);
    const pts = labeled.map((q) => q.p);
    const length = polylineLength(pts);
    route = { pts, length, steps: makeSteps(labeled) };
    bigCrossings = findBigRoadCrossings(
      pts,
      roads.filter((r) => BIG.has(r.cls) && !r.link),
    );
  } else {
    routeError = found.reason;
    warnings.push(`경로를 못 찾음: ${found.reason}`);
  }

  let crossings = buildCrossings(nodes, roads);
  for (const c of bigCrossings) {
    if (crossings.some((x) => dist([x.x, x.z], c.p) < 20)) continue;
    const t = segTangent(c.road, closestOnPolyline(c.p, c.road.pts).i);
    crossings.push({
      x: c.p[0],
      z: c.p[1],
      yaw: Math.atan2(-t[1], t[0]),
      signal: false,
      w: c.road.width,
    });
  }
  crossings = dedupeByDistance(crossings, 6);

  const trees = buildTrees({ nodes, roads, areas, buildings, crossings });
  const lamps = buildLamps({ nodes, roads, buildings, trees, crossings });
  const busStops = buildBusStops(nodes, roads);
  const pois = buildPois(nodes, buildings);
  const streetSigns = buildStreetSigns(roads, buildings);

  // 집 방향/문
  let yaw = Math.PI;
  if (route.pts.length >= 2) {
    const q = route.pts[1];
    yaw = Math.atan2(q[0] - home.p[0], q[1] - home.p[1]);
  }
  const door = home.door || [home.p[0] - Math.sin(yaw) * 6, home.p[1] - Math.cos(yaw) * 6];
  const homeOut = { x: home.p[0], z: home.p[1], yaw, doorX: door[0], doorZ: door[1] };

  // 범위
  const ext = bbox([...roads.flatMap((r) => r.pts), ...buildings.flatMap((b) => b.pts)]);
  const pad = 15;
  const bounds = {
    minX: ext.minX - pad,
    maxX: ext.maxX + pad,
    minZ: ext.minZ - pad,
    maxZ: ext.maxZ + pad,
  };

  const town = {
    version: TOWN_DATA_VERSION,
    attribution: '© OpenStreetMap contributors',
    bounds,
    home: homeOut,
    gym: { ...placed.gym, yaw: fixYaw(placed.gym.yaw) },
    roads: roads.map(toRoad),
    buildings,
    areas,
    trees,
    lamps,
    crossings,
    busStops,
    pois,
    streetSigns,
    route,
  };
  return {
    town,
    stats: {
      roads: roads.length,
      osmBuildings: buildings.length - infillCount - (placed.mapped === 'made' ? 1 : 0),
      infillBuildings: infillCount,
      gymBuildingMapped: placed.mapped === 'osm' ? `osm:${gymBuilding.id}` : '새로 만듦',
      trees: trees.length,
      lamps: lamps.length,
      crossings: crossings.length,
      bigRoadCrossingsOnRoute: bigCrossings.length,
      junctionsFixed: found.graph ? found.graph.fixedJunctions : 0,
      routeLength: route.length,
      walkSeconds: route.length / WALK_SPEED,
      routeError,
      warnings,
    },
  };
}

/** JSON 으로 쓸 때 좌표는 소수 2자리, 각도는 3자리 */
export function serializeTown(town) {
  return JSON.stringify(town, (k, v) => {
    if (typeof v !== 'number') return v;
    if (k === 'yaw') return Math.round(v * 1000) / 1000;
    return Math.round(v * 100) / 100;
  });
}

export { polygonsOverlap };
