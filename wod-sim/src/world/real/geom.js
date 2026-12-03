// 평면 도형 도우미. 좌표는 [x, z] (m).

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 문자열 -> 부호 없는 32비트 해시(FNV-1a). */
export function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** 신발끈 공식. 양수면 (x, z) 평면에서 반시계 방향(픽스처 사각형과 같은 방향). */
export function signedArea(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[(i + 1) % pts.length];
    s += x1 * z2 - x2 * z1;
  }
  return s / 2;
}

export function centroid(pts) {
  let x = 0;
  let z = 0;
  for (const p of pts) {
    x += p[0];
    z += p[1];
  }
  return [x / pts.length, z / pts.length];
}

export function bbox(pts) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { minX, maxX, minZ, maxZ };
}

export function pointInPolygon(p, poly) {
  const [x, z] = p;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** 점 p 에서 선분 ab 까지의 가장 가까운 점과 거리. t 는 0..1 */
export function closestOnSegment(p, a, b) {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  const q = [a[0] + t * dx, a[1] + t * dz];
  return { q, t, d: Math.hypot(p[0] - q[0], p[1] - q[1]) };
}

/** 꺾은선 위에서 p 와 가장 가까운 점. */
export function closestOnPolyline(p, pts) {
  let best = { q: pts[0], d: Infinity, i: 0, t: 0 };
  for (let i = 0; i + 1 < pts.length; i++) {
    const r = closestOnSegment(p, pts[i], pts[i + 1]);
    if (r.d < best.d) best = { ...r, i };
  }
  return best;
}

/** 닫힌 다각형 테두리 위의 가장 가까운 점. */
export function closestOnRing(p, ring) {
  let best = { q: ring[0], d: Infinity, i: 0, t: 0 };
  for (let i = 0; i < ring.length; i++) {
    const r = closestOnSegment(p, ring[i], ring[(i + 1) % ring.length]);
    if (r.d < best.d) best = { ...r, i };
  }
  return best;
}

/** 점에서 다각형까지 거리. 안이면 0. */
export function distToPolygon(p, poly) {
  if (pointInPolygon(p, poly)) return 0;
  return closestOnRing(p, poly).d;
}

/** 선분 ab 와 cd 의 교점. 없으면 null. */
export function segIntersect(a, b, c, d) {
  const rx = b[0] - a[0];
  const rz = b[1] - a[1];
  const sx = d[0] - c[0];
  const sz = d[1] - c[1];
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / den;
  const u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { p: [a[0] + t * rx, a[1] + t * rz], t, u };
}

function projectRange(poly, ax, az) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const [x, z] of poly) {
    const v = x * ax + z * az;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return [lo, hi];
}

/** 볼록 다각형 둘이 겹치는지(분리축 검사). margin 만큼 띄워야 안 겹친 것으로 본다. */
export function convexOverlap(a, b, margin = 0) {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const [x1, z1] = poly[i];
      const [x2, z2] = poly[(i + 1) % poly.length];
      const len = Math.hypot(x2 - x1, z2 - z1) || 1;
      const ax = -(z2 - z1) / len;
      const az = (x2 - x1) / len;
      const [aLo, aHi] = projectRange(a, ax, az);
      const [bLo, bHi] = projectRange(b, ax, az);
      if (aHi + margin <= bLo || bHi + margin <= aLo) return false;
    }
  }
  return true;
}

/**
 * 오목해도 되는 다각형 둘이 겹치는지. 테두리가 서로 교차하거나 한쪽이 한쪽 안에 있으면 참.
 * margin > 0 이면 테두리 사이 거리가 margin 미만인 경우도 겹침으로 본다.
 */
export function polygonsOverlap(a, b, margin = 0) {
  for (let i = 0; i < a.length; i++) {
    const a1 = a[i];
    const a2 = a[(i + 1) % a.length];
    for (let j = 0; j < b.length; j++) {
      const b1 = b[j];
      const b2 = b[(j + 1) % b.length];
      if (segIntersect(a1, a2, b1, b2)) return true;
      if (margin > 0 && segSegDist(a1, a2, b1, b2) < margin) return true;
    }
  }
  return pointInPolygon(a[0], b) || pointInPolygon(b[0], a);
}

export function segSegDist(a, b, c, d) {
  if (segIntersect(a, b, c, d)) return 0;
  return Math.min(
    closestOnSegment(a, c, d).d,
    closestOnSegment(b, c, d).d,
    closestOnSegment(c, a, b).d,
    closestOnSegment(d, a, b).d,
  );
}

/** 다각형 테두리와 선분 ab 사이 최소 거리(선분이 안에 들어 있으면 0). */
export function polygonSegDist(poly, a, b) {
  if (pointInPolygon(a, poly) || pointInPolygon(b, poly)) return 0;
  let m = Infinity;
  for (let i = 0; i < poly.length; i++) {
    m = Math.min(m, segSegDist(a, b, poly[i], poly[(i + 1) % poly.length]));
  }
  return m;
}

export function rectAt(cx, cz, w, d, yaw) {
  // 폭 w 는 방향 (cos yaw, sin yaw) 쪽, 깊이 d 는 그 수직 쪽
  const ux = Math.cos(yaw);
  const uz = Math.sin(yaw);
  const vx = -uz;
  const vz = ux;
  const hw = w / 2;
  const hd = d / 2;
  return [
    [cx - ux * hw - vx * hd, cz - uz * hw - vz * hd],
    [cx + ux * hw - vx * hd, cz + uz * hw - vz * hd],
    [cx + ux * hw + vx * hd, cz + uz * hw + vz * hd],
    [cx - ux * hw + vx * hd, cz - uz * hw + vz * hd],
  ];
}

export function polylineLength(pts) {
  let l = 0;
  for (let i = 0; i + 1 < pts.length; i++) l += dist(pts[i], pts[i + 1]);
  return l;
}

/** 선분 ab 를 사각형으로 자른 조각(Liang-Barsky). 밖이면 null. */
function clipSegment(a, b, r) {
  let t0 = 0;
  let t1 = 1;
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const checks = [
    [-dx, a[0] - r.minX],
    [dx, r.maxX - a[0]],
    [-dz, a[1] - r.minZ],
    [dz, r.maxZ - a[1]],
  ];
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return null;
    } else {
      const t = q / p;
      if (p < 0) {
        if (t > t1) return null;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return null;
        if (t < t1) t1 = t;
      }
    }
  }
  return [
    [a[0] + t0 * dx, a[1] + t0 * dz],
    [a[0] + t1 * dx, a[1] + t1 * dz],
  ];
}

/** 꺾은선을 사각형 안쪽 조각들로 자른다. */
export function clipPolylineToRect(pts, r) {
  const out = [];
  let cur = [];
  const flush = () => {
    if (cur.length >= 2) out.push(cur);
    cur = [];
  };
  for (let i = 0; i + 1 < pts.length; i++) {
    const c = clipSegment(pts[i], pts[i + 1], r);
    if (!c) {
      flush();
      continue;
    }
    const [c0, c1] = c;
    if (cur.length && dist(cur[cur.length - 1], c0) > 1e-6) flush();
    if (!cur.length) cur.push(c0);
    if (dist(c0, c1) > 1e-9) cur.push(c1);
    if (dist(c1, pts[i + 1]) > 1e-6) flush();
  }
  flush();
  return out;
}

/** 균일 격자. 항목마다 경계 상자를 넣고 상자 질의로 후보를 얻는다. */
export class Grid {
  constructor(cell = 32) {
    this.cell = cell;
    this.map = new Map();
  }

  _range(box) {
    const c = this.cell;
    return [
      Math.floor(box.minX / c),
      Math.floor(box.maxX / c),
      Math.floor(box.minZ / c),
      Math.floor(box.maxZ / c),
    ];
  }

  add(item, box) {
    const [x0, x1, z0, z1] = this._range(box);
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) {
        const k = `${x},${z}`;
        let arr = this.map.get(k);
        if (!arr) this.map.set(k, (arr = []));
        arr.push(item);
      }
    }
  }

  query(box) {
    const [x0, x1, z0, z1] = this._range(box);
    const seen = new Set();
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) {
        const arr = this.map.get(`${x},${z}`);
        if (!arr) continue;
        for (const it of arr) seen.add(it);
      }
    }
    return [...seen];
  }
}

export function boxAround(p, r) {
  return { minX: p[0] - r, maxX: p[0] + r, minZ: p[1] - r, maxZ: p[1] + r };
}
