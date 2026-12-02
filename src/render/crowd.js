// The spectators on the stands beside the finish straight. One instanced figure per sex and level of
// detail (public/models/crowd, built by art/p4-crowd/01_crowd.py), animated in the vertex shader:
// the arms swing about the shoulder and elbow pivots the model carries, the body sways and hops.
// Every spectator has its own shirt, trousers or shorts, sleeve, hair, skin tone, height and build.
//
// Cost: each figure is culled on its own, drawn at 480 triangles near the camera and 150 beyond,
// never casts a shadow (the old crowd was drawn again in the shadow pass) and takes the stand's
// shadow and a cheap height and row occlusion instead. The file loads after the first frames.
import {
  BufferAttribute,
  Color,
  Frustum,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Object3D,
  Sphere,
  Vector3,
} from 'three';
import { noPrepare } from './prepare.js';
import { tintFor } from './skin.js';

// Where the stands stand (shared with boards.js): two blocks mirrored about the finish straight.
export const STAND = {
  x: 40, // centre of the lane
  front: 5.2, // distance from the lane centre to the foot of the stand
  tier: 0.9, // depth of a tread
  rise: 0.42, // height of a riser
  tiers: 3,
  length: 2.4, // one module
  modules: 8,
  z: -20, // centre of the run of modules
};

const SHIRTS = [
  '#2c3036',
  '#d9d9d6',
  '#5b6068',
  '#7a4a3a',
  '#a33b32',
  '#2f5f8a',
  '#2f7a6b',
  '#c9722e',
  '#6a4c93',
  '#8a8d91',
  '#d8c9b4',
  '#262b33',
  '#3d6d4f',
  '#b9506a',
  '#e6e6e2',
  '#3b4e7a',
];
const PANTS = ['#1f2227', '#2f3a4a', '#4a4036', '#6b6e73', '#26292e', '#3b4a5e', '#5a4c3c'];
const HAIR = [
  '#14100d',
  '#2a1d16',
  '#4a2f1f',
  '#6b4a2a',
  '#b08a4e',
  '#8a8a88',
  '#7a3b22',
  '#d8c08a',
];
const TONES = ['light', 'medium', 'tan', 'deep', 'medium', 'dark', 'light', 'tan'];
const FAR_FROM = 12.5; // beyond this distance a spectator is drawn with the coarse mesh
const NEAR_TO = 10.5; // and returns to the fine one inside this
const DRAW_TO = 48; // the fog has taken nearly everything past here
const LOAD_AFTER = 1200;

const rand = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const dummy = new Object3D(),
  frustum = new Frustum(),
  sphere = new Sphere(),
  projView = new Matrix4(),
  tmp = new Vector3();

// The spectators: deterministic, so the same people stand in the same places every run.
export function crowdLayout() {
  const out = [];
  let seat = 0;
  for (const side of [-1, 1])
    for (let m = 0; m < STAND.modules; m++)
      for (let k = 0; k < STAND.tiers; k++)
        for (let j = 0; j < 3; j++) {
          const n = seat++,
            r = (i) => rand(n * 11 + i);
          if (r(0) < 0.1) continue; // empty seats
          const zc = STAND.z + (m - (STAND.modules - 1) / 2) * STAND.length,
            dz = (j - 1) * 0.8 + (k % 2) * 0.4 + (r(1) - 0.5) * 0.24,
            height = r(2) < 0.07 ? 0.78 + r(3) * 0.08 : 0.93 + r(3) * 0.15,
            build = height < 0.9 ? height : 0.9 + r(4) * 0.22;
          out.push({
            x: STAND.x + side * (STAND.front + STAND.tier * (k + 0.5) + (r(5) - 0.5) * 0.14),
            y: STAND.rise * (k + 1),
            z: zc + dz,
            // Facing the lane, a little towards the runners coming down it.
            yaw: -side * (Math.PI / 2) + side * (0.1 + r(6) * 0.5),
            sx: build,
            sy: height,
            sex: r(7) < 0.5 ? 'male' : 'female',
            shirt: new Color(SHIRTS[Math.floor(r(8) * SHIRTS.length)]),
            sleeve: r(9) < 0.3 ? 0.9 : 0,
            pants: new Color(PANTS[Math.floor(r(10) * PANTS.length)]),
            shorts: r(11) < 0.28 ? 0.42 : 2,
            hair: new Color(HAIR[Math.floor(r(12) * HAIR.length)]),
            skin: tintFor(TONES[Math.floor(r(13) * TONES.length)]),
            phase: r(14),
            style: Math.floor(r(15) * 4),
            rnd: r(16),
            ao: 1 - k * 0.1,
            near: true,
          });
        }
  return out;
}

const COMMON = /* glsl */ `
attribute vec4 aArms;
attribute vec2 aAlong;
attribute vec4 aShirt;
attribute vec4 aPants;
attribute vec3 aSkin;
attribute vec3 aHair;
attribute vec4 aAnim;
uniform float uTime;
uniform float uCheer;
uniform vec3 uShoulder;
uniform vec3 uElbow;
varying vec4 vShirt;
varying vec4 vPants;
varying vec3 vSkin;
varying vec3 vHair;
varying vec2 vAlong;
varying float vAo;
vec2 rot2(vec2 p, float a) {
  float c = cos(a), s = sin(a);
  return vec2(c * p.x - s * p.y, s * p.x + c * p.y);
}
// Two bone blend: the shoulder turns the whole arm by phi, the elbow the forearm by a further psi
// (both about the forward axis, the right arm mirrored).
void armPose(inout vec3 p, inout vec3 n, float aw, float fw, float sgn, float phi, float psi) {
  if (aw + fw < 0.001) return;
  vec3 S = vec3(sgn * uShoulder.x, uShoulder.y, uShoulder.z);
  vec3 E = vec3(sgn * uElbow.x, uElbow.y, uElbow.z);
  float a1 = sgn * phi, a2 = sgn * psi;
  vec3 q = p - S;
  vec3 p1 = S + vec3(rot2(q.xy, a1), q.z);
  vec3 e = E - S;
  vec3 E1 = S + vec3(rot2(e.xy, a1), e.z);
  vec3 r = p1 - E1;
  vec3 p2 = E1 + vec3(rot2(r.xy, a2), r.z);
  vec3 n1 = vec3(rot2(n.xy, a1), n.z);
  vec3 n2 = vec3(rot2(n1.xy, a2), n1.z);
  vec3 p0 = p, n0 = n;
  p = p0 + aw * (p1 - p0) + fw * (p2 - p0);
  n = normalize(n0 + aw * (n1 - n0) + fw * (n2 - n0));
}
`;

// The pose, run in place of the normal and position set up of the vertex shader.
const POSE = /* glsl */ `
vec3 objectNormal = vec3(normal);
vec3 apos = position;
{
  // each spectator joins in at their own level of excitement: about a third at rest, all at the line
  float raise = smoothstep(0.0, 0.22, uCheer * 1.5 - aAnim.z * 1.2);
  float w = uTime * (5.2 + aAnim.z * 2.2) + aAnim.x * 6.2831;
  float sw = sin(w), sw2 = sin(w * 0.5 + 1.7);
  float sway = 0.06 + 0.04 * sin(uTime * 1.3 + aAnim.x * 20.0);
  float phiL = sway, psiL = 0.1, phiR = sway, psiR = 0.1;
  float up = 2.45 + 0.1 * sw;
  float style = aAnim.y;
  if (style < 0.5) {
    // both arms high, waving
    phiL = mix(sway, up, raise);
    phiR = mix(sway, up + 0.1 * sw2, raise);
    psiL = mix(0.1, 0.5 * sw, raise);
    psiR = mix(0.1, -0.5 * sw2, raise);
  } else if (style < 1.5) {
    // one arm up and waving, the other half raised
    float left = step(0.5, aAnim.x);
    float hi = mix(sway, up, raise), lo = mix(sway, 0.55, raise * 0.7);
    phiL = mix(lo, hi, left);
    phiR = mix(hi, lo, left);
    psiL = mix(0.1, 0.6 * sw, raise * left);
    psiR = mix(0.1, 0.6 * sw, raise * (1.0 - left));
  } else if (style < 2.5) {
    // fists pumping, one after the other
    float a = max(sin(w * 0.6), 0.0), b = max(-sin(w * 0.6), 0.0);
    phiL = mix(sway, 1.45 + 0.9 * a, raise);
    phiR = mix(sway, 1.45 + 0.9 * b, raise);
    psiL = mix(0.1, 1.1 - 0.5 * a, raise);
    psiR = mix(0.1, 1.1 - 0.5 * b, raise);
  } else {
    // clapping overhead
    float c = 0.5 + 0.5 * sin(w * 1.6);
    phiL = mix(sway, 2.3 + 0.25 * c, raise);
    phiR = phiL;
    psiL = mix(0.1, 0.1 + 0.55 * c, raise);
    psiR = psiL;
  }
  armPose(apos, objectNormal, aArms.x, aArms.y, 1.0, phiL, psiL);
  armPose(apos, objectNormal, aArms.z, aArms.w, -1.0, phiR, psiR);
  // the body: sways on the spot and, when the crowd is up, hops
  float hop = raise * (0.5 + 0.5 * sin(w * 1.1)) * 0.05;
  float lean = sin(w * 0.55) * 0.03 * (0.3 + raise);
  float h = smoothstep(0.7, 1.55, position.y);
  apos.x += lean * h;
  apos.y += hop;
}
vShirt = aShirt;
vPants = aPants;
vSkin = aSkin;
vHair = aHair;
vAlong = aAlong;
vAo = aAnim.w * mix(0.6, 1.0, smoothstep(0.05, 1.15, position.y));
`;

const SKIN_BASE = 'vec3(0.527, 0.246, 0.130)'; // the linear skin_medium the figures are painted with
const PAINT = /* glsl */ `
float code = vColor.a;
float isSkin = step(0.9, code);
float isShirt = step(0.7, code) * (1.0 - isSkin);
float isPants = step(0.5, code) * (1.0 - isSkin) * (1.0 - isShirt);
float isHair = step(0.3, code) * (1.0 - isSkin) * (1.0 - isShirt) * (1.0 - isPants);
float longSleeve = isSkin * step(0.0, vAlong.x) * step(vAlong.x, vShirt.a);
float bareLeg = isPants * step(0.0, vAlong.y) * step(vPants.a, vAlong.y);
float skinMix = clamp(isSkin * (1.0 - longSleeve) + bareLeg, 0.0, 1.0);
float shirtMix = max(isShirt, longSleeve);
float pantsMix = isPants * (1.0 - bareLeg);
float rest = clamp(1.0 - skinMix - shirtMix - pantsMix - isHair, 0.0, 1.0);
// the hand is a blunt wedge at close range: a darker line at the wrist and a lighter, warmer palm and
// back of the hand set it off from the forearm, so it reads as a hand and not as the end of a stick
float handT = smoothstep(1.0, 1.12, vAlong.x) * step(0.0, vAlong.x);
float wristLine = (1.0 - smoothstep(0.0, 0.14, abs(vAlong.x - 1.0))) * step(0.0, vAlong.x);
vec3 handTone = mix(vec3(1.0), vec3(1.4, 1.15, 1.0), handT) * (1.0 - 0.45 * wristLine);
vec3 painted = skinMix * ${SKIN_BASE} * vSkin * handTone + shirtMix * vShirt.rgb + pantsMix * vPants.rgb
  + isHair * vHair + rest * vColor.rgb;
diffuseColor.rgb *= painted * vAo;
`;

function crowdMaterial(pivots) {
  const material = new MeshStandardMaterial({ roughness: 0.85, metalness: 0, vertexColors: true }),
    uniforms = {
      uTime: { value: 0 },
      uCheer: { value: 0.3 },
      uShoulder: { value: new Vector3(...pivots.slice(0, 3)) },
      uElbow: { value: new Vector3(...pivots.slice(3, 6)) },
    };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${COMMON}`)
      .replace('#include <beginnormal_vertex>', POSE)
      .replace('#include <begin_vertex>', 'vec3 transformed = apos;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec4 vShirt;\nvarying vec4 vPants;\nvarying vec3 vSkin;\nvarying vec3 vHair;\nvarying vec2 vAlong;\nvarying float vAo;`,
      )
      .replace('#include <color_fragment>', PAINT)
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.92, 0.6, skinMix);',
      );
  };
  material.customProgramCacheKey = () => 'crowd-pose-v2';
  material.uniformsRef = uniforms;
  return material;
}

// glTF names its second and third texture sets uv1 and uv2; the figure keeps animation data there
// (left arm and forearm weight, right arm and forearm weight, position along the arm and the leg).
function prepare(geometry) {
  const uv = geometry.getAttribute('uv'),
    uv1 = geometry.getAttribute('uv1'),
    uv2 = geometry.getAttribute('uv2'),
    n = uv.count,
    arms = new Float32Array(n * 4),
    along = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    arms.set([uv.getX(i), uv.getY(i), uv1.getX(i), uv1.getY(i)], i * 4);
    along.set([uv2.getX(i), uv2.getY(i)], i * 2);
  }
  geometry.setAttribute('aArms', new BufferAttribute(arms, 4));
  geometry.setAttribute('aAlong', new BufferAttribute(along, 2));
  for (const name of ['uv', 'uv1', 'uv2']) geometry.deleteAttribute(name);
}

export class Crowd {
  // `prepare(objects)` compiles the shaders of built, not yet added objects off the first frame.
  constructor(scene, assets, onChange = () => {}, prepare = noPrepare) {
    this.scene = scene;
    this.assets = assets;
    this.onChange = onChange;
    this.prepare = prepare;
    this.figures = crowdLayout();
    this.meshes = null;
    this.cheer = 0.3;
    this.last = 0;
    this.shown = 0;
    this.freeze = null; // seconds, to hold the animation still (tests, screenshots)
    this.timer = 0;
    if (import.meta.env?.DEV) window.__crowd = this;
    if (assets) setTimeout(() => this.load(), LOAD_AFTER);
  }
  async load() {
    let gltf;
    try {
      gltf = await this.assets.loader.loadAsync('/models/crowd/crowd.glb');
    } catch (error) {
      console.error('crowd failed to load', error);
      return;
    }
    const meshes = new Map(),
      materials = new Map(),
      capacity = { male: 0, female: 0 };
    for (const f of this.figures) capacity[f.sex]++;
    gltf.scene.traverse((node) => {
      if (!node.isMesh) return;
      const [, sex, lod] = node.name.split('_'),
        pivots = node.userData.pivots || node.parent?.userData?.pivots;
      if (!materials.has(sex)) materials.set(sex, crowdMaterial(pivots));
      const geometry = node.geometry,
        cap = capacity[sex],
        attr = (name, size) => {
          const a = new InstancedBufferAttribute(new Float32Array(cap * size), size);
          geometry.setAttribute(name, a);
          return a;
        };
      prepare(geometry);
      attr('aShirt', 4);
      attr('aPants', 4);
      attr('aSkin', 3);
      attr('aHair', 3);
      attr('aAnim', 4);
      const mesh = new InstancedMesh(geometry, materials.get(sex), cap);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.visible = false;
      meshes.set(`${sex}/${lod}`, mesh);
    });
    // Hidden meshes are skipped by the shader precompile only when they are not in the scene; they
    // join the scene once their programs are linked.
    await this.prepare([...meshes.values()]);
    for (const mesh of meshes.values()) this.scene.add(mesh);
    this.materials = [...materials.values()];
    this.meshes = meshes;
    this.onChange();
  }
  // Culls and sorts the spectators into the instanced meshes, and moves the animation clock on.
  update(camera, cheering, now = performance.now() / 1000) {
    if (!this.meshes) return;
    const t = this.freeze ?? now,
      dt = Math.min(0.25, Math.max(0, now - this.last));
    this.last = now;
    this.cheer += ((cheering ? 1 : 0.3) - this.cheer) * (1 - Math.exp(-dt * 2.2));
    for (const m of this.materials) {
      m.uniformsRef.uTime.value = t;
      m.uniformsRef.uCheer.value = this.cheer;
    }
    camera.updateMatrixWorld();
    projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projView);
    for (const mesh of this.meshes.values()) mesh.count = 0;
    let shown = 0;
    for (const f of this.figures) {
      sphere.center.set(f.x, f.y + 0.95 * f.sy, f.z);
      sphere.radius = 1.5 * f.sy;
      if (!frustum.intersectsSphere(sphere)) continue;
      const d = tmp.set(f.x, f.y, f.z).distanceTo(camera.position);
      if (d > DRAW_TO) continue;
      if (f.near && d > FAR_FROM) f.near = false;
      else if (!f.near && d < NEAR_TO) f.near = true;
      const mesh = this.meshes.get(`${f.sex}/${f.near ? 'near' : 'far'}`);
      if (!mesh) continue;
      const i = mesh.count++,
        g = mesh.geometry;
      dummy.position.set(f.x, f.y, f.z);
      dummy.rotation.set(0, f.yaw, 0);
      dummy.scale.set(f.sx, f.sy, f.sx);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      f.shirt.toArray(g.getAttribute('aShirt').array, i * 4);
      g.getAttribute('aShirt').array[i * 4 + 3] = f.sleeve;
      f.pants.toArray(g.getAttribute('aPants').array, i * 4);
      g.getAttribute('aPants').array[i * 4 + 3] = f.shorts;
      f.skin.toArray(g.getAttribute('aSkin').array, i * 3);
      f.hair.toArray(g.getAttribute('aHair').array, i * 3);
      g.getAttribute('aAnim').array.set([f.phase, f.style, f.rnd, f.ao], i * 4);
      shown++;
    }
    for (const mesh of this.meshes.values()) {
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      const g = mesh.geometry;
      for (const name of ['aShirt', 'aPants', 'aSkin', 'aHair', 'aAnim'])
        g.getAttribute(name).needsUpdate = true;
    }
    this.shown = shown;
    this.ambient(shown > 0);
  }
  // While the race is on the renderer draws every frame anyway. Standing still in front of the
  // stands it would not, so the crowd asks for a frame about ten times a second.
  ambient(on) {
    if (on && !this.timer) this.timer = setInterval(() => this.onChange(), 100);
    else if (!on && this.timer) {
      clearInterval(this.timer);
      this.timer = 0;
    }
  }
}
