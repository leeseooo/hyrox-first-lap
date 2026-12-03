// 강아지(스탠더드 푸들 풍) 한 마리를 값(spec)으로 만든다. 사람과 같은 방식으로 스킨 메시 하나에 뼈대를 붙여 돌려준다.
//
// const dog = buildDog(THREE, spec)  // spec 은 src/data/people.js 의 DOG
// scene.add(dog.group);
// dog.update(dt, { anim: 'walk', speed: 0.8, wag: 0.8, pant: 0 })
//
// pose 값(모두 선택)
//   anim   'idle' | 'walk' | 'sit' (바뀌면 부드럽게 섞인다)
//   speed  걷는 속도 m/s. 걸음 위상이 이 속도에 맞춰 돌아 발이 미끄러지지 않는다
//   wag    0~1 꼬리 흔들기. 안 주면 서 있을 때 0.25, 앉으면 0.5, 걸으면 0.4
//   pant   0~1 입 벌리고 헐떡이기
//   lookYaw, lookPitch  고개를 몸 방향 기준 좌우로 돌린 각과 위로 든 각(rad). 목과 머리가 나눠 받는다
// 뼈 이름(dog.rig): root body neck head jaw earL earR tail0 tail1 tail2
//   legFL elbowFL pawFL legFR elbowFR pawFR legBL hockBL pawBL legBR hockBR pawBR
// 좌표: +Y 위, +Z 앞, +X 가 개의 왼쪽. spec.size 는 어깨 높이(m)다.
// 털은 흰색과 살짝 짙은 흰색 덩어리를 겹쳐 곱슬 질감을 낸다(그림 파일 없이 정점 색만 쓴다).
import { createKit, chainWeights } from './mesh-kit.js';
import { makeColors } from './colors.js';
import { clamp01, lerp, smooth01 } from './dims.js';

export const DOG_BONES = [
  'root',
  'body',
  'neck',
  'head',
  'jaw',
  'earL',
  'earR',
  'tail0',
  'tail1',
  'tail2',
  'legFL',
  'elbowFL',
  'pawFL',
  'legFR',
  'elbowFR',
  'pawFR',
  'legBL',
  'hockBL',
  'pawBL',
  'legBR',
  'hockBR',
  'pawBR',
];
export const DOG_TRI_BUDGET = 4000;

const TAU = Math.PI * 2;

// 어깨 높이 1 기준 관절 위치
const J1 = {
  root: [0, 0, 0],
  body: [0, 0.55, -0.28],
  neck: [0, 0.98, 0.36],
  head: [0, 1.28, 0.56],
  jaw: [0, 1.22, 0.6],
  earL: [0.12, 1.35, 0.55],
  earR: [-0.12, 1.35, 0.55],
  tail0: [0, 1.0, -0.52],
  tail1: [0, 1.1, -0.6],
  tail2: [0, 1.21, -0.65],
};
for (const [s, x] of [
  ['L', 0.13],
  ['R', -0.13],
]) {
  J1[`legF${s}`] = [x, 0.86, 0.36];
  J1[`elbowF${s}`] = [x, 0.44, 0.36];
  J1[`pawF${s}`] = [x, 0.05, 0.38];
  J1[`legB${s}`] = [x * 1.08, 0.88, -0.34];
  J1[`hockB${s}`] = [x * 1.08, 0.44, -0.42];
  J1[`pawB${s}`] = [x * 1.08, 0.05, -0.4];
}
const PARENT = {
  root: null,
  body: 'root',
  neck: 'body',
  head: 'neck',
  jaw: 'head',
  earL: 'head',
  earR: 'head',
  tail0: 'body',
  tail1: 'tail0',
  tail2: 'tail1',
};
for (const s of ['L', 'R']) {
  PARENT[`legF${s}`] = 'body';
  PARENT[`elbowF${s}`] = `legF${s}`;
  PARENT[`pawF${s}`] = `elbowF${s}`;
  PARENT[`legB${s}`] = 'body';
  PARENT[`hockB${s}`] = `legB${s}`;
  PARENT[`pawB${s}`] = `hockB${s}`;
}

export function dogJoints(size) {
  const J = {};
  for (const k of Object.keys(J1)) J[k] = J1[k].map((v) => v * size);
  return J;
}

export function buildDog(THREE, spec, opt = {}) {
  const S = spec.size ?? 0.36;
  const J = dogJoints(S);
  const { col, shade } = makeColors(THREE);
  const fur = col(spec.fur ?? 0xf6f3ec);
  const fur2 = col(spec.furShade ?? 0xe3ddd0);
  const furB = shade(fur, 0.93);
  const dark = col(spec.nose ?? 0x1a1414);
  const eyeC = col(spec.eye ?? 0x120d0c);
  const tongueC = col(spec.tongue ?? 0xe98a94);
  const P = (name, dx = 0, dy = 0, dz = 0) => [
    J[name][0] + dx * S,
    J[name][1] + dy * S,
    J[name][2] + dz * S,
  ];

  const bones = {};
  const rest = {};
  for (const name of DOG_BONES) {
    const b = new THREE.Bone();
    b.name = name;
    const parent = PARENT[name];
    const pp = parent ? J[parent] : [0, 0, 0];
    rest[name] = [J[name][0] - pp[0], J[name][1] - pp[1], J[name][2] - pp[2]];
    b.position.set(...rest[name]);
    if (parent) bones[parent].add(b);
    bones[name] = b;
  }

  const kit = createKit(THREE, DOG_BONES);
  const budget = opt.clumps ?? 1;
  let seed = 11;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  // 털 덩어리 하나. 흰색과 짙은 흰색을 섞어 곱슬 질감을 낸다.
  const puff = (c, r, bone, k = 0, ws = 6, hs = 4) => {
    const color = k === 0 ? fur : k === 1 ? fur2 : furB;
    kit.addEllipsoid(c, r, {
      bone,
      color,
      ws,
      hs,
      rot: [rnd() * 3, rnd() * 3, rnd() * 3],
    });
  };

  // ---- 몸통: 가슴과 엉덩이 두 덩어리, 위에 털 덩어리 ----
  kit.addEllipsoid(P('body', 0, 0.37, 0.4), [0.23 * S, 0.25 * S, 0.3 * S], {
    bone: 'body',
    color: fur,
    ws: 10,
    hs: 7,
  });
  kit.addEllipsoid(P('body', 0, 0.38, 0.02), [0.22 * S, 0.22 * S, 0.34 * S], {
    bone: 'body',
    color: fur,
    ws: 10,
    hs: 7,
  });
  kit.addEllipsoid(P('body', 0, 0.35, 0.24), [0.19 * S, 0.2 * S, 0.22 * S], {
    bone: 'body',
    color: furB,
    ws: 8,
    hs: 5,
  });
  const nz = Math.max(3, Math.round(4 * budget));
  for (let iz = 0; iz < nz; iz++) {
    const z = lerp(-0.1, 0.52, iz / (nz - 1));
    const rr = 0.22 + 0.04 * Math.sin((iz / (nz - 1)) * Math.PI);
    for (let a = 0; a < 8; a++) {
      if (a === 4 || a === 5 || a === 3) continue; // 배 밑은 건너뛴다
      const ang = ((a + (iz % 2) * 0.5) / 8) * TAU;
      const x = Math.sin(ang) * rr * 0.98;
      const y = 0.38 + Math.cos(ang) * rr;
      puff(P('body', x, y, z), [0.085 * S, 0.075 * S, 0.095 * S], 'body', (a + iz) % 3);
    }
  }
  // 엉덩이 둥근 털
  puff(P('body', 0.1, 0.42, -0.3), [0.13 * S, 0.12 * S, 0.12 * S], 'body', 1);
  puff(P('body', -0.1, 0.42, -0.3), [0.13 * S, 0.12 * S, 0.12 * S], 'body', 0);
  puff(P('body', 0, 0.5, -0.3), [0.12 * S, 0.1 * S, 0.12 * S], 'body', 2);

  // ---- 목: 푹신한 털 목도리 ----
  {
    const a = P('neck', 0, -0.02, -0.03);
    const b = P('head', 0, -0.06, -0.02);
    kit.addLoft(
      [
        {
          c: a,
          a: 0.17 * S,
          b: 0.17 * S,
          color: fur,
          w: [
            ['body', 0.5],
            ['neck', 0.5],
          ],
        },
        {
          c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
          a: 0.14 * S,
          b: 0.15 * S,
          color: fur,
          w: 'neck',
        },
        {
          c: b,
          a: 0.13 * S,
          b: 0.13 * S,
          color: fur,
          w: [
            ['neck', 0.5],
            ['head', 0.5],
          ],
        },
      ],
      { seg: 8, capStart: true, capEnd: true },
    );
    for (let a2 = 0; a2 < 6; a2++) {
      const ang = (a2 / 6) * TAU;
      puff(
        P('neck', Math.sin(ang) * 0.14, 0.12 + Math.cos(ang) * 0.02, 0.04 + Math.cos(ang) * 0.1),
        [0.075 * S, 0.09 * S, 0.075 * S],
        'neck',
        a2 % 3,
      );
    }
  }

  // ---- 머리 ----
  kit.addEllipsoid(P('head', 0, 0.05, 0.02), [0.125 * S, 0.12 * S, 0.14 * S], {
    bone: 'head',
    color: fur,
    ws: 9,
    hs: 6,
  });
  kit.addEllipsoid(P('head', 0, 0.0, 0.17), [0.055 * S, 0.05 * S, 0.12 * S], {
    bone: 'head',
    color: fur,
    ws: 8,
    hs: 5,
  });
  kit.addEllipsoid(P('head', 0, -0.015, 0.285), [0.03 * S, 0.024 * S, 0.026 * S], {
    bone: 'head',
    color: dark,
    ws: 6,
    hs: 4,
  });
  // 턱과 혀
  kit.addEllipsoid(P('jaw', 0, -0.045, 0.1), [0.042 * S, 0.017 * S, 0.095 * S], {
    bone: 'jaw',
    color: fur,
    ws: 6,
    hs: 4,
  });
  kit.addEllipsoid(P('jaw', 0, -0.036, 0.1), [0.026 * S, 0.01 * S, 0.07 * S], {
    bone: 'jaw',
    color: tongueC,
    ws: 6,
    hs: 4,
  });
  for (const side of [1, -1]) {
    kit.addEllipsoid(P('head', side * 0.062, 0.075, 0.125), [0.026 * S, 0.028 * S, 0.02 * S], {
      bone: 'head',
      color: eyeC,
      ws: 6,
      hs: 4,
    });
    kit.addEllipsoid(P('head', side * 0.058, 0.086, 0.14), [0.008 * S, 0.008 * S, 0.006 * S], {
      bone: 'head',
      color: col(0xffffff),
      ws: 4,
      hs: 3,
    });
    puff(P('head', side * 0.07, 0.115, 0.1), [0.04 * S, 0.026 * S, 0.04 * S], 'head', 0);
    puff(
      P('head', side * 0.075, -0.02, 0.1),
      [0.06 * S, 0.06 * S, 0.07 * S],
      'head',
      side > 0 ? 1 : 2,
    );
  }
  // 수염 털(턱 아래)
  puff(P('head', 0, -0.075, 0.15), [0.055 * S, 0.05 * S, 0.075 * S], 'head', 1);
  // 정수리 폼폼
  puff(P('head', 0, 0.16, 0.02), [0.15 * S, 0.12 * S, 0.15 * S], 'head', 0, 8, 6);
  puff(P('head', 0.1, 0.13, 0.0), [0.085 * S, 0.075 * S, 0.085 * S], 'head', 1);
  puff(P('head', -0.1, 0.13, 0.0), [0.085 * S, 0.075 * S, 0.085 * S], 'head', 2);
  puff(P('head', 0, 0.2, 0.04), [0.1 * S, 0.075 * S, 0.1 * S], 'head', 2);
  puff(P('head', 0, 0.14, -0.1), [0.1 * S, 0.09 * S, 0.09 * S], 'head', 1);

  // ---- 귀: 길게 늘어진 털 ----
  for (const side of [1, -1]) {
    const bone = side > 0 ? 'earL' : 'earR';
    for (let i = 0; i < 4; i++) {
      const t = i / 3;
      puff(
        P(bone, side * (0.03 + 0.02 * t), -0.04 - 0.19 * t, -0.01 - 0.01 * t),
        [(0.055 - 0.008 * t) * S, 0.07 * S, (0.06 - 0.01 * t) * S],
        bone,
        i % 3,
      );
    }
    puff(P(bone, side * 0.05, -0.2, 0.0), [0.04 * S, 0.05 * S, 0.045 * S], bone, 1);
  }

  // ---- 꼬리와 꼬리 끝 폼폼 ----
  {
    const pts = [P('tail0'), P('tail1'), P('tail2'), P('tail2', 0, 0.08, -0.02)];
    const wn = ['tail0', 'tail1', 'tail2', 'tail2'];
    kit.addLoft(
      pts.map((c, i) => ({
        c,
        a: (0.034 - 0.004 * i) * S,
        b: (0.034 - 0.004 * i) * S,
        color: fur,
        w: wn[i],
      })),
      { seg: 6, capStart: true, capEnd: true },
    );
    puff(P('tail2', 0, 0.16, -0.03), [0.1 * S, 0.11 * S, 0.1 * S], 'tail2', 0, 8, 5);
    puff(P('tail2', 0.06, 0.2, -0.02), [0.06 * S, 0.06 * S, 0.06 * S], 'tail2', 1);
    puff(P('tail2', -0.06, 0.2, -0.05), [0.06 * S, 0.06 * S, 0.06 * S], 'tail2', 2);
    puff(P('tail2', 0, 0.26, -0.03), [0.06 * S, 0.05 * S, 0.06 * S], 'tail2', 0);
  }

  // ---- 다리: 위는 푹신하고 아래는 가늘다. 발목에 폼폼 ----
  for (const s of ['L', 'R']) {
    for (const f of ['F', 'B']) {
      const midName = `${f === 'F' ? 'elbow' : 'hock'}${f}${s}`;
      const top = J[`leg${f}${s}`];
      const mid = J[midName];
      const paw = J[`paw${f}${s}`];
      const names = [`leg${f}${s}`, midName, `paw${f}${s}`];
      const len = top[1] - paw[1];
      const upper = top[1] - mid[1];
      const rows = [
        [0, f === 'F' ? 0.1 : 0.115],
        [0.2, f === 'F' ? 0.088 : 0.105],
        [0.5, 0.064],
        [0.74, 0.052],
        [0.9, 0.05],
        [1.0, 0.055],
      ];
      kit.addLoft(
        rows.map(([t, r]) => {
          const y = top[1] - t * len;
          return {
            c: [lerp(top[0], paw[0], t), y, lerp(top[2], paw[2], t)],
            a: r * S,
            b: r * S,
            color: fur,
            w: chainWeights(top[1] - y, names, [upper, len * 0.94], 0.04 * S),
          };
        }),
        { seg: 7, capStart: true, capEnd: true },
      );
      const py = paw[1] + 0.12 * S;
      puff(
        [paw[0], py, paw[2]],
        [0.07 * S, 0.075 * S, 0.075 * S],
        names[2],
        f === 'F' ? 0 : 1,
        7,
        5,
      );
      puff([paw[0], py + 0.07 * S, paw[2]], [0.06 * S, 0.06 * S, 0.06 * S], names[1], 2);
      kit.addEllipsoid([paw[0], 0.03 * S, paw[2] + 0.02 * S], [0.045 * S, 0.032 * S, 0.07 * S], {
        bone: names[2],
        color: fur2,
        ws: 6,
        hs: 4,
      });
      puff(
        [top[0] + (s === 'L' ? 0.02 : -0.02) * S, top[1] - 0.08 * S, top[2]],
        [0.095 * S, 0.1 * S, 0.11 * S],
        names[0],
        f === 'B' ? 1 : 0,
        7,
        5,
      );
    }
  }

  const geo = kit.build();
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0,
  });
  const mesh = new THREE.SkinnedMesh(geo, material);
  mesh.name = `dog-${spec.id}`;
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.add(bones.root);
  const group = new THREE.Group();
  group.name = spec.id;
  group.add(mesh);
  group.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(DOG_BONES.map((n) => bones[n]));
  mesh.bind(skeleton, mesh.matrixWorld);

  // ---- 갱신 ----
  const st = { t: 0, phase: 0, walk: 0, sit: 0, pant: 0, wag: 0.25 };
  const phase0 = (spec.id.length * 17) % 7;
  const SIT = -0.55;
  function update(dt, pose = {}) {
    const anim = pose.anim ?? 'idle';
    const speed = pose.speed ?? 0.7;
    st.t += dt;
    st.walk += clamp01(dt / 0.25) * ((anim === 'walk' ? 1 : 0) - st.walk);
    st.sit += clamp01(dt / 0.4) * ((anim === 'sit' ? 1 : 0) - st.sit);
    const wagT = pose.wag ?? (anim === 'sit' ? 0.5 : anim === 'walk' ? 0.4 : 0.25);
    st.wag += clamp01(dt / 0.2) * (wagT - st.wag);
    st.pant += clamp01(dt / 0.3) * ((pose.pant ?? 0) - st.pant);
    st.phase = (st.phase + (anim === 'walk' ? (speed / (1.4 * S)) * dt : 0)) % 1;

    const w = smooth01(st.walk);
    const sit = smooth01(st.sit);
    const ph = st.phase * TAU;
    const set = (n, x = 0, y = 0, z = 0) => bones[n].rotation.set(x, y, z);
    for (const n of DOG_BONES) {
      bones[n].rotation.set(0, 0, 0);
      bones[n].position.set(...rest[n]);
    }
    const breathe = Math.sin(st.t * 2.2 + phase0) * (1 - sit * 0.3);

    // 몸: 앉으면 앞이 들리고 엉덩이가 내려앉는다
    set('body', SIT * sit + 0.01 * breathe, 0.04 * w * Math.sin(ph), 0.02 * w * Math.sin(ph));
    bones.root.position.set(
      0,
      -0.25 * S * sit + 0.014 * S * w * Math.abs(Math.sin(ph)) + 0.004 * S * breathe,
      0,
    );
    // 목과 머리: 몸이 들린 만큼 숙여 수평을 맞춘다
    const ly = pose.lookYaw ?? 0;
    const lp = pose.lookPitch ?? 0;
    set(
      'neck',
      0.06 * w * Math.sin(ph * 2) - SIT * sit * 0.55 + 0.02 * breathe - lp * 0.4,
      ly * 0.4,
      0,
    );
    set(
      'head',
      -SIT * sit * 0.3 + 0.03 * Math.sin(st.t * 0.9 + phase0) - 0.1 * w - lp * 0.6,
      0.1 * Math.sin(st.t * 0.6 + phase0) * (1 - w) * (1 - Math.min(1, Math.abs(ly) * 3)) +
        ly * 0.6,
      0.03 * Math.sin(st.t * 0.5),
    );
    set('jaw', 0.05 + st.pant * (0.35 + 0.15 * Math.sin(st.t * 14)), 0, 0);
    // 귀: 걸을 때 출렁
    const ear = 0.1 * w * Math.sin(ph * 2 + 0.6);
    set('earL', ear, 0, 0.12 + 0.05 * w);
    set('earR', ear, 0, -0.12 - 0.05 * w);
    // 꼬리: 좌우로 흔든다
    const wag = st.wag;
    const rate = 9 + 5 * wag;
    set('tail0', -0.25 + 0.1 * sit, 0, 0.55 * wag * Math.sin(st.t * rate));
    set('tail1', 0.15, 0, 0.3 * wag * Math.sin(st.t * rate - 0.8));
    set('tail2', 0.1, 0, 0.3 * wag * Math.sin(st.t * rate - 1.6));

    // 다리: 대각선 두 쌍이 번갈아 걷는다
    const A = 0.5;
    for (const [id, off] of [
      ['FL', 0],
      ['BR', 0],
      ['FR', Math.PI],
      ['BL', Math.PI],
    ]) {
      const front = id[0] === 'F';
      const swing = A * w * Math.sin(ph + off);
      const lift = Math.max(0, Math.cos(ph + off)) * 0.95 * w;
      let ux = swing;
      let lx = front ? lift : lift * 0.9;
      let px = 0;
      if (front) {
        ux -= SIT * sit; // 앉은 앞다리는 곧게 선다(몸 기울기만큼 되돌린다)
      } else {
        ux += -1.55 * sit; // 앉은 뒷다리는 접어 앞으로 내민다
        lx += 2.0 * sit;
        px += -0.7 * sit;
      }
      set(`leg${id}`, ux, 0, 0);
      set(`${front ? 'elbow' : 'hock'}${id}`, lx, 0, 0);
      set(`paw${id}`, px - (ux + lx) * 0.35 * (1 - sit), 0, 0);
    }
    bones.legBL.rotation.z += 0.25 * sit;
    bones.legBR.rotation.z -= 0.25 * sit;
  }
  update(0, { anim: 'idle' });
  group.updateMatrixWorld(true);

  return {
    kind: 'dog',
    spec,
    group,
    mesh,
    rig: { ...bones, bones, skeleton, joints: J },
    update,
    get triangles() {
      return kit.triangles;
    },
    get vertices() {
      return kit.vertices;
    },
  };
}
