// Athletes and the crowd. The athlete is the skinned body of public/models/people (a fine mesh with
// the modelled arms of arms.js near the camera, a coarse mesh with its own arms beyond LOD_DISTANCE)
// posed by bodyrig.js; the crowd is a handful of instanced figures from crowd.glb. While a model
// loads, or if it fails, people are drawn from a few instanced primitives (sphere, cylinder) with
// one colour per instance, as before.
import {
  Bone,
  Color,
  CylinderGeometry,
  DetachedBindMode,
  Euler,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  Vector3,
} from 'three';
import library from '../../art/materials/materials.json';
import { blend, lerp } from '../race/pose.js';
import { ThreeArms, armPose, modelFrame, rigMeshOf } from './arms.js';
import { FIT, planAthlete } from './bodyplan.js';
import { bodyRig, poseBody, posedPoint } from './bodyrig.js';
import { worldPoint } from './equipment.js';
import { flatMaterial, skinMaterial, tintFor } from './skin.js';

// Closer than this to the camera a person uses the fine shapes (metres).
export const LOD_DISTANCE = 8;

const SHAPES = {
  sphere: {
    fine: () => new SphereGeometry(0.5, 10, 7),
    coarse: () => new SphereGeometry(0.5, 6, 4),
  },
  cylinder: {
    fine: () => new CylinderGeometry(0.5, 0.5, 1, 8, 1),
    coarse: () => new CylinderGeometry(0.5, 0.5, 1, 5, 1),
  },
};
const CAPACITY = { sphere: 48, cylinder: 128 };

export const TONES = {
  skin: new Color(library.materials.skin_medium.color),
  top: new Color('#4a4d52'),
  shorts: new Color('#1e1e1e'),
  shoe: new Color('#2b2b2b'),
  band: new Color('#ffed00'),
  crowd: new Color('#33353a'),
  crowdTop: [
    new Color('#2c3036'),
    new Color('#3a3430'),
    new Color('#262b33'),
    new Color('#35383d'),
  ],
};

const UP = new Vector3(0, 1, 0),
  dummy = new Object3D(),
  euler = new Euler(),
  dir = new Vector3(),
  quat = new Quaternion();

// The supporters: two rows behind the barriers on either side of the finish straight.
const CROWD_SHIRTS = ['#2c3036', '#3a3430', '#d9d9d6', '#ffed00', '#5b6068', '#262b33', '#7a4a3a'];
const CROWD_SEXES = ['male', 'female'];

export function crowdLayout() {
  const figures = [];
  for (const side of [-1, 1])
    for (let row = 0; row < 2; row++)
      for (let k = 0; k < 7; k++) {
        const n = figures.length,
          jitter = Math.sin(n * 12.9898) * 0.5 + 0.5;
        figures.push({
          x: 40 + side * (4.3 + row * 0.85 + jitter * 0.25),
          z: -11.4 - k * 2.05 - row * 0.9 - jitter * 0.5,
          // Facing the lane and a little towards the runners coming down it.
          yaw: -side * (Math.PI / 2) + side * 0.3 + (jitter - 0.5) * 0.4,
          scale: 0.94 + ((n * 7) % 5) * 0.03,
          sex: CROWD_SEXES[n % 2],
          shirt: new Color(CROWD_SHIRTS[(n * 3 + row) % CROWD_SHIRTS.length]),
          skin: tintFor(['light', 'medium', 'tan', 'deep', 'medium', 'dark'][n % 6]),
          phase: jitter * 6.28,
        });
      }
  return figures;
}

export class People {
  constructor(scene, onReady = () => {}, assets = null) {
    this.scene = scene;
    this.onReady = onReady;
    this.assets = assets;
    this.bodies = new Map();
    this.armLayer = assets ? new ThreeArms(scene, assets, onReady) : null;
    this.figures = crowdLayout();
    this.crowdMeshes = null;
    if (assets) this.loadCrowd();
    const material = new MeshStandardMaterial({ roughness: 0.7, metalness: 0 });
    this.meshes = {};
    for (const [shape, makers] of Object.entries(SHAPES))
      for (const lod of ['fine', 'coarse']) {
        const mesh = new InstancedMesh(makers[lod](), material, CAPACITY[shape]);
        mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(CAPACITY[shape] * 3), 3);
        mesh.castShadow = true;
        mesh.frustumCulled = false;
        mesh.count = 0;
        scene.add(mesh);
        this.meshes[`${shape}/${lod}`] = mesh;
      }
  }
  begin() {
    for (const mesh of Object.values(this.meshes)) mesh.count = 0;
    for (const entry of this.bodies.values())
      if (entry.ready) entry.fine.visible = entry.coarse.visible = false;
    this.armLayer?.hide();
    if (this.crowdMeshes) for (const mesh of this.crowdMeshes.values()) mesh.count = 0;
  }
  end() {
    for (const mesh of Object.values(this.meshes)) {
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
    }
    if (this.crowdMeshes)
      for (const mesh of this.crowdMeshes.values()) {
        mesh.visible = mesh.count > 0;
        mesh.instanceMatrix.needsUpdate = true;
        mesh.geometry.getAttribute('aShirt').needsUpdate = true;
        mesh.geometry.getAttribute('aSkin').needsUpdate = true;
      }
  }
  // ---- the modelled athlete -------------------------------------------------------------------
  loadBody(sex) {
    if (this.bodies.has(sex)) return this.bodies.get(sex);
    const entry = { ready: false };
    this.bodies.set(sex, entry);
    this.assets?.loadPeople(sex).then((gltf) => {
      if (!gltf) return;
      this.buildBody(entry, gltf);
      this.onReady();
    });
    return entry;
  }
  buildBody(entry, gltf) {
    const parsed = rigMeshOf(gltf),
      rig = bodyRig(parsed.nodes, parsed.skin),
      bones = rig.names.map(() => new Bone()),
      skeleton = new Skeleton(
        bones,
        bones.map(() => new Matrix4()),
      ),
      meshes = {};
    gltf.scene.traverse((node) => {
      if (node.isSkinnedMesh) meshes[node.name.endsWith('_coarse') ? 'coarse' : 'fine'] = node;
    });
    const fine = new SkinnedMesh(
        meshes.fine.geometry,
        skinMaterial({ map: meshes.fine.material.map, normalMap: meshes.fine.material.normalMap }),
      ),
      coarse = new SkinnedMesh(meshes.coarse.geometry, flatMaterial());
    // As in arms.js: the skin matrices are finished (posed global * inverse bind), so the bones
    // carry them as world matrices and every bind pose is the identity.
    for (const mesh of [fine, coarse]) {
      mesh.bindMode = DetachedBindMode;
      mesh.bind(skeleton, new Matrix4());
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.scale.setScalar(FIT);
      this.scene.add(mesh);
    }
    Object.assign(entry, {
      rig,
      bones,
      fine,
      coarse,
      skin: new Float32Array(rig.count * 16),
      ready: true,
    });
  }
  // Draws the partner from a pose; false while the model loads (the caller draws primitives).
  body(pose, index, t, sex, lod) {
    const entry = this.loadBody(sex);
    if (!entry.ready) return false;
    const frame = modelFrame(pose.root, pose.yaw),
      place = (v) => frame.toModel(worldPoint(pose, v)).map((c) => c / FIT),
      plan = planAthlete(pose, index, t, place),
      { rig, skin } = entry;
    poseBody(rig, { ...plan, arms: lod === 'coarse' ? plan.arms : null }, skin);
    entry.bones.forEach((bone, i) => bone.matrixWorld.fromArray(skin, i * 16));
    const shown = lod === 'coarse' ? entry.coarse : entry.fine;
    shown.position.set(pose.root[0], pose.root[1], pose.root[2]);
    shown.rotation.y = frame.turn;
    shown.visible = true;
    if (lod === 'fine') {
      // The modelled arms hang off the body's own shoulders.
      const shoulders = ['L', 'R'].map((side) =>
        frame.toWorld(posedPoint(rig, skin, 'chest', rig.head(`arm_${side}`)).map((c) => c * FIT)),
      );
      if (!this.armLayer?.draw(sex, armPose(pose, null, { shoulders }))) this.arms(pose, lod);
    }
    return true;
  }
  push(key, color) {
    const mesh = this.meshes[key];
    if (mesh.count >= CAPACITY[key.split('/')[0]]) return;
    mesh.setMatrixAt(mesh.count, dummy.matrix);
    color.toArray(mesh.instanceColor.array, mesh.count * 3);
    mesh.count++;
  }
  // An ellipsoid with the given diameters, turned by yaw then pitch.
  ball(lod, c, size, color, yaw = 0, pitch = 0) {
    dummy.position.set(c[0], c[1], c[2]);
    dummy.rotation.copy(euler.set(pitch, yaw, 0, 'YXZ'));
    dummy.scale.set(size[0], size[1], size[2]);
    dummy.updateMatrix();
    this.push(`sphere/${lod}`, color);
  }
  // A cylinder of the given diameter from a to b.
  rod(lod, a, b, width, color) {
    dir.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const length = dir.length() || 1e-4;
    dummy.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    dummy.quaternion.copy(quat.setFromUnitVectors(UP, dir.normalize()));
    dummy.scale.set(width, length, width);
    dummy.updateMatrix();
    this.push(`cylinder/${lod}`, color);
  }
  lodFor(camera, p) {
    return Math.hypot(camera.position.x - p[0], camera.position.z - p[2]) < LOD_DISTANCE
      ? 'fine'
      : 'coarse';
  }
  // The supporters behind the finish straight; their arms go up while the finish is on.
  crowdDrawn(t, cheering, camera) {
    for (const side of [-1, 1])
      for (let j = 0; j < 4; j++) {
        const x = 40 + side * (3.25 + (j % 2) * 0.15),
          z = -16 - j * 4.2,
          y = 1.35,
          lod = this.lodFor(camera, [x, 0, z]),
          top = TONES.crowdTop[(j + (side > 0 ? 2 : 0)) % TONES.crowdTop.length];
        this.ball(lod, [x, 1.78, z], [0.27, 0.3, 0.27], TONES.skin);
        this.rod(lod, [x, 0.95, z], [x, 1.55, z], 0.3, top);
        for (const leg of [-1, 1])
          this.rod(lod, [x + leg * 0.1, 0.97, z], [x + leg * 0.15, 0.1, z], 0.12, TONES.crowd);
        const wave = cheering ? Math.sin(t * 7 + j) * 0.1 : 0;
        for (const arm of [-1, 1]) {
          const hand = [
              x + arm * (cheering ? 0.34 + wave : 0.34),
              cheering ? 2.13 + wave : 1.36,
              z - 0.12,
            ],
            elbow = [x + arm * 0.3, cheering ? 1.82 : 1.12, z];
          this.rod(lod, [x + arm * 0.14, y + 0.16, z], elbow, 0.09, top);
          this.rod(lod, elbow, hand, 0.075, TONES.skin);
          this.ball(lod, hand, [0.09, 0.13, 0.075], TONES.skin);
        }
      }
  }
  // Arms drawn from the pose targets, for the teammate (the player has the modelled arms).
  arms(pose, lod) {
    for (let j = 0; j < 2; j++) {
      const side = j === 0 ? -1 : 1,
        local = pose.hands[j],
        hand = worldPoint(pose, local),
        shoulder = worldPoint(pose, [side * 0.25, pose.shoulderY, 0.1]),
        elbow = worldPoint(pose, [
          side * 0.39,
          lerp(pose.shoulderY, local[1], 0.58) - 0.14,
          lerp(0.1, local[2], 0.47) + 0.09,
        ]);
      this.rod(lod, shoulder, elbow, 0.13, TONES.top);
      this.ball(lod, elbow, [0.13, 0.13, 0.13], TONES.skin);
      this.rod(lod, elbow, hand, 0.105, TONES.skin);
      this.rod(lod, blend(elbow, hand, 0.74), blend(elbow, hand, 0.86), 0.125, TONES.band);
      this.ball(lod, hand, [0.13, 0.17, 0.075], TONES.skin, pose.yaw);
    }
  }
  // The partner in doubles: head, torso, legs and arms posed from the same numbers as the player.
  athleteDrawn(pose, index, t, sex, camera) {
    const pt = (v) => worldPoint(pose, v),
      lod = this.lodFor(camera, pose.root),
      y = pose.eye[1],
      low = !pose.run && index === 3 ? pose.action || 0 : 0,
      row = !pose.run && index === 4 && !pose.watching,
      hipY = row ? 0.52 : Math.max(0.22, y - 0.84),
      hipZ = low ? 0.65 : 0.1;
    this.ball(
      lod,
      pt([0, y + 0.015, 0]),
      [sex === 'female' ? 0.25 : 0.28, 0.3, 0.26],
      TONES.skin,
      pose.yaw,
      pose.pitch,
    );
    this.rod(
      lod,
      pt([0, hipY, hipZ]),
      pt([0, pose.shoulderY, 0.1]),
      sex === 'female' ? 0.29 : 0.34,
      TONES.top,
    );
    const stride =
      pose.run || pose.following || ([1, 3, 5, 6].includes(index) && !pose.watching)
        ? Math.sin(t * (index === 6 ? 3.9 : 5.4)) * 0.38
        : 0;
    for (const side of [-1, 1]) {
      const foot = pt([
          side * 0.13,
          row ? 0.35 : Math.max(0.07, low * 0.02),
          row ? -1.0 : hipZ + side * stride + (low ? 0.4 : 0),
        ]),
        knee = pt([
          side * 0.14,
          Math.max(0.15, hipY * 0.52) + (row ? 0.18 : 0),
          hipZ - 0.12 + (row ? -0.5 : side * stride * 0.55),
        ]);
      this.rod(lod, pt([side * 0.1, hipY, hipZ]), knee, 0.14, TONES.shorts);
      this.rod(lod, knee, foot, 0.11, TONES.skin);
      this.ball(lod, foot, [0.14, 0.1, 0.27], TONES.shoe, pose.yaw);
    }
    this.arms(pose, lod);
  }
  athlete(pose, index, t, sex, camera) {
    if (!this.body(pose, index, t, sex, this.lodFor(camera, pose.root)))
      this.athleteDrawn(pose, index, t, sex, camera);
  }
  // ---- the crowd --------------------------------------------------------------------------------
  loadCrowd() {
    this.assets.loadPeople('crowd').then((gltf) => {
      if (!gltf) return;
      this.crowdMeshes = new Map();
      gltf.scene.traverse((node) => {
        if (!node.isMesh) return;
        const capacity = this.figures.length,
          geometry = node.geometry;
        geometry.setAttribute(
          'aShirt',
          new InstancedBufferAttribute(new Float32Array(capacity * 3), 3),
        );
        geometry.setAttribute(
          'aSkin',
          new InstancedBufferAttribute(new Float32Array(capacity * 3), 3),
        );
        const mesh = new InstancedMesh(geometry, this.crowdMaterial(), capacity);
        mesh.castShadow = true;
        mesh.frustumCulled = false;
        mesh.count = 0;
        this.scene.add(mesh);
        this.crowdMeshes.set(node.name.replace('crowd_', ''), mesh);
      });
      this.onReady();
    });
  }
  crowdMaterial() {
    this.flatCrowd ??= flatMaterial({ instanced: true });
    return this.flatCrowd;
  }
  // The supporters behind the finish straight; their arms go up while the finish is on.
  crowd(t, cheering, camera) {
    if (!this.crowdMeshes) return this.crowdDrawn(t, cheering, camera);
    for (const f of this.figures) {
      const pose = !cheering ? 'idle' : Math.floor(t * 3.2 + f.phase) % 2 ? 'cheerA' : 'cheerB',
        mesh = this.crowdMeshes.get(`${f.sex}_${pose}`);
      if (!mesh) continue;
      const hop = cheering ? Math.abs(Math.sin(t * 5.5 + f.phase)) * 0.07 : 0;
      dummy.position.set(f.x, hop, f.z);
      dummy.rotation.set(0, f.yaw, 0);
      dummy.scale.setScalar(f.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(mesh.count, dummy.matrix);
      f.shirt.toArray(mesh.geometry.getAttribute('aShirt').array, mesh.count * 3);
      f.skin.toArray(mesh.geometry.getAttribute('aSkin').array, mesh.count * 3);
      mesh.count++;
    }
  }
}
