// 만든 TownData 가 말이 되는지 세어 본다(겹침, 길 위 건물, 경로가 건물 안).
import {
  Grid,
  bbox,
  boxAround,
  convexOverlap,
  dist,
  pointInPolygon,
  polygonSegDist,
  polygonsOverlap,
} from './geom.js';

const VEHICLE = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'residential', 'service']);

export function validateTown(town) {
  const buildings = town.buildings;
  const grid = new Grid(40);
  for (const b of buildings) grid.add(b, bbox(b.pts));

  let infillOverlaps = 0;
  let osmInfillOverlaps = 0;
  const infill = buildings.filter((b) => b.source === 'infill');
  for (const b of infill) {
    const bb = bbox(b.pts);
    for (const o of grid.query(bb)) {
      if (o === b || o.id <= b.id) continue;
      if (o.source === 'infill') {
        if (convexOverlap(b.pts, o.pts, 0)) infillOverlaps++;
      } else if (polygonsOverlap(b.pts, o.pts, 0)) osmInfillOverlaps++;
    }
  }

  const roadGrid = new Grid(40);
  const segs = [];
  for (const r of town.roads) {
    if (!VEHICLE.has(r.cls)) continue;
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const s = { a: r.pts[i], b: r.pts[i + 1], half: r.width / 2, road: r };
      segs.push(s);
      roadGrid.add(s, {
        minX: Math.min(s.a[0], s.b[0]) - s.half,
        maxX: Math.max(s.a[0], s.b[0]) + s.half,
        minZ: Math.min(s.a[1], s.b[1]) - s.half,
        maxZ: Math.max(s.a[1], s.b[1]) + s.half,
      });
    }
  }
  const onRoad = { infill: 0, osm: 0 };
  const onRoadOsmList = [];
  for (const b of buildings) {
    const bb = bbox(b.pts);
    let hit = false;
    for (const s of roadGrid.query(bb)) {
      if (s.road.tunnel || s.road.bridge) continue;
      if (polygonSegDist(b.pts, s.a, s.b) < s.half - 0.05) {
        hit = true;
        if (b.source !== 'infill') onRoadOsmList.push([b.id, s.road.name || s.road.id]);
        break;
      }
    }
    if (hit) onRoad[b.source === 'infill' ? 'infill' : 'osm']++;
  }

  let routeInBuilding = 0;
  const rp = town.route.pts;
  for (let i = 0; i < rp.length; i++) {
    for (const b of grid.query(boxAround(rp[i], 1))) {
      // 박스 건물의 문 점은 테두리 위라 제외
      if (i === rp.length - 1 && b.id === town.gym.buildingId) continue;
      if (pointInPolygon(rp[i], b.pts)) routeInBuilding++;
    }
  }
  const home = town.home;
  const gym = town.gym;
  const startOff = rp.length ? dist(rp[0], [home.x, home.z]) : null;
  const endOff = rp.length ? dist(rp[rp.length - 1], [gym.doorX, gym.doorZ]) : null;
  return {
    infillOverlaps,
    osmInfillOverlaps,
    onRoad,
    onRoadOsmList: onRoadOsmList.slice(0, 8),
    routeInBuilding,
    startOff,
    endOff,
  };
}
