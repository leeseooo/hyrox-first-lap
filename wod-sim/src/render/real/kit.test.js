import { readFileSync, statSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { kitGeometry, PROP_PARTS, propKitFromScene, treeKitFromScene } from './kit.js';
import { TREE_KINDS, TREE_LODS } from './tree-geom.js';

// 두 장 짜리 카드(잎 칸 uv u < 0.75, 줄기 칸 u >= 0.75)로 된 가짜 개체.
function fakeMesh(name) {
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    'position',
    new THREE.BufferAttribute(
      new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 0, 1, 1]),
      3,
    ),
  );
  g.setAttribute(
    'normal',
    new THREE.BufferAttribute(
      new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
      3,
    ),
  );
  g.setAttribute(
    'uv',
    new THREE.BufferAttribute(
      new Float32Array([0.1, 0.1, 0.2, 0.1, 0.1, 0.2, 0.9, 0.5, 0.9, 0.5, 0.9, 0.5]),
      2,
    ),
  );
  g.setIndex([0, 1, 2, 3, 4, 5]);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial());
  mesh.name = name;
  return mesh;
}

describe('동네 소품 묶음(kit)', () => {
  it('잎 칸은 aBid 1, 줄기 칸은 -1 이고 색 속성은 4칸이다', () => {
    const g = kitGeometry(THREE, fakeMesh('x').geometry);
    expect(Array.from(g.getAttribute('aBid').array)).toEqual([1, 1, 1, -1, -1, -1]);
    expect(g.getAttribute('color').itemSize).toBe(4);
    expect(g.getAttribute('color').array.every((v) => v === 1)).toBe(true);
  });

  it('이름이 맞는 개체만 꺼내고 없는 변형은 0번으로 받는다', () => {
    const scene = new THREE.Group();
    scene.add(fakeMesh('zelkova_lod0_v0'), fakeMesh('zelkova_lod1_v0'), fakeMesh('rock_lod0_v0'));
    const kit = treeKitFromScene(THREE, scene);
    expect(kit.geometry('zelkova', 0, 0)).not.toBeNull();
    expect(kit.geometry('zelkova', 0, 1)).not.toBeNull();
    expect(kit.geometry('zelkova', 2, 0)).toBeNull();
    expect(kit.geometry('ginkgo', 0, 0)).toBeNull();
    // 복사본이라 서로 다른 객체다.
    expect(kit.geometry('zelkova', 0, 0)).not.toBe(kit.geometry('zelkova', 0, 0));
  });

  it('맞는 개체가 하나도 없으면 null', () => {
    const scene = new THREE.Group();
    scene.add(fakeMesh('rock'));
    expect(treeKitFromScene(THREE, scene)).toBeNull();
  });
});

// uv 없이 정점 색(알파 포함)만 가진 가짜 소품 개체: x 방향으로 뻗은 삼각형 한 장.
function fakePropMesh(name) {
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array([0, 0, 0, 2, 0, 0, 0, 1, 0]), 3),
  );
  g.setAttribute(
    'normal',
    new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3),
  );
  g.setAttribute(
    'color',
    new THREE.BufferAttribute(new Float32Array([1, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0.5]), 4),
  );
  g.setIndex([0, 1, 2]);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial());
  mesh.name = name;
  return mesh;
}

describe('소품 묶음(가로등, 신호등, 자동차)', () => {
  it('uv 가 없어도 지오메트리를 만들고 alpha 옵션이면 정점 색 알파를 지킨다', () => {
    const src = fakePropMesh('lamp').geometry;
    const keep = kitGeometry(THREE, src, { alpha: true });
    expect(Array.from(keep.getAttribute('color').array.filter((_, i) => i % 4 === 3))).toEqual([
      1, 0, 0.5,
    ]);
    const drop = kitGeometry(THREE, src);
    expect(
      drop
        .getAttribute('color')
        .array.filter((_, i) => i % 4 === 3)
        .every((a) => a === 1),
    ).toBe(true);
    expect(Array.from(keep.getAttribute('aBid').array)).toEqual([-1, -1, -1]);
  });

  it('이름이 맞는 개체만 꺼내고 맞는 것이 없으면 null', () => {
    const scene = new THREE.Group();
    scene.add(fakePropMesh('lamp'), fakePropMesh('car_sedan'), fakePropMesh('bench'));
    const kit = propKitFromScene(THREE, scene);
    expect(kit.has('lamp')).toBe(true);
    expect(kit.has('bench')).toBe(false);
    expect(kit.carGeometry('sedan')).not.toBe(kit.carGeometry('sedan'));
    expect(kit.carGeometry('truck')).toBeNull();
    const none = new THREE.Group();
    none.add(fakePropMesh('bench'));
    expect(propKitFromScene(THREE, none)).toBeNull();
  });

  it('emit 은 y 축 회전과 이동을 적용해 MeshData 에 쌓는다', () => {
    const scene = new THREE.Group();
    scene.add(fakePropMesh('lamp'));
    const kit = propKitFromScene(THREE, scene);
    const verts = [];
    const tris = [];
    const m = {
      count: 5,
      vert: (...a) => verts.push(a),
      tri: (...a) => tris.push(a),
    };
    // 지역 +x 를 (dx, dz) = (0, 1) 쪽으로: ry = atan2(-dz, dx) = -90도
    kit.emit(m, 'lamp', { x: 10, y: 3, z: 20, ry: Math.atan2(-1, 0) });
    expect(verts).toHaveLength(3);
    // 두 번째 정점은 지역 (2, 0, 0) -> 월드 (10, 3, 22)
    expect(verts[1][0]).toBeCloseTo(10);
    expect(verts[1][1]).toBeCloseTo(3);
    expect(verts[1][2]).toBeCloseTo(22);
    expect(verts[1][9]).toBe(-1);
    expect(tris).toEqual([[5, 6, 7]]);
  });
});

// GLB 머리글의 JSON 조각을 읽는다.
function glbJson(path) {
  const buf = readFileSync(path);
  const len = buf.readUInt32LE(12);
  return JSON.parse(buf.subarray(20, 20 + len).toString('utf8'));
}

describe('town-trees.glb 예산', () => {
  const file = new URL('../../../public/models/town-trees.glb', import.meta.url);
  const json = glbJson(file);

  it('1.5MB 이하', () => {
    expect(statSync(file).size).toBeLessThanOrEqual(1.5 * 1024 * 1024);
  });

  it('종류마다 단계 3개가 있고 단계가 올라갈수록 삼각형이 줄어든다', () => {
    const tris = new Map();
    for (const node of json.nodes) {
      const m = /^([a-z]+)_lod(\d)_v(\d)$/.exec(node.name ?? '');
      if (!m) continue;
      const prim = json.meshes[node.mesh].primitives[0];
      tris.set(`${m[1]}/${m[2]}/${m[3]}`, json.accessors[prim.indices].count / 3);
    }
    for (const kind of TREE_KINDS) {
      for (let lod = 0; lod < TREE_LODS; lod++) expect(tris.has(`${kind}/${lod}/0`)).toBe(true);
      expect(tris.get(`${kind}/0/0`)).toBeLessThanOrEqual(1500);
      expect(tris.get(`${kind}/1/0`)).toBeLessThanOrEqual(450);
      expect(tris.get(`${kind}/2/0`)).toBeLessThanOrEqual(300);
      expect(tris.get(`${kind}/0/0`)).toBeGreaterThan(tris.get(`${kind}/1/0`));
      expect(tris.get(`${kind}/1/0`)).toBeGreaterThan(tris.get(`${kind}/2/0`));
    }
  });

  it('질감은 webp 한 장이다', () => {
    expect(json.images).toHaveLength(1);
    expect(json.extensionsUsed).toContain('EXT_texture_webp');
  });
});

describe('town-props.glb 예산', () => {
  const file = new URL('../../../public/models/town-props.glb', import.meta.url);
  const json = glbJson(file);

  it('1.5MB 이하', () => {
    expect(statSync(file).size).toBeLessThanOrEqual(1.5 * 1024 * 1024);
  });

  it('개체 이름이 PROP_PARTS 와 같고 정점 색 4칸이 있으며 질감이 없다', () => {
    const names = json.nodes.map((n) => n.name).sort();
    expect(names).toEqual([...PROP_PARTS].sort());
    for (const node of json.nodes) {
      const prim = json.meshes[node.mesh].primitives[0];
      expect(json.accessors[prim.attributes.COLOR_0].type).toBe('VEC4');
      expect(prim.attributes.TEXCOORD_0).toBeUndefined();
    }
    expect(json.images ?? []).toHaveLength(0);
  });

  it('삼각형 수가 예산 안이다(가로등 400, 신호등 500, 자동차 1200 이하)', () => {
    const limit = { lamp: 400, signal_red: 500, signal_green: 500, car_sedan: 1200, car_suv: 1200 };
    for (const node of json.nodes) {
      const prim = json.meshes[node.mesh].primitives[0];
      expect(json.accessors[prim.indices].count / 3).toBeLessThanOrEqual(limit[node.name]);
    }
  });
});
