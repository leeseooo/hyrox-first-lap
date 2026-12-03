// 땅 면: 토지 이용(주거 마당, 공원 잔디, 주차장, 철도 자갈 ...)과 공원 길, 주차선.
// 순수 함수. 면은 청크 상자로 잘라 층에 쌓는다.
import { chunksOverlapping, chunkBox, clipPolygonToBox } from './chunks.js';
import { bboxOf, centroid, earClip, orientedRect, pointInPolygon } from './geom.js';
import { linearRgb } from './rng.js';

const WHITE = [...linearRgb(0xf0eee6), 0.9];

// kind -> { layer, y, tint, uv }
export const AREA_STYLE = {
  residential: { layer: 'floor', y: 0.002, tint: [1, 1, 1], uv: 12 },
  commercial: { layer: 'floor', y: 0.003, tint: [0.94, 0.95, 0.97], uv: 12 },
  retail: { layer: 'floor', y: 0.003, tint: [0.96, 0.95, 0.93], uv: 12 },
  industrial: { layer: 'gravel', y: 0.003, tint: [0.92, 0.9, 0.88], uv: 6 },
  railway: { layer: 'gravel', y: 0.004, tint: [0.82, 0.8, 0.76], uv: 6 },
  construction: { layer: 'gravel', y: 0.004, tint: [1.1, 0.95, 0.78], uv: 6 },
  school: { layer: 'floor', y: 0.004, tint: [1.12, 1.0, 0.84], uv: 12 },
  park: { layer: 'grass', y: 0.006, tint: [1, 1, 1], uv: 10 },
  wood: { layer: 'grass', y: 0.006, tint: [0.78, 0.92, 0.7], uv: 10 },
  parking: { layer: 'asphalt', y: 0.007, tint: [1.12, 1.12, 1.14], uv: 8 },
  water: { layer: 'floor', y: 0.005, tint: [0.35, 0.55, 0.78], uv: 12 },
};

function emitPolygon(sink, layer, pts, y, tint, uvK) {
  const bb = bboxOf(pts);
  for (const [cx, cz] of chunksOverlapping(bb, sink.size)) {
    const box = chunkBox(cx, cz, sink.size);
    const poly = clipPolygonToBox(pts, box);
    if (!poly || poly.length < 3) continue;
    const m = sink.layerOf(sink.chunk(cx, cz), layer);
    const c = [tint[0], tint[1], tint[2], 1];
    const base = m.count;
    for (const [x, z] of poly) m.vert(x, y, z, 0, 1, 0, x / uvK, z / uvK, c, -1);
    for (const [a, b, d] of earClip(poly)) {
      // 위(+y)를 보는 면이 앞면이 되도록 감는 순서를 맞춘다
      const ax = poly[b][0] - poly[a][0];
      const az = poly[b][1] - poly[a][1];
      const bx = poly[d][0] - poly[a][0];
      const bz = poly[d][1] - poly[a][1];
      // 법선 y = az*bx - ax*bz (x, z 가 오른손 좌표에서 위를 향하려면 이 값이 양수)
      if (az * bx - ax * bz >= 0) m.tri(base + a, base + b, base + d);
      else m.tri(base + a, base + d, base + b);
    }
  }
}

function emitStrip2(sink, layer, ax, az, bx, bz, w, y, col, uvK = 2.5) {
  const dx = bx - ax;
  const dz = bz - az;
  const l = Math.hypot(dx, dz);
  if (l < 0.05) return;
  const nx = (dz / l) * (w / 2);
  const nz = (-dx / l) * (w / 2);
  const m = sink.mesh(layer, (ax + bx) / 2, (az + bz) / 2);
  const p = [
    [ax + nx, y, az + nz],
    [bx + nx, y, bz + nz],
    [bx - nx, y, bz - nz],
    [ax - nx, y, az - nz],
  ];
  m.quadFacing(
    p,
    p.map((q) => [q[0] / uvK, q[2] / uvK]),
    col,
    [0, 1, 0],
  );
}

function parkPath(sink, pts, seedIdx) {
  const [cx, cz] = centroid(pts);
  const bb = bboxOf(pts);
  const w = bb.maxX - bb.minX;
  const d = bb.maxZ - bb.minZ;
  if (Math.min(w, d) < 14) return;
  // 가장자리 두 곳을 중심으로 이어서 굽은 길
  const horizontal = w >= d;
  const a = horizontal ? [bb.minX + w * 0.06, cz + d * 0.1] : [cx + w * 0.1, bb.minZ + d * 0.06];
  const b = horizontal ? [bb.maxX - w * 0.06, cz - d * 0.12] : [cx - w * 0.12, bb.maxZ - d * 0.06];
  const mid = [cx + (horizontal ? 0 : d * 0.08), cz + (horizontal ? d * 0.08 : 0)];
  const path = [
    a,
    [(a[0] + mid[0]) / 2, (a[1] + mid[1]) / 2],
    mid,
    [(mid[0] + b[0]) / 2, (mid[1] + b[1]) / 2],
    b,
  ];
  const col = [...linearRgb(0xb89a6a), 1];
  for (let i = 0; i + 1 < path.length; i++) {
    const [p, q] = [path[i], path[i + 1]];
    if (!pointInPolygon(p[0], p[1], pts) && !pointInPolygon(q[0], q[1], pts)) continue;
    emitStrip2(sink, 'paving', p[0], p[1], q[0], q[1], 2.2, 0.011 + seedIdx * 0.0002, col, 2.4);
  }
}

function parkingLines(sink, pts) {
  const r = orientedRect(pts);
  if (r.w < 8 || r.d < 5) return;
  const ux = r.ux;
  const uz = r.uz;
  const vx = -uz;
  const vz = ux;
  const inside = (x, z) => pointInPolygon(x, z, pts);
  const rows = r.d >= 12 ? [-1, 1] : [1];
  const stallW = 2.5;
  const stallD = 5;
  const y = 0.0105;
  for (const side of rows) {
    // 가장자리 쪽에서 안쪽으로 stallD
    const edge = (side * r.d) / 2 - side * 0.4;
    for (let s = -r.w / 2 + 0.6; s <= r.w / 2 - 0.6; s += stallW) {
      const x0 = r.cx + ux * s + vx * edge;
      const z0 = r.cz + uz * s + vz * edge;
      const x1 = x0 - vx * side * stallD;
      const z1 = z0 - vz * side * stallD;
      if (inside(x0, z0) && inside(x1, z1))
        emitStrip2(sink, 'paint', x0, z0, x1, z1, 0.1, y, WHITE, 2.5);
    }
    const ex0 = r.cx - ux * (r.w / 2 - 0.6) + vx * edge;
    const ez0 = r.cz - uz * (r.w / 2 - 0.6) + vz * edge;
    const ex1 = r.cx + ux * (r.w / 2 - 0.6) + vx * edge;
    const ez1 = r.cz + uz * (r.w / 2 - 0.6) + vz * edge;
    if (inside(ex0, ez0) && inside(ex1, ez1))
      emitStrip2(sink, 'paint', ex0, ez0, ex1, ez1, 0.1, y, WHITE, 2.5);
  }
}

export function buildGround(sink, data) {
  (data.areas ?? []).forEach((a, i) => {
    const st = AREA_STYLE[a.kind];
    if (!st || !a.pts || a.pts.length < 3) return;
    emitPolygon(sink, st.layer, a.pts, st.y + (i % 7) * 0.0002, st.tint, st.uv);
    if (a.kind === 'park') parkPath(sink, a.pts, i % 5);
    if (a.kind === 'parking') parkingLines(sink, a.pts);
  });
}
