// 외부 CC0 모델을 구워 만든 소품 묶음(kit)을 렌더러가 쓰는 모양으로 바꾼다.
// 굽는 법과 출처는 docs/assets/town-trees.md. kit 이 없으면 렌더러는 코드로 만든 모양(tree-geom.js 등)을 쓴다.
//
// 나무 묶음(public/models/town-trees.glb): 개체 이름 `<종류>_lod<단계>_v<변형>`, 재질 하나(질감 1024 x 256, 칸 4개).
// uv 의 u 가 0.75 이상이면 줄기 칸(한 가지 색)이고 그보다 작으면 잎이다. 잎은 aBid 1, 줄기는 -1 (나무 재질 셰이더가 읽는다).
import { TREE_KINDS } from './tree-geom.js';

const BARK_U = 0.75;

// glTF 개체의 지오메트리를 렌더러가 읽는 속성(position, normal, uv, color 4칸, aBid)으로 복사한다.
// alpha 가 true 면 정점 색 알파를 그대로 둔다(자동차: 알파 1 이 차 색이 곱해지는 차체). 아니면 알파는 1.
// uv 가 없는 개체(소품)는 uv 를 0 으로, aBid 를 -1 로 둔다.
export function kitGeometry(THREE, src, { alpha = false } = {}) {
  const n = src.getAttribute('position').count;
  const pos = src.getAttribute('position');
  const nor = src.getAttribute('normal');
  const uv = src.getAttribute('uv') ?? null;
  const colSrc = src.getAttribute('color');
  const position = new Float32Array(n * 3);
  const normal = new Float32Array(n * 3);
  const uvs = new Float32Array(n * 2);
  const color = new Float32Array(n * 4);
  const bid = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    position.set([pos.getX(i), pos.getY(i), pos.getZ(i)], i * 3);
    normal.set([nor.getX(i), nor.getY(i), nor.getZ(i)], i * 3);
    const u = uv ? uv.getX(i) : 0;
    uvs.set([u, uv ? uv.getY(i) : 0], i * 2);
    const a = alpha && colSrc?.itemSize === 4 ? colSrc.getW(i) : 1;
    if (colSrc) color.set([colSrc.getX(i), colSrc.getY(i), colSrc.getZ(i), a], i * 4);
    else color.set([1, 1, 1, a], i * 4);
    bid[i] = uv && u < BARK_U ? 1 : -1;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setAttribute('color', new THREE.BufferAttribute(color, 4));
  g.setAttribute('aBid', new THREE.BufferAttribute(bid, 1));
  const idx = src.getIndex();
  g.setIndex(
    n > 65535
      ? new THREE.Uint32BufferAttribute(idx.array, 1)
      : new THREE.Uint16BufferAttribute(idx.array, 1),
  );
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

// 읽어 온 glTF 장면에서 나무 묶음을 꺼낸다. 이름이 맞는 개체가 하나도 없으면 null.
export function treeKitFromScene(THREE, scene) {
  const geos = new Map();
  let atlas = null;
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const m = /^([a-z]+)_lod(\d)_v(\d)$/.exec(o.name);
    if (!m || !TREE_KINDS.includes(m[1])) return;
    geos.set(`${m[1]}/${m[2]}/${m[3]}`, kitGeometry(THREE, o.geometry));
    atlas ??= o.material?.map ?? null;
  });
  if (!geos.size) return null;
  if (atlas) {
    atlas.colorSpace = THREE.SRGBColorSpace;
    atlas.anisotropy = 4;
    atlas.needsUpdate = true;
  }
  return {
    atlas,
    // 단계와 변형의 지오메트리(복사본: 묶음마다 인스턴스 속성을 따로 붙인다). 없는 변형은 0번으로 받는다.
    geometry(kind, lod, variant = 0) {
      const g = geos.get(`${kind}/${lod}/${variant}`) ?? geos.get(`${kind}/${lod}/0`);
      return g ? g.clone() : null;
    },
    dispose() {
      for (const g of geos.values()) g.dispose();
      atlas?.dispose();
    },
  };
}

// 소품 묶음(public/models/town-props.glb): 개체 이름이 PROP_PARTS 와 같다. 재질은 하나, 질감 없음, 정점 색만 쓴다.
// 고정 소품(가로등, 신호등)은 청크 메시에 합쳐야 해서 정점 데이터로, 자동차는 인스턴스 지오메트리로 꺼낸다.
export const PROP_PARTS = ['lamp', 'signal_red', 'signal_green', 'car_sedan', 'car_suv'];

export function propKitFromScene(THREE, scene) {
  const parts = new Map();
  scene.traverse((o) => {
    if (o.isMesh && PROP_PARTS.includes(o.name))
      parts.set(o.name, kitGeometry(THREE, o.geometry, { alpha: true }));
  });
  if (!parts.size) return null;
  return {
    has: (name) => parts.has(name),
    // MeshData 에 이 소품을 (x, y, z) 에 놓고 y 축으로 ry 만큼 돌려 쌓는다. 돌리는 규칙은 addBoxData 와 같다(지역 +x -> (cos, -sin)).
    emit(m, name, { x, y = 0, z, ry = 0 }) {
      const g = parts.get(name);
      const pos = g.getAttribute('position');
      const nor = g.getAttribute('normal');
      const col = g.getAttribute('color');
      const cs = Math.cos(ry);
      const sn = Math.sin(ry);
      const base = m.count;
      for (let i = 0; i < pos.count; i++) {
        const px = pos.getX(i);
        const pz = pos.getZ(i);
        const nx = nor.getX(i);
        const nz = nor.getZ(i);
        m.vert(
          x + px * cs + pz * sn,
          y + pos.getY(i),
          z - px * sn + pz * cs,
          nx * cs + nz * sn,
          nor.getY(i),
          -nx * sn + nz * cs,
          0,
          0,
          [col.getX(i), col.getY(i), col.getZ(i), col.getW(i)],
          -1,
        );
      }
      const idx = g.getIndex();
      for (let i = 0; i < idx.count; i += 3)
        m.tri(base + idx.getX(i), base + idx.getX(i + 1), base + idx.getX(i + 2));
    },
    // 자동차 한 종류의 인스턴스용 지오메트리(복사본). 없으면 null.
    carGeometry(kind) {
      return parts.get(`car_${kind}`)?.clone() ?? null;
    },
    dispose() {
      for (const g of parts.values()) g.dispose();
    },
  };
}

// 묶음 파일을 불러온다. loader 는 GLTFLoader 인스턴스. urls 는 { trees, props }. 못 읽으면 null(코드로 만든 모양으로 돈다).
export async function loadTownKit(THREE, loader, urls) {
  const kit = {};
  // 파일마다 따로 읽어서 한쪽이 실패해도 다른 쪽은 쓴다.
  const tasks = [
    ['trees', treeKitFromScene],
    ['props', propKitFromScene],
  ];
  for (const [key, make] of tasks) {
    if (!urls[key]) continue;
    try {
      const gltf = await loader.loadAsync(urls[key]);
      const part = make(THREE, gltf.scene);
      if (part) kit[key] = part;
    } catch (err) {
      console.warn(`[wod-sim] 동네 ${key} 묶음을 못 읽음`, err);
    }
  }
  return kit.trees || kit.props ? kit : null;
}
