// 사람 한 명을 값(spec)으로 만든다. 스킨 메시 하나(드로우콜 하나)에 뼈대를 붙여 돌려준다.
//
// const p = buildPerson(THREE, spec)  // spec 은 src/data/people.js 의 PEOPLE 항목
// scene.add(p.group);                 // group.position 으로 자리를 옮기고 group.rotation.y 로 돌린다(+Z 가 정면)
// p.update(dt, { anim: 'walk', speed: 1.3, talk: 0.8 })  // 매 프레임
//
// pose 값(모두 선택)
//   anim   'idle' | 'walk' | registerPose 로 등록한 이름 (바뀌면 0.25초 섞인다)
//   speed  걷는 속도 m/s. 걸음 위상은 이 속도에 맞춰 스스로 돌아 발이 땅에서 미끄러지지 않는다
//   talk   0~1 말하는 정도(입, 고개, 손짓)
//   wave   0~1 손 흔드는 정도
//   blink  false 면 눈을 깜빡이지 않는다
// 뼈 이름(p.rig): root pelvis spine chest neck head eyes mouth clavicle{L,R} shoulder{L,R} elbow{L,R} wrist{L,R}
//   fingers{L,R} hip{L,R} knee{L,R} ankle{L,R}. 오른쪽(R)이 캐릭터의 오른쪽이고 왼쪽(L)이 +X 다.
import { PARENTS, bodyDims } from './dims.js';
import { createKit } from './mesh-kit.js';
import { buildBody } from './body.js';
import { buildHead } from './face.js';
import { BASE_POSES, PoseBuf, blendBufs, talkLayer, waveLayer, walkRate } from './poses.js';
import { smooth01 } from './dims.js';

export const BONE_NAMES = Object.keys(PARENTS);
const FADE = 0.25;
export const TRI_BUDGET = 3000;

export function buildPerson(THREE, spec, opt = {}) {
  const d = bodyDims(spec);
  const J = d.joints;

  // 뼈대. 로컬 위치는 관절 사이 거리이고 회전은 모두 0 이 기준 자세다.
  const bones = {};
  const rest = {};
  for (const name of BONE_NAMES) {
    const b = new THREE.Bone();
    b.name = name;
    const parent = PARENTS[name];
    const p = J[name];
    const pp = parent ? J[parent] : [0, 0, 0];
    rest[name] = [p[0] - pp[0], p[1] - pp[1], p[2] - pp[2]];
    b.position.set(...rest[name]);
    if (parent) bones[parent].add(b);
    bones[name] = b;
  }

  // 삼각형 예산(3000)을 넘으면 몸통 분할을 줄여 다시 만든다
  let kit;
  for (const seg of [{}, { segTorso: 10, segLeg: 7 }, { segTorso: 9, segLeg: 6, segArm: 6 }]) {
    kit = createKit(THREE, BONE_NAMES);
    buildBody(THREE, kit, spec, d, { ...opt, ...seg });
    buildHead(THREE, kit, spec, d);
    if (kit.triangles <= TRI_BUDGET || opt.segTorso) break;
  }
  const geo = kit.build();

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
    metalness: 0,
  });
  const mesh = new THREE.SkinnedMesh(geo, material);
  mesh.name = `person-${spec.id}`;
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.add(bones.root);
  const group = new THREE.Group();
  group.name = spec.id;
  group.add(mesh);
  group.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(BONE_NAMES.map((n) => bones[n]));
  mesh.bind(skeleton, mesh.matrixWorld);

  // ---- 갱신 ----
  const st = {
    t: 0,
    phase: 0,
    anim: 'idle',
    fade: 1,
    blinkIn: 1.5 + (hash(spec.id) % 7) * 0.4,
    blinkT: 0,
  };
  const seed = (hash(spec.id) % 628) / 100;
  const cur = new PoseBuf();
  const tmp = new PoseBuf();
  const from = new PoseBuf();
  const mix = new PoseBuf();

  function update(dt, pose = {}) {
    const anim = pose.anim ?? 'idle';
    const speed = pose.speed ?? 0;
    st.t += dt;
    st.phase = (st.phase + walkRate(speed, d, spec.gait) * dt) % 1;
    // 눈 깜빡임(0.14초 감았다 뜬다)
    st.blinkIn -= dt;
    if (st.blinkIn <= 0) {
      st.blinkT = 0.14;
      st.blinkIn = 2.4 + ((hash(spec.id) + Math.floor(st.t * 3.7)) % 5) * 0.7;
    }
    let blink = 0;
    if (st.blinkT > 0) {
      st.blinkT -= dt;
      blink = Math.sin((Math.max(0, st.blinkT) / 0.14) * Math.PI);
    }
    if (pose.blink === false) blink = 0;

    const ctx = {
      t: st.t,
      dt,
      d,
      phase: st.phase,
      speed,
      gait: spec.gait,
      u: pose.u ?? 0,
      talk: pose.talk ?? 0,
      wave: pose.wave ?? 0,
      blink,
      seed,
    };
    const fn = BASE_POSES[anim] ?? BASE_POSES.idle;
    tmp.clear();
    fn(tmp, ctx);
    LAYERS.forEach((l) => l(tmp, ctx));

    if (anim !== st.anim) {
      blendBufs(cur, cur, 0, from);
      st.anim = anim;
      st.fade = 0;
    }
    let out = tmp;
    if (st.fade < 1) {
      st.fade = Math.min(1, st.fade + dt / FADE);
      out = blendBufs(from, tmp, smooth01(st.fade), mix);
    }
    apply(out);
    blendBufs(out, out, 0, cur);
  }

  function apply(buf) {
    for (const name of BONE_NAMES) {
      const b = bones[name];
      const r = buf.rot.get(name);
      const p = buf.pos.get(name);
      const s = buf.scl.get(name);
      if (r) b.rotation.set(r[0], r[1], r[2]);
      else b.rotation.set(0, 0, 0);
      const o = rest[name];
      if (p) b.position.set(o[0] + p[0], o[1] + p[1], o[2] + p[2]);
      else b.position.set(o[0], o[1], o[2]);
      if (s) b.scale.set(s[0], s[1], s[2]);
      else b.scale.set(1, 1, 1);
    }
  }

  update(0, { anim: 'idle' });
  group.updateMatrixWorld(true);

  return {
    kind: 'person',
    spec,
    group,
    mesh,
    rig: { ...bones, bones, skeleton, joints: J },
    dims: d,
    update,
    get triangles() {
      return kit.triangles;
    },
    get vertices() {
      return kit.vertices;
    },
  };
}

// 말하기와 손 흔들기는 어떤 기본 동작 위에도 얹는다
const LAYERS = [talkLayer, waveLayer];

function hash(s) {
  let h = 7;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}
