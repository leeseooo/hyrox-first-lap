// 도로 그래프와 최단 경로(Dijkstra). 그래프는 OSM way 가 공유하는 점(같은 좌표)으로 이어진다.
// 걷기용이라 길이가 비용이고, 큰 길을 가로지르는 곳에만 약간의 가중을 얹는다.
import { closestOnPolyline, closestOnSegment, dist } from './geom.js';

export const WALKABLE = new Set([
  'footway',
  'steps',
  'pedestrian',
  'service',
  'residential',
  'tertiary',
  'secondary',
  'primary',
]);
export const BIG_CLASSES = new Set(['trunk', 'primary', 'secondary']);

const keyOf = (p) => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`;

/** 도보 비용 배율. 계단은 조금 비싸고 큰 길 차도는 보도 옆이라 조금 비싸다. */
function costFactor(road) {
  if (road.cls === 'steps') return 1.3;
  if (road.cls === 'primary' || road.cls === 'secondary') return 1.1;
  return 1;
}

/**
 * 끝점이 다른 길 위(또는 가까이)에 있는데 점을 공유하지 않으면(T 자 이음 빠짐) 이어 붙인다.
 * 길 사본의 pts 만 고친다. 고친 개수를 돌려준다.
 */
export function snapJunctions(roads, tol = 2) {
  let fixed = 0;
  for (const a of roads) {
    for (const endIdx of [0, a.pts.length - 1]) {
      const e = a.pts[endIdx];
      let best = null;
      for (const b of roads) {
        if (b === a) continue;
        const r = closestOnPolyline(e, b.pts);
        if (r.d < tol && (!best || r.d < best.d)) best = { ...r, road: b };
      }
      if (!best || best.d < 0.02) continue;
      const b = best.road;
      // 가까운 꼭짓점이 있으면 거기에, 아니면 선분 위에 점을 박는다
      const v0 = b.pts[best.i];
      const v1 = b.pts[best.i + 1];
      let target;
      if (dist(best.q, v0) < tol * 0.75) target = v0;
      else if (dist(best.q, v1) < tol * 0.75) target = v1;
      else {
        target = best.q;
        b.pts.splice(best.i + 1, 0, target);
      }
      a.pts[endIdx] = [target[0], target[1]];
      fixed++;
    }
  }
  return fixed;
}

class Heap {
  constructor() {
    this.a = [];
  }
  get size() {
    return this.a.length;
  }
  push(item) {
    const a = this.a;
    a.push(item);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p][0] <= a[i][0]) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

export class WalkGraph {
  /**
   * @param {object[]} roads Road 배열(복사본을 넘긴다. 이음 보정이 pts 를 고친다)
   * @param {{crossPenalty?:number, snapTol?:number}} [opt]
   */
  constructor(roads, opt = {}) {
    this.crossPenalty = opt.crossPenalty ?? 18;
    this.maxSnap = opt.maxSnap ?? 40; // 끝점이 길에서 이만큼 넘게 멀면 못 붙인다(m)
    this.nodes = []; // { p, edges: [], big: boolean }
    this.edges = []; // { a, b, len, cost, road, dead }
    this.index = new Map();
    // 진출입 램프(link)는 걷지 않는다
    this.roads = roads.filter((r) => WALKABLE.has(r.cls) && !r.link);
    this.fixedJunctions = snapJunctions(this.roads, opt.snapTol ?? 2);
    for (const road of this.roads) {
      for (let i = 0; i + 1 < road.pts.length; i++) {
        const a = this._node(road.pts[i]);
        const b = this._node(road.pts[i + 1]);
        if (a === b) continue;
        this._edge(a, b, road);
        if (BIG_CLASSES.has(road.cls) || road.cls === 'tertiary') {
          this.nodes[a].big = true;
          this.nodes[b].big = true;
        }
      }
    }
  }

  _node(p) {
    const k = keyOf(p);
    let id = this.index.get(k);
    if (id === undefined) {
      id = this.nodes.length;
      this.nodes.push({ p: [p[0], p[1]], edges: [], big: false });
      this.index.set(k, id);
    }
    return id;
  }

  _edge(a, b, road) {
    const len = dist(this.nodes[a].p, this.nodes[b].p);
    const e = { a, b, len, cost: len * costFactor(road), road, dead: false };
    this.edges.push(e);
    this.nodes[a].edges.push(e);
    this.nodes[b].edges.push(e);
    return e;
  }

  /** 점에서 가장 가까운 길 위의 점에 새 노드를 만들어 끼운다. 노드 번호와 거리를 돌려준다. */
  addTerminal(p, maxSnap = this.maxSnap) {
    let best = null;
    for (const e of this.edges) {
      if (e.dead) continue;
      const r = closestOnSegment(p, this.nodes[e.a].p, this.nodes[e.b].p);
      if (!best || r.d < best.d) best = { ...r, e };
    }
    if (!best || best.d > maxSnap) return null;
    const { e, q } = best;
    const na = this.nodes[e.a].p;
    const nb = this.nodes[e.b].p;
    if (dist(q, na) < 0.05) return { node: e.a, d: best.d, q: na };
    if (dist(q, nb) < 0.05) return { node: e.b, d: best.d, q: nb };
    e.dead = true;
    const id = this.nodes.length;
    this.nodes.push({
      p: [q[0], q[1]],
      edges: [],
      big: this.nodes[e.a].big && this.nodes[e.b].big,
    });
    this._edge(e.a, id, e.road);
    this._edge(id, e.b, e.road);
    return { node: id, d: best.d, q: this.nodes[id].p };
  }

  /** 노드 s 에서 노드 t 까지. 못 찾으면 null. 반환: 노드 번호 목록과 지나간 edge 목록 */
  shortestPath(s, t) {
    const n = this.nodes.length;
    // 상태 = 노드 * 2 + (직전에 큰 길 변을 탔는가)
    const D = new Float64Array(n * 2).fill(Infinity);
    const prev = new Int32Array(n * 2).fill(-1);
    const prevEdge = new Array(n * 2).fill(null);
    const heap = new Heap();
    D[s * 2] = 0;
    heap.push([0, s * 2]);
    let goal = -1;
    while (heap.size) {
      const [d, st] = heap.pop();
      if (d > D[st]) continue;
      const u = st >> 1;
      const lastBig = st & 1;
      if (u === t) {
        goal = st;
        break;
      }
      for (const e of this.nodes[u].edges) {
        if (e.dead) continue;
        const v = e.a === u ? e.b : e.a;
        const big =
          e.road.cls === 'secondary' || e.road.cls === 'primary' || e.road.cls === 'tertiary';
        let c = e.cost;
        // 작은 길로 들어와서 큰 길 위의 점을 지나 다시 작은 길로 나가면 큰 길 횡단
        if (this.nodes[u].big && !lastBig && !big && prevEdge[st]) c += this.crossPenalty;
        const ns = v * 2 + (big ? 1 : 0);
        if (d + c < D[ns]) {
          D[ns] = d + c;
          prev[ns] = st;
          prevEdge[ns] = e;
          heap.push([d + c, ns]);
        }
      }
    }
    if (goal < 0) return null;
    const nodes = [];
    const edges = [];
    for (let st = goal; st >= 0; st = prev[st]) {
      nodes.push(st >> 1);
      if (prevEdge[st]) edges.push(prevEdge[st]);
    }
    nodes.reverse();
    edges.reverse();
    return { nodes, edges, cost: D[goal] };
  }

  /** s 에서 닿는 노드 집합의 변 중 길 이름을 모아 끊긴 이유를 설명한다. */
  reachable(s) {
    const seen = new Set([s]);
    const stack = [s];
    while (stack.length) {
      const u = stack.pop();
      for (const e of this.nodes[u].edges) {
        if (e.dead) continue;
        const v = e.a === u ? e.b : e.a;
        if (!seen.has(v)) {
          seen.add(v);
          stack.push(v);
        }
      }
    }
    return seen;
  }
}

/**
 * 집과 박스를 잇는 걷기 경로. 결과 segs 는 [{ a: Pt, b: Pt, road }] 이고, 못 찾으면 failure 설명이 온다.
 * @returns {{ok:true, segs:object[], from:object, to:object, graph:WalkGraph}|{ok:false, reason:string, graph:WalkGraph}}
 */
export function findWalkPath(roads, from, to, opt = {}) {
  const graph = new WalkGraph(
    roads.map((r) => ({ ...r, pts: r.pts.map((p) => [...p]) })),
    opt,
  );
  const s = graph.addTerminal(from);
  const t = graph.addTerminal(to);
  if (!s || !t) {
    const which = !s ? '집' : '박스';
    return {
      ok: false,
      reason: `${which} 가까이(${graph.maxSnap} m 안)에 걸을 수 있는 길이 없다`,
      graph,
    };
  }
  const found = graph.shortestPath(s.node, t.node);
  if (!found) {
    const seen = graph.reachable(s.node);
    const names = new Set();
    // 목적지 쪽 연결 덩어리가 무엇인지: 닿지 못한 길 이름
    const tSeen = graph.reachable(t.node);
    for (const e of graph.edges) {
      if (!e.dead && tSeen.has(e.a)) names.add(e.road.name || e.road.cls);
    }
    return {
      ok: false,
      reason: `집 쪽 덩어리(노드 ${seen.size})와 박스 쪽 덩어리(노드 ${tSeen.size}, 길 ${[...names].slice(0, 8).join(', ')})가 이어지지 않는다`,
      graph,
    };
  }
  const segs = [];
  for (let i = 0; i + 1 < found.nodes.length; i++) {
    segs.push({
      a: graph.nodes[found.nodes[i]].p,
      b: graph.nodes[found.nodes[i + 1]].p,
      road: found.edges[i].road,
    });
  }
  return { ok: true, segs, from: s, to: t, graph, cost: found.cost };
}
