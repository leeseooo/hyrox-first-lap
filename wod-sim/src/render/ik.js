import { Quaternion, Vector3 } from 'three';

// 뼈 두 마디(팔, 다리) IK. 렌더 쪽에서만 쓰고, 코어는 이것을 모른다.
// 뼈 객체는 THREE.Object3D 면 된다(시험에서는 맨 뼈대로 쓴다).

const tmpQ = new Quaternion();
const tmpQ2 = new Quaternion();
const tmpV = new Vector3();

function worldPos(o, out) {
  o.updateWorldMatrix(true, false);
  return out.setFromMatrixPosition(o.matrixWorld);
}

// bone 의 자식 쪽 끝(childPos)이 월드 방향 dir 을 향하도록 bone 을 돌린다. 비틀림은 건드리지 않는다.
function aimBone(bone, childPos, dir) {
  const from = worldPos(bone, new Vector3());
  const cur = childPos.clone().sub(from).normalize();
  const want = dir.clone().normalize();
  if (cur.lengthSq() === 0 || want.lengthSq() === 0) return;
  const delta = tmpQ.setFromUnitVectors(cur, want);
  bone.updateWorldMatrix(true, false);
  const world = bone.getWorldQuaternion(tmpQ2).premultiply(delta);
  if (bone.parent) {
    bone.parent.updateWorldMatrix(true, false);
    const parentWorld = bone.parent.getWorldQuaternion(new Quaternion());
    bone.quaternion.copy(parentWorld.invert().multiply(world));
  } else {
    bone.quaternion.copy(world);
  }
  bone.updateMatrixWorld(true);
}

// a(어깨, 고관절) - b(팔꿈치, 무릎) - c(손목, 발목) 를 target 에 닿게 한다.
// pole 은 b 가 향할 방향(월드 벡터, 길이는 무관). 닿지 못하면 최대한 뻗는다.
// 돌려주는 값은 도달 오차(m).
export function solveTwoBone(a, b, c, target, pole) {
  a.updateWorldMatrix(true, true);
  const A = worldPos(a, new Vector3());
  const B = worldPos(b, new Vector3());
  const C = worldPos(c, new Vector3());
  const l1 = A.distanceTo(B);
  const l2 = B.distanceTo(C);

  const toT = target.clone().sub(A);
  const reach = Math.min(Math.max(toT.length(), Math.abs(l1 - l2) + 1e-4), l1 + l2 - 1e-4);
  const dir = toT.normalize();

  // 극 방향에서 dir 성분을 빼서 팔꿈치가 꺾일 쪽을 정한다.
  const side = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir)));
  if (side.lengthSq() < 1e-8) side.set(0, 0, 1).sub(dir.clone().multiplyScalar(dir.z));
  side.normalize();

  const cosA = (l1 * l1 + reach * reach - l2 * l2) / (2 * l1 * reach);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const mid = A.clone()
    .add(dir.clone().multiplyScalar(l1 * cosA))
    .add(side.multiplyScalar(l1 * sinA));

  aimBone(a, B, mid.clone().sub(A));
  const B2 = worldPos(b, new Vector3());
  const C2 = worldPos(c, new Vector3());
  aimBone(b, C2, tmpV.copy(A).add(dir.clone().multiplyScalar(reach)).sub(B2));
  return worldPos(c, new Vector3()).distanceTo(target);
}

export { aimBone };
