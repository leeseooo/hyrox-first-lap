// 길 지오메트리: 차도(아스팔트), 차선과 중앙선, 타이어 자국, 보도와 연석, 배수로, 횡단보도, 난간.
// 순수 함수. 결과는 ChunkSink 에 층(재질 이름)별로 쌓는다. three.js 를 모른다.
//
// 겹침(z-fighting) 방지: 길마다 높이가 다르다(큰 길일수록 위, 같은 등급은 번호로 미세하게).
// 길 위의 표시는 그 길 높이보다 조금 위, 교차로에서는 다른 길과 겹치는 구간의 표시를 뺀다.
import { frames, nearestOnPolyline, polylineLength, resample, segIntersect } from './geom.js';
import { RoadIndex } from './road-index.js';
import { hashStr, linearRgb, mulberry32 } from './rng.js';

export const CURB_H = 0.15; // 연석 턱
export const SIDEWALK_W = 2.8;
export const MAX_SEG = 14; // 길을 이만큼 이하로 쪼갠다(청크 경계 처리와 곡선)

export const RANK = {
  trunk: 5,
  primary: 4,
  secondary: 3,
  tertiary: 2,
  residential: 1,
  service: 0.5,
  footway: 0,
  steps: 0,
  pedestrian: 0,
};
export const isCarriageway = (cls) => RANK[cls] >= 0.5;

// 길 높이(아스팔트 면)
export function roadLevel(road, index) {
  return 0.016 + (RANK[road.cls] ?? 0) * 0.0035 + (index % 4) * 0.0007;
}

const WHITE = [...linearRgb(0xf1efe6), 0.93];
const YELLOW = [...linearRgb(0xf0b91c), 0.95];

// ---- 구간(길을 따라 온 거리) 도우미 ----
export function mergeIntervals(list) {
  const a = list.filter((x) => x[1] > x[0]).sort((p, q) => p[0] - q[0]);
  const out = [];
  for (const iv of a) {
    const last = out[out.length - 1];
    if (last && iv[0] <= last[1] + 1e-6) last[1] = Math.max(last[1], iv[1]);
    else out.push([iv[0], iv[1]]);
  }
  return out;
}

// [s0, s1] 에서 빼야 할 구간들을 뺀 조각들
export function subtractIntervals(s0, s1, cuts) {
  const pieces = [];
  let cur = s0;
  for (const [a, b] of cuts) {
    if (b <= cur) continue;
    if (a >= s1) break;
    if (a > cur) pieces.push([cur, a]);
    cur = Math.max(cur, b);
  }
  if (cur < s1) pieces.push([cur, s1]);
  return pieces.filter((p) => p[1] - p[0] > 0.05);
}

// 점 목록 정리(겹친 점 제거) 후 쪼개기
export function prepPts(pts) {
  const clean = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i];
    const q = clean[clean.length - 1];
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.05) clean.push(p);
  }
  return clean.length >= 2 ? resample(clean, MAX_SEG) : clean;
}

// 프레임 목록에서 s0..s1 구간만 잘라 낸다(양끝은 보간, 끝 프레임은 구간 법선을 쓴다)
export function sliceFrames(fr, s0, s1) {
  const out = [];
  const at = (s) => {
    for (let i = 0; i + 1 < fr.length; i++) {
      const a = fr[i];
      const b = fr[i + 1];
      if (s <= b.s + 1e-9) {
        const l = b.s - a.s || 1;
        const t = Math.min(1, Math.max(0, (s - a.s) / l));
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const dl = Math.hypot(dx, dz) || 1;
        return {
          x: a.x + dx * t,
          z: a.z + dz * t,
          tx: dx / dl,
          tz: dz / dl,
          nx: dz / dl,
          nz: -dx / dl,
          miter: 1,
          s,
        };
      }
    }
    const l = fr[fr.length - 1];
    return { ...l, miter: 1, s };
  };
  out.push(at(s0));
  for (const f of fr) if (f.s > s0 + 1e-6 && f.s < s1 - 1e-6) out.push(f);
  out.push(at(s1));
  return out;
}

function facedQuad(m, p, uv, col, want) {
  m.quadFacing(p, uv, col, want);
}

// 띠 하나를 쌓는다. cols: [{ off, c }] 옆 방향(왼쪽 +) 위치와 색. y: 높이. uvFn(x, z, s, off) -> [u, v]
export function emitStrip(sink, layer, fr, cols, y, uvFn) {
  for (let i = 0; i + 1 < fr.length; i++) {
    const a = fr[i];
    const b = fr[i + 1];
    const m = sink.mesh(layer, (a.x + b.x) / 2, (a.z + b.z) / 2);
    for (let k = 0; k + 1 < cols.length; k++) {
      const c0 = cols[k];
      const c1 = cols[k + 1];
      const P = (f, c) => [f.x + f.nx * c.off * f.miter, y, f.z + f.nz * c.off * f.miter];
      const p = [P(a, c0), P(b, c0), P(b, c1), P(a, c1)];
      const uv = [
        uvFn(p[0][0], p[0][2], a.s, c0.off),
        uvFn(p[1][0], p[1][2], b.s, c0.off),
        uvFn(p[2][0], p[2][2], b.s, c1.off),
        uvFn(p[3][0], p[3][2], a.s, c1.off),
      ];
      facedQuad(m, p, uv, [c0.c, c0.c, c1.c, c1.c], [0, 1, 0]);
    }
  }
}

const solid = (c) => c;
const worldUv = (k) => (x, z) => [x / k, z / k];

// ---- 교차 찾기 ----
// 길마다 다른 길과 겹치거나 닿는 구간 [{ s, half, other, otherW }] 을 구한다.
export function findJunctions(roads) {
  const idx = new RoadIndex(roads, (r) => isCarriageway(r.cls));
  const res = roads.map(() => []);
  const cum = roads.map((r) => {
    const c = [0];
    for (let i = 1; i < r.pts.length; i++)
      c.push(c[i - 1] + Math.hypot(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][1] - r.pts[i - 1][1]));
    return c;
  });
  const halfOf = (wOther, sin) => wOther / 2 / Math.max(Math.abs(sin), 0.35) + 0.5;
  const record = (ra, sa, rb, sb, sin) => {
    res[ra].push({ s: sa, half: halfOf(roads[rb].width, sin), other: rb, otherW: roads[rb].width });
    res[rb].push({ s: sb, half: halfOf(roads[ra].width, sin), other: ra, otherW: roads[ra].width });
  };
  roads.forEach((A, ra) => {
    if (!isCarriageway(A.cls)) return;
    for (let i = 0; i + 1 < A.pts.length; i++) {
      const a0 = A.pts[i];
      const a1 = A.pts[i + 1];
      const la = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]);
      const mx = (a0[0] + a1[0]) / 2;
      const mz = (a0[1] + a1[1]) / 2;
      for (const { seg } of idx.within(mx, mz, la / 2 + 14)) {
        const rb = seg.ri;
        if (rb <= ra) continue;
        const hit = segIntersect(a0, a1, [seg.ax, seg.az], [seg.bx, seg.bz]);
        if (!hit) continue;
        const lb = Math.hypot(seg.bx - seg.ax, seg.bz - seg.az) || 1;
        const sin =
          ((a1[0] - a0[0]) * (seg.bz - seg.az) - (a1[1] - a0[1]) * (seg.bx - seg.ax)) /
          (la * lb || 1);
        record(ra, cum[ra][i] + la * hit.t, rb, cum[rb][seg.i] + lb * hit.u, sin);
      }
    }
    // 끝점이 다른 길 가장자리 근처에서 끝나는 경우(T 자)
    for (const [end, pt] of [
      [0, A.pts[0]],
      [1, A.pts[A.pts.length - 1]],
    ]) {
      let best = null;
      for (const { seg, d } of idx.within(pt[0], pt[1], 12)) {
        if (seg.ri === ra) continue;
        if (!best || d < best.d) best = { seg, d };
      }
      if (!best) continue;
      const B = roads[best.seg.ri];
      if (best.d > B.width / 2 + 1.5) continue;
      const nb = nearestOnPolyline(pt[0], pt[1], B.pts);
      const na = nearestOnPolyline(pt[0], pt[1], A.pts);
      const sin = na.dx * nb.dz - na.dz * nb.dx;
      record(ra, end ? cum[ra][cum[ra].length - 1] : 0, best.seg.ri, nb.s, sin);
    }
  });
  return res;
}

// ---- 길 하나 ----
function roadMarkingSpec(road) {
  const w = road.width;
  const lanes = road.lanes || 0;
  const big = RANK[road.cls] >= 3 || lanes >= 4;
  const spec = { center: null, dividers: [], edges: false };
  if (lanes >= 2 && w >= 5.5 && RANK[road.cls] >= 2) {
    if (!road.oneway) spec.center = lanes >= 4 || RANK[road.cls] >= 4 ? 'double' : 'single';
    const perSide = road.oneway ? lanes : lanes / 2;
    const laneW = w / lanes;
    // 중앙선 쪽에서 바깥쪽으로 차선 경계(흰 점선)
    for (let k = 1; k < perSide; k++) {
      const off = road.oneway ? -w / 2 + laneW * k : laneW * k;
      if (road.oneway) spec.dividers.push(off);
      else spec.dividers.push(off, -off);
    }
    spec.edges = big && w >= 7;
  }
  return spec;
}

export function buildRoad(sink, road, index, junctions, crossCuts) {
  const pts = prepPts(road.pts);
  if (pts.length < 2) return;
  const total = polylineLength(pts);
  const fr = frames(pts);
  const level = roadLevel(road, index);
  const w = road.width;
  const rnd = mulberry32(hashStr(road.id));
  const tintK = 0.93 + rnd() * 0.12;
  const base = [tintK, tintK, tintK, 1];
  const cls = road.cls;
  const carriage = isCarriageway(cls);

  if (!carriage) {
    // 보행로: 보도 블록 면
    const tone = 0.9 + rnd() * 0.1;
    emitStrip(
      sink,
      'sidewalk',
      fr,
      [
        { off: -w / 2, c: [tone, tone, tone, 1] },
        { off: w / 2, c: [tone, tone, tone, 1] },
      ],
      0.035 + (index % 5) * 0.001,
      (x, z, s, off) => [s / 2.4, (off + w / 2) / 2.4],
    );
    return;
  }

  const alley = w < 6.5 || cls === 'service' || cls === 'residential';
  const layer = alley ? 'alley' : 'asphalt';
  emitStrip(
    sink,
    layer,
    fr,
    [
      { off: -w / 2, c: base },
      { off: w / 2, c: base },
    ],
    level,
    worldUv(8),
  );

  const junc = junctions ?? [];
  const markCuts = mergeIntervals([
    ...junc.map((j) => [j.s - j.half, j.s + j.half]),
    ...(crossCuts ?? []),
  ]);
  const paintY = level + 0.004;
  const wearY = level + 0.0025;
  const paintUv = worldUv(2.5);
  const lineAcross = (off, width, color, dashed) => {
    for (const [a, b] of subtractIntervals(0, total, markCuts)) {
      const pieces = [];
      if (!dashed) pieces.push([a, b]);
      else {
        const period = 8;
        for (let s = Math.floor(a / period) * period; s < b; s += period) {
          const s0 = Math.max(a, s);
          const s1 = Math.min(b, s + 3);
          if (s1 - s0 > 0.4) pieces.push([s0, s1]);
        }
      }
      for (const [s0, s1] of pieces) {
        emitStrip(
          sink,
          'paint',
          sliceFrames(fr, s0, s1),
          [
            { off: off - width / 2, c: color },
            { off: off + width / 2, c: color },
          ],
          paintY,
          paintUv,
        );
      }
    }
  };
  const spec = roadMarkingSpec(road);
  if (spec.center === 'double') {
    lineAcross(0.13, 0.12, YELLOW, false);
    lineAcross(-0.13, 0.12, YELLOW, false);
  } else if (spec.center === 'single') {
    lineAcross(0, 0.14, YELLOW, false);
  }
  for (const off of spec.dividers) lineAcross(off, 0.13, WHITE, true);
  if (spec.edges) {
    lineAcross(w / 2 - 0.3, 0.15, WHITE, false);
    lineAcross(-w / 2 + 0.3, 0.15, WHITE, false);
  }

  // 타이어 자국(차선 가운데 바퀴 두 줄, 아주 옅게)
  if (road.lanes >= 2 && w >= 6.5) {
    const lanes = road.lanes;
    const laneW = w / lanes;
    const dark = linearRgb(0x0c0c0e);
    for (let k = 0; k < lanes; k++) {
      const c = -w / 2 + laneW * (k + 0.5);
      for (const side of [-0.85, 0.85]) {
        const a = 0.1 + rnd() * 0.08;
        for (const [s0, s1] of subtractIntervals(0, total, markCuts)) {
          emitStrip(
            sink,
            'wear',
            sliceFrames(fr, s0, s1),
            [
              { off: c + side - 0.38, c: [...dark, 0] },
              { off: c + side, c: [...dark, a] },
              { off: c + side + 0.38, c: [...dark, 0] },
            ],
            wearY,
            paintUv,
          );
        }
      }
    }
  }

  // 배수로(골목 가장자리 콘크리트 띠와 빗물받이)
  if (alley && w >= 3.2) {
    const gcol = [0.92, 0.9, 0.86, 1];
    for (const side of [1, -1]) {
      emitStrip(
        sink,
        'gutter',
        fr,
        side > 0
          ? [
              { off: w / 2 - 0.34, c: gcol },
              { off: w / 2, c: gcol },
            ]
          : [
              { off: -w / 2, c: gcol },
              { off: -w / 2 + 0.34, c: gcol },
            ],
        level + 0.0015,
        (x, z, s, off) => [s / 1.2, (off + w / 2) / 0.34],
      );
    }
  }

  // 보도와 연석
  const sw = road.sidewalk ?? 'none';
  if (sw !== 'none' && carriage) {
    const sides = sw === 'both' ? [1, -1] : sw === 'left' ? [1] : [-1];
    const swCuts = mergeIntervals([
      ...junc.filter((j) => j.otherW >= 7).map((j) => [j.s - j.half - 0.2, j.s + j.half + 0.2]),
    ]);
    const curbCuts = mergeIntervals([...swCuts, ...(crossCuts ?? [])]);
    const top = CURB_H + (index % 6) * 0.0012;
    const tone = 0.88 + rnd() * 0.1;
    const swc = [tone, tone, tone, 1];
    for (const side of sides) {
      const inner = side * (w / 2);
      const outer = side * (w / 2 + SIDEWALK_W);
      const cols =
        side > 0
          ? [
              { off: inner, c: swc },
              { off: outer, c: swc },
            ]
          : [
              { off: outer, c: swc },
              { off: inner, c: swc },
            ];
      for (const [s0, s1] of subtractIntervals(0, total, swCuts)) {
        const part = sliceFrames(fr, s0, s1);
        emitStrip(sink, 'sidewalk', part, cols, top, (x, z, s, off) => [
          s / 2.4,
          Math.abs(off) / 2.4,
        ]);
        // 잘린 끝 마구리(0.15 높이 벽)
        for (const [end, f] of [
          [0, part[0]],
          [1, part[part.length - 1]],
        ]) {
          if ((end === 0 && s0 <= 0.01) || (end === 1 && s1 >= total - 0.01)) continue;
          const m = sink.mesh('curb', f.x, f.z);
          const a = [f.x + f.nx * inner, level, f.z + f.nz * inner];
          const b = [f.x + f.nx * outer, level, f.z + f.nz * outer];
          facedQuad(
            m,
            [a, [a[0], top, a[2]], [b[0], top, b[2]], b],
            [
              [0, 0],
              [0, 1],
              [1, 1],
              [1, 0],
            ],
            [0.8, 0.8, 0.78, 1],
            [f.tx * (end ? 1 : -1), 0, f.tz * (end ? 1 : -1)],
          );
        }
      }
      // 연석 면(도로 쪽)
      for (const [s0, s1] of subtractIntervals(0, total, curbCuts)) {
        const part = sliceFrames(fr, s0, s1);
        for (let i = 0; i + 1 < part.length; i++) {
          const a = part[i];
          const b = part[i + 1];
          const m = sink.mesh('curb', a.x, a.z);
          const pa = [a.x + a.nx * inner * a.miter, 0, a.z + a.nz * inner * a.miter];
          const pb = [b.x + b.nx * inner * b.miter, 0, b.z + b.nz * inner * b.miter];
          facedQuad(
            m,
            [
              [pa[0], level, pa[2]],
              [pb[0], level, pb[2]],
              [pb[0], top, pb[2]],
              [pa[0], top, pa[2]],
            ],
            [
              [a.s / 2, 0],
              [b.s / 2, 0],
              [b.s / 2, 0.1],
              [a.s / 2, 0.1],
            ],
            [0.86, 0.86, 0.84, 1],
            [-a.nx * side, 0, -a.nz * side],
          );
        }
      }
    }
  }
}

// ---- 횡단보도 ----
// 길 방향은 가장 가까운 차도에서 읽는다(데이터의 yaw 는 믿지 않는다). 없으면 yaw 로.
export function crossingFrame(cr, roadIdx) {
  const n = roadIdx.nearest(cr.x, cr.z, 14);
  if (n && n.d < Math.max(8, (n.road.width ?? 6) / 2 + 3)) {
    return { rx: n.dx, rz: n.dz, road: n.road, ri: n.ri, x: n.x, z: n.z };
  }
  // yaw 는 건너는 방향: 길 방향은 그에 수직
  const wx = Math.sin(cr.yaw ?? 0);
  const wz = Math.cos(cr.yaw ?? 0);
  return { rx: -wz, rz: wx, road: null, ri: -1, x: cr.x, z: cr.z };
}

export function buildCrossing(sink, cr, roadIdx, roads, levels) {
  const f = crossingFrame(cr, roadIdx);
  const rx = f.rx;
  const rz = f.rz;
  const px = -rz; // 건너는 방향(길에 수직)
  const pz = rx;
  const W = cr.w ?? f.road?.width ?? 8;
  const level = f.road ? levels[f.ri] : 0.02;
  const y = level + 0.006;
  const depth = 3.4; // 길 방향 폭
  const cx = f.x;
  const cz = f.z;
  const m = sink.mesh('paint', cx, cz);
  const N = Math.max(3, Math.floor((W - 1.2) / 0.9));
  const start = -((N - 1) * 0.9) / 2;
  for (let k = 0; k < N; k++) {
    const o = start + k * 0.9;
    const bx = cx + px * o;
    const bz = cz + pz * o;
    const hw = 0.23;
    const hl = depth / 2;
    const p = [
      [bx - rx * hl - px * hw, y, bz - rz * hl - pz * hw],
      [bx + rx * hl - px * hw, y, bz + rz * hl - pz * hw],
      [bx + rx * hl + px * hw, y, bz + rz * hl + pz * hw],
      [bx - rx * hl + px * hw, y, bz - rz * hl + pz * hw],
    ];
    facedQuad(
      m,
      p,
      p.map((q) => [q[0] / 2.5, q[2] / 2.5]),
      WHITE,
      [0, 1, 0],
    );
  }
  // 정지선: 양쪽으로 길 방향 2.6m 바깥, 폭 0.4m, 차도 절반 길이
  for (const side of [-1, 1]) {
    const off = side * (depth / 2 + 1.6);
    const lx = cx + rx * off;
    const lz = cz + rz * off;
    const hl = W / 2 - 0.4;
    const hw = 0.2;
    // 정지선은 한쪽 차선(들어오는 쪽)에만: 진행 방향 쪽 절반
    const q0 = side > 0 ? 0 : -hl;
    const q1 = side > 0 ? hl : 0;
    const p = [
      [lx + px * q0 - rx * hw, y, lz + pz * q0 - rz * hw],
      [lx + px * q1 - rx * hw, y, lz + pz * q1 - rz * hw],
      [lx + px * q1 + rx * hw, y, lz + pz * q1 + rz * hw],
      [lx + px * q0 + rx * hw, y, lz + pz * q0 + rz * hw],
    ];
    facedQuad(
      m,
      p,
      p.map((q) => [q[0] / 2.5, q[2] / 2.5]),
      WHITE,
      [0, 1, 0],
    );
  }
  // 점자블록(노란 띠)은 도로 양끝 보도 쪽 가장자리에
  const tm = sink.mesh('tactile', cx, cz);
  const Y = [...linearRgb(0xe3b82a), 1];
  for (const side of [-1, 1]) {
    const o = side * (W / 2 + 0.3);
    const tx = cx + px * o;
    const tz = cz + pz * o;
    const hw = 0.15;
    const hl = depth / 2;
    const ty = f.road && f.road.sidewalk !== 'none' ? CURB_H + 0.012 : y + 0.002;
    const p = [
      [tx - rx * hl - px * hw, ty, tz - rz * hl - pz * hw],
      [tx + rx * hl - px * hw, ty, tz + rz * hl - pz * hw],
      [tx + rx * hl + px * hw, ty, tz + rz * hl + pz * hw],
      [tx - rx * hl + px * hw, ty, tz - rz * hl + pz * hw],
    ];
    facedQuad(
      tm,
      p,
      p.map((q) => [q[0] / 0.3, q[2] / 0.3]),
      Y,
      [0, 1, 0],
    );
  }
  return { ...f, W, depth };
}

// 횡단보도가 길에서 차지하는 구간(표시와 연석을 뺀다): { roadIndex -> [[s0, s1]] }
export function crossingCuts(crossings, roadIdx, roads) {
  const cuts = new Map();
  for (const cr of crossings ?? []) {
    const f = crossingFrame(cr, roadIdx);
    if (f.ri < 0) continue;
    const near = nearestOnPolyline(f.x, f.z, roads[f.ri].pts);
    const list = cuts.get(f.ri) ?? [];
    // 정지선까지 포함해서 넉넉히
    list.push([near.s - 3.6, near.s + 3.6]);
    cuts.set(f.ri, list);
  }
  return cuts;
}

// 난간(차 도로 보도 쪽 가장자리): 기둥과 가로대
export function buildGuardrail(sink, road, index, junctions, crossCuts) {
  if (RANK[road.cls] < 4 || (road.sidewalk ?? 'none') === 'none') return;
  const pts = prepPts(road.pts);
  if (pts.length < 2) return;
  const total = polylineLength(pts);
  const fr = frames(pts);
  const cuts = mergeIntervals([
    ...junctions.filter((j) => j.otherW >= 3).map((j) => [j.s - j.half - 0.3, j.s + j.half + 0.3]),
    ...(crossCuts ?? []),
  ]);
  const sides = road.sidewalk === 'both' ? [1, -1] : road.sidewalk === 'left' ? [1] : [-1];
  const steel = [...linearRgb(0x9aa0a6), 1];
  const dark = [...linearRgb(0x5d6368), 1];
  for (const side of sides) {
    const off = side * (road.width / 2 + 0.12);
    for (const [s0, s1] of subtractIntervals(0, total, cuts)) {
      const part = sliceFrames(fr, s0, s1);
      // 가로대 두 줄(세로 폭 0.07)
      for (const [y0, y1] of [
        [0.78, 0.86],
        [0.5, 0.58],
      ]) {
        for (let i = 0; i + 1 < part.length; i++) {
          const a = part[i];
          const b = part[i + 1];
          const m = sink.mesh('props', a.x, a.z);
          const pa = [a.x + a.nx * off, a.z + a.nz * off];
          const pb = [b.x + b.nx * off, b.z + b.nz * off];
          const q = (y) => [
            [pa[0], y, pa[1]],
            [pb[0], y, pb[1]],
          ];
          // 양면 판(안쪽과 바깥쪽)
          for (const dir of [1, -1]) {
            facedQuad(
              m,
              [q(y0)[0], q(y0)[1], q(y1)[1], q(y1)[0]],
              [
                [0, 0],
                [1, 0],
                [1, 1],
                [0, 1],
              ],
              steel,
              [a.nx * dir, 0, a.nz * dir],
            );
          }
        }
      }
      // 기둥
      const first = Math.ceil(s0 / 2.2) * 2.2;
      for (let s = first; s < s1; s += 2.2) {
        const f = sliceFrames(fr, s, s + 0.01)[0];
        const m = sink.mesh('props', f.x, f.z);
        const x = f.x + f.nx * off;
        const z = f.z + f.nz * off;
        const hw = 0.035;
        for (const [ax, az, bx, bz] of [
          [-hw, -hw, hw, -hw],
          [hw, -hw, hw, hw],
          [hw, hw, -hw, hw],
          [-hw, hw, -hw, -hw],
        ]) {
          facedQuad(
            m,
            [
              [x + ax, 0, z + az],
              [x + bx, 0, z + bz],
              [x + bx, 0.95, z + bz],
              [x + ax, 0.95, z + az],
            ],
            [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 1],
            ],
            dark,
            [(ax + bx) / 2, 0, (az + bz) / 2],
          );
        }
      }
    }
  }
}

// 길 전체를 쌓는다. 돌려주는 값: { index(RoadIndex), junctions, levels, cross }
export function buildRoads(sink, data) {
  const roads = data.roads
    .map((r) => ({ ...r, pts: prepPts(r.pts) }))
    .filter((r) => r.pts.length >= 2);
  const index = new RoadIndex(roads, (r) => isCarriageway(r.cls));
  const junctions = findJunctions(roads);
  const levels = roads.map((r, i) => roadLevel(r, i));
  const cuts = crossingCuts(data.crossings, index, roads);
  // 낮은 등급부터 쌓으면 정점 순서에 상관없이 높이로 가려진다
  roads.forEach((r, i) => {
    buildRoad(sink, r, i, junctions[i], cuts.get(i));
    buildGuardrail(sink, r, i, junctions[i], cuts.get(i));
  });
  const crossings = (data.crossings ?? []).map((cr) =>
    buildCrossing(sink, cr, index, roads, levels),
  );
  return { roads, index, junctions, levels, crossings };
}

// 어떤 점의 땅 높이(보도 위면 연석 높이): 걷는 캐릭터 발 높이에 쓴다
export function sidewalkHeightAt(index, x, z, curb = CURB_H) {
  const n = index.nearest(x, z, 14);
  if (!n) return 0;
  const sw = n.road.sidewalk ?? 'none';
  if (sw === 'none') return 0;
  const off = (x - n.x) * n.dz - (z - n.z) * n.dx; // 왼쪽 + (왼쪽 법선 = (dz, -dx))
  const side = off >= 0 ? 'left' : 'right';
  if (!(sw === 'both' || sw === side)) return 0;
  const a = Math.abs(off);
  const half = n.road.width / 2;
  return a >= half && a <= half + SIDEWALK_W ? curb : 0;
}

export { solid };
