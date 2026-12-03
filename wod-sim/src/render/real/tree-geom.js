// 가로수 모양 만들기(순수 함수). MeshData 에 쌓는다. 좌표: x 동, z 남, y 위. 높이 약 7m 기본형.
// 줄기와 가지는 굵기가 변하는 관(밑동이 퍼진다), 잎은 질감이 입혀진 카드(알파 테스트)를 덩어리마다 여러 장 겹친 것.
// 카드의 법선은 덩어리와 수관 전체의 바깥 방향이라 한 장 한 장이 아니라 둥근 덩어리로 밝고 어둡다.
// 단계(lod): 0 가까이, 1 중간, 2 멀리(질감 없는 덩어리). 같은 종류와 변형이면 단계가 달라도 뼈대가 같다.
// 정점 번호표(bid): 1 이면 잎(나무마다 색 흔들림이 곱해진다), -1 이면 나무껍질.
import { linearRgb, mulberry32 } from './rng.js';
import { treeCellUv } from './tree-atlas.js';

export const TREE_KINDS = ['zelkova', 'ginkgo', 'pine'];
export const TREE_LODS = 3;
export const TREE_VARIANTS = 2;

const col = (hex) => [...linearRgb(hex), 1];
const mix = (a, b, t) => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
  1,
];
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k, 1];
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const norm3 = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
const cross3 = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

const KIND_SEED = { zelkova: 101, ginkgo: 211, pine: 307 };

const PALETTE = {
  zelkova: { top: col(0x8cc15e), bot: col(0x3f7233), bark: col(0x6e5c4a) },
  ginkgo: { top: col(0xf6d548), bot: col(0xb08a22), bark: col(0x7a6a58) },
  pine: { top: col(0x6aa65c), bot: col(0x3a7040), bark: col(0x8a5a40) },
};

// 단위 구 위의 임의 방향
function randDir(rnd) {
  for (;;) {
    const v = [rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1];
    const l = Math.hypot(v[0], v[1], v[2]);
    if (l > 0.1 && l <= 1) return [v[0] / l, v[1] / l, v[2] / l];
  }
}

// 굵기가 변하는 관. pts 와 radii 는 같은 길이. flare > 0 이면 밑동이 퍼지고 울퉁불퉁해진다.
export function addTube(m, pts, radii, { seg = 6, c0, c1, cell = 'bark', flare = 0, seed = 1 }) {
  const rnd = mulberry32(seed);
  const uv = treeCellUv(cell, 0.03);
  const n = pts.length;
  const tan = (i) =>
    norm3(pts[Math.min(n - 1, i + 1)].map((v, q) => v - pts[Math.max(0, i - 1)][q]));
  const tm = tan(Math.floor(n / 2));
  const ref = Math.abs(tm[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
  const bump = [];
  for (let k = 0; k < seg; k++) bump.push(1 + (rnd() - 0.5) * (flare ? 0.12 : 0.06));
  const phase = rnd() * 6.28;
  const ids = [];
  for (let i = 0; i < n; i++) {
    const t = tan(i);
    const n1 = norm3(cross3(t, ref));
    const n2 = cross3(t, n1);
    const row = [];
    const f = i / (n - 1);
    const h = pts[i][1] - pts[0][1];
    for (let k = 0; k <= seg; k++) {
      const th = (k / seg) * Math.PI * 2;
      const cs = Math.cos(th);
      const sn = Math.sin(th);
      let r = radii[i] * bump[k % seg];
      if (flare) r *= 1 + flare * (1 + 0.4 * Math.cos(3 * th + phase)) * Math.exp(-h / 0.45);
      const nx = n1[0] * cs + n2[0] * sn;
      const ny = n1[1] * cs + n2[1] * sn;
      const nz = n1[2] * cs + n2[2] * sn;
      row.push(
        m.vert(
          pts[i][0] + nx * r,
          pts[i][1] + ny * r,
          pts[i][2] + nz * r,
          nx,
          ny,
          nz,
          uv.u0 + (uv.u1 - uv.u0) * (k / seg),
          uv.v0 + (uv.v1 - uv.v0) * f,
          mix(c0, c1, f),
          -1,
        ),
      );
    }
    ids.push(row);
  }
  // 바깥쪽이 앞면이 되도록 감는 방향을 한 번 정한다
  const P = (id) => [m.pos[id * 3], m.pos[id * 3 + 1], m.pos[id * 3 + 2]];
  const a = P(ids[0][0]);
  const b = P(ids[0][1]);
  const d = P(ids[1][0]);
  const fn = cross3(
    [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
    [d[0] - a[0], d[1] - a[1], d[2] - a[2]],
  );
  const rn = [m.nor[ids[0][0] * 3], m.nor[ids[0][0] * 3 + 1], m.nor[ids[0][0] * 3 + 2]];
  const flip = fn[0] * rn[0] + fn[1] * rn[1] + fn[2] * rn[2] < 0;
  for (let i = 0; i < n - 1; i++) {
    for (let k = 0; k < seg; k++) {
      const q = [ids[i][k], ids[i][k + 1], ids[i + 1][k + 1], ids[i + 1][k]];
      if (flip) m.quadIdx(q[0], q[3], q[2], q[1]);
      else m.quadIdx(q[0], q[1], q[2], q[3]);
    }
  }
}

// 잎이나 솔잎이 그려진 카드 한 장. 중심 c, 가로축 ax, 세로축 ay(단위 벡터), 크기 w x h, 법선 nrm 은 빛 계산용.
export function addCard(m, { c, ax, ay, w, h, nrm, color, cell, mirror = false, bid = 1 }) {
  const uv = treeCellUv(cell, 0.01);
  const corners = [
    [-1, -1, mirror ? uv.u1 : uv.u0, uv.v0],
    [1, -1, mirror ? uv.u0 : uv.u1, uv.v0],
    [1, 1, mirror ? uv.u0 : uv.u1, uv.v1],
    [-1, 1, mirror ? uv.u1 : uv.u0, uv.v1],
  ];
  const ids = corners.map(([sx, sy, u, v]) =>
    m.vert(
      c[0] + ax[0] * sx * w * 0.5 + ay[0] * sy * h * 0.5,
      c[1] + ax[1] * sx * w * 0.5 + ay[1] * sy * h * 0.5,
      c[2] + ax[2] * sx * w * 0.5 + ay[2] * sy * h * 0.5,
      nrm[0],
      nrm[1],
      nrm[2],
      u,
      v,
      color,
      bid,
    ),
  );
  m.quadIdx(ids[0], ids[1], ids[2], ids[3]);
}

// 방향 d 를 바라보는 카드 축. roll 만큼 돌린다.
function cardAxes(d, roll) {
  const helper = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = norm3(cross3(helper, d));
  const v = cross3(d, u);
  const cs = Math.cos(roll);
  const sn = Math.sin(roll);
  return [
    [u[0] * cs + v[0] * sn, u[1] * cs + v[1] * sn, u[2] * cs + v[2] * sn],
    [-u[0] * sn + v[0] * cs, -u[1] * sn + v[1] * cs, -u[2] * sn + v[2] * cs],
  ];
}

// 흔들린 타원체 덩어리(멀리서 보는 나무). 질감 없는 한 가지 색 칸에 정점 색으로만 칠한다.
function addBlob(m, { c, r, seg = 7, rings = 5, seed, top, bot, yScale = 1 }) {
  const rnd = mulberry32(seed);
  const uv = treeCellUv('solid', 0.3);
  const ids = [];
  for (let i = 0; i <= rings; i++) {
    const phi = (i / rings) * Math.PI;
    const row = [];
    const cols = i === 0 || i === rings ? 1 : seg;
    for (let k = 0; k < cols; k++) {
      const th = (k / seg) * Math.PI * 2;
      const j = cols === 1 ? 1 : 0.88 + rnd() * 0.24;
      const ux = Math.cos(th) * Math.sin(phi);
      const uy = Math.cos(phi);
      const uz = Math.sin(th) * Math.sin(phi);
      const t = clamp01((uy + 1) / 2);
      const k2 = 0.62 + 0.38 * t;
      const nv = norm3([ux, uy / yScale, uz]);
      row.push(
        m.vert(
          c[0] + ux * r * j,
          c[1] + uy * r * yScale * j,
          c[2] + uz * r * j,
          nv[0],
          nv[1],
          nv[2],
          (uv.u0 + uv.u1) / 2,
          (uv.v0 + uv.v1) / 2,
          mul(mix(bot, top, t), k2 * (0.92 + rnd() * 0.16)),
          1,
        ),
      );
    }
    ids.push(row);
  }
  const at = (i, k) => ids[i][ids[i].length === 1 ? 0 : k % seg];
  for (let i = 0; i < rings; i++) {
    for (let k = 0; k < seg; k++) {
      const a = at(i, k);
      const b = at(i, k + 1);
      const c2 = at(i + 1, k + 1);
      const d = at(i + 1, k);
      // 위에서 아래로 갈 때 바깥이 앞면이 되는 순서
      if (a !== b) m.tri(a, c2, b);
      if (c2 !== d) m.tri(a, d, c2);
    }
  }
}

// 원뿔(멀리서 보는 소나무 층)
function addSolidCone(m, { y, r, h, seg = 8, top, bot }) {
  const uv = treeCellUv('solid', 0.3);
  const uu = (uv.u0 + uv.u1) / 2;
  const vv = (uv.v0 + uv.v1) / 2;
  const apex = m.vert(0, y + h, 0, 0, 1, 0, uu, vv, top, 1);
  const ring = [];
  for (let k = 0; k < seg; k++) {
    const th = (k / seg) * Math.PI * 2;
    const nv = norm3([Math.cos(th), 0.45, Math.sin(th)]);
    ring.push(m.vert(Math.cos(th) * r, y, Math.sin(th) * r, nv[0], nv[1], nv[2], uu, vv, bot, 1));
  }
  for (let k = 0; k < seg; k++) m.tri(apex, ring[(k + 1) % seg], ring[k]);
}

// ---- 뼈대 ----

// 시작점 p0 에서 (방위 az, 올림각 el) 방향으로 휘면서 뻗는 가지의 점들. el 은 점점 curl 만큼 변한다.
function limbPath(p0, az, el, len, curl, steps) {
  const pts = [p0];
  let p = p0;
  for (let i = 0; i < steps; i++) {
    const e = el + curl * (i / steps);
    const st = len / steps;
    p = [
      p[0] + Math.cos(az) * Math.cos(e) * st,
      p[1] + Math.sin(e) * st,
      p[2] + Math.sin(az) * Math.cos(e) * st,
    ];
    pts.push(p);
  }
  return pts;
}

function lerpRadii(r0, r1, n) {
  return Array.from({ length: n }, (_, i) => r0 + (r1 - r0) * (i / (n - 1)));
}

// 활엽수 뼈대: 줄기, 큰 가지, 잔가지, 잎 덩어리 자리와 수관 타원체
function broadleafSkeleton(kind, variant) {
  const rnd = mulberry32(KIND_SEED[kind] * 1000 + variant * 977 + 7);
  const lean = [(rnd() - 0.5) * 0.3, (rnd() - 0.5) * 0.3];
  const ginkgo = kind === 'ginkgo';
  const trunkH = ginkgo ? 5.9 : 2.0 + rnd() * 0.6;
  const trunkPts = [];
  const nT = ginkgo ? 7 : 5;
  for (let i = 0; i < nT; i++) {
    const t = i / (nT - 1);
    trunkPts.push([
      lean[0] * t * t * (ginkgo ? 0.9 : 1.5) + Math.sin(t * 5 + variant) * 0.03,
      t * trunkH,
      lean[1] * t * t * (ginkgo ? 0.9 : 1.5) + Math.cos(t * 4 + variant) * 0.03,
    ]);
  }
  const trunk = {
    pts: trunkPts,
    radii: ginkgo ? lerpRadii(0.15, 0.03, nT) : lerpRadii(0.2, 0.13, nT),
  };
  const limbs = [];
  const twigs = [];
  const clumps = [];
  const at = (t) => {
    const f = t * (nT - 1);
    const i = Math.min(nT - 2, Math.floor(f));
    const q = f - i;
    return trunkPts[i].map((v, k) => v + (trunkPts[i + 1][k] - v) * q);
  };
  if (!ginkgo) {
    const nL = 5;
    for (let i = 0; i < nL; i++) {
      const az = (i / nL) * Math.PI * 2 + rnd() * 0.6;
      const el = 0.7 + rnd() * 0.35;
      const len = 2.5 + rnd() * 1.0;
      const base = trunkPts[nT - 1];
      const pts = limbPath(base, az, el, len, 0.3, 4);
      limbs.push({ pts, radii: lerpRadii(0.1, 0.035, 5) });
      const end = pts[4];
      clumps.push({ c: end, R: 1.15 + rnd() * 0.3 });
      // 가운데쯤에서 옆으로 나가는 잔가지
      for (const sgn of [-1, 1]) {
        if (rnd() < 0.25) continue;
        const mid = pts[2 + (rnd() < 0.5 ? 0 : 1)];
        const tw = limbPath(
          mid,
          az + sgn * (0.7 + rnd() * 0.5),
          0.45 + rnd() * 0.3,
          1.1 + rnd() * 0.5,
          0.2,
          2,
        );
        twigs.push({ pts: tw, radii: lerpRadii(0.04, 0.015, 3) });
        clumps.push({ c: tw[2], R: 0.8 + rnd() * 0.3 });
      }
    }
    clumps.push({ c: [lean[0], trunkH + 3.2 + rnd() * 0.5, lean[1]], R: 1.2 });
    clumps.push({ c: [lean[0] - 0.5, trunkH + 2.1, lean[1] + 0.4], R: 1.4 });
  } else {
    const nL = 8;
    for (let i = 0; i < nL; i++) {
      const t = 0.3 + 0.62 * (i / (nL - 1));
      const az = i * 2.4 + rnd();
      const el = 1.0 + rnd() * 0.3;
      const len = 1.6 - 0.8 * (i / (nL - 1)) + rnd() * 0.3;
      const pts = limbPath(at(t), az, el, len, 0.2, 3);
      limbs.push({ pts, radii: lerpRadii(0.06 * (1 - 0.5 * t), 0.02, 4) });
      clumps.push({ c: pts[3], R: 0.85 + rnd() * 0.25 });
    }
    for (const t of [0.5, 0.66, 0.8, 0.95]) clumps.push({ c: at(t), R: 0.8 + rnd() * 0.2 });
  }
  const crown = crownOf(clumps);
  return { trunk, limbs, twigs, clumps, crown, ginkgo };
}

function crownOf(clumps) {
  let lo = [Infinity, Infinity, Infinity];
  let hi = [-Infinity, -Infinity, -Infinity];
  for (const { c, R } of clumps) {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], c[k] - R * 0.8);
      hi[k] = Math.max(hi[k], c[k] + R * 0.8);
    }
  }
  const center = lo.map((v, k) => (v + hi[k]) / 2);
  const radii = lo.map((v, k) => Math.max(0.5, (hi[k] - v) / 2));
  return { center, radii, minY: lo[1], maxY: hi[1] };
}

// 소나무 뼈대: 줄기와 층층이 돌려나는 가지
function pineSkeleton(variant) {
  const rnd = mulberry32(KIND_SEED.pine * 1000 + variant * 977 + 7);
  const nT = 6;
  const lean = [(rnd() - 0.5) * 0.25, (rnd() - 0.5) * 0.25];
  const trunkPts = [];
  for (let i = 0; i < nT; i++) {
    const t = i / (nT - 1);
    trunkPts.push([lean[0] * t * t + Math.sin(t * 4 + variant) * 0.04, t * 6.9, lean[1] * t * t]);
  }
  const trunk = { pts: trunkPts, radii: lerpRadii(0.14, 0.025, nT) };
  const N = 9;
  const whorls = [];
  let az0 = rnd() * 6.28;
  for (let k = 0; k < N; k++) {
    const t = k / (N - 1);
    const y = 1.7 + t * 4.5;
    const nb = Math.round(7 - 3 * t);
    const R = 0.35 + 1.45 * Math.pow(1 - t, 1.05);
    const branches = [];
    az0 += 0.6 + rnd();
    for (let i = 0; i < nb; i++) {
      const az = az0 + (i / nb) * Math.PI * 2 + (rnd() - 0.5) * 0.4;
      branches.push({
        az,
        R: R * (0.85 + rnd() * 0.3),
        dy: (rnd() - 0.5) * 0.2,
        droop: 0.02 + 0.08 * (1 - t) + rnd() * 0.05,
      });
    }
    const p = trunkPts[Math.min(nT - 1, Math.round((y / 6.9) * (nT - 1)))];
    whorls.push({ y, t, branches, x: p[0], z: p[2] });
  }
  return { trunk, whorls, topY: 6.9 };
}

// ---- 단계별 만들기 ----

function broadleaf(m, kind, lod, variant) {
  const sk = broadleafSkeleton(kind, variant);
  const pal = PALETTE[kind];
  const rnd = mulberry32(KIND_SEED[kind] * 31 + variant * 131 + lod * 7 + 3);
  const { trunk, limbs, twigs, clumps, crown } = sk;
  const woodLo = mul(pal.bark, 0.7);
  if (lod === 2) {
    const seg = 5;
    addTube(m, trunk.pts, trunk.radii, { seg, c0: woodLo, c1: pal.bark, flare: 0.5, seed: 5 });
    const big = [...clumps].sort((a, b) => b.R - a.R).slice(0, kind === 'ginkgo' ? 4 : 5);
    big.forEach((cl, i) =>
      addBlob(m, {
        c: cl.c,
        r: cl.R * 1.25,
        seg: 6,
        rings: 4,
        seed: 11 + i,
        top: pal.top,
        bot: pal.bot,
        yScale: kind === 'ginkgo' ? 1.5 : 0.9,
      }),
    );
    return;
  }
  const near = lod === 0;
  addTube(m, trunk.pts, trunk.radii, {
    seg: near ? 8 : 6,
    c0: woodLo,
    c1: pal.bark,
    flare: 0.9,
    seed: 3 + variant,
  });
  limbs.forEach((l, i) =>
    addTube(m, l.pts, l.radii, {
      seg: near ? 5 : 4,
      c0: pal.bark,
      c1: mul(pal.bark, 0.85),
      seed: 20 + i,
    }),
  );
  if (near)
    twigs.forEach((l, i) =>
      addTube(m, l.pts, l.radii, { seg: 4, c0: pal.bark, c1: mul(pal.bark, 0.8), seed: 60 + i }),
    );
  const cell = kind === 'ginkgo' ? 'ginkgo' : 'zelkova';
  const yS = kind === 'ginkgo' ? 1.3 : 1;
  const { center, radii, minY, maxY } = crown;
  const spanY = Math.max(0.01, maxY - minY);
  for (const cl of clumps) {
    const n = Math.max(near ? 8 : 3, Math.round((near ? 15 : 5) * (cl.R / 1.1) * (cl.R / 1.1)));
    const size = cl.R * (near ? 1.2 : 1.9);
    for (let i = 0; i < n; i++) {
      const d = randDir(rnd);
      d[1] = d[1] * 0.8 + 0.15;
      const dn = norm3(d);
      const depth = 0.4 + rnd() * 0.55;
      const p = [
        cl.c[0] + dn[0] * cl.R * depth,
        cl.c[1] + dn[1] * cl.R * depth * yS,
        cl.c[2] + dn[2] * cl.R * depth,
      ];
      const cn = norm3([dn[0], dn[1] / yS, dn[2]]);
      const wn = norm3([
        (p[0] - center[0]) / (radii[0] * radii[0]),
        (p[1] - center[1]) / (radii[1] * radii[1]),
        (p[2] - center[2]) / (radii[2] * radii[2]),
      ]);
      const nrm = norm3([
        cn[0] * 0.45 + wn[0] * 0.55,
        cn[1] * 0.45 + wn[1] * 0.55 + 0.15,
        cn[2] * 0.45 + wn[2] * 0.55,
      ]);
      const h01 = clamp01((p[1] - minY) / spanY);
      const ao = 0.4 + 0.6 * clamp01(0.45 * h01 + 0.5 * ((depth - 0.4) / 0.55) + 0.2 * dn[1] + 0.1);
      const color = mul(mix(pal.bot, pal.top, h01), ao * (0.88 + rnd() * 0.22));
      const [ax, ay] = cardAxes(dn, rnd() * 6.28);
      const s = size * (0.8 + rnd() * 0.4);
      addCard(m, { c: p, ax, ay, w: s, h: s, nrm, color, cell, mirror: rnd() < 0.5 });
    }
  }
}

function pine(m, lod, variant) {
  const sk = pineSkeleton(variant);
  const pal = PALETTE.pine;
  const rnd = mulberry32(KIND_SEED.pine * 31 + variant * 131 + lod * 7 + 3);
  const woodLo = mul(pal.bark, 0.7);
  if (lod === 2) {
    addTube(m, sk.trunk.pts, sk.trunk.radii.slice(0, 2).concat(sk.trunk.radii.slice(2)), {
      seg: 5,
      c0: woodLo,
      c1: pal.bark,
      flare: 0.4,
      seed: 5,
    });
    const L = [
      [1.9, 2.2, 1.6],
      [1.5, 2.1, 2.9],
      [1.1, 2.0, 4.1],
      [0.7, 1.9, 5.3],
    ];
    for (const [r, h, y] of L)
      addSolidCone(m, { y, r, h, seg: 8, top: mul(pal.top, 0.8), bot: mul(pal.bot, 0.9) });
    return;
  }
  const near = lod === 0;
  addTube(m, sk.trunk.pts, sk.trunk.radii, {
    seg: near ? 8 : 6,
    c0: woodLo,
    c1: pal.bark,
    flare: 0.8,
    seed: 3 + variant,
  });
  const up = [0, 1, 0];
  const shade = (t, jit) =>
    mul(mix(pal.bot, pal.top, t), 0.75 + 0.25 * t).map((v, i) => (i < 3 ? v * jit : 1));
  sk.whorls.forEach((w, wi) => {
    if (!near && wi % 2 === 1 && wi !== sk.whorls.length - 1) return;
    w.branches.forEach((b, bi) => {
      if (!near && bi % 2 === 1) return;
      const hx = Math.cos(b.az);
      const hz = Math.sin(b.az);
      const R = b.R * (near ? 1 : 1.12);
      const y0 = w.y + b.dy;
      const start = [w.x, y0, w.z];
      const tip = [w.x + hx * R, y0 - R * b.droop + 0.1, w.z + hz * R];
      if (near)
        addTube(
          m,
          [
            start,
            [start[0] + hx * R * 0.55, y0 - R * b.droop * 0.3 + 0.08, start[2] + hz * R * 0.55],
            tip,
          ],
          [0.035, 0.022, 0.008],
          {
            seg: 4,
            c0: pal.bark,
            c1: mul(pal.bark, 0.7),
            seed: 100 + wi * 10 + bi,
          },
        );
      const axis = norm3([tip[0] - start[0], tip[1] - start[1], tip[2] - start[2]]);
      const across = norm3(cross3(axis, up));
      const nUp = norm3([hx * 0.35, 0.75, hz * 0.35]);
      const jit = 0.9 + rnd() * 0.2;
      const wd = (0.75 + 0.45 * (1 - w.t)) * (near ? 1 : 1.3);
      const mid = [
        (start[0] + tip[0]) / 2,
        (start[1] + tip[1]) / 2 + 0.03,
        (start[2] + tip[2]) / 2,
      ];
      const len = Math.hypot(tip[0] - start[0], tip[1] - start[1], tip[2] - start[2]) + 0.3;
      // 가지 한 줄: 평평한 장과 옆으로 기운 장
      addCard(m, {
        c: mid,
        ax: axis,
        ay: across,
        w: len,
        h: wd,
        nrm: nUp,
        color: shade(w.t, jit),
        cell: 'spray',
        mirror: false,
      });
      const roll = (bi % 2 ? 1 : -1) * 0.75;
      const ay2 = [
        across[0] * Math.cos(roll) + up[0] * Math.sin(roll),
        across[1] * Math.cos(roll) + up[1] * Math.sin(roll),
        across[2] * Math.cos(roll) + up[2] * Math.sin(roll),
      ];
      addCard(m, {
        c: [mid[0], mid[1] + 0.06, mid[2]],
        ax: axis,
        ay: ay2,
        w: len * 0.9,
        h: wd * 0.85,
        nrm: nUp,
        color: shade(w.t, jit * 0.95),
        cell: 'spray',
      });
      // 끝의 솔잎 뭉치
      const tw = (0.55 + 0.5 * (1 - w.t)) * (near ? 1 : 1.35);
      const tc = [tip[0] - hx * 0.15, tip[1] + 0.03, tip[2] - hz * 0.15];
      const nn = norm3([hx * 0.5, 0.65, hz * 0.5]);
      const [a1, a2] = cardAxes(up, rnd() * 6.28);
      addCard(m, {
        c: tc,
        ax: a1,
        ay: a2,
        w: tw,
        h: tw,
        nrm: nn,
        color: shade(w.t, jit * 1.05),
        cell: 'tuft',
        mirror: rnd() < 0.5,
      });
      if (near) {
        const [b1, b2] = cardAxes(axis, rnd() * 6.28);
        addCard(m, {
          c: tc,
          ax: b1,
          ay: b2,
          w: tw * 0.9,
          h: tw * 0.9,
          nrm: nn,
          color: shade(w.t, jit),
          cell: 'tuft',
        });
      }
    });
  });
  // 윗부분: 위로 선 가지 장 셋을 엇갈려 세워 뾰족하게
  const topLen = near ? 1.7 : 1.9;
  for (let i = 0; i < 3; i++) {
    const ang = (i / 3) * Math.PI + rnd() * 0.3;
    const ax = [0, 1, 0];
    const ay = [Math.cos(ang), 0, Math.sin(ang)];
    const c0 = [
      sk.trunk.pts[sk.trunk.pts.length - 1][0],
      6.1 + topLen / 2 - 0.2,
      sk.trunk.pts[sk.trunk.pts.length - 1][2],
    ];
    addCard(m, {
      c: c0,
      ax,
      ay,
      w: topLen,
      h: 0.95,
      nrm: norm3([ay[0] * 0.4, 0.8, ay[2] * 0.4]),
      color: shade(0.9, 1),
      cell: 'spray',
    });
  }
}

// kind 한 종류의 lod 단계 모양을 m 에 쌓는다. variant 는 0..TREE_VARIANTS-1.
export function buildTreeLod(m, kind, lod = 0, variant = 0) {
  if (kind === 'pine') pine(m, lod, variant);
  else broadleaf(m, kind, lod, variant);
}

// 예전 이름(가까이 단계, 변형은 seed 로 고른다)
export function buildTreeKind(m, kind, seed = 1) {
  buildTreeLod(m, kind, 0, seed % TREE_VARIANTS);
}
