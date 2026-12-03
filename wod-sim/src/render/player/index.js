// 선수(플레이어) 모델. athlete.glb(Quaternius Superhero Male, CC0) 위에 피부색, 머리카락, 옷 껍질을 얹는다.
//
// await loadPlayerBase(url, hairUrl)   // 한 번만 읽는다. 읽은 GLB 를 틀로 두고 선수마다 복제한다
// const player = createPlayer(look)    // 동기. look 은 look.js 참고. 틀을 읽기 전에 부르면 던진다
// scene.add(player.scene)              // GLTF 의 scene 과 같은 자리다. createRig(player.scene) 이 그대로 돈다
// applyLook(player, newLook)           // 색은 덧칠하고, 옷 모양이나 머리 모양이 바뀌면 그 메시만 바꾼다
//
// 몸은 GLB 의 Body 를 그대로 쓰고(재질만 복제해 피부색 셰이더를 단다, skin.js),
// 옷은 몸 삼각형을 떠서 부풀린 껍질이라 같은 뼈대에 묶인다(garments.js).
// 머리카락은 같은 Quaternius 팩의 머리카락 GLB(hair.glb, scripts/blender/prep_hair.py 로 구움)를 Head 뼈의 자식 메시로 붙인다.
// 여자도 같은 몸에 머리카락과 얼굴 그림자 보정만 다르다. 뼈대는 늘 같아서 applyLook 의 rigChanged 는 항상 false 다.
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { loadModel } from '../scene.js';
import { ZONE, anatomyOf, buildClothes, cutKey, paintClothes } from './garments.js';
import { normalizeLook } from './look.js';
import { setSkin, setupSkinMaterial } from './skin.js';
import { smoothNormals } from './shell.js';

export { DEFAULT_LOOK, HAIR_STYLES, SEXES, normalizeLook } from './look.js';

let base = null; // 읽은 틀: { scene, body, source, anatomy, headInverse, hairScene, clothes, hair }
let loading = null;

// 틀을 읽어 둔다. 여러 번 불러도 한 번만 읽는다. 몸을 읽지 못하면 null, 머리카락만 못 읽으면 머리 없이 돈다.
export function loadPlayerBase(url, hairUrl) {
  if (!loading) {
    loading = Promise.all([loadModel(url), hairUrl ? loadModel(hairUrl) : null]).then(
      ([gltf, hair]) => {
        if (gltf) base = prepareBase(gltf.scene, hair?.scene ?? null);
        return base;
      },
    );
  }
  return loading;
}

// 미리보기처럼 main 보다 먼저 틀이 필요한 쪽이 쓴다. 이미 읽는 중이면 그 약속을 같이 기다린다.
export function ensurePlayerBase() {
  return loadPlayerBase(
    new URL('../../../public/models/athlete.glb', import.meta.url).href,
    new URL('../../../public/models/hair.glb', import.meta.url).href,
  );
}

export function playerBaseReady() {
  return !!base;
}

function prepareBase(scene, hairScene) {
  scene.updateMatrixWorld(true);
  let body = null;
  scene.traverse((o) => {
    if (
      o.isSkinnedMesh &&
      (!body || o.geometry.attributes.position.count > body.geometry.attributes.position.count)
    )
      body = o;
  });
  const skeleton = body.skeleton;
  // 묶는 자세 기준 값은 boneInverses 에서 뽑는다(스킨이 쓰는 값 그대로). 몸 메시 로컬 좌표다.
  const bindInv = body.bindMatrixInverse;
  const rest = (name) => {
    const i = skeleton.bones.findIndex((b) => b.name === name);
    return new THREE.Vector3()
      .setFromMatrixPosition(skeleton.boneInverses[i].clone().invert())
      .applyMatrix4(bindInv)
      .toArray();
  };
  const names = [
    'pelvis',
    'calf_l',
    'calf_r',
    'foot_l',
    'foot_r',
    'upperarm_l',
    'lowerarm_l',
    'hand_l',
    'neck_01',
    'Head',
  ];
  const at = {};
  for (const n of names) at[n] = rest(n);
  const anatomy = anatomyOf(at);
  anatomy.headY = at.Head[1];
  anatomy.headZ = at.Head[2];

  const g = body.geometry;
  const pos = g.attributes.position;
  const count = pos.count;
  const position = new Float32Array(count * 3);
  const rawNormal = new Float32Array(count * 3);
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    position[i * 3] = pos.getX(i);
    position[i * 3 + 1] = pos.getY(i);
    position[i * 3 + 2] = pos.getZ(i);
    rawNormal[i * 3] = g.attributes.normal.getX(i);
    rawNormal[i * 3 + 1] = g.attributes.normal.getY(i);
    rawNormal[i * 3 + 2] = g.attributes.normal.getZ(i);
    for (let k = 0; k < 4; k++) {
      skinIndex[i * 4 + k] = g.attributes.skinIndex.getComponent(i, k);
      skinWeight[i * 4 + k] = g.attributes.skinWeight.getComponent(i, k);
    }
  }
  const idx = g.index;
  const index = new Uint32Array(idx.count);
  for (let i = 0; i < idx.count; i++) index[i] = idx.getX(i);
  const source = {
    position,
    normal: smoothNormals(position, rawNormal),
    skinIndex,
    skinWeight,
    index,
  };

  const headIdx = skeleton.bones.findIndex((b) => b.name === 'Head');
  // 묶는 자세의 월드 좌표 -> Head 뼈 로컬 좌표. 머리카락 GLB 는 같은 월드 좌표로 구워져 있다.
  const headInverse = skeleton.boneInverses[headIdx].clone();

  return {
    scene,
    body,
    source,
    anatomy,
    headInverse,
    hairScene,
    clothes: new Map(),
    hair: new Map(),
  };
}

// ---- 옷 ----
function clothesKit(cut) {
  const key = cutKey(cut);
  let kit = base.clothes.get(key);
  if (!kit) {
    kit = buildClothes(base.source, base.anatomy, cut);
    kit.shared = {
      position: new THREE.BufferAttribute(kit.position, 3),
      normal: new THREE.BufferAttribute(kit.normal, 3),
      skinIndex: new THREE.BufferAttribute(kit.skinIndex, 4),
      skinWeight: new THREE.BufferAttribute(kit.skinWeight, 4),
      index: new THREE.BufferAttribute(kit.index, 1),
    };
    base.clothes.set(key, kit);
  }
  return kit;
}

const lin = (hex) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

function paletteOf(L) {
  return {
    [ZONE.TOP]: lin(L.top.color),
    [ZONE.TOP_TRIM]: lin(L.top.accent),
    [ZONE.BOTTOM]: lin(L.bottom.color),
    [ZONE.BOTTOM_TRIM]: lin(L.bottom.accent),
    [ZONE.SHOE]: lin(L.shoes.color),
    [ZONE.SOLE]: lin(L.shoes.sole),
  };
}

function makeClothesGeometry(kit, L) {
  const geo = new THREE.BufferGeometry();
  const s = kit.shared;
  geo.setAttribute('position', s.position);
  geo.setAttribute('normal', s.normal);
  geo.setAttribute('skinIndex', s.skinIndex);
  geo.setAttribute('skinWeight', s.skinWeight);
  geo.setIndex(s.index);
  geo.setAttribute('color', new THREE.BufferAttribute(paintClothes(kit.zone, paletteOf(L)), 3));
  return geo;
}

// ---- 머리카락 ----
// 머리 모양마다 한 번만 만든다. 꼭짓점은 Head 뼈 로컬로 옮겨 두고 선수끼리 같이 쓴다.
function hairKit(style) {
  let kit = base.hair.get(style);
  if (kit !== undefined) return kit;
  kit = null;
  let src = null;
  base.hairScene?.traverse((o) => {
    if (o.isMesh && o.name === `Hair_${style}`) src = o;
  });
  if (src) {
    const g = src.geometry;
    const m = base.headInverse;
    const normalM = new THREE.Matrix3().setFromMatrix4(m);
    const pos = g.attributes.position;
    const nor = g.attributes.normal;
    const position = new Float32Array(pos.count * 3);
    const normal = new Float32Array(pos.count * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m);
      position.set([v.x, v.y, v.z], i * 3);
      v.fromBufferAttribute(nor, i).applyMatrix3(normalM).normalize();
      normal.set([v.x, v.y, v.z], i * 3);
    }
    kit = {
      position: new THREE.BufferAttribute(position, 3),
      normal: new THREE.BufferAttribute(normal, 3),
      uv: g.attributes.uv,
      index: g.index,
      map: src.material.map,
    };
  }
  base.hair.set(style, kit);
  return kit;
}

function attachHair(player, style) {
  if (player.hair) {
    player.hair.removeFromParent();
    player.hair.geometry.dispose();
    player.hair = null;
  }
  const kit = hairKit(style);
  if (!kit) return;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', kit.position);
  geo.setAttribute('normal', kit.normal);
  geo.setAttribute('uv', kit.uv);
  geo.setIndex(kit.index);
  player.hairMaterial.map = kit.map;
  const mesh = new THREE.Mesh(geo, player.hairMaterial);
  mesh.name = 'player-hair';
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  player.bones.Head.add(mesh);
  player.hair = mesh;
}

function attachClothes(player, L) {
  const kit = clothesKit(L);
  const old = player.clothes;
  const mesh = new THREE.SkinnedMesh(makeClothesGeometry(kit, L), player.clothesMaterial);
  mesh.name = 'player-clothes';
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const body = player.body;
  mesh.position.copy(body.position);
  mesh.quaternion.copy(body.quaternion);
  mesh.scale.copy(body.scale);
  body.parent.add(mesh);
  mesh.bind(body.skeleton, body.bindMatrix);
  if (old) {
    old.removeFromParent();
    old.geometry.dispose();
  }
  player.clothes = mesh;
  player.clothesKey = cutKey(L);
}

function stats(player) {
  let tris = 0;
  let verts = 0;
  player.scene.traverse((o) => {
    if (!o.isMesh) return;
    tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
    verts += o.geometry.attributes.position.count;
  });
  player.triangles = tris;
  player.vertices = verts;
}

export function createPlayer(look) {
  if (!base) throw new Error('[player] loadPlayerBase 를 먼저 기다려야 한다');
  const L = normalizeLook(look);
  const scene = cloneSkinned(base.scene);
  scene.name = 'player';
  let body = null;
  const bones = {};
  scene.traverse((o) => {
    if (o.isBone) bones[o.name] = o;
    if (o.isSkinnedMesh && o.name === base.body.name) body = o;
  });
  // 몸 재질만 복제해 피부색 셰이더를 단다(텍스처는 선수끼리 같이 쓴다)
  const bodyMaterial = body.material.clone();
  setupSkinMaterial(bodyMaterial);
  body.material = bodyMaterial;
  body.frustumCulled = false;
  const clothesMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.85,
    metalness: 0,
  });
  // 텍스처는 회색 줄기 무늬라 재질 색을 곱해 머리 색을 낸다. 속이 비치는 단면이 있어 양면이다.
  const hairMaterial = new THREE.MeshStandardMaterial({
    color: L.hair.color,
    roughness: 0.7,
    metalness: 0,
    side: THREE.DoubleSide,
  });

  const player = {
    kind: 'player',
    scene,
    mesh: body,
    body,
    bones,
    look: L,
    bodyMaterial,
    clothesMaterial,
    hairMaterial,
    clothes: null,
    clothesKey: '',
    hair: null,
    triangles: 0,
    vertices: 0,
  };
  setSkin(bodyMaterial, L.skin, L.sex === 'female');
  attachClothes(player, L);
  attachHair(player, L.hair.style);
  stats(player);
  return player;
}

// look 을 바꾼다. 옷 모양(소매, 바지 길이)이 같으면 정점 색만 덧칠하고, 머리 모양이 바뀌면 머리 메시만 바꾼다.
export function applyLook(player, look) {
  const next = normalizeLook(look);
  const prev = player.look;
  let regenerated = false;
  player.look = next;
  if (next.sex !== prev.sex || next.skin !== prev.skin)
    setSkin(player.bodyMaterial, next.skin, next.sex === 'female');
  if (cutKey(next) !== player.clothesKey) {
    attachClothes(player, next);
    regenerated = true;
  } else {
    const kit = clothesKit(next);
    const color = player.clothes.geometry.getAttribute('color');
    color.array.set(paintClothes(kit.zone, paletteOf(next)));
    color.needsUpdate = true;
  }
  player.hairMaterial.color.set(next.hair.color);
  if (next.hair.style !== prev.hair.style) {
    attachHair(player, next.hair.style);
    regenerated = true;
  }
  if (regenerated) stats(player);
  return { rigChanged: false, regenerated };
}

// 틀과 나눠 쓰는 지오메트리(몸)와 텍스처는 건드리지 않는다. 선수 몫의 재질, 옷과 머리 지오메트리, 뼈 텍스처만 버린다.
export function disposePlayer(player) {
  player.clothes?.geometry.dispose();
  player.hair?.geometry.dispose();
  player.bodyMaterial.dispose();
  player.clothesMaterial.dispose();
  player.hairMaterial.dispose();
  player.body.skeleton?.dispose();
  player.scene.removeFromParent();
}
