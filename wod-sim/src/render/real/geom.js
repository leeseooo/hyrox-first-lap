// 평면 기하(x, z) 도우미. 점은 [x, z]. three.js 를 모른다.

export function signedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[(i + 1) % pts.length];
    a += x0 * z1 - x1 * z0;
  }
  return a / 2;
}

// x 동쪽, z 남쪽 좌표에서 위에서 내려다보면 signedArea > 0 이 시계 방향이다.
// 우리는 "바깥 법선이 오른쪽"인 순서(위에서 볼 때 시계 방향 = signedArea > 0)로 통일한다.
export function ensureCw(pts) {
  return signedArea(pts) >= 0 ? pts.slice() : pts.slice().reverse();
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

export function bboxOf(pts) {
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { minX, minZ, maxX, maxZ };
}

export function polylineLength(pts) {
  let l = 0;
  for (let i = 1; i < pts.length; i++)
    l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return l;
}

export function pointInPolygon(x, z, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i];
    const [xj, zj] = pts[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

// 점 p 에서 선분 a-b 까지: { x, z, t(0..1), d }
export function nearestOnSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  const x = ax + dx * t;
  const z = az + dz * t;
  return { x, z, t, d: Math.hypot(px - x, pz - z) };
}

// 꺾은선에서 가장 가까운 점: { x, z, d, s(꺾은선을 따라 온 거리), dx, dz(단위 진행 방향), seg }
export function nearestOnPolyline(px, pz, pts) {
  let best = null;
  let acc = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    const n = nearestOnSegment(px, pz, ax, az, bx, bz);
    if (!best || n.d < best.d) {
      best = {
        x: n.x,
        z: n.z,
        d: n.d,
        s: acc + len * n.t,
        dx: len > 1e-9 ? (bx - ax) / len : 1,
        dz: len > 1e-9 ? (bz - az) / len : 0,
        seg: i,
      };
    }
    acc += len;
  }
  return best;
}

// 선분 교차: { t(a-b 위 0..1), u(c-d 위 0..1), x, z } 또는 null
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
  return { t, u, x: a[0] + rx * t, z: a[1] + rz * t };
}

// 꺾은선을 maxLen 이하 조각으로 쪼갠다(청크 경계로 나누기 위해)
export function resample(pts, maxLen) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / maxLen));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  return out;
}

// 꺾은선의 각 점에서 단위 접선과 왼쪽 법선(진행 방향의 왼쪽, 위에서 볼 때)과 마이터 배율을 구한다.
// 왼쪽 = (dz, -dx). 북쪽(-z)으로 걸으면 서쪽(-x).
export function frames(pts, miterLimit = 2.2) {
  const n = pts.length;
  const out = [];
  let s = 0;
  for (let i = 0; i < n; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(n - 1, i + 1)];
    const cur = pts[i];
    let d0x = cur[0] - prev[0];
    let d0z = cur[1] - prev[1];
    let d1x = next[0] - cur[0];
    let d1z = next[1] - cur[1];
    const l0 = Math.hypot(d0x, d0z);
    const l1 = Math.hypot(d1x, d1z);
    if (l0 < 1e-9) {
      d0x = d1x;
      d0z = d1z;
    } else {
      d0x /= l0;
      d0z /= l0;
    }
    if (l1 < 1e-9) {
      d1x = d0x;
      d1z = d0z;
    } else {
      d1x /= l1;
      d1z /= l1;
    }
    let tx = d0x + d1x;
    let tz = d0z + d1z;
    const tl = Math.hypot(tx, tz);
    if (tl < 1e-6) {
      tx = d1x;
      tz = d1z;
    } else {
      tx /= tl;
      tz /= tl;
    }
    // 왼쪽 법선과 마이터 배율(1/cos(꺾임/2))
    const nx = tz;
    const nz = -tx;
    const cos = nx * d1z + nz * -d1x; // 법선과 구간 법선의 내적
    const miter = Math.min(miterLimit, 1 / Math.max(0.35, cos));
    if (i > 0) s += Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
    out.push({ x: cur[0], z: cur[1], tx, tz, nx, nz, miter, s });
  }
  return out;
}

// 꺾은선 옆으로 off 만큼 민 점들(왼쪽이 +). 마이터를 쓴다.
export function offsetPolyline(pts, off) {
  return frames(pts).map((f) => [f.x + f.nx * off * f.miter, f.z + f.nz * off * f.miter]);
}

// 다각형의 가장 작은 회전 사각형: { cx, cz, ux, uz(긴 변 단위 방향), w(ux 방향 길이), d, }
export function orientedRect(pts) {
  let best = null;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % pts.length];
    const l = Math.hypot(bx - ax, bz - az);
    if (l < 0.3) continue;
    const ux = (bx - ax) / l;
    const uz = (bz - az) / l;
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const [x, z] of pts) {
      const u = (x - ax) * ux + (z - az) * uz;
      const v = -(x - ax) * uz + (z - az) * ux;
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    const area = (maxU - minU) * (maxV - minV);
    if (!best || area < best.area) best = { area, ax, az, ux, uz, minU, maxU, minV, maxV };
  }
  if (!best) {
    const bb = bboxOf(pts);
    return {
      cx: (bb.minX + bb.maxX) / 2,
      cz: (bb.minZ + bb.maxZ) / 2,
      ux: 1,
      uz: 0,
      w: bb.maxX - bb.minX,
      d: bb.maxZ - bb.minZ,
    };
  }
  let { ux, uz } = best;
  let w = best.maxU - best.minU;
  let d = best.maxV - best.minV;
  const cu = (best.minU + best.maxU) / 2;
  const cv = (best.minV + best.maxV) / 2;
  const cx = best.ax + ux * cu - uz * cv;
  const cz = best.az + uz * cu + ux * cv;
  if (d > w) {
    // 긴 변이 ux 가 되도록 돌린다
    [w, d] = [d, w];
    [ux, uz] = [-uz, ux];
  }
  return { cx, cz, ux, uz, w, d };
}

// 다각형 안쪽/바깥쪽으로 변마다 민 다각형(마이터). off > 0 이면 바깥쪽. 시계 방향(ensureCw) 다각형을 가정한다.
export function insetPolygon(pts, off) {
  const n = pts.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i + n - 1) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const e0 = [p1[0] - p0[0], p1[1] - p0[1]];
    const e1 = [p2[0] - p1[0], p2[1] - p1[1]];
    const l0 = Math.hypot(...e0) || 1;
    const l1 = Math.hypot(...e1) || 1;
    // signedArea > 0 인 다각형에서 바깥쪽 법선 = (dz, -dx)
    const n0 = [e0[1] / l0, -e0[0] / l0];
    const n1 = [e1[1] / l1, -e1[0] / l1];
    let mx = n0[0] + n1[0];
    let mz = n0[1] + n1[1];
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-6) {
      mx = n1[0];
      mz = n1[1];
    } else {
      mx /= ml;
      mz /= ml;
    }
    const cos = Math.max(0.4, mx * n1[0] + mz * n1[1]);
    out.push([p1[0] + (mx * off) / cos, p1[1] + (mz * off) / cos]);
  }
  return out;
}

// 귀 자르기 삼각분할. 오목해도 된다. 돌려주는 값: 점 번호 세 개씩의 목록(원래 점 순서 기준)
export function earClip(pts) {
  const n = pts.length;
  if (n < 3) return [];
  const idx = [];
  for (let i = 0; i < n; i++) idx.push(i);
  if (signedArea(pts) < 0) idx.reverse();
  const cross = (a, b, c) =>
    (pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) -
    (pts[b][1] - pts[a][1]) * (pts[c][0] - pts[a][0]);
  const inTri = (p, a, b, c) => {
    const d1 =
      (p[0] - pts[b][0]) * (pts[a][1] - pts[b][1]) - (pts[a][0] - pts[b][0]) * (p[1] - pts[b][1]);
    const d2 =
      (p[0] - pts[c][0]) * (pts[b][1] - pts[c][1]) - (pts[b][0] - pts[c][0]) * (p[1] - pts[c][1]);
    const d3 =
      (p[0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[c][0] - pts[a][0]) * (p[1] - pts[a][1]);
    const neg = d1 < 0 || d2 < 0 || d3 < 0;
    const pos = d1 > 0 || d2 > 0 || d3 > 0;
    return !(neg && pos);
  };
  const tris = [];
  let guard = n * n + 10;
  let k = 0;
  while (idx.length > 3 && guard-- > 0) {
    const m = idx.length;
    const a = idx[(k + m - 1) % m];
    const b = idx[k % m];
    const c = idx[(k + 1) % m];
    // idx 는 signedArea > 0 순서: 볼록 꼭짓점은 cross > 0
    let ear = cross(a, b, c) > 1e-9;
    if (ear) {
      for (const j of idx) {
        if (j === a || j === b || j === c) continue;
        if (inTri(pts[j], a, b, c)) {
          ear = false;
          break;
        }
      }
    }
    if (ear) {
      tris.push([a, b, c]);
      idx.splice(k % m, 1);
      k = k % idx.length;
    } else k = (k + 1) % m;
  }
  if (idx.length === 3) tris.push([idx[0], idx[1], idx[2]]);
  return tris;
}
