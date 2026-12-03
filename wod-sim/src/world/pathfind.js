// 길찾기(개발용): 장소를 격자로 나눠 반지름 r 로 부풀린 충돌 기준으로 최단 경로를 찾는다.
// 시험과 scripts/world-walk.mjs 가 쓴다. 게임 본체는 쓰지 않는다. DOM, 시계, Math.random 을 모른다.
//
// findPath(placeId, from, goal, opts) -> { points:[{x,z}], length(m) } 또는 null(못 감)
//   from, goal  { x, z }. 시작은 가장 가까운 빈 칸으로 맞춘다.
//   opts.r          걷는 사람 반지름(기본 WALKER_R). 봇은 여유를 두려고 조금 더 크게 준다.
//   opts.cell       격자 한 칸(m, 기본 0.2).
//   opts.goalRadius 목표 중심에서 이 반경 안의 빈 칸에 닿으면 도착(기본 0.5).
//   opts.knight     true 면 8방향 말고 나이트 이동(2,1)도 허용해 거리 오차를 1% 안으로 줄인다(시험용).
//                   false(기본)면 8방향만 쓴다. 방향키만 있는 봇이 그대로 따라갈 수 있는 길이다.
// points 는 같은 방향으로 이어지는 칸을 한 구간으로 묶은 꺾이는 점들이다.

import { collidersOf, getPlace } from './map.js';
import { collidesAt, WALKER_R } from './movement.js';

const DIRS8 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];
const KNIGHT = [
  [2, 1],
  [2, -1],
  [-2, 1],
  [-2, -1],
  [1, 2],
  [1, -2],
  [-1, 2],
  [-1, -2],
];

class MinHeap {
  constructor() {
    this.keys = [];
    this.vals = [];
  }
  get size() {
    return this.keys.length;
  }
  push(key, val) {
    const { keys, vals } = this;
    let i = keys.length;
    keys.push(key);
    vals.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= keys[i]) break;
      [keys[p], keys[i]] = [keys[i], keys[p]];
      [vals[p], vals[i]] = [vals[i], vals[p]];
      i = p;
    }
  }
  pop() {
    const { keys, vals } = this;
    const val = vals[0];
    const lastK = keys.pop();
    const lastV = vals.pop();
    if (keys.length > 0) {
      keys[0] = lastK;
      vals[0] = lastV;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < keys.length && keys[l] < keys[m]) m = l;
        if (r < keys.length && keys[r] < keys[m]) m = r;
        if (m === i) break;
        [keys[m], keys[i]] = [keys[i], keys[m]];
        [vals[m], vals[i]] = [vals[i], vals[m]];
        i = m;
      }
    }
    return val;
  }
}

export function findPath(placeId, from, goal, opts = {}) {
  const { r = WALKER_R, cell = 0.2, goalRadius = 0.5, knight = false } = opts;
  const { bounds } = getPlace(placeId);
  const colliders = collidersOf(placeId);
  const nx = Math.ceil((bounds.maxX - bounds.minX) / cell);
  const nz = Math.ceil((bounds.maxZ - bounds.minZ) / cell);
  const cx = (i) => bounds.minX + (i + 0.5) * cell;
  const cz = (j) => bounds.minZ + (j + 0.5) * cell;
  const idx = (i, j) => j * nx + i;

  const free = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j += 1) {
    for (let i = 0; i < nx; i += 1) {
      free[idx(i, j)] = collidesAt(cx(i), cz(j), r, colliders, bounds) ? 0 : 1;
    }
  }
  const cellOf = (v, min, n) => Math.min(n - 1, Math.max(0, Math.floor((v - min) / cell)));
  const isFree = (i, j) => i >= 0 && j >= 0 && i < nx && j < nz && free[idx(i, j)] === 1;

  // 두 칸 사이를 이으면서 걸치는 칸이 모두 비었는지(모서리 자르기 방지)
  const clear = (i0, j0, i1, j1) => {
    const steps = Math.max(Math.abs(i1 - i0), Math.abs(j1 - j0)) * 2;
    for (let s = 0; s <= steps; s += 1) {
      const t = s / steps;
      const x = i0 + 0.5 + (i1 - i0) * t;
      const z = j0 + 0.5 + (j1 - j0) * t;
      if (!isFree(Math.floor(x), Math.floor(z))) return false;
    }
    return true;
  };

  // 시작: 가까운 빈 칸
  let si = cellOf(from.x, bounds.minX, nx);
  let sj = cellOf(from.z, bounds.minZ, nz);
  if (!isFree(si, sj)) {
    let best = Infinity;
    for (let j = Math.max(0, sj - 6); j <= Math.min(nz - 1, sj + 6); j += 1) {
      for (let i = Math.max(0, si - 6); i <= Math.min(nx - 1, si + 6); i += 1) {
        if (!isFree(i, j)) continue;
        const d = Math.hypot(cx(i) - from.x, cz(j) - from.z);
        if (d < best) {
          best = d;
          sj = j;
          si = i;
        }
      }
    }
    if (best === Infinity) return null;
  }

  const isGoal = (i, j) => Math.hypot(cx(i) - goal.x, cz(j) - goal.z) <= goalRadius;
  const dist = new Float64Array(nx * nz).fill(Infinity);
  const prev = new Int32Array(nx * nz).fill(-1);
  const heap = new MinHeap();
  dist[idx(si, sj)] = 0;
  heap.push(0, idx(si, sj));
  const moves = knight ? [...DIRS8, ...KNIGHT] : DIRS8;
  let end = -1;
  while (heap.size > 0) {
    const cur = heap.pop();
    const ci = cur % nx;
    const cj = (cur - ci) / nx;
    const dcur = dist[cur];
    if (isGoal(ci, cj)) {
      end = cur;
      break;
    }
    for (const [di, dj] of moves) {
      const ni = ci + di;
      const nj = cj + dj;
      if (!isFree(ni, nj)) continue;
      if (Math.abs(di) + Math.abs(dj) > 1 && !clear(ci, cj, ni, nj)) continue;
      const nd = dcur + Math.hypot(di, dj) * cell;
      const n = idx(ni, nj);
      if (nd < dist[n]) {
        dist[n] = nd;
        prev[n] = cur;
        heap.push(nd, n);
      }
    }
  }
  if (end < 0) return null;

  const cells = [];
  for (let c = end; c >= 0; c = prev[c]) cells.push(c);
  cells.reverse();
  const pts = cells.map((c) => {
    const i = c % nx;
    return { x: cx(i), z: cz((c - i) / nx) };
  });
  // 같은 방향으로 이어지는 점은 구간 끝만 남긴다
  const points = [pts[0]];
  for (let k = 1; k < pts.length; k += 1) {
    const last = points[points.length - 1];
    const next = pts[k + 1];
    const a = Math.atan2(pts[k].z - last.z, pts[k].x - last.x);
    const b = next ? Math.atan2(next.z - pts[k].z, next.x - pts[k].x) : NaN;
    if (!next || Math.abs(a - b) > 1e-6) points.push(pts[k]);
  }
  return { points, length: dist[end] };
}
