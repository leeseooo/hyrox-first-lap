// 정점 데이터 모으는 도구. three.js 를 모른다(나중에 BufferGeometry 로 옮긴다).
// 속성: position(3), normal(3), uv(2), color(4: rgba, 선형), bid(1: 건물 번호, 가림 처리용)

export class MeshData {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.uv = [];
    this.col = [];
    this.bid = [];
    this.idx = [];
    this.count = 0;
  }

  // 정점 하나를 넣고 번호를 돌려준다
  vert(x, y, z, nx, ny, nz, u, v, c = [1, 1, 1, 1], bid = -1) {
    this.pos.push(x, y, z);
    this.nor.push(nx, ny, nz);
    this.uv.push(u, v);
    this.col.push(c[0], c[1], c[2], c.length > 3 ? c[3] : 1);
    this.bid.push(bid);
    return this.count++;
  }

  tri(a, b, c) {
    this.idx.push(a, b, c);
  }

  // 사각형 네 정점 a b c d (돌아가는 순서). 앞면은 a,b,c 가 반시계로 보이는 쪽(three 규칙).
  quadIdx(a, b, c, d) {
    this.idx.push(a, b, c, a, c, d);
  }

  // 법선이 want 쪽을 보도록 사각형을 넣는다(점 순서에 상관없이)
  quadFacing(p, uv, cols, want, bid = -1) {
    const ux = p[1][0] - p[0][0];
    const uy = p[1][1] - p[0][1];
    const uz = p[1][2] - p[0][2];
    const vx = p[2][0] - p[0][0];
    const vy = p[2][1] - p[0][1];
    const vz = p[2][2] - p[0][2];
    const d =
      (uy * vz - uz * vy) * want[0] + (uz * vx - ux * vz) * want[1] + (ux * vy - uy * vx) * want[2];
    this.quad(p, uv, cols, bid, d < 0);
  }

  // 법선을 직접 계산해서 사각형을 넣는다. p 는 [x,y,z] 네 개, uv 는 [u,v] 네 개, cols 는 색 네 개(또는 하나).
  quad(p, uv, cols, bid = -1, flip = false) {
    const [p0, p1, p2] = p;
    const ux = p1[0] - p0[0];
    const uy = p1[1] - p0[1];
    const uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0];
    const vy = p2[1] - p0[1];
    const vz = p2[2] - p0[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    if (flip) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const c = (i) => (Array.isArray(cols[0]) ? cols[i] : cols);
    const ids = [0, 1, 2, 3].map((i) =>
      this.vert(p[i][0], p[i][1], p[i][2], nx, ny, nz, uv[i][0], uv[i][1], c(i), bid),
    );
    if (flip) this.quadIdx(ids[0], ids[3], ids[2], ids[1]);
    else this.quadIdx(ids[0], ids[1], ids[2], ids[3]);
  }

  // 위를 보는 삼각형 모음(다각형 지붕이나 바닥). tris 는 [i,j,k,...] (pts 의 번호). y 는 높이.
  fan(pts, tris, y, uvFn, col, bid = -1, up = true) {
    const base = this.count;
    for (const [x, z] of pts) {
      const [u, v] = uvFn(x, z);
      this.vert(x, y, z, 0, up ? 1 : -1, 0, u, v, col, bid);
    }
    for (let i = 0; i < tris.length; i += 3) {
      const a = base + tris[i];
      const b = base + tris[i + 1];
      const c = base + tris[i + 2];
      // 삼각화 결과의 방향이 일정하지 않을 수 있어 위를 보게 맞춘다
      const ax = pts[tris[i + 1]][0] - pts[tris[i]][0];
      const az = pts[tris[i + 1]][1] - pts[tris[i]][1];
      const bx = pts[tris[i + 2]][0] - pts[tris[i]][0];
      const bz = pts[tris[i + 2]][1] - pts[tris[i]][1];
      const crossY = bx * az - bz * ax; // (b-a)x(c-a) 의 y 성분 부호(위를 보려면 양수)
      if (crossY > 0 === up) this.tri(a, b, c);
      else this.tri(a, c, b);
    }
  }

  append(other) {
    const off = this.count;
    for (const v of other.pos) this.pos.push(v);
    for (const v of other.nor) this.nor.push(v);
    for (const v of other.uv) this.uv.push(v);
    for (const v of other.col) this.col.push(v);
    for (const v of other.bid) this.bid.push(v);
    for (const i of other.idx) this.idx.push(i + off);
    this.count += other.count;
  }

  get triangles() {
    return this.idx.length / 3;
  }

  isEmpty() {
    return this.count === 0;
  }

  // 위치 범위
  bounds() {
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < this.pos.length; i += 3) {
      const x = this.pos[i];
      const y = this.pos[i + 1];
      const z = this.pos[i + 2];
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    return { minX, minY, minZ, maxX, maxY, maxZ };
  }
}

// 상자(중심 x z, 바닥 y, 크기 w h d, y 축 회전 ry). 위, 옆 네 면(바닥 없음). 정점 색 c.
export function addBoxData(
  m,
  { x, y = 0, z, w, h, d, ry = 0, c = [1, 1, 1, 1], bid = -1, bottom = false },
) {
  const cs = Math.cos(ry);
  const sn = Math.sin(ry);
  const loc = (lx, lz) => [x + lx * cs + lz * sn, z - lx * sn + lz * cs];
  const hw = w / 2;
  const hd = d / 2;
  const corners = [loc(-hw, -hd), loc(hw, -hd), loc(hw, hd), loc(-hw, hd)];
  const y0 = y;
  const y1 = y + h;
  const side = (i) => {
    const a = corners[i];
    const b = corners[(i + 1) % 4];
    m.quad(
      [
        [a[0], y0, a[1]],
        [a[0], y1, a[1]],
        [b[0], y1, b[1]],
        [b[0], y0, b[1]],
      ],
      [
        [0, 0],
        [0, 1],
        [1, 1],
        [1, 0],
      ],
      c,
      bid,
      false,
    );
  };
  for (let i = 0; i < 4; i++) side(i);
  m.quad(
    corners.map(([cx, cz]) => [cx, y1, cz]),
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    c,
    bid,
    true,
  );
  if (bottom) {
    m.quad(
      corners.map(([cx, cz]) => [cx, y0, cz]),
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      c,
      bid,
      false,
    );
  }
}

// 원통(옆 seg 면 + 뚜껑). 중심 x z, 바닥 y, 반지름 r, 높이 h
export function addCylinderData(
  m,
  { x, y = 0, z, r, h, seg = 10, c = [1, 1, 1, 1], bid = -1, cap = true },
) {
  const pt = (k, yy, rr = r) => [
    x + Math.cos((k / seg) * Math.PI * 2) * rr,
    yy,
    z + Math.sin((k / seg) * Math.PI * 2) * rr,
  ];
  for (let k = 0; k < seg; k++) {
    const a = pt(k, y);
    const b = pt(k + 1, y);
    const mid = ((k + 0.5) / seg) * Math.PI * 2;
    m.quadFacing(
      [a, b, [b[0], y + h, b[2]], [a[0], y + h, a[2]]],
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      c,
      [Math.cos(mid), 0, Math.sin(mid)],
      bid,
    );
    if (cap) {
      const t0 = [x, y + h, z];
      m.quadFacing(
        [
          t0,
          [pt(k, y + h)[0], y + h, pt(k, y + h)[2]],
          [pt(k + 1, y + h)[0], y + h, pt(k + 1, y + h)[2]],
          t0,
        ],
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
        c,
        [0, 1, 0],
        bid,
      );
    }
  }
}

// 사각뿔(바닥 중심 x z, 변 w d, 높이 h, y 회전 ry)
export function addPyramidData(m, { x, y = 0, z, w, d, h, ry = 0, c = [1, 1, 1, 1], bid = -1 }) {
  const cs = Math.cos(ry);
  const sn = Math.sin(ry);
  const loc = (lx, lz) => [x + lx * cs + lz * sn, z - lx * sn + lz * cs];
  const hw = w / 2;
  const hd = d / 2;
  const cr = [loc(-hw, -hd), loc(hw, -hd), loc(hw, hd), loc(-hw, hd)];
  const apex = [x, y + h, z];
  for (let i = 0; i < 4; i++) {
    const a = cr[i];
    const b = cr[(i + 1) % 4];
    const mx = (a[0] + b[0]) / 2 - x;
    const mz = (a[1] + b[1]) / 2 - z;
    m.quadFacing(
      [[a[0], y, a[1]], [b[0], y, b[1]], apex, apex],
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      c,
      [mx, 0.6, mz],
      bid,
    );
  }
}

// 위를 보는 다각형(귀 자르기). pts 는 [x, z]. uvFn(x, z) -> [u, v]
export function addFlatPolygon(m, pts, y, tris, uvFn, c, bid = -1, up = true) {
  const base = m.count;
  const ny = up ? 1 : -1;
  for (const [x, z] of pts) {
    const [u, v] = uvFn(x, z);
    m.vert(x, y, z, 0, ny, 0, u, v, c, bid);
  }
  for (const [a, b, d] of tris) {
    const az = pts[b][1] - pts[a][1];
    const ax = pts[b][0] - pts[a][0];
    const bz = pts[d][1] - pts[a][1];
    const bx = pts[d][0] - pts[a][0];
    const upFace = az * bx - ax * bz >= 0;
    if (upFace === up) m.tri(base + a, base + b, base + d);
    else m.tri(base + a, base + d, base + b);
  }
}
