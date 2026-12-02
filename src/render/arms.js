// First-person arms for the three.js renderer. The two-bone IK, grip curl and hold solving stay in
// src/race/rig.js; this adapter only feeds the skin matrices it returns into a SkinnedMesh.
import {
  Bone,
  BufferAttribute,
  BufferGeometry,
  DetachedBindMode,
  Float32BufferAttribute,
  Matrix4,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
} from 'three';
import { lerp } from '../race/pose.js';
import { armRig, compactSkin, poseArms, vec } from '../race/rig.js';
import { worldPoint } from './equipment.js';
import { skinMaterial } from './skin.js';

const floats = (attribute) => {
  const out = new Float32Array(attribute.count * attribute.itemSize);
  for (let i = 0; i < attribute.count; i++)
    for (let k = 0; k < attribute.itemSize; k++)
      out[i * attribute.itemSize + k] = attribute.getComponent(i, k);
  return out;
};

// The mesh, skeleton and image of a loaded arms GLB in the layout rig.js reads (same fields as
// the v1 readSkinnedMesh).
export function rigMeshOf(gltf) {
  let skinned = null;
  gltf.scene.traverse((node) => {
    if (node.isSkinnedMesh && !skinned) skinned = node;
  });
  if (!skinned) throw new Error('No skinned mesh in the arms model');
  const json = gltf.parser.json,
    geometry = skinned.geometry,
    { skeleton } = skinned,
    parents = new Array(json.nodes.length).fill(-1);
  json.nodes.forEach((n, i) => (n.children || []).forEach((c) => (parents[c] = i)));
  const skin = json.skins[json.nodes.find((n) => n.skin !== undefined).skin],
    inverseBind = new Float32Array(skeleton.boneInverses.length * 16);
  skeleton.boneInverses.forEach((m, i) => m.toArray(inverseBind, i * 16));
  return {
    positions: floats(geometry.getAttribute('position')),
    normals: floats(geometry.getAttribute('normal')),
    uvs: geometry.getAttribute('uv') ? floats(geometry.getAttribute('uv')) : null,
    colors: geometry.getAttribute('color') ? floats(geometry.getAttribute('color')) : null,
    colorSize: geometry.getAttribute('color')?.itemSize || 3,
    joints: Uint16Array.from(geometry.getAttribute('skinIndex').array),
    weights: floats(geometry.getAttribute('skinWeight')),
    indices: Uint32Array.from(geometry.index.array),
    nodes: json.nodes.map((n, i) => ({
      name: n.name || `node${i}`,
      parent: parents[i],
      translation: n.translation || [0, 0, 0],
      rotation: n.rotation || [0, 0, 0, 1],
      scale: n.scale || [1, 1, 1],
    })),
    skin: { joints: skin.joints, inverseBind },
    map: skinned.material.map,
    normalMap: skinned.material.normalMap,
  };
}

// Which way the left palm faces in the athlete's own frame (x right, y up, -z ahead).
const PALMS = [
  [0.7, -0.7, 0.2],
  [0.2, 0, -1],
  [0.6, -0.8, 0],
  [0, -1, 0],
  [0, -1, 0.2],
  [1, 0, 0],
  [0.4, 0.3, -0.85],
  // Facing the ball between the hands, as when holding it, so letting go does not turn the hands.
  [0.9, 0.3, -0.15],
];
// How tightly the hands close per station: handles and bells are gripped, pushes stay open.
const GRIPS = [0.85, 0.15, 0.85, 0.1, 0.85, 0.9, 0.6, 0.25];
export function gripFor(pose) {
  if (pose.celebrating) return 0.1;
  if (pose.run || pose.travel || pose.watching) return 0.45;
  return GRIPS[pose.index] ?? 0.45;
}
export function palmFor(pose) {
  if (pose.celebrating) return [0.3, 0, -1];
  if (pose.run || pose.travel || pose.watching) return [1, -0.2, 0];
  return PALMS[pose.index] || [1, -0.2, 0];
}

const SIDES = [-1, 1];

// What ThreeArms.draw takes for a pose: shoulders, elbows, hands and palms in world space (index 0
// is the left arm). extra overrides fields, e.g. shoulders that follow a body, a skin tone.
export function armPose(pose, holds = null, extra = {}) {
  const palm = palmFor(pose),
    c = Math.cos(pose.yaw),
    s = Math.sin(pose.yaw),
    turn = (d) => [d[0] * c + d[2] * s, d[1], -d[0] * s + d[2] * c];
  return {
    root: pose.root,
    yaw: pose.yaw,
    shoulders: SIDES.map((side) => worldPoint(pose, [side * 0.22, pose.shoulderY, 0.1])),
    elbows: SIDES.map((side, j) =>
      worldPoint(pose, [
        side * 0.42,
        lerp(pose.shoulderY, pose.hands[j][1], 0.58) - 0.14,
        lerp(0.1, pose.hands[j][2], 0.47) + 0.12,
      ]),
    ),
    hands: SIDES.map((_, j) => worldPoint(pose, pose.hands[j])),
    palms: SIDES.map((side) => turn([-side * palm[0], palm[1], palm[2]])),
    grip: gripFor(pose),
    holds,
    ...extra,
  };
}

// The model faces +z with its left side on +x; a person at root looking along yaw faces -z at
// yaw 0, so the model is turned by yaw + PI about its root.
export function modelFrame(root, yaw) {
  const turn = yaw + Math.PI,
    c = Math.cos(turn),
    s = Math.sin(turn),
    dirToModel = (d) => [d[0] * c - d[2] * s, d[1], d[0] * s + d[2] * c],
    dirToWorld = (d) => [d[0] * c + d[2] * s, d[1], -d[0] * s + d[2] * c];
  return {
    turn,
    dirToModel,
    dirToWorld,
    toModel: (p) => dirToModel([p[0] - root[0], p[1] - root[1], p[2] - root[2]]),
    toWorld: (p) => vec.add(root, dirToWorld(p)),
  };
}

export class ThreeArms {
  constructor(scene, assets, onReady = () => {}) {
    this.scene = scene;
    this.assets = assets;
    this.onReady = onReady;
    this.entries = new Map();
    this.reached = [];
    this.handles = [];
  }
  // Starts loading the arms of one sex; draw() reports false until they are ready.
  load(sex) {
    if (this.entries.has(sex)) return this.entries.get(sex);
    const entry = { ready: false };
    this.entries.set(sex, entry);
    this.assets.loadArms(sex).then((gltf) => {
      if (!gltf) return;
      this.build(entry, gltf);
      this.onReady();
    });
    return entry;
  }
  build(entry, gltf) {
    const mesh = compactSkin(rigMeshOf(gltf)),
      rig = armRig(mesh),
      geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(mesh.positions, 3));
    geometry.setAttribute('normal', new Float32BufferAttribute(mesh.normals, 3));
    if (mesh.uvs) geometry.setAttribute('uv', new Float32BufferAttribute(mesh.uvs, 2));
    geometry.setAttribute('skinIndex', new Uint16BufferAttribute(Uint16Array.from(mesh.joints), 4));
    geometry.setAttribute('skinWeight', new Float32BufferAttribute(mesh.weights, 4));
    geometry.setIndex(new BufferAttribute(mesh.indices, 1));
    // COLOR_0 = (skin mask, roughness): the tone is picked per draw, see skin.js.
    geometry.setAttribute(
      'color',
      new Float32BufferAttribute(
        mesh.colors || new Float32Array((mesh.positions.length / 3) * 3).fill(1),
        mesh.colors ? mesh.colorSize : 3,
      ),
    );
    const material = skinMaterial({ map: mesh.map, normalMap: mesh.normalMap }),
      bones = mesh.skin.joints.map(() => new Bone()),
      skinned = new SkinnedMesh(geometry, material);
    // The IK returns finished skin matrices (posed global * inverse bind) in model space, so the
    // bones carry them as their world matrices and every bind pose is the identity.
    skinned.bindMode = DetachedBindMode;
    skinned.bind(
      new Skeleton(
        bones,
        bones.map(() => new Matrix4()),
      ),
      new Matrix4(),
    );
    skinned.castShadow = true;
    // The bounds come from the bind pose, not from where the arms are posed to.
    skinned.frustumCulled = false;
    skinned.visible = false;
    this.scene.add(skinned);
    Object.assign(entry, { mesh, rig, skinned, bones, material, ready: true });
  }
  hide() {
    for (const entry of this.entries.values()) if (entry.ready) entry.skinned.visible = false;
  }
  // pose: { root, yaw, shoulders, elbows, hands, palms, grip, holds?, tone? } in world space (index 0 =
  // left arm), exactly what AthleteArms.draw takes. Returns false while the arms load.
  draw(sex, pose) {
    const entry = this.load(sex);
    this.hide();
    if (!entry.ready) return false;
    // The model faces +z with its left hand on +x; the player looks down -z with the left hand on -x.
    const { turn, toModel, dirToModel, dirToWorld, toWorld } = modelFrame(pose.root, pose.yaw);
    const targets = [0, 1].map((j) => ({
      shoulder: toModel(pose.shoulders[j]),
      elbow: toModel(pose.elbows[j]),
      hand: toModel(pose.hands[j]),
      palm: vec.normalize(dirToModel(pose.palms[j])),
      grip: pose.grip,
      hold: pose.holds?.[j] && {
        ...pose.holds[j],
        point: toModel(pose.holds[j].point),
        axis: pose.holds[j].axis && dirToModel(pose.holds[j].axis),
      },
    }));
    const reached = [],
      handles = [],
      skin = poseArms(entry.rig, entry.mesh, targets, reached, handles);
    // Where the held points (or palms) landed and how the handles lie in the fists, so equipment
    // can sit in the hands.
    this.reached = reached.map(toWorld);
    this.handles = handles.map((d) => d && dirToWorld(d));
    entry.material.setTone(pose.tone);
    entry.material.setShirt?.(pose.shirt ?? null);
    entry.skinned.castShadow = pose.shadow !== false;
    entry.bones.forEach((bone, i) => bone.matrixWorld.fromArray(skin, i * 16));
    entry.skinned.position.set(pose.root[0], pose.root[1], pose.root[2]);
    entry.skinned.rotation.y = turn;
    entry.skinned.visible = true;
    return true;
  }
}
