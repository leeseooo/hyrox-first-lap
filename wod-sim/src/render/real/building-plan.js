// 건물 설계도: 외곽선, 층 높이, 변마다 역할(앞, 옆, 뒤, 이웃과 맞닿은 벽)과 칸마다 쓸 외벽 그림.
// 순수 함수라 브라우저 없이 시험한다. 지오메트리는 buildings.js 가 만든다.
import { bboxOf, centroid, ensureCw, orientedRect, pointInPolygon, signedArea } from './geom.js';
import { clamp, hash32, linearRgb, mulberry32 } from './rng.js';

// 종류별 기본 칸 폭(m)과 1층 높이
export const KIND_STYLE = {
  apartment: { bayW: 3.3, gh: 3.4 },
  villa: { bayW: 3.0, gh: 2.9 },
  house: { bayW: 3.0, gh: 2.9 },
  shop: { bayW: 3.3, gh: 3.9 },
  office: { bayW: 3.4, gh: 4.4 },
  public: { bayW: 4.0, gh: 4.2 },
  church: { bayW: 4.2, gh: 4.4 },
  station: { bayW: 4.0, gh: 4.4 },
  other: { bayW: 3.4, gh: 3.2 },
};

// 외벽 색(sRGB). 외벽 그림이 거의 흰색이라 이 색이 곱해진다.
const WALLS = {
  apartment: [0xece8dc, 0xdfe3e8, 0xe9dfcc, 0xd9d2c4, 0xe4e6e2, 0xd6dce4],
  villa: [0xf1e6cf, 0xd9a58c, 0xe6e4de, 0xcfc6b6, 0xf3efe6, 0xc98d74, 0xdcd7c8, 0xb9c4c0, 0xe0c9a6],
  house: [0xf0e4cc, 0xe8dcc4, 0xd8c8a8, 0xf2eee4],
  shop: [0xe6e2d8, 0xd8d4ca, 0xeee6d2, 0xd0cdc4, 0xdad2c2, 0xf0e4d6],
  office: [0xdfe4e8, 0xcfd6dc, 0xe6e6e0],
  public: [0xe6e0cf, 0xdcd8cc],
  church: [0xddd0b8, 0xe6dcc6],
  station: [0xd8dbde, 0xe2e4e2],
  other: [0xdad6cc, 0xe4e0d4, 0xcfcac0, 0xd6d0c0],
};
const ROOFS = [0x7d8a7a, 0x8a8f8c, 0x6f8f72, 0x9a9488, 0x7d8590, 0x93796a, 0x71806e];

// 교차해서 안 쓰는 그림(글자, 문이 있어 뒤집으면 어색한 것)
const NO_FLIP = new Set([
  'dong0',
  'dong1',
  'dong2',
  'dong3',
  'aptLobby',
  'villaDoor',
  'houseDoor',
  'shopFront',
  'villaStucco',
  'shopUp1',
  'shopUp2',
  'villaPiloti',
  'aptTop',
]);

// 격자: 점이 다른 건물 안인지 빨리 본다(이웃과 맞닿은 벽, 소품 자리 거르기)
export class BuildingGrid {
  constructor(polys, cell = 32) {
    this.cell = cell;
    this.polys = polys;
    this.cells = new Map();
    polys.forEach((p, i) => {
      const bb = bboxOf(p);
      for (let cz = Math.floor(bb.minZ / cell); cz <= Math.floor(bb.maxZ / cell); cz++)
        for (let cx = Math.floor(bb.minX / cell); cx <= Math.floor(bb.maxX / cell); cx++) {
          const k = cx + ',' + cz;
          let l = this.cells.get(k);
          if (!l) this.cells.set(k, (l = []));
          l.push(i);
        }
    });
  }

  // 점이 속한 건물 번호(없으면 -1). skip 번호는 건너뛴다.
  at(x, z, skip = -1) {
    const l = this.cells.get(Math.floor(x / this.cell) + ',' + Math.floor(z / this.cell));
    if (!l) return -1;
    for (const i of l) if (i !== skip && pointInPolygon(x, z, this.polys[i])) return i;
    return -1;
  }
}

// 가까운 점 두 개가 겹치면 하나로, 바깥쪽 법선이 늘 바깥을 향하도록 감는 순서를 맞춘다
export function cleanFootprint(pts) {
  const out = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.12) out.push(p);
  }
  if (
    out.length > 2 &&
    Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= 0.12
  )
    out.pop();
  return ensureCw(out);
}

export function planBuilding(b, idx, ctx) {
  const pts = cleanFootprint(b.pts);
  if (pts.length < 3 || Math.abs(signedArea(pts)) < 4) return null;
  const kind = KIND_STYLE[b.kind] ? b.kind : 'other';
  const st = KIND_STYLE[kind];
  const seed = (b.seed ?? hash32(idx + 1)) >>> 0;
  const rnd = mulberry32(seed ^ 0x9e3779b9);
  const levels = clamp(Math.round(b.levels || 2), 1, 40);
  let H = b.h > 0 ? b.h : levels * 3;
  H = clamp(H, levels === 1 ? 2.8 : 5, 120);
  let gh = Math.min(st.gh, H * 0.6);
  if (levels === 1) gh = H;
  const fh = levels > 1 ? (H - gh) / (levels - 1) : H;
  const wallPick = WALLS[kind];
  const wall = linearRgb(wallPick[Math.floor(rnd() * wallPick.length)]);
  const roofCol = linearRgb(ROOFS[Math.floor(rnd() * ROOFS.length)]);
  const rect = orientedRect(pts);
  const area = Math.abs(signedArea(pts));
  const fit = area / Math.max(1, rect.w * rect.d);
  const gable =
    (b.roof === 'gable' || kind === 'house') &&
    fit > 0.8 &&
    Math.min(rect.w, rect.d) >= 4 &&
    levels <= 3;

  // 변 정리: 길이, 바깥 법선, 이웃과 맞닿았는지, 길을 보는지
  const n = pts.length;
  const edges = [];
  for (let i = 0; i < n; i++) {
    const [ax, az] = pts[i];
    const [bx, bz] = pts[(i + 1) % n];
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 0.05) continue;
    const dx = (bx - ax) / L;
    const dz = (bz - az) / L;
    const nx = dz;
    const nz = -dx;
    const mx = (ax + bx) / 2;
    const mz = (az + bz) / 2;
    let party = false;
    if (ctx?.grid && L >= 1.5) {
      party =
        ctx.grid.at(mx + nx * 0.7, mz + nz * 0.7, idx) >= 0 ||
        ctx.grid.at(mx + nx * 1.7, mz + nz * 1.7, idx) >= 0;
    }
    let facing = 0;
    let roadD = Infinity;
    let roadW = 0;
    if (ctx?.roadIndex) {
      const r = ctx.roadIndex.nearest(mx + nx * 1.0, mz + nz * 1.0, 40);
      if (r) {
        const vx = r.x - mx;
        const vz = r.z - mz;
        const vl = Math.hypot(vx, vz) || 1;
        facing = (vx * nx + vz * nz) / vl;
        roadD = r.edge ?? r.d;
        roadW = r.road.width;
      }
    }
    edges.push({
      i,
      ax,
      az,
      bx,
      bz,
      L,
      dx,
      dz,
      nx,
      nz,
      mx,
      mz,
      party,
      facing,
      roadD,
      roadW,
      role: 'side',
    });
  }
  // 앞 변: 길을 마주 보고 가장 가까운 변 + 비슷한 거리의 변
  let minRd = Infinity;
  for (const e of edges)
    if (!e.party && e.facing > 0.55 && e.roadD < 28 && e.L >= 2.5) minRd = Math.min(minRd, e.roadD);
  for (const e of edges) {
    if (e.party) e.role = 'party';
    else if (e.facing > 0.55 && e.roadD < minRd + 5 && e.roadD < 28 && e.L >= 2.5) e.role = 'front';
    else if (e.facing < -0.55) e.role = 'back';
    else e.role = 'side';
  }
  // 앞 변이 없으면 가장 긴 바깥 변을 앞으로 삼는다(문과 간판이 어딘가 있도록)
  if (!edges.some((e) => e.role === 'front')) {
    let best = null;
    for (const e of edges) if (e.role !== 'party' && (!best || e.L > best.L)) best = e;
    if (best) best.role = 'front';
  }
  const front = edges.filter((e) => e.role === 'front').sort((a, c) => c.L - a.L);
  const mainFront = front[0] ?? null;

  const bw = st.bayW * (0.92 + rnd() * 0.18);
  for (const e of edges) {
    e.nb = Math.max(1, Math.round(e.L / bw));
    const er = mulberry32(seed + e.i * 7919);
    e.balcony = er() < 0.62;
    e.stairBay = e.nb >= 4 ? Math.floor(e.nb / 2) : -1;
    e.doorBay = Math.floor(e.nb / 2 + (er() < 0.5 ? -0.5 : 0));
    if (e.doorBay < 0) e.doorBay = 0;
    e.lobbyBay = e.doorBay;
    e.dongBay = Math.floor(e.nb / 2);
  }
  const piloti = kind === 'villa' && mainFront && mainFront.L >= 6 && rnd() < 0.4 && levels >= 3;
  const stone = kind === 'office' && rnd() < 0.35;
  const dongIdx = Math.floor(rnd() * 4);
  const [cx, cz] = centroid(pts);
  return {
    idx,
    bid: idx + 1,
    id: b.id,
    kind,
    seed,
    pts,
    edges,
    mainFront,
    levels,
    H,
    gh,
    fh,
    wall,
    roofCol,
    rect,
    gable,
    piloti,
    stone,
    dongIdx,
    area,
    cx,
    cz,
    bayW: bw,
    name: b.name ?? null,
    basement: !!b.basement,
  };
}

// 층의 아래 y 와 위 y
export function floorSpan(plan, floor) {
  if (floor === 0) return [0, plan.gh];
  const y0 = plan.gh + (floor - 1) * plan.fh;
  return [y0, y0 + plan.fh];
}

// 칸 하나에 쓸 외벽 그림: { cell, sign?, awning?, banner?, flip }
export function cellFor(plan, e, floor, bay) {
  const r = mulberry32(hash32(plan.seed + e.i * 131 + bay * 17 + floor * 1009));
  const rv = r();
  const top = floor === plan.levels - 1;
  const g = floor === 0;
  const role = e.role;
  const out = { cell: 'otherWall', flip: r() < 0.5 };
  const set = (cell, extra) => {
    out.cell = cell;
    if (extra) Object.assign(out, extra);
    if (NO_FLIP.has(cell)) out.flip = false;
    return out;
  };
  if (e.L < 1.4) return set('blank3');
  switch (plan.kind) {
    case 'apartment': {
      if (role === 'party') return set(rv < 0.5 ? 'blank1' : 'blank3');
      if (g) {
        if (role === 'front' && e === plan.mainFront && bay === e.lobbyBay) return set('aptLobby');
        return set('aptGround');
      }
      if (top && plan.levels >= 5) {
        if ((role === 'front' || role === 'back') && bay === e.dongBay && e.nb >= 3)
          return set('dong' + plan.dongIdx);
        return set('aptTop');
      }
      if (e.stairBay === bay && role !== 'front') return set('aptStair');
      if (e.balcony && e.L > 9 && role !== 'side')
        return set(rv < 0.5 ? 'aptBalcony' : 'aptBalcony2');
      if (role === 'side' && e.L < 12) return set(rv < 0.6 ? 'blank1' : 'aptWin2');
      return set(rv < 0.5 ? 'aptWin' : 'aptWin2');
    }
    case 'villa': {
      if (role === 'party') return set(rv < 0.65 ? 'blankBrick' : 'villaStucco');
      if (g) {
        if (role === 'front') {
          if (bay === e.doorBay) return set('villaDoor');
          if (plan.piloti) return set('villaPiloti');
          return set(rv < 0.55 ? 'villaWin' : rv < 0.8 ? 'villaSmall' : 'garage');
        }
        return set(rv < 0.45 ? 'villaSmall' : rv < 0.7 ? 'villaStucco' : 'villaWin');
      }
      if (role === 'front')
        return set(rv < 0.3 ? 'villaBalc' : rv < 0.55 ? 'villaWinAC' : 'villaWin');
      if (role === 'side')
        return set(rv < 0.4 ? 'villaSmall' : rv < 0.65 ? 'villaStucco' : 'villaWin');
      return set(rv < 0.55 ? 'villaWin' : rv < 0.8 ? 'villaWinAC' : 'villaSmall');
    }
    case 'house': {
      if (role === 'party') return set('blankBrick');
      if (g && role === 'front' && bay === e.doorBay) return set('houseDoor');
      if (role === 'side' && rv < 0.3) return set('villaSmall');
      return set(rv < 0.5 ? 'houseWin' : 'houseWin2');
    }
    case 'shop': {
      if (role === 'party') return set(g ? 'shopSide' : 'blank3');
      if (g) {
        if (role === 'front') {
          const door = bay === e.doorBay;
          return set(
            door ? 'shopFront' : rv < 0.15 ? 'shopShutter' : rv < 0.55 ? 'shopFront' : 'shopFront2',
            {
              sign: true,
              awning: !door && r() < 0.28,
            },
          );
        }
        return set(rv < 0.4 ? 'shopVent' : 'shopSide');
      }
      if (role === 'front') {
        if (top && plan.levels >= 3 && rv < 0.25) return set('shopTop');
        return set(rv < 0.5 ? 'shopUp1' : 'shopUp2', { banner: floor === 1 && r() < 0.22 });
      }
      if (role === 'side' || role === 'back')
        return set(rv < 0.4 ? 'blank3' : rv < 0.65 ? 'villaWin' : 'shopVent');
      return set('blank3');
    }
    case 'office': {
      if (role === 'party') return set('blank1');
      if (g) {
        if (role === 'front' && bay === e.doorBay) return set('officeLobby');
        return set(plan.stone ? 'officeStone' : rv < 0.5 ? 'officeGlass' : 'officeGlass2');
      }
      if (plan.stone) return set(rv < 0.85 ? 'officeStone' : 'officeGlass');
      return set(rv < 0.5 ? 'officeGlass' : 'officeGlass2');
    }
    case 'church':
      return set('churchWall');
    case 'station':
      return set('stationPanel');
    case 'public':
      if (role === 'party') return set('blank1');
      return set('publicWin');
    default:
      if (role === 'party') return set('blank2');
      if (g && role === 'front' && rv < 0.25) return set('garage');
      return set(rv < 0.6 ? 'otherWall' : rv < 0.8 ? 'blank1' : 'blank3');
  }
}
