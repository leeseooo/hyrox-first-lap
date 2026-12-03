// 건물 지오메트리: 칸(bay)마다 외벽 그림을 붙인 벽, 지붕, 옥상 소품, 간판. 청크 층에 쌓는다.
import { BuildingGrid, cellFor, cleanFootprint, floorSpan, planBuilding } from './building-plan.js';
import { bboxOf, earClip, insetPolygon, pointInPolygon } from './geom.js';
import { addBoxData, addCylinderData, addFlatPolygon, addPyramidData } from './mesh-data.js';
import { clamp, hash32, linearRgb, mulberry32 } from './rng.js';
import { cellUv, CELLS, SHOP_ALL } from './textures.js';

const BANNERS = [
  '신장개업',
  '임대 문의',
  '대폭 할인',
  '학생 모집',
  '분양 중',
  '상가 임대',
  '오픈 이벤트',
  '전 품목 세일',
];
const AWNINGS = [0xb32d2d, 0x2b5aa0, 0x2f7a4a, 0x1f2a44, 0xc78a1d, 0x6a2a6a];
const TILES = [0x8f4a38, 0x6a5148, 0x4a5058, 0x7a3e30, 0x5b6a5a, 0x7d5a46];
const WHITE = [1, 1, 1, 1];

const shade = (c, f) => [c[0] * f, c[1] * f, c[2] * f, 1];

// 벽 한 칸. t0 < t1 은 변 위 위치(0 = 시작점), 바깥에서 볼 때 왼쪽이 t1 쪽이다.
export function wallQuad(m, e, t0, t1, y0, y1, cellName, cBottom, cTop, flip, bid, off = 0) {
  const P = (t, y) => [e.ax + e.dx * e.L * t + e.nx * off, y, e.az + e.dz * e.L * t + e.nz * off];
  const uv = cellUv(CELLS[cellName] ?? CELLS.otherWall);
  const ua = flip ? uv.u1 : uv.u0;
  const ub = flip ? uv.u0 : uv.u1;
  m.quadFacing(
    [P(t1, y0), P(t0, y0), P(t0, y1), P(t1, y1)],
    [
      [ua, uv.v0],
      [ub, uv.v0],
      [ub, uv.v1],
      [ua, uv.v1],
    ],
    [cBottom, cBottom, cTop, cTop],
    [e.nx, 0, e.nz],
    bid,
  );
}

// 간판판(아틀라스 uv 한 칸). 중심 높이 yc, 폭 w, 높이 h
export function signQuad(m, e, tc, w, yc, h, uv, off, bid, col = WHITE) {
  const half = w / 2 / e.L;
  const P = (t, y) => [e.ax + e.dx * e.L * t + e.nx * off, y, e.az + e.dz * e.L * t + e.nz * off];
  m.quadFacing(
    [
      P(tc + half, yc - h / 2),
      P(tc - half, yc - h / 2),
      P(tc - half, yc + h / 2),
      P(tc + half, yc + h / 2),
    ],
    [
      [uv.u0, uv.v0],
      [uv.u1, uv.v0],
      [uv.u1, uv.v1],
      [uv.u0, uv.v1],
    ],
    col,
    [e.nx, 0, e.nz],
    bid,
  );
}

// 사각 덩어리(옥탑, 탑): 옆면은 외벽 그림, 윗면은 지붕 층
export function emitBlock(sink, chunk, { x, z, w, d, y0, h, ry = 0, cells, col, capCol, bid }) {
  const cs = Math.cos(ry);
  const sn = Math.sin(ry);
  const loc = (lx, lz) => [x + lx * cs + lz * sn, z - lx * sn + lz * cs];
  const hw = w / 2;
  const hd = d / 2;
  const c = [loc(-hw, -hd), loc(hw, -hd), loc(hw, hd), loc(-hw, hd)];
  const fm = sink.layerOf(chunk, 'facade');
  for (let i = 0; i < 4; i++) {
    const a = c[i];
    const b = c[(i + 1) % 4];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const dx = (b[0] - a[0]) / L;
    const dz = (b[1] - a[1]) / L;
    // 중심에서 변 가운데로 가는 쪽이 바깥
    const mx = (a[0] + b[0]) / 2 - x;
    const mz = (a[1] + b[1]) / 2 - z;
    const ml = Math.hypot(mx, mz) || 1;
    const e = { ax: a[0], az: a[1], dx, dz, L, nx: mx / ml, nz: mz / ml };
    wallQuad(fm, e, 0, 1, y0, y0 + h, cells[i % cells.length], shade(col, 0.82), col, false, bid);
  }
  const rm = sink.layerOf(chunk, 'roof');
  rm.quadFacing(
    c.map(([px, pz]) => [px, y0 + h + 0.02, pz]),
    c.map(([px, pz]) => [px / 5, pz / 5]),
    capCol ?? shade(col, 0.9),
    [0, 1, 0],
    bid,
  );
}

// 지붕 위에 소품을 놓을 빈자리를 찾는다
function spotFinder(plan, rnd) {
  const r = plan.rect;
  const vx = -r.uz;
  const vz = r.ux;
  const taken = [];
  return (w, d, tries = 16) => {
    for (let k = 0; k < tries; k++) {
      const lu = (rnd() - 0.5) * Math.max(0, r.w - w - 1.6);
      const lv = (rnd() - 0.5) * Math.max(0, r.d - d - 1.6);
      const x = r.cx + r.ux * lu + vx * lv;
      const z = r.cz + r.uz * lu + vz * lv;
      const hw = w / 2 + 0.4;
      const hd = d / 2 + 0.4;
      let ok = true;
      for (const [a, b] of [
        [-hw, -hd],
        [hw, -hd],
        [hw, hd],
        [-hw, hd],
      ]) {
        if (!pointInPolygon(x + r.ux * a + vx * b, z + r.uz * a + vz * b, plan.pts)) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      if (taken.some((t) => Math.hypot(t[0] - x, t[1] - z) < t[2] + Math.max(w, d) * 0.6)) continue;
      taken.push([x, z, Math.max(w, d) * 0.6]);
      return { x, z, ry: Math.atan2(-r.uz, r.ux) };
    }
    return null;
  };
}

function rooftopProps(sink, chunk, plan, rnd) {
  const find = spotFinder(plan, rnd);
  const bid = plan.bid;
  const H = plan.H;
  const solid = sink.layerOf(chunk, 'solid');
  const apt = plan.kind === 'apartment';
  const small = plan.area < 40;
  const wallC = shade(plan.wall, 0.96);

  // 옥탑(계단실, 승강기 기계실)
  const nBox = apt ? (plan.area > 400 ? 2 : 1) : plan.levels >= 2 && rnd() < 0.7 ? 1 : 0;
  for (let i = 0; i < nBox && !small; i++) {
    const w = apt ? 5 + rnd() * 3 : 2.6 + rnd() * 0.8;
    const d = apt ? 3.6 : 2.5;
    const s = find(w, d);
    if (!s) continue;
    const cells = apt
      ? ['blank1', 'aptStair', 'blank1', 'blank3']
      : ['villaStucco', 'houseDoor', 'villaStucco', 'blank3'];
    emitBlock(sink, chunk, {
      ...s,
      w,
      d,
      y0: H,
      h: apt ? 3.0 : 2.5,
      cells,
      col: wallC,
      capCol: shade(plan.roofCol, 1.1),
      bid,
    });
  }
  // 물탱크
  const nTank = apt ? 1 + (rnd() < 0.5 ? 1 : 0) : rnd() < 0.55 ? 1 : 0;
  for (let i = 0; i < nTank && !small; i++) {
    const s = find(2, 2);
    if (!s) continue;
    const tc = rnd() < 0.5 ? [0.84, 0.88, 0.92, 1] : [0.2, 0.34, 0.5, 1];
    for (const [a, b] of [
      [-0.7, -0.7],
      [0.7, -0.7],
      [0.7, 0.7],
      [-0.7, 0.7],
    ])
      addBoxData(solid, {
        x: s.x + a,
        z: s.z + b,
        y: H,
        w: 0.14,
        h: 0.55,
        d: 0.14,
        c: [0.3, 0.3, 0.32, 1],
        bid,
      });
    addCylinderData(solid, { x: s.x, z: s.z, y: H + 0.55, r: 0.95, h: 1.35, seg: 12, c: tc, bid });
    addBoxData(solid, {
      x: s.x,
      z: s.z,
      y: H + 1.9,
      w: 0.5,
      h: 0.12,
      d: 0.5,
      c: [0.25, 0.26, 0.28, 1],
      bid,
    });
  }
  // 환기구, 안테나, 태양광, 실외기
  const nVent = Math.floor(rnd() * 3.2);
  for (let i = 0; i < nVent; i++) {
    const s = find(0.6, 0.6);
    if (!s) continue;
    addCylinderData(solid, {
      x: s.x,
      z: s.z,
      y: H,
      r: 0.2,
      h: 0.8 + rnd() * 0.5,
      seg: 8,
      c: [0.62, 0.64, 0.66, 1],
      bid,
    });
    addCylinderData(solid, {
      x: s.x,
      z: s.z,
      y: H + 0.85,
      r: 0.32,
      h: 0.1,
      seg: 8,
      c: [0.45, 0.47, 0.5, 1],
      bid,
    });
  }
  if (rnd() < 0.45) {
    const s = find(0.6, 0.6);
    if (s) {
      const h = 3 + rnd() * 2.5;
      const dark = [0.12, 0.12, 0.14, 1];
      addBoxData(solid, { x: s.x, z: s.z, y: H, w: 0.07, h, d: 0.07, c: dark, bid });
      for (let k = 0; k < 3; k++)
        addBoxData(solid, {
          x: s.x,
          z: s.z,
          y: H + h * (0.5 + k * 0.17),
          w: 1.4 - k * 0.3,
          h: 0.04,
          d: 0.04,
          ry: s.ry,
          c: dark,
          bid,
        });
    }
  }
  if (!apt && plan.area > 55 && rnd() < 0.22) {
    const s = find(4.6, 2.2);
    if (s) {
      const cs = Math.cos(s.ry);
      const sn = Math.sin(s.ry);
      for (let k = 0; k < 3; k++) {
        const lx = (k - 1) * 1.55;
        const cx = s.x + lx * cs;
        const cz = s.z - lx * sn;
        // 남쪽(+z)을 향해 기운 판(앞이 낮고 뒤가 높다)
        const hw = 0.7;
        const p = (a, b, y) => [cx + a * cs + b * sn, H + y, cz - a * sn + b * cs];
        solid.quadFacing(
          [p(-hw, 0.6, 0.35), p(hw, 0.6, 0.35), p(hw, -0.6, 1.0), p(-hw, -0.6, 1.0)],
          [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ],
          [0.05, 0.1, 0.22, 1],
          [0, 1, 0.6],
          bid,
        );
      }
    }
  }
  if (plan.kind === 'shop' || plan.kind === 'other') {
    const n = 2 + Math.floor(rnd() * 3);
    const s = find(n * 0.9, 0.7);
    if (s) {
      const cs = Math.cos(s.ry);
      const sn = Math.sin(s.ry);
      for (let k = 0; k < n; k++) {
        const lx = (k - (n - 1) / 2) * 0.95;
        addBoxData(solid, {
          x: s.x + lx * cs,
          z: s.z - lx * sn,
          y: H,
          w: 0.8,
          h: 0.62,
          d: 0.55,
          ry: s.ry,
          c: [0.8, 0.82, 0.8, 1],
          bid,
        });
        addCylinderData(solid, {
          x: s.x + lx * cs,
          z: s.z - lx * sn,
          y: H + 0.62,
          r: 0.2,
          h: 0.04,
          seg: 8,
          c: [0.3, 0.32, 0.34, 1],
          bid,
          cap: true,
        });
      }
    }
  }
  // 아파트 옥상 로고띠(건물 이름 쪽은 aptTop 이 맡는다)
}

// 지붕: 평지붕(난간 둘레 + 바닥 + 옥상 소품) 또는 박공지붕(기와)
function roofFlat(sink, chunk, plan, rnd) {
  const { pts, H, bid } = plan;
  const rm = sink.layerOf(chunk, 'roof');
  const c = [...shade(plan.roofCol, 0.95 + rnd() * 0.1).slice(0, 3), 1];
  const tris = earClip(pts);
  addFlatPolygon(rm, pts, H + 0.05, tris, (x, z) => [x / 5, z / 5], c, bid, true);
  // 난간
  const par = plan.kind === 'church' ? 0.2 : 0.55;
  const fm = sink.layerOf(chunk, 'facade');
  for (const e of plan.edges) {
    const nb = Math.max(1, Math.round(e.L / 4));
    for (let k = 0; k < nb; k++) {
      wallQuad(
        fm,
        e,
        k / nb,
        (k + 1) / nb,
        H,
        H + par,
        'blank3',
        shade(plan.wall, 0.9),
        shade(plan.wall, 1.02),
        (k + e.i) % 2 === 0,
        bid,
      );
    }
  }
  // 난간 윗면(얇은 띠)
  const inner = insetPolygon(pts, -0.18);
  const outer = pts;
  const cap = shade(plan.wall, 1.05);
  for (let i = 0; i < outer.length; i++) {
    const j = (i + 1) % outer.length;
    rm.quadFacing(
      [
        [outer[i][0], H + par, outer[i][1]],
        [outer[j][0], H + par, outer[j][1]],
        [inner[j][0], H + par, inner[j][1]],
        [inner[i][0], H + par, inner[i][1]],
      ],
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      cap,
      [0, 1, 0],
      bid,
    );
  }
}

function roofGable(sink, chunk, plan, rnd) {
  const r = plan.rect;
  const { H, bid } = plan;
  const tm = sink.layerOf(chunk, 'roofTile');
  const fm = sink.layerOf(chunk, 'facade');
  const vx = -r.uz;
  const vz = r.ux;
  const ov = 0.4;
  const rise = clamp(r.d * 0.3, 1.1, 2.6);
  const tc = linearRgb(TILES[Math.floor(rnd() * TILES.length)]);
  const P = (lu, lv, y) => [r.cx + r.ux * lu + vx * lv, y, r.cz + r.uz * lu + vz * lv];
  const hw = r.w / 2 + ov;
  const slope = Math.hypot(r.d / 2 + ov, rise + 0.1);
  for (const s of [-1, 1]) {
    const col = [...shade(tc, s > 0 ? 1.0 : 0.88).slice(0, 3), 1];
    tm.quadFacing(
      [
        P(-hw, s * (r.d / 2 + ov), H - 0.1),
        P(hw, s * (r.d / 2 + ov), H - 0.1),
        P(hw, 0, H + rise),
        P(-hw, 0, H + rise),
      ],
      [
        [0, 0],
        [(hw * 2) / 2.4, 0],
        [(hw * 2) / 2.4, slope / 2.4],
        [0, slope / 2.4],
      ],
      col,
      [vx * s * 0.6, 1, vz * s * 0.6],
      bid,
    );
  }
  // 용마루
  const rc = [...shade(tc, 0.7).slice(0, 3), 1];
  tm.quadFacing(
    [
      P(-hw, -0.12, H + rise + 0.02),
      P(hw, -0.12, H + rise + 0.02),
      P(hw, 0.12, H + rise + 0.02),
      P(-hw, 0.12, H + rise + 0.02),
    ],
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    rc,
    [0, 1, 0],
    bid,
  );
  // 박공벽
  const uv = cellUv(CELLS.blank3);
  for (const s of [-1, 1]) {
    const lu = (s * r.w) / 2;
    fm.quadFacing(
      [
        P(lu, -r.d / 2, H - 0.05),
        P(lu, r.d / 2, H - 0.05),
        P(lu, 0, H + rise * 0.98),
        P(lu, 0, H + rise * 0.98),
      ],
      [
        [uv.u0, uv.v0],
        [uv.u1, uv.v0],
        [(uv.u0 + uv.u1) / 2, uv.v1],
        [(uv.u0 + uv.u1) / 2, uv.v1],
      ],
      shade(plan.wall, 0.95),
      [r.ux * s, 0, r.uz * s],
      bid,
    );
  }
}

// 역: 넓게 튀어나온 지붕판
function roofStation(sink, chunk, plan) {
  const { pts, H, bid } = plan;
  const big = insetPolygon(pts, 1.4);
  const rm = sink.layerOf(chunk, 'roof');
  addFlatPolygon(
    rm,
    big,
    H + 0.4,
    earClip(big),
    (x, z) => [x / 5, z / 5],
    [...plan.roofCol.map((v) => v * 0.8), 1],
    bid,
    true,
  );
  const fm = sink.layerOf(chunk, 'facade');
  const uv = cellUv(CELLS.blank1);
  for (let i = 0; i < big.length; i++) {
    const j = (i + 1) % big.length;
    const [ax, az] = big[i];
    const [bx, bz] = big[j];
    const L = Math.hypot(bx - ax, bz - az) || 1;
    fm.quadFacing(
      [
        [ax, H, az],
        [bx, H, bz],
        [bx, H + 0.4, bz],
        [ax, H + 0.4, az],
      ],
      [
        [uv.u0, uv.v0],
        [uv.u1, uv.v0],
        [uv.u1, uv.v1],
        [uv.u0, uv.v1],
      ],
      shade(plan.wall, 0.8),
      [(bz - az) / L, 0, -(bx - ax) / L],
      bid,
    );
  }
  // 아래에서 본 지붕판 바닥
  addFlatPolygon(
    rm,
    big,
    H,
    earClip(big),
    (x, z) => [x / 5, z / 5],
    [0.3, 0.3, 0.32, 1],
    bid,
    false,
  );
}

function churchTower(sink, chunk, plan) {
  const r = plan.rect;
  const bid = plan.bid;
  const s = Math.min(3.8, r.d * 0.55);
  const lu = r.w / 2 - s / 2 - 0.3;
  const x = r.cx + r.ux * lu;
  const z = r.cz + r.uz * lu;
  const ry = Math.atan2(-r.uz, r.ux);
  const th = 7;
  emitBlock(sink, chunk, {
    x,
    z,
    w: s,
    d: s,
    y0: plan.H - 0.5,
    h: th,
    ry,
    cells: ['churchWall'],
    col: shade(plan.wall, 1),
    bid,
  });
  const solid = sink.layerOf(chunk, 'solid');
  const top = plan.H - 0.5 + th;
  addPyramidData(solid, {
    x,
    z,
    y: top,
    w: s + 0.5,
    d: s + 0.5,
    h: 6.5,
    ry,
    c: [0.34, 0.36, 0.4, 1],
    bid,
  });
  addBoxData(solid, {
    x,
    z,
    y: top + 6.4,
    w: 0.12,
    h: 1.8,
    d: 0.12,
    c: [0.85, 0.08, 0.08, 1],
    bid,
  });
  addBoxData(solid, {
    x,
    z,
    y: top + 7.3,
    w: 0.9,
    h: 0.12,
    d: 0.12,
    ry,
    c: [0.85, 0.08, 0.08, 1],
    bid,
  });
}

// 벽 앞 소품: 현관 계단, 차양, 캐노피
function frontProps(sink, chunk, plan, e, bay, c, rnd) {
  const solid = sink.layerOf(chunk, 'solid');
  const bid = plan.bid;
  const bw = e.L / e.nb;
  const t = (bay + 0.5) / e.nb;
  const x = e.ax + e.dx * e.L * t;
  const z = e.az + e.dz * e.L * t;
  const ry = Math.atan2(-e.dz, e.dx);
  if (c.awning) {
    // 비스듬한 차양
    const ac = linearRgb(AWNINGS[Math.floor(rnd() * AWNINGS.length)]);
    const P = (s, o, y) => [
      x + e.dx * s * bw * 0.46 + e.nx * o,
      y,
      z + e.dz * s * bw * 0.46 + e.nz * o,
    ];
    const y0 = plan.gh - 1.0;
    solid.quadFacing(
      [P(-1, 0.02, y0 + 0.2), P(1, 0.02, y0 + 0.2), P(1, 0.85, y0 - 0.25), P(-1, 0.85, y0 - 0.25)],
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      [...ac, 1],
      [e.nx, 0.8, e.nz],
      bid,
    );
    solid.quadFacing(
      [
        P(-1, 0.85, y0 - 0.25),
        P(1, 0.85, y0 - 0.25),
        P(1, 0.85, y0 - 0.45),
        P(-1, 0.85, y0 - 0.45),
      ],
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
      shade(ac, 0.8),
      [e.nx, 0, e.nz],
      bid,
    );
  }
  if (c.cell === 'villaDoor' || c.cell === 'houseDoor') {
    // 현관 계단
    addBoxData(solid, {
      x: x + e.nx * 0.45,
      z: z + e.nz * 0.45,
      y: 0,
      w: 1.5,
      h: 0.2,
      d: 0.9,
      ry,
      c: [0.58, 0.57, 0.55, 1],
      bid,
    });
  }
  if (c.cell === 'aptLobby') {
    addBoxData(solid, {
      x: x + e.nx * 0.8,
      z: z + e.nz * 0.8,
      y: 3.0,
      w: bw * 0.9,
      h: 0.14,
      d: 1.8,
      ry,
      c: [0.32, 0.34, 0.37, 1],
      bid,
    });
    addBoxData(solid, {
      x: x + e.nx * 0.5,
      z: z + e.nz * 0.5,
      y: 0,
      w: bw * 0.8,
      h: 0.12,
      d: 1.0,
      ry,
      c: [0.6, 0.6, 0.58, 1],
      bid,
    });
  }
  if (c.cell === 'officeLobby') {
    addBoxData(solid, {
      x: x + e.nx * 0.9,
      z: z + e.nz * 0.9,
      y: 3.4,
      w: bw * 0.95,
      h: 0.16,
      d: 1.8,
      ry,
      c: [0.28, 0.3, 0.33, 1],
      bid,
    });
  }
}

// 빌라 바깥 계단(옆 벽을 따라 올라간다)
function outerStairs(sink, chunk, plan, e) {
  const solid = sink.layerOf(chunk, 'solid');
  const bid = plan.bid;
  const ry = Math.atan2(-e.dz, e.dx);
  const steps = Math.min(14, Math.round(plan.gh + plan.fh) * 2 + 4);
  const rise = (plan.gh + plan.fh * 0.95) / steps;
  const run = 0.26;
  const x0 = e.ax + e.dx * Math.min(1.2, e.L * 0.2);
  const z0 = e.az + e.dz * Math.min(1.2, e.L * 0.2);
  for (let k = 0; k < steps; k++) {
    const s = k * run;
    addBoxData(solid, {
      x: x0 + e.dx * (s + run / 2) + e.nx * 0.55,
      z: z0 + e.dz * (s + run / 2) + e.nz * 0.55,
      y: 0,
      w: run,
      h: rise * (k + 1),
      d: 1.0,
      ry,
      c: [0.56, 0.56, 0.54, 1],
      bid,
    });
  }
  // 난간 기둥
  const dark = [0.18, 0.2, 0.22, 1];
  for (let k = 0; k <= steps; k += 3) {
    const s = k * run;
    addBoxData(solid, {
      x: x0 + e.dx * s + e.nx * 1.02,
      z: z0 + e.dz * s + e.nz * 1.02,
      y: rise * k,
      w: 0.04,
      h: 1.0,
      d: 0.04,
      c: dark,
      bid,
    });
  }
  // 위쪽 참
  addBoxData(solid, {
    x: x0 + e.dx * (steps * run + 0.6) + e.nx * 0.55,
    z: z0 + e.dz * (steps * run + 0.6) + e.nz * 0.55,
    y: rise * steps - 0.08,
    w: 1.2,
    h: 0.1,
    d: 1.1,
    ry,
    c: [0.4, 0.4, 0.42, 1],
    bid,
  });
}

export function emitBuilding(sink, plan, ctx) {
  const chunk = sink.at(plan.cx, plan.cz);
  const fm = sink.layerOf(chunk, 'facade');
  const sm = sink.layerOf(chunk, 'signs');
  const solid = sink.layerOf(chunk, 'solid');
  const rnd = mulberry32(plan.seed ^ 0x51ed270b);
  const { bid } = plan;
  const pois = ctx.poiNames?.get(plan.id) ?? [];
  let poiUsed = 0;
  let stairsDone = false;
  for (const e of plan.edges) {
    for (let bay = 0; bay < e.nb; bay++) {
      const t0 = bay / e.nb;
      const t1 = (bay + 1) / e.nb;
      const br = mulberry32(hash32(plan.seed + e.i * 977 + bay * 31));
      for (let floor = 0; floor < plan.levels; floor++) {
        const c = cellFor(plan, e, floor, bay);
        const [y0, y1] = floorSpan(plan, floor);
        const v = 0.95 + br() * 0.09;
        // 아래쪽이 어두운 때(그림자 접힘)
        const ao0 = floor === 0 ? 0.64 : 0.93;
        const ao1 = floor === 0 ? 0.96 : 1.0;
        wallQuad(
          fm,
          e,
          t0,
          t1,
          y0,
          y1,
          c.cell,
          shade(plan.wall, ao0 * v),
          shade(plan.wall, ao1 * v),
          c.flip,
          bid,
        );
        if (floor === 0) {
          if (c.sign) {
            const text =
              pois[poiUsed] ?? SHOP_ALL[(plan.seed + e.i * 5 + bay * 7) % SHOP_ALL.length];
            if (pois[poiUsed]) poiUsed++;
            const uv = ctx.signs.uv(text, 'shop');
            const bw = e.L / e.nb;
            const w = Math.min(bw * 0.94, 5.2);
            signQuad(sm, e, (t0 + t1) / 2, w, plan.gh - 0.62, w / 4, uv, 0.2, bid);
            // 간판 뒤판
            const x = e.ax + e.dx * e.L * ((t0 + t1) / 2) + e.nx * 0.1;
            const z = e.az + e.dz * e.L * ((t0 + t1) / 2) + e.nz * 0.1;
            addBoxData(solid, {
              x,
              z,
              y: plan.gh - 0.62 - w / 8 - 0.05,
              w: w + 0.1,
              h: w / 4 + 0.1,
              d: 0.18,
              ry: Math.atan2(-e.dz, e.dx),
              c: [0.16, 0.16, 0.18, 1],
              bid,
            });
          }
          if (
            c.sign ||
            c.cell === 'villaDoor' ||
            c.cell === 'houseDoor' ||
            c.cell === 'aptLobby' ||
            c.cell === 'officeLobby'
          )
            frontProps(sink, chunk, plan, e, bay, c, br);
        } else if (c.banner) {
          const uv = ctx.signs.uv(BANNERS[(plan.seed + bay) % BANNERS.length], 'banner');
          const bw = e.L / e.nb;
          const w = bw * 0.9;
          signQuad(sm, e, (t0 + t1) / 2, w, y1 - 0.5, w / 4, uv, 0.05, bid);
        }
      }
    }
    // 빌라 바깥 계단
    if (
      !stairsDone &&
      plan.kind === 'villa' &&
      plan.levels >= 3 &&
      e.role === 'side' &&
      e.L > 6 &&
      rnd() < 0.32
    ) {
      outerStairs(sink, chunk, plan, e);
      stairsDone = true;
    }
  }
  if (plan.gable) roofGable(sink, chunk, plan, rnd);
  else {
    roofFlat(sink, chunk, plan, rnd);
    if (plan.kind === 'station') roofStation(sink, chunk, plan);
    else if (plan.kind === 'church') churchTower(sink, chunk, plan);
    else rooftopProps(sink, chunk, plan, rnd);
  }
  const bb = bboxOf(plan.pts);
  return {
    bid,
    idx: plan.idx,
    id: plan.id,
    cx: plan.cx,
    cz: plan.cz,
    H: plan.H,
    bb,
    kind: plan.kind,
  };
}

// 모든 건물. 돌려주는 값: { list(가림 처리용 요약), grid, plans }
export function buildBuildings(sink, data, ctx) {
  const buildings = data.buildings ?? [];
  const polys = buildings.map((b) => cleanFootprint(b.pts));
  const grid = new BuildingGrid(polys);
  const poiNames = new Map();
  for (const p of data.pois ?? []) {
    if (!p.buildingId || !p.name) continue;
    const l = poiNames.get(p.buildingId) ?? [];
    l.push(p.name);
    poiNames.set(p.buildingId, l);
  }
  const list = [];
  const plans = [];
  buildings.forEach((b, i) => {
    const plan = planBuilding(b, i, { grid, roadIndex: ctx.roadIndex });
    if (!plan) return;
    plans.push(plan);
    list.push(emitBuilding(sink, plan, { signs: ctx.signs, poiNames }));
  });
  return { list, grid, plans };
}
