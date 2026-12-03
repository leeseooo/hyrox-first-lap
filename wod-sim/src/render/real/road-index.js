// 길 조각 격자: 어느 점에서 가장 가까운 차도를 빨리 찾는다. 순수 함수.
import { nearestOnSegment } from './geom.js';

const CELL = 24;

export class RoadIndex {
  // roads: 길 목록(pts, width). filter: 넣을 길을 고르는 함수
  constructor(roads, filter = () => true) {
    this.cells = new Map();
    this.roads = roads;
    roads.forEach((r, ri) => {
      if (!filter(r)) return;
      for (let i = 0; i + 1 < r.pts.length; i++) {
        const [ax, az] = r.pts[i];
        const [bx, bz] = r.pts[i + 1];
        const seg = { ri, i, ax, az, bx, bz };
        const x0 = Math.floor(Math.min(ax, bx) / CELL) - 0;
        const x1 = Math.floor(Math.max(ax, bx) / CELL);
        const z0 = Math.floor(Math.min(az, bz) / CELL);
        const z1 = Math.floor(Math.max(az, bz) / CELL);
        for (let cz = z0; cz <= z1; cz++)
          for (let cx = x0; cx <= x1; cx++) {
            const k = cx + ',' + cz;
            let l = this.cells.get(k);
            if (!l) this.cells.set(k, (l = []));
            l.push(seg);
          }
      }
    });
  }

  // 반경 maxD 안에서 가장 가까운 길 조각: { road, ri, x, z, d, edge(차도 가장자리까지 거리), dx, dz } 또는 null
  nearest(px, pz, maxD = 30) {
    const r = Math.ceil(maxD / CELL);
    const cx = Math.floor(px / CELL);
    const cz = Math.floor(pz / CELL);
    let best = null;
    const seen = new Set();
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) {
        const l = this.cells.get(cx + dx + ',' + (cz + dz));
        if (!l) continue;
        for (const s of l) {
          if (seen.has(s)) continue;
          seen.add(s);
          const n = nearestOnSegment(px, pz, s.ax, s.az, s.bx, s.bz);
          if (n.d > maxD) continue;
          if (!best || n.d < best.d) {
            const len = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1;
            best = {
              ri: s.ri,
              road: this.roads[s.ri],
              x: n.x,
              z: n.z,
              d: n.d,
              dx: (s.bx - s.ax) / len,
              dz: (s.bz - s.az) / len,
            };
          }
        }
      }
    if (best) best.edge = best.d - best.road.width / 2;
    return best;
  }

  // 반경 안의 모든 조각(중복 없이)
  within(px, pz, maxD) {
    const r = Math.ceil(maxD / CELL);
    const cx = Math.floor(px / CELL);
    const cz = Math.floor(pz / CELL);
    const out = [];
    const seen = new Set();
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) {
        const l = this.cells.get(cx + dx + ',' + (cz + dz));
        if (!l) continue;
        for (const s of l) {
          if (seen.has(s)) continue;
          seen.add(s);
          const n = nearestOnSegment(px, pz, s.ax, s.az, s.bx, s.bz);
          if (n.d <= maxD) out.push({ seg: s, d: n.d });
        }
      }
    return out;
  }
}
