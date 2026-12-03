// 청크: 맵을 격자(기본 100m)로 나눠 합친 지오메트리를 청크마다 따로 둔다. 보이는 청크만 그린다. 순수 함수.
import { MeshData } from './mesh-data.js';

export const CHUNK = 100;

export const chunkIndex = (v, size = CHUNK) => Math.floor(v / size);
export const chunkKey = (cx, cz) => `${cx},${cz}`;

// 청크 하나의 xz 범위
export function chunkBox(cx, cz, size = CHUNK) {
  return { minX: cx * size, maxX: (cx + 1) * size, minZ: cz * size, maxZ: (cz + 1) * size };
}

// 점에서 상자(xz)까지 거리(안이면 0)
export function distToBox(px, pz, b) {
  const dx = Math.max(b.minX - px, 0, px - b.maxX);
  const dz = Math.max(b.minZ - pz, 0, pz - b.maxZ);
  return Math.hypot(dx, dz);
}

// 범위(bbox)가 걸치는 청크 번호들
export function chunksOverlapping(bb, size = CHUNK) {
  const out = [];
  const x0 = chunkIndex(bb.minX, size);
  const x1 = chunkIndex(bb.maxX, size);
  const z0 = chunkIndex(bb.minZ, size);
  const z1 = chunkIndex(bb.maxZ, size);
  for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) out.push([cx, cz]);
  return out;
}

// 청크마다 층(재질 이름)별 MeshData 를 모은다
export class ChunkSink {
  constructor(size = CHUNK) {
    this.size = size;
    this.chunks = new Map();
  }

  chunk(cx, cz) {
    const k = chunkKey(cx, cz);
    let c = this.chunks.get(k);
    if (!c) {
      c = { cx, cz, key: k, layers: new Map(), items: {} };
      this.chunks.set(k, c);
    }
    return c;
  }

  at(x, z) {
    return this.chunk(chunkIndex(x, this.size), chunkIndex(z, this.size));
  }

  // 점 (x, z) 가 속한 청크의 layer 메시 데이터
  mesh(layer, x, z) {
    return this.layerOf(this.at(x, z), layer);
  }

  layerOf(chunk, layer) {
    let m = chunk.layers.get(layer);
    if (!m) {
      m = new MeshData();
      chunk.layers.set(layer, m);
    }
    return m;
  }

  // 청크에 붙는 목록(건물, 나무 등)
  items(x, z, name) {
    const c = this.at(x, z);
    c.items[name] ??= [];
    return c.items[name];
  }
}

// 빈 층을 치우고 통계를 센다
export function chunkStats(sink) {
  let tris = 0;
  let layers = 0;
  for (const c of sink.chunks.values()) {
    for (const [name, m] of c.layers) {
      if (m.isEmpty()) {
        c.layers.delete(name);
        continue;
      }
      tris += m.triangles;
      layers++;
    }
  }
  return { chunks: sink.chunks.size, layers, tris };
}

// 다각형을 상자(xz)로 자른다(Sutherland-Hodgman). 오목 다각형이면 가는 이음선이 생길 수 있다.
export function clipPolygonToBox(pts, b) {
  const edges = [
    [(p) => p[0] >= b.minX, (a, c) => lerpX(a, c, b.minX)],
    [(p) => p[0] <= b.maxX, (a, c) => lerpX(a, c, b.maxX)],
    [(p) => p[1] >= b.minZ, (a, c) => lerpZ(a, c, b.minZ)],
    [(p) => p[1] <= b.maxZ, (a, c) => lerpZ(a, c, b.maxZ)],
  ];
  let out = pts;
  for (const [inside, cut] of edges) {
    const input = out;
    out = [];
    for (let i = 0; i < input.length; i++) {
      const cur = input[i];
      const prev = input[(i + input.length - 1) % input.length];
      if (inside(cur)) {
        if (!inside(prev)) out.push(cut(prev, cur));
        out.push(cur);
      } else if (inside(prev)) out.push(cut(prev, cur));
    }
    if (out.length === 0) return [];
  }
  return out;
}
const lerpX = (a, c, x) => [x, a[1] + ((c[1] - a[1]) * (x - a[0])) / (c[0] - a[0])];
const lerpZ = (a, c, z) => [a[0] + ((c[0] - a[0]) * (z - a[1])) / (c[1] - a[1]), z];
