// 선수(플레이어) 모델. athlete.glb 대신 people 처럼 정점 색과 이름 붙은 뼈로 만든다.
//
// const player = createPlayer(look)    // look 은 look.js 참고. 없으면 검은 반팔, 검은 반바지, 짧은 머리, 남자 체형
// scene.add(player.scene)              // GLTF 의 scene 과 같은 자리다. createRig(player.scene) 이 그대로 돈다
// applyLook(player, newLook)           // 색은 그대로 바꿔 끼우고, 머리 모양이 다르면 메시만 바꾼다
//
// 뼈 이름과 휴식 방향이 athlete.glb 와 같아서 포즈 코드(pose*.js)를 고치지 않는다(rest.js).
// 성별이 바뀌면 뼈 길이가 달라지므로 applyLook 이 rigChanged: true 를 돌려준다. 그때는 createRig 를 다시 불러야 한다.
import * as THREE from 'three';
import { TRI_BUDGET, buildPlayerGeometry, snapshotWorld } from './body.js';
import { SEX_PRESETS, normalizeLook, rigKey, shapeKey } from './look.js';
import { BONE_NAMES, buildBones, poseArmsDown, reshapeBones, restoreRest } from './rest.js';

export { TRI_BUDGET };
export { DEFAULT_LOOK, HAIR_STYLES, SEXES, normalizeLook } from './look.js';

// 묶는 자세에서 팔이 몸에서 벌어진 각도(도). 겨드랑이가 좁아지지 않을 만큼 벌린다.
const BIND_ARM_OUT = 9;

// 팔을 내린 자세로 월드 값을 뜨고 바로 휴식(T 포즈)으로 되돌린다.
function bindWorld(group, bones) {
  const saved = poseArmsDown(bones, (BIND_ARM_OUT * Math.PI) / 180);
  group.updateMatrixWorld(true);
  const world = snapshotWorld(bones);
  return { world, saved };
}

export function createPlayer(look) {
  const L = normalizeLook(look);
  const rig = buildBones(SEX_PRESETS[L.sex].rig);
  const group = new THREE.Group();
  group.name = 'player';
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
    metalness: 0,
  });
  const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), material);
  mesh.name = 'player-body';
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.add(rig.root);
  group.add(mesh);
  group.updateMatrixWorld(true);

  const player = {
    kind: 'player',
    scene: group,
    mesh,
    bones: rig.bones,
    look: L,
    world: null,
    triangles: 0,
    vertices: 0,
  };
  rebuild(player, true);
  return player;
}

// 메시를 새로 만든다. 묶는 자세에서 뼈대를 묶고 휴식으로 돌려놓는다.
function rebuild(player, bindSkeleton) {
  const { mesh, scene, bones } = player;
  // 포즈로 움직인 뒤에도 같은 자리에서 묶도록 휴식으로 되돌려 놓고 시작한다
  reshapeBones(bones, SEX_PRESETS[player.look.sex].rig);
  const { world, saved } = bindWorld(scene, bones);
  player.world = world;
  const kit = buildPlayerGeometry(player.look, world);
  const geo = kit.build();
  const old = mesh.geometry;
  mesh.geometry = geo;
  old.dispose();
  player.triangles = kit.triangles;
  player.vertices = kit.vertices;
  if (bindSkeleton) {
    const skeleton = new THREE.Skeleton(BONE_NAMES.map((n) => bones[n]));
    mesh.bind(skeleton, mesh.matrixWorld);
  }
  restoreRest(saved);
  scene.updateMatrixWorld(true);
}

// look 을 바꾼다. 같은 모양이면 정점 색만 덮어쓰고(메시와 뼈 그대로), 머리 모양이 바뀌면 메시만 바꾼다.
// 성별이 바뀌면 뼈대부터 다시 잡는다(돌려주는 rigChanged 가 true 면 createRig 를 다시 부른다).
export function applyLook(player, look) {
  const next = normalizeLook(look);
  const prev = player.look;
  if (rigKey(next) !== rigKey(prev)) {
    player.look = next;
    rebuild(player, true);
    return { rigChanged: true, regenerated: true };
  }
  if (shapeKey(next) !== shapeKey(prev)) {
    player.look = next;
    rebuild(player, false);
    return { rigChanged: false, regenerated: true };
  }
  // 색만 다르다: 같은 순서로 다시 짠 색 칸만 복사한다(메시, 뼈, 묶음은 그대로)
  const kit = buildPlayerGeometry(next, player.world);
  const fresh = kit.build();
  const dst = player.mesh.geometry.getAttribute('color');
  const src = fresh.getAttribute('color');
  if (dst.count !== src.count) {
    fresh.dispose();
    player.look = next;
    rebuild(player, false);
    return { rigChanged: false, regenerated: true };
  }
  dst.array.set(src.array);
  dst.needsUpdate = true;
  fresh.dispose();
  player.look = next;
  return { rigChanged: false, regenerated: false };
}

export function disposePlayer(player) {
  player.mesh.geometry.dispose();
  player.mesh.material.dispose();
  player.mesh.skeleton?.dispose();
  player.scene.removeFromParent();
}
