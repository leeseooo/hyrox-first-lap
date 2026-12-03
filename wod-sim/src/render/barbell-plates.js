// 바벨 3D 모델에 원판을 실제로 끼운 모습. three.js 는 인자로 받는다(createBarbellPlates(THREE, barbellScene)).
//
// 좌표: barbell.glb 와 같다. 봉이 X 축, 원점이 봉 가운데, 위가 +Y, 단위 m.
//   슬리브의 시작(안쪽 고정 칼라 바깥 면)은 GLB 에서 685 mm, 봉 끝은 1100 mm 다(scripts/blender/build_barbell.py 의 COLLAR_X1, BAR_END).
// 원판은 PLATES 의 지름, 두께, 색을 그대로 쓴다. 안쪽(봉 가운데 쪽)부터 바깥으로 쌓이고 양쪽이 같다.
//   위치 규칙은 core/plates.js 의 usedSleeveMm 과 같다: 슬리브 시작에서 두께를 차례로 더한다.
// 원판 하나는 메시 하나(드로우콜 1)다. 모양은 가운데 구멍이 있는 회전체이고, 한쪽 면이 가운데 쇠 허브, 오목한 숫자판, 테두리 띠로 나뉜다.
//   색과 숫자와 LB 글자는 캔버스 질감 하나에 그린다(원판 종류마다 하나, 지오메트리와 함께 종류별로 공유).
// 바깥 끝에는 칼라(고정쇠) 메시가 쪽마다 하나 붙는다. 슬리브가 꽉 차면 칼라는 봉 끝 안쪽으로 밀려 들어온다.
// barbellScene 의 자식으로 붙으므로 바벨이 올라가면 원판도 같이 움직인다.
//
// 순수 계산(plateLayout, collarLayout, plateGeometryData)은 three 와 DOM 을 모른다.

import { barById, plateById } from '../data/plates.js';
import { usedSleeveMm } from '../core/plates.js';

export const GLB_SLEEVE_START_MM = 685; // 안쪽 고정 칼라의 바깥 면
export const GLB_BAR_END_MM = 1100; // 슬리브 끝
export const COLLAR_WIDTH_MM = 24;
const COLLAR_RADIUS_MM = 40;
const BORE_MM = 51;
const COLLAR_TILT = Math.PI / 4;

// ---------- 순수 계산 ----------

// 원판 위치 목록. centerMm 은 봉 가운데에서 잰 부호 있는 거리(왼쪽이 음수)다.
// 한 칸(index)마다 왼쪽(side -1), 오른쪽(side 1) 순서로 돌려준다.
// startMm: 슬리브 시작(절댓값). 안 주면 data 의 봉 치수(길이 절반에서 슬리브 길이를 뺀 값)다.
export function plateLayout(state, { startMm } = {}) {
  const bar = barById(state?.barId);
  const list = state?.plates ?? [];
  const start = startMm ?? (bar ? bar.lengthMm / 2 - bar.sleeveMm : GLB_SLEEVE_START_MM);
  const out = [];
  let used = 0;
  list.forEach((id, index) => {
    const plate = plateById(id);
    if (!plate) return;
    const t = plate.thicknessMm;
    const center = start + used + t / 2;
    out.push({ id, index, side: -1, centerMm: -center, thicknessMm: t });
    out.push({ id, index, side: 1, centerMm: center, thicknessMm: t });
    used += t;
  });
  return out;
}

// 칼라 위치. 원판이 없으면 없다. 바깥 원판 끝에 붙고, 봉 끝을 넘으면 끝 안쪽으로 당긴다.
export function collarLayout(state, { startMm, endMm } = {}) {
  const bar = barById(state?.barId);
  const list = (state?.plates ?? []).filter((id) => plateById(id));
  if (list.length === 0) return [];
  const start = startMm ?? (bar ? bar.lengthMm / 2 - bar.sleeveMm : GLB_SLEEVE_START_MM);
  const end = endMm ?? (bar ? bar.lengthMm / 2 : GLB_BAR_END_MM);
  const outer = start + usedSleeveMm(list);
  const center = Math.min(outer + COLLAR_WIDTH_MM / 2, end - COLLAR_WIDTH_MM / 2);
  return [
    { side: -1, centerMm: -center },
    { side: 1, centerMm: center },
  ];
}

// 원판 치수(m)
export function plateDims(plate) {
  const R = plate.diameterCm / 200;
  const h = plate.thicknessMm / 2000;
  const r0 = (plate.boreMm ?? BORE_MM) / 2000;
  const rr = Math.min(0.008, h * 0.75, R * 0.12); // 테두리 둥글림
  const rHub = r0 + 0.008 + R * 0.06; // 쇠 허브 바깥 반지름
  const rOut = R - rr - Math.max(0.004, R * 0.035); // 숫자판 바깥 반지름
  const dp = Math.min(0.0015, h * 0.1); // 숫자판이 파인 깊이
  return { R, h, r0, rr, rHub, rOut, dp };
}

// 회전체 만들기. 단면(r, x) 선분 줄(strip)마다 둘레로 돌려 면을 만든다.
// strip: { pts: [{ r, x, nr, nx }], uv(p, cos, sin) -> [u, v], color?: [r, g, b] }
// 감는 방향은 줄마다 법선과 맞는 쪽을 스스로 고른다.
function revolve(strips, segs) {
  const pos = [];
  const nor = [];
  const uv = [];
  const col = [];
  const idx = [];
  let hasColor = false;
  for (const s of strips) {
    const base = pos.length / 3;
    const n = s.pts.length;
    const a = s.pts[0];
    const b = s.pts[1];
    const mid = s.pts[Math.floor((n - 1) / 2)];
    const dr = b.r - a.r;
    const dx = b.x - a.x;
    const flip = mid.nr * -dx + mid.nx * dr < 0;
    for (let j = 0; j <= segs; j += 1) {
      const th = (j / segs) * Math.PI * 2;
      const c = Math.cos(th);
      const sn = Math.sin(th);
      for (const p of s.pts) {
        pos.push(p.x, p.r * c, p.r * sn);
        nor.push(p.nx, p.nr * c, p.nr * sn);
        uv.push(...s.uv(p, c, sn));
        if (s.color) {
          hasColor = true;
          col.push(...s.color);
        } else col.push(1, 1, 1);
      }
    }
    for (let j = 0; j < segs; j += 1) {
      for (let i = 0; i < n - 1; i += 1) {
        const p00 = base + j * n + i;
        const p01 = p00 + 1;
        const p10 = base + (j + 1) * n + i;
        const p11 = p10 + 1;
        if (flip) idx.push(p00, p10, p01, p01, p10, p11);
        else idx.push(p00, p01, p10, p01, p11, p10);
      }
    }
  }
  return { position: pos, normal: nor, uv, color: hasColor ? col : null, index: idx };
}

// 단면 한 줄: 두 점 사이를 법선 하나로 잇는다.
const seg = (r0, x0, r1, x1, nr, nx, uv, color) => ({
  pts: [
    { r: r0, x: x0, nr, nx },
    { r: r1, x: x1, nr, nx },
  ],
  uv,
  color,
});
// 둥근 모서리: 중심 (cr, cx), 반지름 rad, 각도 a0 에서 a1 까지(각도 0 은 +r, 90 도는 +x 방향)
function arc(cr, cx, rad, a0, a1, steps, uv, color) {
  const pts = [];
  for (let k = 0; k <= steps; k += 1) {
    const a = a0 + ((a1 - a0) * k) / steps;
    const nr = Math.cos(a);
    const nx = Math.sin(a);
    pts.push({ r: cr + rad * nr, x: cx + rad * nx, nr, nx });
  }
  return { pts, uv, color };
}

// 질감 칸: 원판 면은 지름이 질감 한 변이 되게 평면으로 펴 붙이고, 테두리와 구멍 안쪽은 질감 모서리의 단색 칸을 찍는다.
const UV_RIM = [0.02, 0.02];
const UV_BORE = [0.98, 0.02];
const faceUv = (sign, R) => (p, c, s) => [
  0.5 - (sign * 0.5 * p.r * s) / R,
  0.5 + (0.5 * p.r * c) / R,
];
const solidUv = (u) => () => u;

// 원판 지오메트리 재료(typed array 가 될 배열). three 없이 시험한다.
export function plateGeometryData(plate) {
  const { R, h, r0, rr, rHub, rOut, dp } = plateDims(plate);
  const strips = [];
  for (const s of [1, -1]) {
    const face = faceUv(s, R);
    strips.push(
      seg(r0, s * h, rHub, s * h, 0, s, face), // 쇠 허브 면
      seg(rHub, s * h, rHub, s * (h - dp), 1, 0, solidUv(UV_RIM)), // 허브 옆벽
      seg(rHub, s * (h - dp), rOut, s * (h - dp), 0, s, face), // 오목한 숫자판
      seg(rOut, s * (h - dp), rOut, s * h, -1, 0, solidUv(UV_RIM)), // 숫자판 바깥벽
      seg(rOut, s * h, R - rr, s * h, 0, s, face), // 테두리 띠
      // 둥근 모서리: 면 쪽(법선 +x 방향)에서 둘레 쪽으로
      arc(R - rr, s * (h - rr), rr, s > 0 ? Math.PI / 2 : -Math.PI / 2, 0, 4, solidUv(UV_RIM)),
    );
  }
  strips.push(
    seg(R, h - rr, R, -(h - rr), 1, 0, solidUv(UV_RIM)), // 둘레
    seg(r0, -h, r0, h, -1, 0, solidUv(UV_BORE)), // 구멍 안쪽
  );
  return revolve(strips, R >= 0.17 ? 48 : 32);
}

// 칼라 지오메트리 재료: 회전체 몸통 + 레버 상자 하나(색은 정점 색)
export function collarGeometryData() {
  const w = COLLAR_WIDTH_MM / 2000;
  const R = COLLAR_RADIUS_MM / 1000;
  const r0 = BORE_MM / 2000;
  const ch = 0.003;
  const steel = [0.5, 0.52, 0.55];
  const none = solidUv([0.5, 0.5]);
  const strips = [
    seg(r0, w, R - ch, w, 0, 1, none, steel),
    arc(R - ch, w - ch, ch, Math.PI / 2, 0, 2, none, steel),
    seg(R, w - ch, R, -(w - ch), 1, 0, none, steel),
    arc(R - ch, -(w - ch), ch, -Math.PI / 2, 0, 2, none, steel),
    seg(R - ch, -w, r0, -w, 0, -1, none, steel),
    seg(r0, -w, r0, w, -1, 0, none, [0.25, 0.26, 0.28]),
  ];
  const body = revolve(strips, 28);
  // 레버: 위쪽(+Y)에 솟은 빨간 상자
  const knob = boxData(0, R + 0.006, 0, 0.018, 0.034, 0.016, [0.75, 0.06, 0.04]);
  return mergeData([body, knob]);
}

function boxData(cx, cy, cz, sx, sy, sz, color) {
  const hx = sx / 2;
  const hy = sy / 2;
  const hz = sz / 2;
  const faces = [
    [
      [1, 0, 0],
      [
        [hx, -hy, -hz],
        [hx, hy, -hz],
        [hx, hy, hz],
        [hx, -hy, hz],
      ],
    ],
    [
      [-1, 0, 0],
      [
        [-hx, -hy, hz],
        [-hx, hy, hz],
        [-hx, hy, -hz],
        [-hx, -hy, -hz],
      ],
    ],
    [
      [0, 1, 0],
      [
        [-hx, hy, -hz],
        [-hx, hy, hz],
        [hx, hy, hz],
        [hx, hy, -hz],
      ],
    ],
    [
      [0, -1, 0],
      [
        [-hx, -hy, hz],
        [-hx, -hy, -hz],
        [hx, -hy, -hz],
        [hx, -hy, hz],
      ],
    ],
    [
      [0, 0, 1],
      [
        [-hx, -hy, hz],
        [hx, -hy, hz],
        [hx, hy, hz],
        [-hx, hy, hz],
      ],
    ],
    [
      [0, 0, -1],
      [
        [hx, -hy, -hz],
        [-hx, -hy, -hz],
        [-hx, hy, -hz],
        [hx, hy, -hz],
      ],
    ],
  ];
  const out = { position: [], normal: [], uv: [], color: [], index: [] };
  for (const [n, quad] of faces) {
    const base = out.position.length / 3;
    for (const [x, y, z] of quad) {
      out.position.push(cx + x, cy + y, cz + z);
      out.normal.push(...n);
      out.uv.push(0.5, 0.5);
      out.color.push(...color);
    }
    out.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return out;
}

function mergeData(parts) {
  const out = { position: [], normal: [], uv: [], color: [], index: [] };
  for (const p of parts) {
    const base = out.position.length / 3;
    out.position.push(...p.position);
    out.normal.push(...p.normal);
    out.uv.push(...p.uv);
    out.color.push(...p.color);
    for (const i of p.index) out.index.push(base + i);
  }
  return out;
}

// ---------- 질감 ----------

const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const shade = (c, f) =>
  `rgb(${hex(c)
    .map((v) => Math.max(0, Math.min(255, Math.round(v * f))))
    .join(',')})`;
const lin = (v) => {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const lumOf = (c) => {
  const [r, g, b] = hex(c).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
// 글자색: 흰색과 검정 중 대비가 큰 쪽
const inkFor = (c) =>
  1.05 / (lumOf(c) + 0.05) >= (lumOf(c) + 0.05) / 0.05 ? '#ffffff' : '#141416';

function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const FONT = '"Arial Black", "Helvetica Neue", Arial, sans-serif';

// 면 그림: 가운데에서 지름 방향으로 R 이 질감 반 칸이 되게 그린다.
export function paintPlateFace(g, size, plate) {
  const d = plateDims(plate);
  const k = size / 2 / d.R; // 질감 픽셀 / m
  const c = size / 2;
  const base = plate.color;
  const circle = (r, fill) => {
    g.beginPath();
    g.arc(c, c, r * k, 0, Math.PI * 2);
    g.fillStyle = fill;
    g.fill();
  };
  // 모서리 단색 칸: 테두리는 전체 바탕색, 구멍 안쪽은 어두운 쇠색(오른쪽 아래)
  g.fillStyle = shade(base, 0.55);
  g.fillRect(0, 0, size, size);
  g.fillStyle = '#2b2e33';
  g.fillRect(size * 0.9, size * 0.9, size * 0.1, size * 0.1);
  // 숫자판
  circle(d.rOut, base);
  // 숫자판 안쪽 둘레에 얇은 홈 선
  g.lineWidth = Math.max(1, 0.0016 * k);
  g.strokeStyle = shade(base, 0.72);
  g.beginPath();
  g.arc(c, c, (d.rOut - 0.006) * k, 0, Math.PI * 2);
  g.stroke();
  // 쇠 허브와 구멍
  const hub = g.createRadialGradient(c, c, d.r0 * k, c, c, d.rHub * k);
  hub.addColorStop(0, '#6c7078');
  hub.addColorStop(1, '#a3a8b0');
  circle(d.rHub, hub);
  circle(d.r0, '#23262b');
  // 고무 알갱이
  const rnd = seeded(plate.id.length * 977 + Math.round(plate.lb * 13));
  const n = Math.round(size * size * 0.045);
  for (let i = 0; i < n; i += 1) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * d.R * k;
    g.fillStyle = rnd() < 0.55 ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.045)';
    g.fillRect(c + Math.cos(a) * r, c + Math.sin(a) * r, 1.2, 1.2);
  }
  // 글자: 숫자는 위와 아래(거꾸로)에, LB 는 양옆에 둘레를 따라 눕힌다
  const panelW = (d.rOut - d.rHub) * k;
  const rt = ((d.rHub + d.rOut) / 2) * k;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = inkFor(base);
  let fs = (panelW * 0.62) / 0.72;
  g.font = `900 ${fs}px ${FONT}`;
  while (g.measureText(plate.label).width > rt * 1.05 && fs > 6) {
    fs *= 0.92;
    g.font = `900 ${fs}px ${FONT}`;
  }
  const drawAt = (angle, text, size2) => {
    g.save();
    g.translate(c, c);
    g.rotate(angle);
    g.font = `900 ${size2}px ${FONT}`;
    g.fillText(text, 0, -rt);
    g.restore();
  };
  drawAt(0, plate.label, fs);
  drawAt(Math.PI, plate.label, fs);
  const small = Math.min(fs * 0.55, (panelW * 0.5) / 0.72);
  drawAt(Math.PI / 2, 'LB', small);
  drawAt(-Math.PI / 2, 'LB', small);
}

// ---------- three 쪽 ----------

function toGeometry(THREE, data) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(data.position, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(data.normal, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(data.uv, 2));
  if (data.color) geo.setAttribute('color', new THREE.Float32BufferAttribute(data.color, 3));
  geo.setIndex(data.index);
  geo.computeBoundingSphere();
  return geo;
}

const HIDE_NAME = /^Plate_[LR]\d+$/; // barbell.glb 에 구워져 있는 원판 노드 이름

// 바벨 장면(barbell.glb 의 scene)에 원판을 끼운다.
// opts.startMm, opts.endMm: 슬리브 시작과 봉 끝(기본은 barbell.glb 값). opts.hideBaked: GLB 에 구워진 원판 숨기기(기본 true).
export function createBarbellPlates(THREE, barbellScene, opts = {}) {
  const startMm = opts.startMm ?? GLB_SLEEVE_START_MM;
  const endMm = opts.endMm ?? GLB_BAR_END_MM;
  const group = new THREE.Group();
  group.name = 'BarbellPlates';

  // GLB 에 구워진 원판(Plate_L0 ...)은 숨긴다. dispose 가 되돌린다.
  const hidden = [];
  if (opts.hideBaked !== false) {
    barbellScene.traverse((o) => {
      if (HIDE_NAME.test(o.name) && o.visible) {
        o.visible = false;
        hidden.push(o);
      }
    });
  }
  barbellScene.add(group);

  const geoCache = new Map(); // 원판 id -> { geometry, material }
  let collarGeo = null;
  let collarMat = null;
  let meshes = [];
  let lastKey = null;
  let tris = 0;

  function plateAssets(plate) {
    let a = geoCache.get(plate.id);
    if (!a) {
      const geometry = toGeometry(THREE, plateGeometryData(plate));
      let map = null;
      if (typeof document !== 'undefined') {
        const size = plate.diameterCm >= 34 ? 512 : 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        paintPlateFace(canvas.getContext('2d'), size, plate);
        map = new THREE.CanvasTexture(canvas);
        map.colorSpace = THREE.SRGBColorSpace;
        map.anisotropy = 4;
      }
      const material = new THREE.MeshStandardMaterial({
        map,
        color: map ? 0xffffff : plate.color,
        roughness: 0.74,
        metalness: 0.04,
      });
      a = { geometry, material };
      geoCache.set(plate.id, a);
    }
    return a;
  }

  function collarAssets() {
    if (!collarGeo) {
      collarGeo = toGeometry(THREE, collarGeometryData());
      collarMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.38,
        metalness: 0.55,
      });
    }
    return { geometry: collarGeo, material: collarMat };
  }

  function addMesh(name, assets, xMm, rotX = 0) {
    const m = new THREE.Mesh(assets.geometry, assets.material);
    m.name = name;
    m.position.x = xMm / 1000;
    m.rotation.x = rotX; // 칼라 레버가 위쪽 숫자를 가리지 않게 비스듬히 돌린다
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    meshes.push(m);
    tris += assets.geometry.index.count / 3;
  }

  function setState(state) {
    const key = `${state?.barId ?? ''}:${(state?.plates ?? []).join(',')}`;
    if (key === lastKey) return false;
    lastKey = key;
    for (const m of meshes) group.remove(m);
    meshes = [];
    tris = 0;
    for (const p of plateLayout(state, { startMm })) {
      addMesh(
        `BP_${p.id}_${p.side < 0 ? 'L' : 'R'}${p.index}`,
        plateAssets(plateById(p.id)),
        p.centerMm,
      );
    }
    for (const c of collarLayout(state, { startMm, endMm })) {
      addMesh(
        `BP_collar_${c.side < 0 ? 'L' : 'R'}`,
        collarAssets(),
        c.centerMm,
        c.side < 0 ? -COLLAR_TILT : COLLAR_TILT,
      );
    }
    return true;
  }

  function dispose() {
    for (const m of meshes) group.remove(m);
    meshes = [];
    barbellScene.remove(group);
    for (const a of geoCache.values()) {
      a.geometry.dispose();
      a.material.map?.dispose();
      a.material.dispose();
    }
    geoCache.clear();
    collarGeo?.dispose();
    collarMat?.dispose();
    collarGeo = null;
    collarMat = null;
    for (const o of hidden) o.visible = true;
    hidden.length = 0;
    lastKey = null;
  }

  // 지금 그려지는 양(드로우콜 = 메시 수, 삼각형 수)
  const stats = () => ({ drawCalls: meshes.length, triangles: tris });

  return { group, setState, dispose, stats };
}
