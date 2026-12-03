// 소품 모양 만들기(순수 함수). 모두 MeshData 에 쌓는다. 좌표: x 동, z 남, y 위.
// 지역 틀: 지역 x 는 ry 만큼 돌린 방향(addBoxData 와 같은 규칙: world = (x + lx*cos + lz*sin, z - lx*sin + lz*cos)).
import { addBoxData, addCylinderData } from './mesh-data.js';
import { linearRgb, mulberry32 } from './rng.js';

export const col = (hex, a = 1) => [...linearRgb(hex), a];

const UV4 = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

// 지역 좌표(lx, lz) -> 세계 좌표
export function localFrame(x, z, ry) {
  const cs = Math.cos(ry);
  const sn = Math.sin(ry);
  return (lx, lz) => [x + lx * cs + lz * sn, z - lx * sn + lz * cs];
}

// 보는 사람이 오른쪽으로 보는 벡터 (nz, 0, -nx). 글자 칸(uv)을 붙인 판 한 장.
export function faceQuad(m, { x, y, z, nx, nz, w, h, uv, c = [1, 1, 1, 1], bid = -1 }) {
  const l = Math.hypot(nx, nz) || 1;
  const ex = nx / l;
  const ez = nz / l;
  const rx = ez;
  const rz = -ex;
  const hw = w / 2;
  const P = (s, yy) => [x + rx * s * hw, yy, z + rz * s * hw];
  m.quadFacing(
    [P(-1, y - h / 2), P(1, y - h / 2), P(1, y + h / 2), P(-1, y + h / 2)],
    [
      [uv.u0, uv.v0],
      [uv.u1, uv.v0],
      [uv.u1, uv.v1],
      [uv.u0, uv.v1],
    ],
    c,
    [ex, 0, ez],
    bid,
  );
}

// 위아래 크기가 다른 상자(아래 w0 x d0, 위 w1 x d1, 위쪽 중심은 (ox, oz) 만큼 밀림). 옆 네 면과 위. 면마다 색을 줄 수 있다.
export function addFrustumData(
  m,
  {
    x,
    y = 0,
    z,
    w0,
    d0,
    w1,
    d1,
    h,
    ox = 0,
    oz = 0,
    ry = 0,
    c = [1, 1, 1, 1],
    sideCols,
    topCol,
    bid = -1,
  },
) {
  const L = localFrame(x, z, ry);
  const b = [L(-w0 / 2, -d0 / 2), L(w0 / 2, -d0 / 2), L(w0 / 2, d0 / 2), L(-w0 / 2, d0 / 2)];
  const t = [
    L(ox - w1 / 2, oz - d1 / 2),
    L(ox + w1 / 2, oz - d1 / 2),
    L(ox + w1 / 2, oz + d1 / 2),
    L(ox - w1 / 2, oz + d1 / 2),
  ];
  const cx = x + (L(ox, oz)[0] - x) / 2;
  const cz = z + (L(ox, oz)[1] - z) / 2;
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const mx = (b[i][0] + b[j][0] + t[i][0] + t[j][0]) / 4 - cx;
    const mz = (b[i][1] + b[j][1] + t[i][1] + t[j][1]) / 4 - cz;
    m.quadFacing(
      [
        [b[i][0], y, b[i][1]],
        [b[j][0], y, b[j][1]],
        [t[j][0], y + h, t[j][1]],
        [t[i][0], y + h, t[i][1]],
      ],
      UV4,
      sideCols ? sideCols[i] : c,
      [mx, 0.15, mz],
      bid,
    );
  }
  m.quadFacing(
    t.map(([px, pz]) => [px, y + h, pz]),
    UV4,
    topCol ?? c,
    [0, 1, 0],
    bid,
  );
}

// 굵기 있는 줄(전선, 난간 막대): 점 a 에서 b 까지 사각 기둥
export function addWireData(m, a, b, t, c, bid = -1) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const l = Math.hypot(dx, dy, dz) || 1;
  const d = [dx / l, dy / l, dz / l];
  // n1 = d x up (거의 수직이면 x 축)
  let n1 = [d[2], 0, -d[0]];
  let nl = Math.hypot(n1[0], n1[2]);
  if (nl < 1e-3) {
    n1 = [1, 0, 0];
    nl = 1;
  }
  n1 = [n1[0] / nl, 0, n1[2] / nl];
  const n2 = [
    d[1] * n1[2] - d[2] * n1[1],
    d[2] * n1[0] - d[0] * n1[2],
    d[0] * n1[1] - d[1] * n1[0],
  ];
  const corner = (p, s1, s2) => [
    p[0] + (n1[0] * s1 + n2[0] * s2) * t,
    p[1] + (n1[1] * s1 + n2[1] * s2) * t,
    p[2] + (n1[2] * s1 + n2[2] * s2) * t,
  ];
  const sg = [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ];
  for (let i = 0; i < 4; i++) {
    const [s1, s2] = sg[i];
    const [r1, r2] = sg[(i + 1) % 4];
    m.quadFacing(
      [corner(a, s1, s2), corner(a, r1, r2), corner(b, r1, r2), corner(b, s1, s2)],
      UV4,
      c,
      [
        n1[0] * (s1 + r1) + n2[0] * (s2 + r2),
        n1[1] * (s1 + r1) + n2[1] * (s2 + r2),
        n1[2] * (s1 + r1) + n2[2] * (s2 + r2),
      ],
      bid,
    );
  }
}

// 가로로 눕힌 바퀴(축이 지역 z): 중심 높이 yc, 반지름 r, 두께 w
export function addWheelData(m, { x, y, z, r, w, ry = 0, seg = 10, c, bid = -1 }) {
  const L = localFrame(x, z, ry);
  const ring = (k, side, rr = r) => {
    const a = (k / seg) * Math.PI * 2;
    const [px, pz] = L(Math.cos(a) * rr, side * (w / 2));
    return [px, y + Math.sin(a) * rr, pz];
  };
  for (let k = 0; k < seg; k++) {
    const mid = ((k + 0.5) / seg) * Math.PI * 2;
    const nl = L(Math.cos(mid), 0);
    m.quadFacing(
      [ring(k, -1), ring(k + 1, -1), ring(k + 1, 1), ring(k, 1)],
      UV4,
      c,
      [nl[0] - x, Math.sin(mid), nl[1] - z],
      bid,
    );
    for (const side of [-1, 1]) {
      const [cx0, cz0] = L(0, side * (w / 2));
      const ctr = [cx0, y, cz0];
      const n = L(0, side);
      m.quadFacing(
        [ctr, ring(k, side), ring(k + 1, side), ctr],
        UV4,
        c,
        [n[0] - x, 0, n[1] - z],
        bid,
      );
    }
  }
}

// ---- 가로등, 신호등, 도로명판, 정류장, 전봇대 ----

const GREY = col(0x8a9097);
const DARK = col(0x2a2e33);
const POLE = col(0x70767c);

// 가로등: 기둥 + 휘어진 팔 + 머리. (dx, dz) 는 팔이 뻗는 쪽(길 쪽) 단위 벡터
export function addStreetLamp(m, { x, y = 0, z, dx, dz }) {
  const ry = Math.atan2(-dz, dx);
  addCylinderData(m, { x, y, z, r: 0.075, h: 0.5, seg: 8, c: col(0x5c6268), cap: false });
  addCylinderData(m, { x, y: y + 0.5, z, r: 0.055, h: 6.6, seg: 8, c: POLE });
  const arm = 1.5;
  addBoxData(m, {
    x: x + dx * arm * 0.5,
    y: y + 7.0,
    z: z + dz * arm * 0.5,
    w: arm,
    h: 0.07,
    d: 0.07,
    ry,
    c: POLE,
  });
  // 머리(코브라 헤드)
  const hx = x + dx * (arm + 0.15);
  const hz = z + dz * (arm + 0.15);
  addBoxData(m, { x: hx, y: y + 6.9, z: hz, w: 0.95, h: 0.13, d: 0.36, ry, c: col(0xb9bec3) });
  addBoxData(m, { x: hx, y: y + 6.86, z: hz, w: 0.82, h: 0.04, d: 0.28, ry, c: col(0xfff1c4) });
}

// 신호등 기둥(차량 신호 머리 + 보행 신호). (fx, fz) 는 신호등이 바라보는 쪽(건너는 사람과 차를 향해)
export function addSignalPole(m, { x, y = 0, z, fx, fz, red = true }) {
  const ry = Math.atan2(-fz, fx);
  addCylinderData(m, { x, y, z, r: 0.065, h: 3.4, seg: 8, c: GREY });
  // 차량 신호: 길쭉한 머리에 램프 셋
  const hy = y + 3.35;
  const ox = x + fx * 0.14;
  const oz = z + fz * 0.14;
  addBoxData(m, {
    x: x + fx * 0.05,
    y: hy - 0.25,
    z: z + fz * 0.05,
    w: 0.22,
    h: 0.95,
    d: 0.3,
    ry,
    c: DARK,
  });
  // 램프(정면 쪽 얇은 판)
  const lamp = [
    [red ? col(0xff3a2a) : col(0x4a1210), 0.55],
    [col(0x6a5a18), 0.3],
    [red ? col(0x0f3a22) : col(0x35e48a), 0.05],
  ];
  for (const [c, dy] of lamp) {
    addBoxData(m, {
      x: x + fx * 0.2,
      y: hy - 0.25 + dy + 0.1,
      z: z + fz * 0.2,
      w: 0.04,
      h: 0.2,
      d: 0.2,
      ry,
      c,
    });
  }
  void ox;
  void oz;
  // 보행 신호
  addBoxData(m, {
    x: x + fx * 0.1,
    y: y + 2.1,
    z: z + fz * 0.1,
    w: 0.2,
    h: 0.42,
    d: 0.34,
    ry,
    c: DARK,
  });
  addBoxData(m, {
    x: x + fx * 0.22,
    y: y + 2.3,
    z: z + fz * 0.22,
    w: 0.03,
    h: 0.16,
    d: 0.18,
    ry,
    c: red ? col(0xff4430) : col(0x40e090),
  });
  addBoxData(m, {
    x: x + fx * 0.1,
    y: y + 1.15,
    z: z + fz * 0.1,
    w: 0.12,
    h: 0.2,
    d: 0.1,
    ry,
    c: col(0xd8b020),
  });
}

// 도로명판: 파란 판 한 장(앞뒤). (nx, nz) 는 판이 바라보는 쪽
export function addNamePlate(m, { x, y = 0, z, nx, nz, uv, ms }) {
  const ry = Math.atan2(-nz, nx) + Math.PI / 2;
  addCylinderData(m, { x, y, z, r: 0.04, h: 2.75, seg: 6, c: GREY });
  const w = 0.95;
  const h = 0.3;
  const cy = y + 2.45;
  addBoxData(m, {
    x,
    y: cy - h / 2 - 0.02,
    z,
    w: w + 0.06,
    h: h + 0.04,
    d: 0.05,
    ry,
    c: col(0xdfe6ee),
  });
  const off = 0.03;
  faceQuad(ms, { x: x + nx * off, y: cy, z: z + nz * off, nx, nz, w, h, uv });
  faceQuad(ms, { x: x - nx * off, y: cy, z: z - nz * off, nx: -nx, nz: -nz, w, h, uv });
}

// 버스 정류장. (ax, az) 길과 나란한 방향, (tx, tz) 길 쪽(차도 쪽) 방향
export function addBusStop(m, { x, y = 0, z, ax, az, tx, tz, uv, adCol, ms }) {
  const ry = Math.atan2(-az, ax);
  const L = localFrame(x, z, ry);
  // 지역 x = 길과 나란, 지역 z 부호는 길 쪽을 향하게 맞춘다
  const zs = (L(0, 1)[0] - x) * tx + (L(0, 1)[1] - z) * tz >= 0 ? 1 : -1;
  const W = 3.3;
  const D = 1.35;
  const H = 2.45;
  const post = col(0x4a5058);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const [px, pz] = L(sx * (W / 2 - 0.1), sz * (D / 2 - 0.1));
      addBoxData(m, { x: px, y, z: pz, w: 0.08, h: H, d: 0.08, ry, c: post });
    }
  }
  addBoxData(m, { x, y: y + H, z, w: W + 0.3, h: 0.1, d: D + 0.3, ry, c: col(0x3b4148) });
  addBoxData(m, { x, y: y + H + 0.1, z, w: W + 0.3, h: 0.025, d: D + 0.3, ry, c: col(0x8a949c) });
  // 등받이(길 반대쪽): 유리 느낌 어두운 패널 + 한쪽 광고판
  const [bx, bz] = L(0, -zs * (D / 2 - 0.05));
  addBoxData(m, { x: bx, y: y + 0.45, z: bz, w: W - 1.45, h: 1.7, d: 0.03, ry, c: col(0x6f8794) });
  const [ax2, az2] = L(W / 2 - 0.55, -zs * (D / 2 - 0.08));
  addBoxData(m, {
    x: ax2,
    y: y + 0.35,
    z: az2,
    w: 0.95,
    h: 1.85,
    d: 0.1,
    ry,
    c: adCol ?? col(0xe8e2d4),
  });
  // 의자
  const [sx0, sz0] = L(-0.25, -zs * (D / 2 - 0.3));
  addBoxData(m, { x: sx0, y: y + 0.45, z: sz0, w: 1.7, h: 0.05, d: 0.34, ry, c: col(0x5a6a74) });
  addBoxData(m, { x: sx0, y: y, z: sz0, w: 1.6, h: 0.45, d: 0.06, ry, c: post });
  // 정류장 이름판(지붕 앞 가장자리)
  const [fx, fz] = L(0, zs * (D / 2 + 0.16));
  faceQuad(ms, { x: fx, y: y + H + 0.05, z: fz, nx: tx, nz: tz, w: 1.9, h: 0.38, uv });
  // 표지 기둥
  const [px2, pz2] = L(W / 2 + 0.7, zs * 0.2);
  addCylinderData(m, { x: px2, y, z: pz2, r: 0.04, h: 2.9, seg: 6, c: GREY });
  addCylinderData(m, { x: px2, y: y + 2.55, z: pz2, r: 0.3, h: 0.04, seg: 12, c: col(0x2a64b4) });
}

// 전봇대: 콘크리트 기둥 + 팔 + 애자 + (변압기)
export function addUtilityPole(m, { x, y = 0, z, ry = 0, transformer = false }) {
  addCylinderData(m, { x, y, z, r: 0.11, h: 8.4, seg: 8, c: col(0x8d8b84) });
  addBoxData(m, { x, y: y + 7.7, z, w: 2.0, h: 0.1, d: 0.1, ry, c: col(0x5a4630) });
  addBoxData(m, { x, y: y + 7.1, z, w: 1.5, h: 0.1, d: 0.1, ry, c: col(0x5a4630) });
  const L = localFrame(x, z, ry);
  for (const [lx, yy] of [
    [-0.9, 7.8],
    [0, 7.8],
    [0.9, 7.8],
    [-0.65, 7.2],
    [0.65, 7.2],
  ]) {
    const [px, pz] = L(lx, 0);
    addBoxData(m, { x: px, y: y + yy, z: pz, w: 0.07, h: 0.14, d: 0.07, ry, c: col(0xc9c3b0) });
  }
  if (transformer) {
    const [tx, tz] = L(0.35, 0);
    addCylinderData(m, { x: tx, y: y + 6.0, z: tz, r: 0.27, h: 0.75, seg: 10, c: col(0x7c8590) });
  }
}

// 처진 전선 몇 가닥. a, b 는 [x, y, z] 두 기둥 팔 끝
export function addWireSpan(m, a, b, sag, c = col(0x1b1d20)) {
  const N = 6;
  let prev = a;
  for (let i = 1; i <= N; i++) {
    const t = i / N;
    const p = [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t),
      a[2] + (b[2] - a[2]) * t,
    ];
    addWireData(m, prev, p, 0.012, c);
    prev = p;
  }
}

// 자전거: 바퀴 둘 + 틀 + 안장 + 손잡이. ry 방향이 앞뒤
export function addBike(m, { x, y = 0, z, ry = 0, c = col(0x3a6aa0) }) {
  const L = localFrame(x, z, ry);
  const r = 0.33;
  const tyre = col(0x1c1d1f);
  for (const lx of [-0.52, 0.52]) {
    const [wx, wz] = L(lx, 0);
    addWheelData(m, { x: wx, y: y + r, z: wz, r, w: 0.045, ry, seg: 12, c: tyre });
  }
  const [mx, mz] = L(0, 0);
  addBoxData(m, { x: mx, y: y + 0.4, z: mz, w: 1.0, h: 0.04, d: 0.04, ry, c });
  const [sx, sz] = L(-0.22, 0);
  addBoxData(m, { x: sx, y: y + 0.4, z: sz, w: 0.04, h: 0.35, d: 0.04, ry, c });
  addBoxData(m, { x: sx, y: y + 0.75, z: sz, w: 0.22, h: 0.04, d: 0.1, ry, c: tyre });
  const [hx, hz] = L(0.5, 0);
  addBoxData(m, { x: hx, y: y + 0.35, z: hz, w: 0.04, h: 0.45, d: 0.04, ry, c });
  addBoxData(m, { x: hx, y: y + 0.8, z: hz, w: 0.05, h: 0.04, d: 0.5, ry, c: tyre });
}

// 분리수거 칸: 통 셋에 비닐 자루와 상자. ry 는 줄이 놓이는 방향
export function addRecycling(m, { x, y = 0, z, ry = 0, seed = 1 }) {
  const rnd = mulberry32(seed);
  const L = localFrame(x, z, ry);
  const cols = [col(0x2f8a4a), col(0x2a62b0), col(0xd8a820), col(0x8a8f96)];
  for (let i = 0; i < 3; i++) {
    const [bx, bz] = L((i - 1) * 0.72, 0);
    addBoxData(m, {
      x: bx,
      y,
      z: bz,
      w: 0.62,
      h: 0.95,
      d: 0.52,
      ry,
      c: cols[(i + Math.floor(rnd() * 2)) % cols.length],
    });
    addBoxData(m, { x: bx, y: y + 0.95, z: bz, w: 0.66, h: 0.05, d: 0.56, ry, c: col(0x3a3f45) });
  }
  const bagC = [col(0xe8e8e2), col(0x2e3236), col(0xc0d4e0)];
  for (let i = 0; i < 4; i++) {
    const [gx, gz] = L(-1.0 + rnd() * 2.0, 0.55 + rnd() * 0.3);
    addBoxData(m, {
      x: gx,
      y,
      z: gz,
      w: 0.34 + rnd() * 0.12,
      h: 0.3 + rnd() * 0.2,
      d: 0.3,
      ry: ry + rnd(),
      c: bagC[i % 3],
    });
  }
  const [px, pz] = L(1.35, 0.45);
  addBoxData(m, { x: px, y, z: pz, w: 0.5, h: 0.38, d: 0.4, ry, c: col(0xb9955f) });
}

// ---- 자동차 ----
// 차 기본형 셋: sedan, suv, truck(1톤 트럭). 차체는 정점 색 알파 1(차 색이 곱해진다), 유리 바퀴 등은 알파 0.
// 앞쪽이 지역 +x. 위에서 보는 쿼터뷰에서 읽히도록 앞유리, 뒷유리, 지붕, 후드 경사를 단면(스테이션)으로 이어 만든다.
const BODYK = (k) => [k, k, k, 1];
const TRIM = (hex, k = 1) => {
  const c = linearRgb(hex);
  return [c[0] * k, c[1] * k, c[2] * k, 0];
};

// 스테이션 {x, yb, yt, hw} 를 앞뒤로 이은 덩어리. topCols[i] 는 i 와 i+1 사이 윗면 색, sideCols 는 옆면(아래 위 두 색).
function loft(m, st, { topCols, sideLo, sideHi, capCol, doorCut = 0, doorLo, doorHi }) {
  const n = st.length;
  for (let i = 0; i + 1 < n; i++) {
    const A = st[i];
    const B = st[i + 1];
    m.quadFacing(
      [
        [A.x, A.yt, -A.hw],
        [B.x, B.yt, -B.hw],
        [B.x, B.yt, B.hw],
        [A.x, A.yt, A.hw],
      ],
      UV4,
      topCols[i],
      [0, 1, 0.0001],
    );
    for (const sg of [-1, 1]) {
      const edge = (S, y) => [S.x, y, sg * S.hw];
      if (doorCut > 0) {
        // 아래는 문(차 색), 위는 유리
        const ya = (S) => S.yb + (S.yt - S.yb) * doorCut;
        m.quadFacing(
          [edge(A, A.yb), edge(B, B.yb), edge(B, ya(B)), edge(A, ya(A))],
          UV4,
          [doorLo, doorLo, doorHi, doorHi],
          [0, 0, sg],
        );
        m.quadFacing(
          [edge(A, ya(A)), edge(B, ya(B)), edge(B, B.yt), edge(A, A.yt)],
          UV4,
          [sideLo, sideLo, sideHi, sideHi],
          [0, 0, sg],
        );
      } else {
        m.quadFacing(
          [edge(A, A.yb), edge(B, B.yb), edge(B, B.yt), edge(A, A.yt)],
          UV4,
          [sideLo, sideLo, sideHi, sideHi],
          [0, 0, sg],
        );
      }
    }
  }
  for (const [S, sgn] of [
    [st[0], -1],
    [st[n - 1], 1],
  ]) {
    m.quadFacing(
      [
        [S.x, S.yb, -S.hw],
        [S.x, S.yb, S.hw],
        [S.x, S.yt, S.hw],
        [S.x, S.yt, -S.hw],
      ],
      UV4,
      capCol,
      [sgn, 0, 0],
    );
  }
}

export function buildCarKind(m, kind) {
  const glassLo = TRIM(0x0f1a22);
  const glassHi = TRIM(0x4a6074);
  const tyre = TRIM(0x151617);
  const bump = TRIM(0x2e3135);
  const lampF = TRIM(0xfdf3cc);
  const lampR = TRIM(0xc22a22);
  const plate = TRIM(0xe9e9dc);
  const lo = BODYK(0.72);
  const hi = BODYK(1);
  const roof = BODYK(1.04);
  const T = { sedan: { L: 4.55, W: 1.82 }, suv: { L: 4.6, W: 1.88 }, truck: { L: 4.9, W: 1.74 } }[
    kind
  ];
  const { L, W } = T;
  const hw = W / 2;
  const body = {
    sedan: [
      { x: -2.27, yb: 0.4, yt: 0.8, hw: hw * 0.86 },
      { x: -2.12, yb: 0.3, yt: 0.96, hw: hw * 0.98 },
      { x: -1.3, yb: 0.3, yt: 0.98, hw },
      { x: 0.9, yb: 0.3, yt: 0.97, hw },
      { x: 1.75, yb: 0.3, yt: 0.88, hw: hw * 0.99 },
      { x: 2.14, yb: 0.32, yt: 0.72, hw: hw * 0.94 },
      { x: 2.27, yb: 0.4, yt: 0.52, hw: hw * 0.88 },
    ],
    suv: [
      { x: -2.3, yb: 0.45, yt: 1.02, hw: hw * 0.92 },
      { x: -2.2, yb: 0.36, yt: 1.06, hw: hw * 0.99 },
      { x: -1.2, yb: 0.36, yt: 1.08, hw },
      { x: 0.95, yb: 0.36, yt: 1.04, hw },
      { x: 1.75, yb: 0.36, yt: 0.98, hw: hw * 0.99 },
      { x: 2.15, yb: 0.38, yt: 0.84, hw: hw * 0.95 },
      { x: 2.3, yb: 0.44, yt: 0.6, hw: hw * 0.9 },
    ],
    truck: [
      { x: 0.2, yb: 0.5, yt: 0.95, hw: hw * 0.98 },
      { x: 1.9, yb: 0.5, yt: 0.95, hw },
      { x: 2.3, yb: 0.5, yt: 0.8, hw: hw * 0.96 },
      { x: 2.45, yb: 0.52, yt: 0.62, hw: hw * 0.9 },
    ],
  }[kind];
  loft(m, body, {
    topCols: body.slice(1).map((_, i) => (i === 0 ? roof : hi)),
    sideLo: lo,
    sideHi: hi,
    capCol: lo,
  });
  const cabin = {
    sedan: [
      { x: -1.3, yb: 0.97, yt: 0.99, hw: hw * 0.88 },
      { x: -0.85, yb: 0.97, yt: 1.44, hw: hw * 0.76 },
      { x: 0.35, yb: 0.97, yt: 1.46, hw: hw * 0.76 },
      { x: 1.1, yb: 0.97, yt: 0.99, hw: hw * 0.88 },
    ],
    suv: [
      { x: -2.2, yb: 1.05, yt: 1.07, hw: hw * 0.92 },
      { x: -2.1, yb: 1.05, yt: 1.66, hw: hw * 0.86 },
      { x: 0.5, yb: 1.05, yt: 1.7, hw: hw * 0.86 },
      { x: 1.25, yb: 1.05, yt: 1.07, hw: hw * 0.92 },
    ],
    truck: [
      { x: 0.2, yb: 0.94, yt: 1.82, hw: hw * 0.9 },
      { x: 1.35, yb: 0.94, yt: 1.86, hw: hw * 0.9 },
      { x: 1.95, yb: 0.94, yt: 1.0, hw: hw * 0.93 },
    ],
  }[kind];
  loft(m, cabin, {
    topCols: cabin
      .slice(1)
      .map((_, i) =>
        i === 1 && kind !== 'truck' ? roof : i === 0 && kind === 'truck' ? roof : glassHi,
      ),
    sideLo: glassLo,
    sideHi: glassHi,
    capCol: kind === 'truck' ? lo : glassLo,
    doorCut: kind === 'truck' ? 0.4 : 0,
    doorLo: lo,
    doorHi: hi,
  });
  if (kind === 'truck') {
    // 적재함: 차 색 상자 + 안쪽 어두운 바닥
    addBoxData(m, { x: -1.15, y: 0.9, z: 0, w: 2.6, h: 0.62, d: W * 0.98, c: BODYK(0.92) });
    addBoxData(m, { x: -1.15, y: 1.5, z: 0, w: 2.5, h: 0.05, d: W * 0.9, c: TRIM(0x555a60) });
    addBoxData(m, { x: -0.1, y: 0.9, z: 0, w: 0.12, h: 0.75, d: W * 0.98, c: BODYK(0.85) });
  } else {
    // 기둥(차 색)
    const px = kind === 'sedan' ? -0.15 : -0.35;
    const ph = kind === 'sedan' ? 0.48 : 0.65;
    addBoxData(m, {
      x: px,
      y: kind === 'sedan' ? 0.97 : 1.05,
      z: 0,
      w: 0.1,
      h: ph,
      d: hw * (kind === 'sedan' ? 1.54 : 1.74),
      c: BODYK(0.9),
    });
    if (kind === 'suv')
      addBoxData(m, { x: -1.45, y: 1.05, z: 0, w: 0.1, h: ph, d: hw * 1.74, c: BODYK(0.9) });
  }
  // 문 틈
  const seams = kind === 'truck' ? [1.3] : [-1.05, 0.2, 0.75];
  for (const sx of seams) {
    const yb = kind === 'truck' ? 0.55 : 0.4;
    const yt = kind === 'truck' ? 1.35 : 0.9;
    addBoxData(m, { x: sx, y: yb, z: 0, w: 0.02, h: yt - yb, d: W + 0.012, c: TRIM(0x181a1c) });
  }
  // 범퍼, 그릴, 번호판
  addBoxData(m, { x: L / 2 - 0.02, y: 0.28, z: 0, w: 0.16, h: 0.2, d: W * 0.97, c: bump });
  addBoxData(m, { x: -L / 2 + 0.02, y: 0.28, z: 0, w: 0.16, h: 0.2, d: W * 0.97, c: bump });
  const fy = kind === 'suv' ? 0.62 : kind === 'truck' ? 0.62 : 0.52;
  addBoxData(m, { x: L / 2 - 0.1, y: fy, z: 0, w: 0.05, h: 0.14, d: W * 0.4, c: TRIM(0x1a1c1f) });
  addBoxData(m, { x: L / 2 + 0.02, y: 0.36, z: 0, w: 0.02, h: 0.13, d: 0.5, c: plate });
  addBoxData(m, { x: -L / 2 - 0.02, y: 0.5, z: 0, w: 0.02, h: 0.13, d: 0.5, c: plate });
  const lampY = kind === 'sedan' ? 0.6 : 0.72;
  for (const s of [-1, 1]) {
    addBoxData(m, {
      x: L / 2 - 0.07,
      y: lampY,
      z: s * hw * 0.68,
      w: 0.06,
      h: 0.12,
      d: 0.34,
      c: lampF,
    });
    addBoxData(m, {
      x: -L / 2 + 0.07,
      y: lampY + 0.04,
      z: s * hw * 0.7,
      w: 0.05,
      h: 0.14,
      d: 0.32,
      c: lampR,
    });
    // 사이드미러
    addBoxData(m, {
      x: kind === 'truck' ? 1.85 : 0.72,
      y: kind === 'truck' ? 1.28 : kind === 'suv' ? 1.12 : 1.0,
      z: s * (hw + 0.1),
      w: 0.1,
      h: 0.1,
      d: 0.14,
      c: BODYK(0.85),
    });
  }
  // 바퀴: 휠 아치 어둠 + 타이어 + 휠
  const wx = kind === 'truck' ? [-1.5, 1.45] : [-L * 0.31, L * 0.31];
  for (const lx of wx) {
    addBoxData(m, { x: lx, y: 0.12, z: 0, w: 0.86, h: 0.6, d: W + 0.014, c: TRIM(0x0b0c0d) });
    for (const s of [-1, 1]) {
      addWheelData(m, { x: lx, y: 0.34, z: s * (hw - 0.1), r: 0.34, w: 0.24, seg: 12, c: tyre });
      addWheelData(m, {
        x: lx,
        y: 0.34,
        z: s * (hw - 0.1),
        r: 0.2,
        w: 0.26,
        seg: 8,
        c: TRIM(0xaeb3b8),
      });
    }
  }
  // 차체 하부 어둠
  addBoxData(m, { x: 0, y: 0.08, z: 0, w: L * 0.9, h: 0.3, d: W * 0.88, c: TRIM(0x0b0c0d) });
}

export const CAR_KINDS = ['sedan', 'suv', 'truck'];
