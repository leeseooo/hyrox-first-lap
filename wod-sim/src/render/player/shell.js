// 몸 메시에서 옷 껍질을 떠내는 순수 계산(three 를 쓰지 않는다. 타입 배열만 다룬다).
//
// 지오메트리 모양(geo): { position, normal, skinIndex, skinWeight, index }
//   position, normal: Float32Array(3n), skinIndex: Uint16Array(4n), skinWeight: Float32Array(4n), index: Uint32Array
//
// 순서: smoothNormals(몸 법선을 이음매 없이 다듬는다) -> clipByField(영역만 잘라낸다) -> inflate(법선으로 부풀린다)
// 영역은 위치로 정한 스칼라 장(field)이고 0 이상이 안쪽이다. 삼각형을 장의 0 선에서 잘라 경계가 삼각형 크기에 끌려가지 않는다.

const KEY_SCALE = 1e5;

// 같은 자리에 겹친 꼭짓점(UV 이음매로 갈라진 것)의 법선을 평균내서 부풀려도 틈이 안 생기게 한다.
export function smoothNormals(position, normal) {
  const n = position.length / 3;
  const sums = new Map();
  const keyOf = (i) =>
    `${Math.round(position[i * 3] * KEY_SCALE)},${Math.round(position[i * 3 + 1] * KEY_SCALE)},${Math.round(position[i * 3 + 2] * KEY_SCALE)}`;
  for (let i = 0; i < n; i++) {
    const k = keyOf(i);
    let s = sums.get(k);
    if (!s) sums.set(k, (s = [0, 0, 0]));
    s[0] += normal[i * 3];
    s[1] += normal[i * 3 + 1];
    s[2] += normal[i * 3 + 2];
  }
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const s = sums.get(keyOf(i));
    const len = Math.hypot(s[0], s[1], s[2]) || 1;
    out[i * 3] = s[0] / len;
    out[i * 3 + 1] = s[1] / len;
    out[i * 3 + 2] = s[2] / len;
  }
  return out;
}

// 두 꼭짓점의 뼈 가중치를 t 로 섞는다. 뼈가 다르면 합쳐서 큰 네 개만 남기고 합을 1 로 맞춘다.
function mixSkin(ia, wa, ib, wb, a, b, t, outI, outW, o) {
  const acc = new Map();
  for (let k = 0; k < 4; k++) {
    const wA = wa[a * 4 + k] * (1 - t);
    if (wA > 0) acc.set(ia[a * 4 + k], (acc.get(ia[a * 4 + k]) ?? 0) + wA);
    const wB = wb[b * 4 + k] * t;
    if (wB > 0) acc.set(ib[b * 4 + k], (acc.get(ib[b * 4 + k]) ?? 0) + wB);
  }
  const top = [...acc.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4);
  const sum = top.reduce((s, e) => s + e[1], 0) || 1;
  for (let k = 0; k < 4; k++) {
    outI[o * 4 + k] = top[k] ? top[k][0] : 0;
    outW[o * 4 + k] = top[k] ? top[k][1] / sum : 0;
  }
}

// field(position 의 i 번째 점) >= 0 인 부분만 남긴 새 지오메트리. 경계 점은 변 위에서 보간한다(같은 변은 한 점을 같이 쓴다).
// field 는 (x, y, z) => number.
export function clipByField(geo, field) {
  const { position, normal, skinIndex, skinWeight, index } = geo;
  const n = position.length / 3;
  const f = new Float32Array(n);
  for (let i = 0; i < n; i++)
    f[i] = field(position[i * 3], position[i * 3 + 1], position[i * 3 + 2]);

  const outP = [];
  const outN = [];
  const outI = [];
  const outW = [];
  const outIdx = [];
  const keep = new Map(); // 원본 꼭짓점 -> 새 번호
  const cut = new Map(); // 변 -> 새 번호
  let count = 0;

  const tmpI = new Uint16Array(4);
  const tmpW = new Float32Array(4);
  const addSource = (i) => {
    let id = keep.get(i);
    if (id !== undefined) return id;
    id = count++;
    keep.set(i, id);
    outP.push(position[i * 3], position[i * 3 + 1], position[i * 3 + 2]);
    outN.push(normal[i * 3], normal[i * 3 + 1], normal[i * 3 + 2]);
    for (let k = 0; k < 4; k++) {
      outI.push(skinIndex[i * 4 + k]);
      outW.push(skinWeight[i * 4 + k]);
    }
    return id;
  };
  // inside(안쪽 점) 에서 outside(바깥 점) 쪽으로 f 가 0 이 되는 자리의 새 점
  const addCut = (inside, outside) => {
    const key = inside < outside ? `${inside}_${outside}` : `${outside}_${inside}`;
    let id = cut.get(key);
    if (id !== undefined) return id;
    id = count++;
    cut.set(key, id);
    const t = f[inside] / (f[inside] - f[outside]);
    for (let k = 0; k < 3; k++)
      outP.push(
        position[inside * 3 + k] + (position[outside * 3 + k] - position[inside * 3 + k]) * t,
      );
    let nx = normal[inside * 3] + (normal[outside * 3] - normal[inside * 3]) * t;
    let ny = normal[inside * 3 + 1] + (normal[outside * 3 + 1] - normal[inside * 3 + 1]) * t;
    let nz = normal[inside * 3 + 2] + (normal[outside * 3 + 2] - normal[inside * 3 + 2]) * t;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    outN.push(nx, ny, nz);
    mixSkin(skinIndex, skinWeight, skinIndex, skinWeight, inside, outside, t, tmpI, tmpW, 0);
    for (let k = 0; k < 4; k++) {
      outI.push(tmpI[k]);
      outW.push(tmpW[k]);
    }
    return id;
  };

  for (let t = 0; t < index.length; t += 3) {
    const tri = [index[t], index[t + 1], index[t + 2]];
    const inside = tri.map((v) => f[v] >= 0);
    const num = inside.filter(Boolean).length;
    if (num === 0) continue;
    if (num === 3) {
      outIdx.push(addSource(tri[0]), addSource(tri[1]), addSource(tri[2]));
      continue;
    }
    // 안쪽 점 하나 또는 둘. 감는 방향을 지키며 다각형을 만든다.
    const poly = [];
    for (let k = 0; k < 3; k++) {
      const a = tri[k];
      const b = tri[(k + 1) % 3];
      const ia = inside[k];
      const ib = inside[(k + 1) % 3];
      if (ia) poly.push(addSource(a));
      if (ia !== ib) poly.push(ia ? addCut(a, b) : addCut(b, a));
    }
    for (let k = 1; k + 1 < poly.length; k++) outIdx.push(poly[0], poly[k], poly[k + 1]);
  }

  return {
    position: new Float32Array(outP),
    normal: new Float32Array(outN),
    skinIndex: new Uint16Array(outI),
    skinWeight: new Float32Array(outW),
    index: new Uint32Array(outIdx),
  };
}

// 여러 지오메트리를 한 덩어리로 잇는다(꼭짓점은 그대로, 번호만 민다). extra 에 이름이 있으면 그 칸도 잇는다.
export function mergeGeos(list, extra = []) {
  let nv = 0;
  let ni = 0;
  for (const g of list) {
    nv += g.position.length / 3;
    ni += g.index.length;
  }
  const out = {
    position: new Float32Array(nv * 3),
    normal: new Float32Array(nv * 3),
    skinIndex: new Uint16Array(nv * 4),
    skinWeight: new Float32Array(nv * 4),
    index: new Uint32Array(ni),
  };
  for (const name of extra) out[name] = new Uint8Array(nv);
  let vo = 0;
  let io = 0;
  for (const g of list) {
    const c = g.position.length / 3;
    out.position.set(g.position, vo * 3);
    out.normal.set(g.normal, vo * 3);
    out.skinIndex.set(g.skinIndex, vo * 4);
    out.skinWeight.set(g.skinWeight, vo * 4);
    for (let i = 0; i < g.index.length; i++) out.index[io + i] = g.index[i] + vo;
    for (const name of extra) out[name].set(g[name], vo);
    vo += c;
    io += g.index.length;
  }
  return out;
}

// 색 칸 나누기: zones([{ field, zone }])를 앞에서부터 차례로 떼어 내고 남은 것은 restZone 으로 둔다.
// 갈라진 경계는 두 덩어리가 각자 점을 가져서 색이 칼같이 바뀐다. 돌려주는 값: [{ geo, zone }]
export function splitZones(geo, zones, restZone) {
  const parts = [];
  let rest = geo;
  for (const { field, zone } of zones) {
    const inside = clipByField(rest, field);
    if (inside.index.length) parts.push({ geo: inside, zone });
    rest = clipByField(rest, (x, y, z) => -field(x, y, z) - 1e-9);
    if (!rest.index.length) break;
  }
  if (rest.index.length) parts.push({ geo: rest, zone: restZone });
  return parts;
}

// 꼭짓점 법선 방향으로 amount(m) 부풀린다. amount 는 상수 또는 (x, y, z, nx, ny, nz) => m.
// keepDown 이면 아래를 보는 면은 내려가지 않는다(신발 밑창이 바닥을 뚫지 않게).
export function inflate(geo, amount, { keepDown = false } = {}) {
  const out = new Float32Array(geo.position.length);
  const n = geo.position.length / 3;
  for (let i = 0; i < n; i++) {
    const x = geo.position[i * 3];
    const y = geo.position[i * 3 + 1];
    const z = geo.position[i * 3 + 2];
    const nx = geo.normal[i * 3];
    const ny = geo.normal[i * 3 + 1];
    const nz = geo.normal[i * 3 + 2];
    const a = typeof amount === 'function' ? amount(x, y, z, nx, ny, nz) : amount;
    out[i * 3] = x + nx * a;
    out[i * 3 + 1] = keepDown && ny < 0 ? y : y + ny * a;
    out[i * 3 + 2] = z + nz * a;
  }
  return out;
}

// 라플라시안 다듬기: 꼭짓점을 이웃의 평균 쪽으로 옮겨 잔주름(발가락 골 같은 것)을 편다.
// weight 는 (x, y, z) => 0..1 로 자리마다 세기를 정한다. 같은 자리의 겹친 꼭짓점은 함께 움직인다.
// 바닥(y 가 floorY 이하)에 있던 점은 높이를 그대로 둬서 밑창이 들리지 않는다. position 은 새 배열로 돌려준다.
export function relax(
  geo,
  position,
  weight,
  { iterations = 6, lambda = 0.5, floorY = 0.004 } = {},
) {
  const n = position.length / 3;
  const group = new Int32Array(n);
  const ids = new Map();
  let groups = 0;
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(position[i * 3] * KEY_SCALE)},${Math.round(position[i * 3 + 1] * KEY_SCALE)},${Math.round(position[i * 3 + 2] * KEY_SCALE)}`;
    let g = ids.get(k);
    if (g === undefined) ids.set(k, (g = groups++));
    group[i] = g;
  }
  const neighbors = Array.from({ length: groups }, () => new Set());
  const { index } = geo;
  for (let t = 0; t < index.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = group[index[t + k]];
      const b = group[index[t + ((k + 1) % 3)]];
      if (a !== b) {
        neighbors[a].add(b);
        neighbors[b].add(a);
      }
    }
  }
  let cur = new Float64Array(groups * 3);
  const w = new Float64Array(groups);
  const keepY = new Uint8Array(groups);
  for (let i = 0; i < n; i++) {
    const g = group[i];
    cur.set([position[i * 3], position[i * 3 + 1], position[i * 3 + 2]], g * 3);
    w[g] = weight(position[i * 3], position[i * 3 + 1], position[i * 3 + 2]);
    keepY[g] = position[i * 3 + 1] <= floorY ? 1 : 0;
  }
  for (let it = 0; it < iterations; it++) {
    const next = Float64Array.from(cur);
    for (let g = 0; g < groups; g++) {
      if (!w[g] || !neighbors[g].size) continue;
      let ax = 0;
      let ay = 0;
      let az = 0;
      for (const nb of neighbors[g]) {
        ax += cur[nb * 3];
        ay += cur[nb * 3 + 1];
        az += cur[nb * 3 + 2];
      }
      const c = neighbors[g].size;
      const f = lambda * w[g];
      next[g * 3] = cur[g * 3] + (ax / c - cur[g * 3]) * f;
      if (!keepY[g]) next[g * 3 + 1] = cur[g * 3 + 1] + (ay / c - cur[g * 3 + 1]) * f;
      next[g * 3 + 2] = cur[g * 3 + 2] + (az / c - cur[g * 3 + 2]) * f;
    }
    cur = next;
  }
  const out = new Float32Array(position.length);
  for (let i = 0; i < n; i++) {
    const g = group[i];
    out[i * 3] = cur[g * 3];
    out[i * 3 + 1] = cur[g * 3 + 1];
    out[i * 3 + 2] = cur[g * 3 + 2];
  }
  return out;
}
