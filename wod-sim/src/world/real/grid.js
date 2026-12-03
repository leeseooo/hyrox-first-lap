// 건물 충돌: 다각형 충돌 도형과 균일 격자. DOM, 시계, Math.random 을 모른다.
//
// 충돌 도형(collider)은 기존 약속의 사각형({ x, z, w, d })에 더해 다각형을 쓸 수 있다.
//   다각형: { id, pts:[[x,z],...], x, z, w, d }  x, z, w, d 는 바깥 상자(중심과 크기)다. 이동 코드는 pts 가 있으면 다각형으로 푼다.
//   exempt: [{ x, z, r }]  (선택) 이 원 안에서는 이 도형이 없는 것으로 친다. 문 앞이나 안내 선이 건물 테두리를 지날 때 길을 터 준다.
//
// 격자: 건물이 수백 개라 매 걸음 전부 검사하면 느리다. cell(m) 칸으로 나눠 둔 격자에서 가까운 것만 꺼낸다.
//   grid.near(x, z, r) -> 반지름 r 원의 상자와 겹치는 칸에 든 도형들(원래 순서대로, 중복 없음).
//   돌려준 배열은 다음 near 호출 전까지만 유효하다(재사용한다).
//   선형 검사(전체 배열)와 격자 검사의 결과가 같도록 도형 순서를 지킨다.

const EPS = 1e-9;

// 다각형 도형. 점은 닫지 않은 바깥 테두리(처음 점을 끝에 반복하지 않는다)
export function polygonCollider(id, pts, extra = {}) {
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
  return {
    id,
    pts,
    x: (minX + maxX) / 2,
    z: (minZ + maxZ) / 2,
    w: maxX - minX,
    d: maxZ - minZ,
    ...extra,
  };
}

// 점이 다각형 안인가(짝수 홀수 규칙)
export function pointInPolygon(x, z, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const [xi, zi] = pts[i];
    const [xj, zj] = pts[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

// 점에서 다각형 테두리까지 가장 가까운 점과 거리 제곱
export function closestOnBoundary(x, z, pts) {
  let best = Infinity;
  let bx = x;
  let bz = z;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const ax = pts[j][0];
    const az = pts[j][1];
    const ex = pts[i][0] - ax;
    const ez = pts[i][1] - az;
    const len2 = ex * ex + ez * ez;
    const t = len2 > EPS ? Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / len2)) : 0;
    const qx = ax + ex * t;
    const qz = az + ez * t;
    const d2 = (x - qx) * (x - qx) + (z - qz) * (z - qz);
    if (d2 < best) {
      best = d2;
      bx = qx;
      bz = qz;
    }
  }
  return { x: bx, z: bz, d2: best };
}

// 원(x, z, r)이 다각형에 걸리면 테두리 밖으로 밀어낸 자리를, 아니면 null 을 돌려준다.
export function pushOutOfPolygon(x, z, r, c) {
  // 바깥 상자에서 r 넘게 떨어졌으면 닿을 수 없다
  if (
    x < c.x - c.w / 2 - r ||
    x > c.x + c.w / 2 + r ||
    z < c.z - c.d / 2 - r ||
    z > c.z + c.d / 2 + r
  ) {
    return null;
  }
  const near = closestOnBoundary(x, z, c.pts);
  const inside = pointInPolygon(x, z, c.pts);
  if (!inside && near.d2 >= r * r - EPS) return null;
  let dx;
  let dz;
  if (inside) {
    // 안에 들어왔다: 가장 가까운 테두리 쪽으로 빠져나가 r 만큼 더 간다
    dx = near.x - x;
    dz = near.z - z;
  } else {
    dx = x - near.x;
    dz = z - near.z;
  }
  let len = Math.hypot(dx, dz);
  if (len < EPS) {
    // 테두리 위에 정확히 서 있다: 상자 가운데에서 바깥쪽으로
    dx = near.x - c.x;
    dz = near.z - c.z;
    len = Math.hypot(dx, dz);
    if (len < EPS) {
      dx = 1;
      dz = 0;
      len = 1;
    }
  }
  return { x: near.x + (dx / len) * r, z: near.z + (dz / len) * r };
}

// 원(x, z, r)이 다각형과 겹치는가
export function circleHitsPolygon(x, z, r, c) {
  if (
    x < c.x - c.w / 2 - r ||
    x > c.x + c.w / 2 + r ||
    z < c.z - c.d / 2 - r ||
    z > c.z + c.d / 2 + r
  ) {
    return false;
  }
  if (pointInPolygon(x, z, c.pts)) return true;
  return closestOnBoundary(x, z, c.pts).d2 < r * r;
}

// 이 자리에서 이 도형이 비켜 주는가(exempt 원 안)
export function isExempt(c, x, z) {
  const list = c.exempt;
  if (!list) return false;
  for (const e of list) {
    const dx = x - e.x;
    const dz = z - e.z;
    if (dx * dx + dz * dz <= e.r * e.r) return true;
  }
  return false;
}

// 도형 목록(배열) 또는 격자에서 (x, z) 반지름 r 근처의 후보를 꺼낸다
export function candidates(colliders, x, z, r) {
  return Array.isArray(colliders) ? colliders : colliders.near(x, z, r);
}

export function createColliderGrid(colliders, cell = 16) {
  const cells = new Map();
  const key = (i, j) => (i + 50000) * 100003 + (j + 50000);
  colliders.forEach((c, n) => {
    const i0 = Math.floor((c.x - c.w / 2) / cell);
    const i1 = Math.floor((c.x + c.w / 2) / cell);
    const j0 = Math.floor((c.z - c.d / 2) / cell);
    const j1 = Math.floor((c.z + c.d / 2) / cell);
    for (let j = j0; j <= j1; j += 1) {
      for (let i = i0; i <= i1; i += 1) {
        const k = key(i, j);
        const list = cells.get(k);
        if (list) list.push(n);
        else cells.set(k, [n]);
      }
    }
  });
  const stamp = new Int32Array(colliders.length);
  let query = 0;
  const picked = [];
  const out = [];
  return {
    cell,
    size: colliders.length,
    colliders,
    near(x, z, r = 0) {
      query += 1;
      picked.length = 0;
      const i0 = Math.floor((x - r) / cell);
      const i1 = Math.floor((x + r) / cell);
      const j0 = Math.floor((z - r) / cell);
      const j1 = Math.floor((z + r) / cell);
      for (let j = j0; j <= j1; j += 1) {
        for (let i = i0; i <= i1; i += 1) {
          const list = cells.get(key(i, j));
          if (!list) continue;
          for (const n of list) {
            if (stamp[n] === query) continue;
            stamp[n] = query;
            picked.push(n);
          }
        }
      }
      picked.sort((a, b) => a - b);
      out.length = 0;
      for (const n of picked) out.push(colliders[n]);
      return out;
    },
  };
}
