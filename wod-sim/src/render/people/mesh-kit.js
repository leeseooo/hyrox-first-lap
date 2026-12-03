// 사람과 강아지 몸을 한 장의 스킨 메시로 모으는 도구. 도형마다 뼈에 묶고(가중치), 정점 색을 입히고, 마지막에 하나로 합친다.
// 그래서 사람 하나가 드로우콜 하나다. THREE 는 인자로 받는다(다른 렌더 코드와 같은 방식).

export function createKit(THREE, boneNames) {
  const boneIndex = {};
  boneNames.forEach((n, i) => {
    boneIndex[n] = i;
  });
  const P = [];
  const N = [];
  const C = [];
  const SI = [];
  const SW = [];
  const I = [];
  const tmpColor = new THREE.Color();
  let vcount = 0;

  const toColor = (c) => {
    if (c && typeof c === 'object' && 'r' in c) return c;
    return tmpColor.set(c);
  };

  // weights: 뼈 이름 또는 [[이름, 가중치], ...]
  function normWeights(w) {
    const list = typeof w === 'string' ? [[w, 1]] : w;
    const top = list
      .filter((e) => e[1] > 1e-4)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
    const sum = top.reduce((s, e) => s + e[1], 0) || 1;
    const idx = [0, 0, 0, 0];
    const wt = [0, 0, 0, 0];
    top.forEach((e, i) => {
      if (boneIndex[e[0]] === undefined) throw new Error(`[people] 뼈 이름 없음: ${e[0]}`);
      idx[i] = boneIndex[e[0]];
      wt[i] = e[1] / sum;
    });
    return { idx, wt };
  }

  function pushVertex(p, n, color, w) {
    P.push(p[0], p[1], p[2]);
    N.push(n[0], n[1], n[2]);
    const c = toColor(color);
    C.push(c.r, c.g, c.b);
    SI.push(...w.idx);
    SW.push(...w.wt);
    return vcount++;
  }

  // 위치와 인덱스로 법선을 계산한다(부드러운 음영). 바깥을 보게 뒤집어야 하면 뒤집는다.
  function finishPiece(pos, idx, colors, weights, opts = {}) {
    const n = pos.length / 3;
    const nor = new Float32Array(n * 3);
    for (let i = 0; i < idx.length; i += 3) {
      const a = idx[i] * 3;
      const b = idx[i + 1] * 3;
      const c = idx[i + 2] * 3;
      const ux = pos[b] - pos[a];
      const uy = pos[b + 1] - pos[a + 1];
      const uz = pos[b + 2] - pos[a + 2];
      const vx = pos[c] - pos[a];
      const vy = pos[c + 1] - pos[a + 1];
      const vz = pos[c + 2] - pos[a + 2];
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      for (const k of [a, b, c]) {
        nor[k] += nx;
        nor[k + 1] += ny;
        nor[k + 2] += nz;
      }
    }
    // 중심에서 바깥으로 향하는지 보고 필요하면 뒤집는다
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let i = 0; i < n; i++) {
      cx += pos[i * 3];
      cy += pos[i * 3 + 1];
      cz += pos[i * 3 + 2];
    }
    cx /= n;
    cy /= n;
    cz /= n;
    let dot = 0;
    for (let i = 0; i < n; i++) {
      dot +=
        nor[i * 3] * (pos[i * 3] - cx) +
        nor[i * 3 + 1] * (pos[i * 3 + 1] - cy) +
        nor[i * 3 + 2] * (pos[i * 3 + 2] - cz);
    }
    const flip = opts.flip === undefined ? dot < 0 : opts.flip;
    const base = vcount;
    for (let i = 0; i < n; i++) {
      let nx = nor[i * 3];
      let ny = nor[i * 3 + 1];
      let nz = nor[i * 3 + 2];
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
      if (flip) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      pushVertex([pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], [nx, ny, nz], colors[i], weights[i]);
    }
    for (let i = 0; i < idx.length; i += 3) {
      if (flip) I.push(base + idx[i], base + idx[i + 2], base + idx[i + 1]);
      else I.push(base + idx[i], base + idx[i + 1], base + idx[i + 2]);
    }
  }

  // THREE 도형(구, 상자 등)을 변환해서 붙인다. 법선은 도형 값을 그대로 쓴다.
  function addGeometry(geo, { bone, color, matrix, colorFn }) {
    const g = geo.clone();
    if (matrix) g.applyMatrix4(matrix);
    const pos = g.attributes.position;
    const nor = g.attributes.normal;
    const w = normWeights(bone);
    const base = vcount;
    for (let i = 0; i < pos.count; i++) {
      const p = [pos.getX(i), pos.getY(i), pos.getZ(i)];
      const col = colorFn ? colorFn(p) : color;
      pushVertex(p, [nor.getX(i), nor.getY(i), nor.getZ(i)], col, w);
    }
    const index = g.index;
    if (index) {
      for (let i = 0; i < index.count; i += 3) {
        const a = index.getX(i);
        const b = index.getX(i + 1);
        const c = index.getX(i + 2);
        // 퇴화 삼각형(극점)은 건너뛴다
        if (a === b || b === c || a === c) continue;
        I.push(base + a, base + b, base + c);
      }
    }
    g.dispose();
  }

  const sphereCache = new Map();
  function unitSphere(ws, hs) {
    const key = `${ws}x${hs}`;
    if (!sphereCache.has(key)) sphereCache.set(key, new THREE.SphereGeometry(1, ws, hs));
    return sphereCache.get(key);
  }

  // 타원체. r: [rx, ry, rz], rot: 오일러(rad) 또는 쿼터니언
  function addEllipsoid(c, r, { bone, color, rot, quat, ws = 8, hs = 6, colorFn } = {}) {
    const q = quat ?? new THREE.Quaternion().setFromEuler(new THREE.Euler(...(rot ?? [0, 0, 0])));
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(c[0], c[1], c[2]),
      q,
      new THREE.Vector3(r[0], r[1], r[2]),
    );
    addGeometry(unitSphere(ws, hs), { bone, color, matrix: m, colorFn });
  }

  const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);

  // 단면이 타원인 관(loft). rings: [{c:[x,y,z], a, b, w?, color?}]
  // a 는 u1 축 반지름, b 는 u2 축 반지름. 진행 방향 d 에 대해 u1 = ref x d, u2 = d x u1.
  // 세로 관은 u1 이 X, u2 가 Z 이고 가로(앞뒤) 관은 u1 이 X, u2 가 Y 다.
  function addLoft(
    rings,
    { seg = 8, bone, color, capStart = false, capEnd = false, ref, rot0 = 0 } = {},
  ) {
    const n = rings.length;
    const pos = [];
    const cols = [];
    const wts = [];
    const dirs = rings.map((r, i) => {
      const p = V(rings[Math.min(n - 1, i + 1)].c).sub(V(rings[Math.max(0, i - 1)].c));
      if (p.lengthSq() < 1e-12) p.set(0, -1, 0);
      return p.normalize();
    });
    for (let i = 0; i < n; i++) {
      const r = rings[i];
      const d = dirs[i];
      const rf = ref
        ? V(ref)
        : Math.abs(d.y) > 0.7
          ? new THREE.Vector3(0, 0, 1)
          : new THREE.Vector3(0, 1, 0);
      const u1 = new THREE.Vector3().crossVectors(rf, d).normalize();
      const u2 = new THREE.Vector3().crossVectors(d, u1).normalize();
      const w = normWeights(r.w ?? bone);
      const col = r.color ?? color;
      for (let k = 0; k < seg; k++) {
        const ang = rot0 + (k / seg) * Math.PI * 2;
        const ca = Math.cos(ang) * r.a;
        const sb = Math.sin(ang) * r.b;
        pos.push(
          r.c[0] + u1.x * ca + u2.x * sb,
          r.c[1] + u1.y * ca + u2.y * sb,
          r.c[2] + u1.z * ca + u2.z * sb,
        );
        cols.push(col);
        wts.push(w);
      }
    }
    const idx = [];
    for (let i = 0; i < n - 1; i++) {
      for (let k = 0; k < seg; k++) {
        const k2 = (k + 1) % seg;
        const a = i * seg + k;
        const b = i * seg + k2;
        const c = (i + 1) * seg + k;
        const dd = (i + 1) * seg + k2;
        idx.push(a, c, b, b, c, dd);
      }
    }
    const addCap = (ringIdx, atEnd) => {
      const r = rings[ringIdx];
      const ci = pos.length / 3;
      pos.push(r.c[0], r.c[1], r.c[2]);
      cols.push(r.color ?? color);
      wts.push(normWeights(r.w ?? bone));
      for (let k = 0; k < seg; k++) {
        const k2 = (k + 1) % seg;
        const a = ringIdx * seg + k;
        const b = ringIdx * seg + k2;
        if (atEnd) idx.push(a, ci, b);
        else idx.push(a, b, ci);
      }
    };
    if (capStart) addCap(0, false);
    if (capEnd) addCap(n - 1, true);
    // 방향 뒤집기는 뚜껑을 포함해 한꺼번에 판단한다
    finishPiece(new Float32Array(pos), idx, cols, wts);
  }

  // 매개변수 곡면. fn(u, v) -> [x, y, z], u 는 돌레(0..1, wrap 이면 이어짐), v 는 위에서 아래(0..1).
  // poleTop 이면 v=0 줄을 한 점으로 모은다.
  function addSurface({ nu, nv, fn, bone, color, colorFn, wrap = true, poleTop = false }) {
    const pos = [];
    const cols = [];
    const wts = [];
    const w = normWeights(bone);
    const cols_u = wrap ? nu : nu + 1;
    const rowStart = poleTop ? 1 : 0;
    if (poleTop) {
      const p = fn(0, 0);
      pos.push(...p);
      cols.push(colorFn ? colorFn(p) : color);
      wts.push(w);
    }
    for (let j = rowStart; j <= nv; j++) {
      for (let i = 0; i < cols_u; i++) {
        const p = fn(i / nu, j / nv);
        pos.push(...p);
        cols.push(colorFn ? colorFn(p) : color);
        wts.push(w);
      }
    }
    const off = poleTop ? 1 : 0;
    const rowIdx = (j, i) => off + (j - rowStart) * cols_u + (wrap ? i % nu : i);
    const idx = [];
    if (poleTop) {
      for (let i = 0; i < nu; i++) {
        idx.push(0, rowIdx(1, i), rowIdx(1, i + 1));
      }
    }
    for (let j = rowStart; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = rowIdx(j, i);
        const b = rowIdx(j, i + 1);
        const c = rowIdx(j + 1, i);
        const d = rowIdx(j + 1, i + 1);
        idx.push(a, c, b, b, c, d);
      }
    }
    finishPiece(new Float32Array(pos), idx, cols, wts);
  }

  function build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(SI, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(SW, 4));
    g.setIndex(I);
    g.computeBoundingSphere();
    return g;
  }

  return {
    boneIndex,
    addGeometry,
    addEllipsoid,
    addLoft,
    addSurface,
    build,
    get triangles() {
      return I.length / 3;
    },
    get vertices() {
      return vcount;
    },
  };
}

// 사슬(뼈대 줄)을 따라 가는 가중치. joints: [{s, bone}...] s 는 그 관절(경계)의 위치, 앞뒤로 blend 만큼 섞는다.
// bones[i] 는 i 번째 관절 앞 구간의 뼈, bones[n] 은 마지막 구간의 뼈다. 값 s 가 커지는 쪽이 아래쪽 뼈다.
export function chainWeights(s, bones, bounds, blend) {
  const out = [];
  for (let i = 0; i < bones.length; i++) {
    const lo = i === 0 ? -Infinity : bounds[i - 1];
    const hi = i === bones.length - 1 ? Infinity : bounds[i];
    const up = i === 0 ? 1 : clampSmooth((s - (lo - blend)) / (2 * blend));
    const down = i === bones.length - 1 ? 1 : 1 - clampSmooth((s - (hi - blend)) / (2 * blend));
    const w = up * down;
    if (w > 1e-4) out.push([bones[i], w]);
  }
  return out;
}

function clampSmooth(t) {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}
