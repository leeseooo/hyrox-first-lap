// 경로 후처리: 큰 길은 보도 쪽으로 옮기고, 점을 정리하고, 한국어 안내(steps)를 만든다.
import { dist, polylineLength, segIntersect } from './geom.js';
import { KIND_FOOT, KIND_MAIN, KIND_STEPS, roadKindLabel } from './labels.js';

const SIDEWALK_CLASSES = new Set(['primary', 'secondary', 'tertiary']);

const DIRS8 = ['동', '남동', '남', '남서', '서', '북서', '북', '북동'];

/** 이동 벡터의 방위. x = 동, z = 남. */
export function compass(dx, dz) {
  // 동쪽 0도, 남쪽 90도(시계 방향)
  const deg = (Math.atan2(dz, dx) * 180) / Math.PI;
  const idx = Math.round(((deg + 360) % 360) / 45) % 8;
  return DIRS8[idx];
}

function hasBatchim(word) {
  const c = word.charCodeAt(word.length - 1);
  if (c < 0xac00 || c > 0xd7a3) return false;
  return (c - 0xac00) % 28 !== 0;
}

/** 을/를 */
export function josaEulReul(word) {
  return hasBatchim(word) ? '을' : '를';
}
/** 으로/로 (ㄹ 받침은 '로') */
export function josaRo(word) {
  const c = word.charCodeAt(word.length - 1);
  if (c >= 0xac00 && c <= 0xd7a3) {
    const jong = (c - 0xac00) % 28;
    if (jong === 0 || jong === 8) return '로';
    return '으로';
  }
  return '로';
}

const norm = (v) => {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
};

/**
 * 큰 길을 걷는 구간은 차도 가운데가 아니라 보도 쪽으로 옮긴다.
 * segs: [{a, b, road}] -> labeled: [{p, road}]  (road 는 그 점에서 출발하는 변의 길, 마지막 점은 직전 변의 길)
 */
export function toLabeledPoints(segs, opt = {}) {
  const extra = opt.sidewalkExtra ?? 1.5;
  const pts = [];
  for (let i = 0; i < segs.length; i++) pts.push({ p: [...segs[i].a], road: segs[i].road, seg: i });
  if (segs.length) {
    pts.push({
      p: [...segs[segs.length - 1].b],
      road: segs[segs.length - 1].road,
      seg: segs.length,
    });
  }
  // 같은 길의 이어진 변들을 런으로 묶는다
  let i = 0;
  while (i < segs.length) {
    const road = segs[i].road;
    let j = i;
    while (j + 1 < segs.length && segs[j + 1].road.id === road.id) j++;
    const needs = SIDEWALK_CLASSES.has(road.cls) && road.sidewalk !== 'none' && road.width >= 8;
    if (needs) offsetRun(pts, i, j + 1, road, extra);
    i = j + 1;
  }
  return pts;
}

function offsetRun(pts, from, to, road, extra) {
  // pts[from..to] 가 이 길 위의 점들
  const run = pts.slice(from, to + 1).map((q) => q.p);
  const left = (t) => [t[1], -t[0]];
  const tan0 = norm([run[1][0] - run[0][0], run[1][1] - run[0][1]]);
  const n = run.length;
  const tanE = norm([run[n - 1][0] - run[n - 2][0], run[n - 1][1] - run[n - 2][1]]);
  const prev = from > 0 ? pts[from - 1].p : null;
  const next = to + 1 < pts.length ? pts[to + 1].p : null;
  let side = 0;
  if (prev) {
    const l = left(tan0);
    const s = (prev[0] - run[0][0]) * l[0] + (prev[1] - run[0][1]) * l[1];
    if (Math.abs(s) > 0.5) side = Math.sign(s);
  }
  if (!side && next) {
    const l = left(tanE);
    const s = (next[0] - run[n - 1][0]) * l[0] + (next[1] - run[n - 1][1]) * l[1];
    if (Math.abs(s) > 0.5) side = Math.sign(s);
  }
  if (!side) side = -1; // 오른쪽 보도
  const d = road.width / 2 + extra;
  // 점마다 법선(이웃 변의 법선 평균)
  const offs = [];
  for (let k = 0; k < n; k++) {
    const t1 = k > 0 ? norm([run[k][0] - run[k - 1][0], run[k][1] - run[k - 1][1]]) : null;
    const t2 = k + 1 < n ? norm([run[k + 1][0] - run[k][0], run[k + 1][1] - run[k][1]]) : null;
    const n1 = t1 ? left(t1) : null;
    const n2 = t2 ? left(t2) : null;
    let nn;
    let scale = 1;
    if (n1 && n2) {
      nn = norm([n1[0] + n2[0], n1[1] + n2[1]]);
      scale = 1 / Math.max(0.5, nn[0] * n1[0] + nn[1] * n1[1]);
    } else nn = n1 || n2;
    offs.push([run[k][0] + side * nn[0] * d * scale, run[k][1] + side * nn[1] * d * scale]);
  }
  for (let k = 0; k < n; k++) pts[from + k].p = offs[k];
}

/** 가까운 점은 하나로, 한 줄 위의 점은 뺀다. */
export function tidyPoints(labeled, minGap = 0.4) {
  const out = [];
  for (const q of labeled) {
    const last = out[out.length - 1];
    if (last && dist(last.p, q.p) < minGap) {
      last.road = q.road || last.road;
      continue;
    }
    out.push({ p: q.p, road: q.road });
  }
  return out;
}

function streetKey(road) {
  if (!road) return '#none';
  if (road.name) return road.name;
  if (road.cls === 'steps') return '#steps';
  if (road.cls === 'footway' || road.cls === 'pedestrian') return '#foot';
  return '#alley';
}

function headingOver(pts, i, ahead) {
  // pts[i] 에서 앞으로 ahead m 만큼 간 점까지의 벡터
  let acc = 0;
  let j = i;
  while (j + 1 < pts.length && acc < ahead) {
    acc += dist(pts[j], pts[j + 1]);
    j++;
  }
  return [pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]];
}

function headingBefore(pts, i, back) {
  let acc = 0;
  let j = i;
  while (j > 0 && acc < back) {
    acc += dist(pts[j], pts[j - 1]);
    j--;
  }
  return [pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]];
}

function turnDeg(a, b) {
  const la = Math.hypot(a[0], a[1]);
  const lb = Math.hypot(b[0], b[1]);
  if (la < 1e-6 || lb < 1e-6) return 0;
  const c = (a[0] * b[0] + a[1] * b[1]) / (la * lb);
  return (Math.acos(Math.max(-1, Math.min(1, c))) * 180) / Math.PI;
}

// 안내 한 줄. 길 이름은 쓰지 않고 길의 종류(큰길, 샛길, 골목, 보행로, 계단)와 가는 쪽만 말한다.
// kind: 이 구간의 길 종류, prevKind: 앞 안내의 길 종류(없으면 null), changed: 앞 구간과 다른 길인가
function legText(kind, dir, changed, prevKind) {
  if (kind === KIND_STEPS) return '계단을 따라 이동';
  if (kind === KIND_FOOT || !changed) return `${kind}${josaEulReul(kind)} 따라 ${dir}쪽으로`;
  if (prevKind === kind) return `${kind}${josaRo(kind)} 꺾어 ${dir}쪽으로`;
  const verb = kind === KIND_MAIN ? '나가' : '들어가';
  return `${kind}${josaRo(kind)} ${verb} ${dir}쪽으로`;
}

/**
 * 안내 문구. pts: [{p, road}] (정리된 경로), 마지막 점은 박스 입구.
 * 꺾는 각이 35도를 넘거나 길 이름이 바뀌는 곳마다 한 줄.
 */
export function makeSteps(pts, finalText = '지하 계단으로 내려가기') {
  const P = pts.map((q) => q.p);
  const n = P.length;
  if (n < 2) return [];
  const keys = [];
  for (let i = 0; i + 1 < n; i++) keys.push(streetKey(pts[i].road));
  // 시작 후보 점 번호(변 번호)
  const starts = [0];
  let lastStartDist = 0;
  let acc = 0;
  const cum = [0];
  for (let i = 0; i + 1 < n; i++) {
    acc += dist(P[i], P[i + 1]);
    cum.push(acc);
  }
  for (let i = 1; i + 1 < n; i++) {
    const changed = keys[i] !== keys[i - 1];
    let turn = false;
    if (!changed) {
      turn = turnDeg(headingBefore(P, i, 12), headingOver(P, i, 12)) > 35;
    }
    if (changed || turn) {
      if (cum[i] - lastStartDist < 10 && !changed) continue;
      starts.push(i);
      lastStartDist = cum[i];
    }
  }
  // 너무 짧은 구간(10m 미만)은 앞 구간에 합친다. 이름이 바뀌는 구간은 남긴다.
  const legs = [];
  for (let s = 0; s < starts.length; s++) {
    const a = starts[s];
    const b = s + 1 < starts.length ? starts[s + 1] : n - 1;
    legs.push({ a, b, key: keys[a], road: pts[a].road });
  }
  const merged = [];
  for (const leg of legs) {
    const len = cum[leg.b] - cum[leg.a];
    const prev = merged[merged.length - 1];
    if (prev && len < 8 && leg.b !== n - 1) {
      prev.b = leg.b; // 짧은 연결로는 앞 구간으로 흡수
      continue;
    }
    merged.push({ ...leg });
  }
  const steps = [];
  let prevKey = null;
  let prevKind = null;
  let prevDir = null;
  for (const leg of merged) {
    const v = [P[leg.b][0] - P[leg.a][0], P[leg.b][1] - P[leg.a][1]];
    const first = headingOver(P, leg.a, 30);
    const useV = Math.hypot(first[0], first[1]) > 3 ? first : v;
    const dir = compass(useV[0], useV[1]);
    const changed = leg.key !== prevKey;
    if (leg.key === '#none') continue;
    const kind = roadKindLabel(leg.road?.cls);
    // 이름만 다른 같은 종류의 길로 같은 쪽을 계속 가면 알릴 것이 없다
    if (changed && prevKind === kind && dir === prevDir && kind !== KIND_STEPS) {
      prevKey = leg.key;
      continue;
    }
    const text = legText(kind, dir, changed, prevKind);
    const prevStep = steps[steps.length - 1];
    if (prevStep && prevStep.text === text) continue;
    steps.push({
      x: P[leg.a][0],
      z: P[leg.a][1],
      text,
      street: kind,
    });
    prevKey = leg.key;
    prevKind = kind;
    prevDir = dir;
  }
  const end = P[n - 1];
  steps.push({ x: end[0], z: end[1], text: finalText, street: null });
  return steps;
}

/** 경로가 큰 길(중심선)을 가로지르는 곳. [{p, road}] */
export function findBigRoadCrossings(routePts, bigRoads) {
  const out = [];
  for (let i = 0; i + 1 < routePts.length; i++) {
    for (const r of bigRoads) {
      for (let k = 0; k + 1 < r.pts.length; k++) {
        const h = segIntersect(routePts[i], routePts[i + 1], r.pts[k], r.pts[k + 1]);
        if (h) out.push({ p: h.p, road: r, at: i + h.t });
      }
    }
  }
  return out;
}

export { polylineLength };
