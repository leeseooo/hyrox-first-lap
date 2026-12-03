// 소품 만들기: 고정 소품은 청크 메시에 합치고, 나무와 자동차는 인스턴스로 그린다.
import { MeshData } from './mesh-data.js';
import { planProps } from './props-plan.js';
import {
  addBike,
  addBusStop,
  addNamePlate,
  addRecycling,
  addSignalPole,
  addStreetLamp,
  addUtilityPole,
  addWireSpan,
  buildCarKind,
  CAR_KINDS,
  col,
} from './props-geom.js';
import { sidewalkHeightAt } from './roads.js';
import { linearRgb } from './rng.js';
import { buildTreeLod, TREE_KINDS, TREE_LODS, TREE_VARIANTS } from './tree-geom.js';
import { toGeometry } from './to-geometry.js';

const AD_COLORS = [0xe9e4d6, 0xf2d27a, 0xbcd8ee, 0xe9b8b0, 0xcfe6cf].map((h) => col(h));

// 고정 소품을 청크 싱크에 쌓는다. plan 은 planProps 의 결과.
// kit 에 가로등, 신호등이 있으면 그것을 쌓고 없으면 코드로 만든 모양을 쌓는다.
export function emitProps(sink, plan, { signs, heightAt, kit = null }) {
  const P = (x, z) => sink.mesh('props', x, z);
  const S = (x, z) => sink.mesh('signs', x, z);
  const pk = kit?.props;
  for (const l of plan.lamps) {
    const o = { ...l, y: heightAt(l.x, l.z) };
    // 팔이 길 쪽(dx, dz)을 보게 돌린다: 지역 +x 가 (dx, dz) 가 되는 각
    if (pk?.has('lamp')) pk.emit(P(l.x, l.z), 'lamp', { ...o, ry: Math.atan2(-l.dz, l.dx) });
    else addStreetLamp(P(l.x, l.z), o);
  }
  for (const s of plan.signals) {
    const o = { ...s, y: heightAt(s.x, s.z) };
    const part = s.red ? 'signal_red' : 'signal_green';
    if (pk?.has(part)) pk.emit(P(s.x, s.z), part, { ...o, ry: Math.atan2(-s.fz, s.fx) });
    else addSignalPole(P(s.x, s.z), o);
  }
  for (const p of plan.plates) {
    addNamePlate(P(p.x, p.z), {
      x: p.x,
      z: p.z,
      y: heightAt(p.x, p.z),
      nx: p.nx,
      nz: p.nz,
      uv: signs.uv(p.text, 'plate'),
      ms: S(p.x, p.z),
    });
  }
  for (const b of plan.busStops) {
    addBusStop(P(b.x, b.z), {
      ...b,
      y: heightAt(b.x, b.z),
      uv: signs.uv(b.name, 'bus'),
      adCol: AD_COLORS[b.ad % AD_COLORS.length],
      ms: S(b.x, b.z),
    });
  }
  for (const p of plan.poles) addUtilityPole(P(p.x, p.z), { ...p, y: heightAt(p.x, p.z) });
  for (const w of plan.wires) {
    const arm = (p, lx, yy) => {
      const cs = Math.cos(p.ry);
      const sn = Math.sin(p.ry);
      return [p.x + lx * cs, yy, p.z - lx * sn];
    };
    // 팔 끝 세 곳과 아래 팔 두 곳을 잇는다
    const m = P((w.a.x + w.b.x) / 2, (w.a.z + w.b.z) / 2);
    for (const [lx, yy] of [
      [-0.9, 7.9],
      [0, 7.9],
      [0.9, 7.9],
      [-0.65, 7.3],
      [0.65, 7.3],
    ]) {
      addWireSpan(m, arm(w.a, lx, yy), arm(w.b, lx, yy), w.sag);
    }
  }
  for (const b of plan.bikes)
    addBike(P(b.x, b.z), { ...b, y: heightAt(b.x, b.z), c: col(b.color) });
  for (const r of plan.recycles) addRecycling(P(r.x, r.z), { ...r, y: heightAt(r.x, r.z) });
}

// 인스턴스 묶음: 가까운 것만 골라 행렬을 채운다. fade 가 있으면 인스턴스마다 디더 값(aFade)을 둔다.
export class InstSet {
  constructor(
    THREE,
    geometry,
    material,
    items,
    { fade = false, tint = false, shadow = true, range = [0, Infinity] } = {},
  ) {
    this.THREE = THREE;
    this.items = items;
    this.range = range; // 플레이어에서 이 거리 안쪽(최소 이상, 최대 미만)만 그린다(먼 나무 단계 나누기)
    this.cap = Math.max(1, items.length);
    this.mesh = new THREE.InstancedMesh(geometry, material, this.cap);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = shadow;
    this.mesh.receiveShadow = true;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.vis = [];
    this.fadeAttr = null;
    this.tintAttr = null;
    if (fade) {
      this.fadeAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.cap).fill(1), 1);
      this.fadeAttr.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('aFade', this.fadeAttr);
    }
    if (tint) {
      this.tintAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.cap * 3).fill(1), 3);
      this.tintAttr.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('aTint', this.tintAttr);
    }
    this.fades = new Float32Array(this.cap).fill(1);
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._up = new THREE.Vector3(0, 1, 0);
    this._e = new THREE.Euler(0, 0, 0, 'YXZ');
    this._sph = new THREE.Sphere();
  }

  // frustum 이 있으면 카메라에 보일 가능성이 없는 것(둘레 margin m 여유)은 뺀다
  refresh(px, pz, R, frustum = null, margin = 0) {
    const R2 = Math.min(R, this.range[1]) ** 2;
    const R0 = this.range[0] ** 2;
    this.vis.length = 0;
    let n = 0;
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      const dx = it.x - px;
      const dz = it.z - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= R2 || d2 < R0) continue;
      if (frustum) {
        this._sph.center.set(it.x, (it.y ?? 0) + 3.5, it.z);
        this._sph.radius = margin + 5 * (it.sx ?? 1);
        if (!frustum.intersectsSphere(this._sph)) continue;
      }
      this._p.set(it.x, it.y ?? 0, it.z);
      if (it.tx || it.tz) this._q.setFromEuler(this._e.set(it.tx || 0, it.ry ?? 0, it.tz || 0));
      else this._q.setFromAxisAngle(this._up, it.ry ?? 0);
      this._s.set(it.sx ?? 1, it.sy ?? 1, it.sz ?? 1);
      this._m.compose(this._p, this._q, this._s);
      this.mesh.setMatrixAt(n, this._m);
      if (this.tintAttr) {
        const t = it.tint;
        this.tintAttr.setXYZ(n, t[0], t[1], t[2]);
      }
      if (this.fadeAttr) this.fadeAttr.setX(n, 1);
      this.fades[n] = 1;
      this.vis.push(i);
      n++;
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0; // 빈 묶음은 드로우콜을 쓰지 않는다
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.tintAttr) this.tintAttr.needsUpdate = true;
    if (this.fadeAttr) this.fadeAttr.needsUpdate = true;
  }

  // 인스턴스마다 목표 디더 값을 받아 부드럽게 따라간다. targetOf(item, 보이는 번호) -> 0..1
  fadeStep(targetOf, dt, rate = 9) {
    if (!this.fadeAttr) return;
    const k = 1 - Math.exp(-rate * Math.max(0, dt));
    let dirty = false;
    for (let n = 0; n < this.vis.length; n++) {
      const t = targetOf(this.items[this.vis[n]], n);
      const cur = this.fades[n];
      if (Math.abs(cur - t) < 0.004 && cur === t) continue;
      const nv = Math.abs(t - cur) < 0.01 ? t : cur + (t - cur) * k;
      if (nv !== cur) {
        this.fades[n] = nv;
        this.fadeAttr.setX(n, nv);
        dirty = true;
      }
    }
    if (dirty) this.fadeAttr.needsUpdate = true;
  }
}

// 나무 단계별 거리(플레이어 기준, m): 가까이 / 중간 / 멀리. 그림자는 가까이 단계만 드리운다.
export const TREE_LOD_RANGE = [
  [0, 42],
  [42, 86],
  [86, Infinity],
];

// 같은 번호표(seed)면 늘 같은 값. 해시 비트에서 0..1 을 뽑는다.
const bits = (seed, shift, mod = 1024) => ((seed >>> shift) % mod) / mod;

// 나무 한 그루의 크기, 기울기, 색 흔들림, 변형 번호(결정적)
export function treeItem(t, kind, heightAt = () => 0) {
  const s = Math.min(1.9, Math.max(0.6, t.h / 7)) * (0.92 + ((t.seed >> 5) % 16) / 100);
  const bright = 0.84 + 0.3 * bits(t.seed, 3, 256);
  const hue = bits(t.seed, 11, 256) - 0.5; // 노란 쪽 / 푸른 쪽
  let tint = [bright * (1 + 0.2 * hue), bright * 1.02, bright * (1 - 0.24 * hue)];
  if (kind === 'ginkgo' && bits(t.seed, 19, 100) < 0.22)
    tint = [bright * 0.72, bright * 1.0, bright * 0.62];
  if (kind === 'pine') tint = tint.map((v) => v * 0.92);
  return {
    x: t.x,
    y: heightAt(t.x, t.z),
    z: t.z,
    ry: t.rot,
    sx: s * (0.9 + 0.24 * bits(t.seed, 14, 128)),
    sy: s * (0.95 + ((t.seed >> 11) % 10) / 100),
    sz: s * (0.9 + 0.24 * bits(t.seed, 21, 128)),
    tx: (bits(t.seed, 7, 128) - 0.5) * 0.12,
    tz: (bits(t.seed, 25, 128) - 0.5) * 0.12,
    h: t.h,
    kind,
    variant: (t.seed >>> 9) % TREE_VARIANTS,
    tint,
  };
}

// 나무와 자동차 인스턴스를 만든다. 돌려주는 값: { group, plan, trees(InstSet[]), cars(InstSet[]), refresh, dispose }
export function createInstancedProps(THREE, plan, mats, heightAt = () => 0, kit = null) {
  const group = new THREE.Group();
  group.name = 'real-instanced';
  const geos = [];
  const sets = { trees: [], cars: [] };

  TREE_KINDS.forEach((kind) => {
    const all = plan.trees.filter((t) => t.kind === kind).map((t) => treeItem(t, kind, heightAt));
    for (let lod = 0; lod < TREE_LODS; lod++) {
      // 가까이(단계 0)만 변형별로 묶는다. 중간, 멀리는 한 가지 모양이라 드로우콜이 늘지 않는다.
      const variants = lod === 0 ? Array.from({ length: TREE_VARIANTS }, (_, v) => v) : [0];
      for (const v of variants) {
        const items = lod === 0 ? all.filter((it) => it.variant === v) : all;
        let geo = kit?.trees?.geometry(kind, lod, v) ?? null;
        let tris;
        if (geo) {
          tris = geo.index.count / 3;
        } else {
          const md = new MeshData();
          buildTreeLod(md, kind, lod, v);
          geo = toGeometry(THREE, md);
          tris = md.triangles;
        }
        geos.push(geo);
        const set = new InstSet(THREE, geo, mats.tree, items, {
          fade: true,
          tint: true,
          shadow: lod === 0,
          range: TREE_LOD_RANGE[lod],
        });
        set.kind = kind;
        set.lod = lod;
        set.tris = tris;
        group.add(set.mesh);
        sets.trees.push(set);
      }
    }
  });

  CAR_KINDS.forEach((kind) => {
    const items = plan.cars
      .filter((c) => c.kind === kind)
      .map((c) => ({
        x: c.x,
        y: 0.0,
        z: c.z,
        ry: c.ry,
        tint: linearRgb(c.color).map((v) => Math.max(0.045, v)),
      }));
    let geo = kit?.props?.carGeometry(kind) ?? null;
    if (!geo) {
      const md = new MeshData();
      buildCarKind(md, kind);
      geo = toGeometry(THREE, md);
    }
    geos.push(geo);
    const set = new InstSet(THREE, geo, mats.car, items, { tint: true });
    set.kind = kind;
    group.add(set.mesh);
    sets.cars.push(set);
  });

  return {
    group,
    plan,
    trees: sets.trees,
    cars: sets.cars,
    // camera 가 있으면 화면 밖 나무는 그리지 않는다(화면 가장자리 12m 여유)
    refresh(px, pz, R, camera = null) {
      let fr = null;
      if (camera) {
        camera.updateMatrixWorld?.();
        fr = new THREE.Frustum().setFromProjectionMatrix(
          new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
        );
      }
      for (const s of sets.trees) s.refresh(px, pz, R, fr, 12);
      for (const s of sets.cars) s.refresh(px, pz, R * 1.05);
    },
    dispose() {
      for (const g of geos) g.dispose();
      for (const s of [...sets.trees, ...sets.cars]) s.mesh.dispose();
      group.removeFromParent();
    },
  };
}

export { planProps, sidewalkHeightAt };
