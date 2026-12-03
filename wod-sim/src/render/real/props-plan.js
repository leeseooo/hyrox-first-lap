// 소품 놓을 자리 정하기(순수 함수, 같은 데이터면 늘 같은 결과).
// 가로등, 신호등, 도로명판, 정류장, 전봇대와 전선, 자전거, 분리수거, 주차 차량, 나무.
import { orientedRect, pointInPolygon, polylineLength } from './geom.js';
import { hash32, hashStr, mulberry32, pick } from './rng.js';
import { RANK } from './roads.js';

const CAR_COLORS = [
  0xf4f4f2, 0xf4f4f2, 0xf0f0ee, 0xeeeeea, 0xc4c8cc, 0xb4b9be, 0xa8adb3, 0x1c1e21, 0x1c1e21,
  0x26292d, 0x5e6368, 0x72777c, 0x1d2c4a, 0x6f1f22, 0xb7ad98, 0x2f4a3c,
];
const BIKE_COLORS = [0x3a6aa0, 0xb83a32, 0x2f7d4a, 0x303438, 0xd0a428];

// 꺾은선 위 s 지점의 점과 방향
export function pointAt(pts, s) {
  let acc = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const l = Math.hypot(bx - ax, bz - az);
    if (acc + l >= s || i + 2 === pts.length) {
      const t = l > 1e-9 ? Math.min(1, Math.max(0, (s - acc) / l)) : 0;
      return {
        x: ax + (bx - ax) * t,
        z: az + (bz - az) * t,
        dx: l ? (bx - ax) / l : 1,
        dz: l ? (bz - az) / l : 0,
      };
    }
    acc += l;
  }
  const [x, z] = pts[0];
  return { x, z, dx: 1, dz: 0 };
}

export function parkingStalls(pts) {
  const r = orientedRect(pts);
  if (r.w < 8 || r.d < 5) return [];
  const vx = -r.uz;
  const vz = r.ux;
  const out = [];
  const rows = r.d >= 12 ? [-1, 1] : [1];
  for (const side of rows) {
    const edge = (side * r.d) / 2 - side * 0.4;
    for (let s = -r.w / 2 + 0.6; s + 2.5 <= r.w / 2 - 0.6 + 1e-6; s += 2.5) {
      const sc = s + 1.25;
      const x0 = r.cx + r.ux * sc + vx * edge;
      const z0 = r.cz + r.uz * sc + vz * edge;
      const x = x0 - vx * side * 2.5;
      const z = z0 - vz * side * 2.5;
      // 차의 긴 쪽은 칸의 깊이 방향(v)
      if (
        pointInPolygon(x0, z0, pts) &&
        pointInPolygon(x - vx * side * 2, z - vz * side * 2, pts)
      ) {
        out.push({ x, z, dx: vx, dz: vz });
      }
    }
  }
  return out;
}

const isBuilt = (grid, x, z) => grid && grid.at(x, z, -1) >= 0;

export function planProps(data, { roadIndex, roads, grid, plans, junctions }) {
  const out = {
    lamps: [],
    signals: [],
    plates: [],
    busStops: [],
    poles: [],
    wires: [],
    bikes: [],
    recycles: [],
    cars: [],
    trees: [],
  };
  const route = data.route?.pts ?? [];
  const nearRoute = (x, z, d) =>
    route.some(
      (p) => Math.abs(p[0] - x) < d && Math.abs(p[1] - z) < d && Math.hypot(p[0] - x, p[1] - z) < d,
    );
  const crossings = data.crossings ?? [];
  const nearCrossing = (x, z, d) => crossings.some((c) => Math.hypot(c.x - x, c.z - z) < d);

  // 가로등: 가장 가까운 길 쪽으로 팔을 뻗는다
  for (const [x, z] of data.lamps ?? []) {
    if (isBuilt(grid, x, z)) continue;
    const n = roadIndex.nearest(x, z, 24);
    let dx = 0;
    let dz = 1;
    if (n && n.d > 0.2) {
      dx = (n.x - x) / n.d;
      dz = (n.z - z) / n.d;
    }
    out.lamps.push({ x, z, dx, dz });
  }

  // 신호등: 횡단보도 양 끝, 신호가 있는 곳에만(없어도 큰 길 건널목이면 둔다)
  crossings.forEach((cr, i) => {
    const n = roadIndex.nearest(cr.x, cr.z, 14);
    let rx;
    let rz;
    if (n) {
      rx = n.dx;
      rz = n.dz;
    } else {
      rx = -Math.cos(cr.yaw ?? 0);
      rz = Math.sin(cr.yaw ?? 0);
    }
    const px = -rz;
    const pz = rx;
    const W = cr.w ?? n?.road?.width ?? 8;
    if (cr.signal === false && W < 8) return;
    for (const s of [-1, 1]) {
      const along = s * 2.4;
      out.signals.push({
        x: cr.x + px * s * (W / 2 + 1.1) + rx * along,
        z: cr.z + pz * s * (W / 2 + 1.1) + rz * along,
        fx: -px * s,
        fz: -pz * s,
        red: (i + (s > 0 ? 1 : 0)) % 2 === 0,
      });
    }
  });
  // 큰길과 큰길이 만나는 곳(차량 신호등)
  (roads ?? []).forEach((r, ri) => {
    if (RANK[r.cls] < 3) return;
    for (const j of junctions?.[ri] ?? []) {
      if (j.otherW < 7 || RANK[roads[j.other].cls] < 3) continue;
      if (j.other < ri) continue;
      const p = pointAt(r.pts, j.s);
      if (nearCrossing(p.x, p.z, 18)) continue;
      const nx = -p.dz;
      const nz = p.dx;
      for (const s of [-1, 1]) {
        const off = r.width / 2 + 1.0;
        const al = -(j.half + 1.2);
        out.signals.push({
          x: p.x + nx * s * off + p.dx * al,
          z: p.z + nz * s * off + p.dz * al,
          fx: p.dx,
          fz: p.dz,
          red: (hash32(ri * 7 + (s > 0 ? 1 : 0)) & 1) === 0,
          vehicleOnly: true,
        });
      }
    }
  });

  // 도로명판
  for (const s of data.streetSigns ?? []) {
    if (isBuilt(grid, s.x, s.z)) continue;
    const n = roadIndex.nearest(s.x, s.z, 24);
    const ax = n ? n.dx : 1;
    const az = n ? n.dz : 0;
    // 판은 길과 나란한 방향을 향한다(차가 오는 쪽에서 읽는다). 남쪽에서 잘 보이는 쪽을 앞으로.
    const sgn = az >= 0 ? 1 : -1;
    out.plates.push({ x: s.x, z: s.z, nx: ax * sgn, nz: az * sgn, text: s.name, kind: s.kind });
  }

  // 버스 정류장
  for (const b of data.busStops ?? []) {
    const n = roadIndex.nearest(b.x, b.z, 30);
    const ax = n ? n.dx : Math.cos(b.yaw ?? 0);
    const az = n ? n.dz : Math.sin(b.yaw ?? 0);
    let tx = 0;
    let tz = 1;
    if (n && n.d > 0.2) {
      tx = (n.x - b.x) / n.d;
      tz = (n.z - b.z) / n.d;
    }
    out.busStops.push({
      x: b.x,
      z: b.z,
      ax,
      az,
      tx,
      tz,
      name: b.name || '정류장',
      ad: hash32(Math.round(b.x * 10) + Math.round(b.z * 10)) % 5,
    });
  }

  // 전봇대와 전선: 골목(보도 없는 좁은 길)을 따라 일정 간격으로
  (roads ?? []).forEach((r, ri) => {
    if (
      !['residential', 'service', 'tertiary'].includes(r.cls) ||
      r.width > 7.5 ||
      r.sidewalk !== 'none'
    )
      return;
    const len = polylineLength(r.pts);
    if (len < 24) return;
    const rnd = mulberry32(hashStr(r.id ?? String(ri)) + 11);
    const side = rnd() < 0.5 ? 1 : -1;
    const poles = [];
    for (let s = 6 + rnd() * 10; s < len - 4; s += 26 + rnd() * 10) {
      const p = pointAt(r.pts, s);
      const nx = -p.dz * side;
      const nz = p.dx * side;
      const off = r.width / 2 + 0.55;
      let x = p.x + nx * off;
      let z = p.z + nz * off;
      if (isBuilt(grid, x, z)) {
        x = p.x - nx * off;
        z = p.z - nz * off;
        if (isBuilt(grid, x, z)) continue;
      }
      if (nearCrossing(x, z, 6)) continue;
      const n = roadIndex.nearest(x, z, 8);
      if (n && n.ri !== ri && n.d < n.road.width / 2 + 0.6) continue;
      poles.push({ x, z, ry: Math.atan2(-p.dz, p.dx), transformer: rnd() < 0.25, road: ri });
    }
    for (let i = 0; i < poles.length; i++) {
      out.poles.push(poles[i]);
      if (i > 0)
        out.wires.push({
          a: poles[i - 1],
          b: poles[i],
          sag:
            0.35 +
            0.0016 * Math.hypot(poles[i].x - poles[i - 1].x, poles[i].z - poles[i - 1].z) ** 2,
        });
    }
  });

  // 건물 둘레 소품: 자전거, 분리수거
  for (const plan of plans ?? []) {
    if (plan.area < 30 && plan.kind !== 'shop') continue;
    const rnd = mulberry32(plan.seed + 91);
    const kindOk = ['villa', 'apartment', 'shop', 'house'].includes(plan.kind);
    if (!kindOk) continue;
    const edges = plan.edges.filter((e) => e.role !== 'party' && e.L >= 3.6);
    if (!edges.length) continue;
    if (rnd() < (plan.kind === 'shop' ? 0.22 : 0.3)) {
      const e = edges.find((q) => q.role === 'front') ?? edges[0];
      const n = 1 + Math.floor(rnd() * (plan.kind === 'apartment' ? 3 : 2));
      for (let k = 0; k < n; k++) {
        const t = 0.15 + rnd() * 0.7;
        const off = 0.55 + rnd() * 0.3;
        const x = e.ax + e.dx * e.L * t + e.nx * off;
        const z = e.az + e.dz * e.L * t + e.nz * off;
        if (isBuilt(grid, x, z) || nearRoute(x, z, 1.3)) continue;
        const nr = roadIndex.nearest(x, z, 6);
        if (nr && nr.d < nr.road.width / 2 + 0.3) continue;
        out.bikes.push({
          x,
          z,
          ry: Math.atan2(-e.dz, e.dx) + (rnd() < 0.5 ? 0 : Math.PI),
          color: pick(rnd, BIKE_COLORS),
        });
      }
    }
    if ((plan.kind === 'villa' || plan.kind === 'apartment') && rnd() < 0.26) {
      const e = edges.find((q) => q.role === 'side') ?? edges[edges.length - 1];
      const t = 0.3 + rnd() * 0.4;
      const off = 1.0;
      const x = e.ax + e.dx * e.L * t + e.nx * off;
      const z = e.az + e.dz * e.L * t + e.nz * off;
      const nr = roadIndex.nearest(x, z, 6);
      if (
        !isBuilt(grid, x, z) &&
        !nearRoute(x, z, 1.6) &&
        !(nr && nr.d < nr.road.width / 2 + 0.5)
      ) {
        out.recycles.push({ x, z, ry: Math.atan2(-e.dz, e.dx), seed: plan.seed });
      }
    }
  }

  // 주차 차량: 골목 가장자리와 주차장
  const placed = [];
  const addCar = (x, z, dx, dz, kindIdx, seed, ok = true) => {
    if (!ok) return;
    if (placed.some((p) => Math.hypot(p[0] - x, p[1] - z) < 4.2)) return;
    const rnd = mulberry32(seed);
    for (const [a, b] of [
      [2.2, 0.9],
      [-2.2, 0.9],
      [2.2, -0.9],
      [-2.2, -0.9],
      [0, 0],
    ]) {
      const px = x + dx * a - dz * b;
      const pz = z + dz * a + dx * b;
      if (isBuilt(grid, px, pz)) return;
      if (nearRoute(px, pz, 1.8)) return;
    }
    placed.push([x, z]);
    const kind = kindIdx ?? (rnd() < 0.18 ? 'truck' : rnd() < 0.4 ? 'suv' : 'sedan');
    out.cars.push({ x, z, ry: Math.atan2(-dz, dx), kind, color: pick(rnd, CAR_COLORS), seed });
  };
  (roads ?? []).forEach((r, ri) => {
    if (!['residential', 'service', 'tertiary'].includes(r.cls)) return;
    if (r.width < 4.2) return;
    const len = polylineLength(r.pts);
    const rnd = mulberry32(hashStr(r.id ?? String(ri)) + 77);
    const hasSw = r.sidewalk !== 'none';
    for (let s = 3.5; s < len - 3.5; s += 5.2 + rnd() * 2.2) {
      if (rnd() > (hasSw ? 0.34 : 0.3)) continue;
      const p = pointAt(r.pts, s);
      if ((junctions?.[ri] ?? []).some((j) => Math.abs(j.s - s) < j.half + 3.2)) continue;
      if (nearCrossing(p.x, p.z, 8)) continue;
      const side = rnd() < 0.5 ? 1 : -1;
      const off = r.width / 2 - 1.05;
      const x = p.x + -p.dz * side * off;
      const z = p.z + p.dx * side * off;
      const n = roadIndex.nearest(x, z, 4);
      if (!n || n.ri !== ri || n.d > r.width / 2) continue;
      const flip = rnd() < 0.5 ? 1 : -1;
      addCar(x, z, p.dx * flip, p.dz * flip, null, hash32(ri * 131 + Math.floor(s)));
    }
  });
  (data.areas ?? []).forEach((a, ai) => {
    if (a.kind !== 'parking') return;
    const rnd = mulberry32(ai + 4242);
    for (const st of parkingStalls(a.pts)) {
      if (rnd() < 0.5)
        addCar(
          st.x,
          st.z,
          st.dx * (rnd() < 0.5 ? 1 : -1),
          st.dz,
          null,
          hash32(Math.round(st.x * 7 + st.z * 13)),
        );
    }
  });

  // 나무: 건물 안과 차도 위는 뺀다
  for (const [x, z, h] of data.trees ?? []) {
    if (isBuilt(grid, x, z)) continue;
    const n = roadIndex.nearest(x, z, 10);
    if (n && n.d < n.road.width / 2 - 0.2) continue;
    const hv = hash32((Math.round(x * 4) * 73856093) ^ (Math.round(z * 4) * 19349663));
    const r = (hv % 1000) / 1000;
    const kind = r < 0.5 ? 'zelkova' : r < 0.78 ? 'ginkgo' : 'pine';
    out.trees.push({ x, z, h: h || 6.5, kind, rot: ((hv >> 9) % 628) / 100, seed: hv });
  }
  // 단지, 사무동 둘레 조경수: 건물 앞과 옆을 따라 일정 간격으로 심는다(같은 데이터면 같은 자리)
  for (const plan of plans ?? []) {
    if ((plan.kind !== 'apartment' && plan.kind !== 'office') || plan.area < 250) continue;
    const rnd = mulberry32(plan.seed + 313);
    for (const e of plan.edges) {
      if (e.role === 'party' || e.L < 8) continue;
      const gap = 6.5 + rnd() * 2;
      const n = Math.floor((e.L - 3) / gap);
      for (let k = 0; k <= n; k++) {
        if (rnd() < 0.3) continue;
        const t = (1.5 + k * gap + (rnd() - 0.5) * 1.2) / e.L;
        if (t > 0.97) continue;
        const off = 2.6 + rnd() * 2.2;
        const x = e.ax + e.dx * e.L * t + e.nx * off;
        const z = e.az + e.dz * e.L * t + e.nz * off;
        if (isBuilt(grid, x, z) || nearRoute(x, z, 1.6)) continue;
        const nr = roadIndex.nearest(x, z, 8);
        if (nr && nr.d < nr.road.width / 2 + 3) continue;
        const hv = hash32((Math.round(x * 4) * 73856093) ^ (Math.round(z * 4) * 19349663));
        const r = (hv % 1000) / 1000;
        out.trees.push({
          x,
          z,
          h: 5 + rnd() * 3,
          kind: r < 0.4 ? 'zelkova' : r < 0.6 ? 'ginkgo' : 'pine',
          rot: ((hv >> 9) % 628) / 100,
          seed: hv,
        });
      }
    }
  }
  return out;
}
