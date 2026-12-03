// 선수 몸 메시: people(src/render/people)의 몸통, 머리, 얼굴 재료를 그대로 쓰고 사슬(팔, 다리, 발, 손)만 선수 뼈대에 맞춰 다시 짠다.
// 정점 색으로 옷을 입히고(검은 반팔 티, 반바지), 한 장의 스킨 메시가 된다.
//
// 모든 좌표는 묶는 자세(팔을 내린 A 포즈)의 월드 값이고 world[이름] = {p, q} 에서 읽는다(뼈대를 직접 움직이지 않는다).
// 포즈 코드가 믿는 값을 지킨다.
//   다리 앞면: 바가 정강이와 허벅지를 스치는 자리(LEG_R, 바 중심에서 다리 선분까지 거리)가 메시 앞면과 같다.
//   발: 바닥(y 0)에 평평히 놓고, 발볼 뼈(ball)에서 신발이 꺾인다(버피 발끝, 걸음 차기).
//   손: 쥐는 손가락(middle_01..03)이 손바닥에서 바를 감는다. 손목(hand 뼈)이 바 위 WRIST_LIFT 에 온다.
import * as THREE from 'three';
import { armRadius, bodyDims, legRadius, profile, torsoAt, torsoKeys } from '../people/dims.js';
import { buildHead } from '../people/face.js';
import { createKit, chainWeights } from '../people/mesh-kit.js';
import { makeColors } from '../people/colors.js';
import { LEG_R } from '../../data/poses/deadlift.js';
import { BONE_NAMES } from './rest.js';
import { SEX_PRESETS, lookToSpec, normalizeLook } from './look.js';

export const TRI_BUDGET = 4200;
const EPS = 0.0012;

// 고리 위치 목록에 경계(색이 바뀌는 자리)를 끼워 넣는다. 경계에는 고리를 둘 둔다.
function stack(base, bounds, typeAt) {
  const all = [...new Set([...base, ...bounds])].sort((a, b) => a - b);
  const out = [];
  for (const v of all) {
    if (bounds.includes(v)) {
      out.push({ v: v - EPS, type: typeAt(v - 2 * EPS) });
      out.push({ v: v + EPS, type: typeAt(v + 2 * EPS) });
    } else out.push({ v, type: typeAt(v) });
  }
  return out;
}

const lerp = (a, b, t) => a + (b - a) * t;
// 중심 c 에서 1, 가장자리 w 에서 0 으로 떨어지는 부드러운 혹
const bump = (x, c, w) => {
  const t = Math.min(1, Math.abs(x - c) / w);
  return 1 - t * t * (3 - 2 * t);
};
// 어깨 끝(f 0.96)에서 목 밑(f 1.1)까지 줄어드는 몸통 폭. 어깨 높이에 곱해 m 로 쓴다.
const SLOPE = [
  [0.96, 0.1375],
  [1.0, 0.127],
  [1.04, 0.107],
  [1.075, 0.08],
  [1.1, 0.056],
];
const shoulderSlope = (f) => {
  for (let i = 1; i < SLOPE.length; i++) {
    if (f <= SLOPE[i][0]) {
      const [f0, v0] = SLOPE[i - 1];
      const [f1, v1] = SLOPE[i];
      return lerp(v0, v1, (f - f0) / (f1 - f0));
    }
  }
  return SLOPE[SLOPE.length - 1][1];
};

// 묶은 자세의 월드 값(뼈마다 위치 p 와 방향 q)을 떠 둔다.
export function snapshotWorld(bones) {
  const world = {};
  for (const name of BONE_NAMES) {
    const b = bones[name];
    b.updateWorldMatrix(true, false);
    world[name] = {
      p: b.getWorldPosition(new THREE.Vector3()),
      q: b.getWorldQuaternion(new THREE.Quaternion()),
    };
  }
  return world;
}

// 키 H 대신 뼈대에서 읽은 세로 기준으로 people 치수를 맞춘다
function playerDims(spec, world) {
  const d = bodyDims(spec);
  d.hipY = world.thigh_l.p.y;
  d.shoulderY = world.upperarm_l.p.y;
  d.hipX = Math.abs(world.thigh_l.p.x);
  d.waistY = world.spine_02.p.y;
  d.chestY = world.spine_03.p.y;
  return d;
}

export function buildPlayerGeometry(look, world) {
  const L = normalizeLook(look);
  const spec = lookToSpec(L);
  const P = SEX_PRESETS[L.sex];
  const sc = P.rig.scale;
  const d = playerDims(spec, world);
  const H = d.H;
  const { col } = makeColors(THREE);

  const kit = createKit(THREE, BONE_NAMES);
  // 머리 쪽 재료가 부르는 뼈 이름(head, eyes, mouth)은 모두 Head 뼈 하나다.
  kit.boneIndex.head = kit.boneIndex.Head;
  kit.boneIndex.eyes = kit.boneIndex.Head;
  kit.boneIndex.mouth = kit.boneIndex.Head;

  const out = spec.outfit;
  const skin = col(spec.skin);
  const topC = col(out.top.color);
  const topTrim = col(out.top.trim);
  const botC = col(out.bottom.color);
  const botTrim = col(out.bottom.trim);
  const fit = out.top.fit ?? 0;
  const band = 0.012 * H;
  const segT = 12;
  const segL = 8;
  const segA = 7;

  // ---- 몸통 ----
  {
    const keys = torsoKeys(d);
    const tl = d.shoulderY - d.hipY;
    const hemY = d.hipY - 0.025 * H;
    const collarY = d.hipY + tl * 1.06;
    const typeAt = (y) => {
      if (y < hemY) return 'bot';
      if (y < hemY + band) return 'trim';
      if (y < collarY - band * 0.8) return 'top';
      if (y < collarY) return 'trim';
      return 'skin';
    };
    const base = [-0.28, -0.02, 0.17, 0.36, 0.55, 0.74, 0.92, 1.0, 1.04, 1.075, 1.1].map(
      (f) => d.hipY + tl * f,
    );
    const rows = stack(base, [hemY, hemY + band, collarY - band * 0.8, collarY], typeAt);
    const infl = { bot: 1.02, trim: 1.02 + 0.05 * fit + 0.004, top: 1.02 + 0.05 * fit, skin: 1 };
    const colors = { bot: botC, trim: topTrim, top: topC, skin };
    // 뼈 원점이 구간의 경계다(뼈는 자기 원점에서 다음 뼈 원점까지를 맡는다)
    const bounds = [
      world.spine_01.p.y,
      world.spine_02.p.y,
      world.spine_03.p.y,
      world.neck_01.p.y + 0.015 * sc,
    ];
    const rings = rows.map((r) => {
      const t = torsoAt(keys, r.v);
      const k = infl[r.type];
      const f = (r.v - d.hipY) / tl;
      // 티셔츠는 허리에서 몸에 달라붙지 않고 늘어진다. 어깨는 목까지 비스듬히 이어진다(승모근)
      const drape = r.type === 'top' || r.type === 'trim' ? 1 + 0.12 * bump(f, 0.28, 0.3) : 1;
      const slope = f > 0.96 ? shoulderSlope(f) * d.shoulderY : 0;
      return {
        c: [0, r.v, t.cz],
        a: Math.max(t.rx * drape, slope) * k,
        b: t.rz * (1 + (drape - 1) * 0.6) * k,
        color: colors[r.type],
        w: chainWeights(
          r.v,
          ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01'],
          bounds,
          0.035 * sc,
        ),
      };
    });
    kit.addLoft(rings, { seg: segT, capStart: true, capEnd: true, rot0: Math.PI / segT });
  }

  // ---- 목 ----
  {
    const y0 = d.hipY + (d.shoulderY - d.hipY) * 1.06;
    const y1 = d.chinY + 0.5 * d.headH;
    const r = d.R.neck;
    const z = 0.008 * H;
    const yn = world.neck_01.p.y;
    const rings = [
      { c: [0, y0, z], a: r * 1.2, b: r * 1.15, w: 'spine_03' },
      {
        c: [0, lerp(y0, yn, 0.8), z + 0.002 * H],
        a: r * 1.04,
        b: r * 1.02,
        w: [
          ['spine_03', 0.6],
          ['neck_01', 0.4],
        ],
      },
      { c: [0, yn + 0.012 * sc, z + 0.004 * H], a: r, b: r * 0.98, w: 'neck_01' },
      {
        c: [0, d.chinY - 0.01 * H, z + 0.01 * H],
        a: r * 0.95,
        b: r * 0.96,
        w: [
          ['neck_01', 0.5],
          ['Head', 0.5],
        ],
      },
      { c: [0, y1, z + 0.012 * H], a: r * 0.9, b: r * 0.95, w: 'Head' },
    ];
    kit.addLoft(
      rings.map((q) => ({ ...q, color: skin })),
      { seg: 8, capEnd: true },
    );
  }

  // ---- 다리 ----
  const frontOf = legFront(world);
  for (const side of [1, -1]) {
    const sn = side > 0 ? 'l' : 'r';
    const hip = world[`thigh_${sn}`].p;
    const knee = world[`calf_${sn}`].p;
    const ankle = world[`foot_${sn}`].p;
    const thighLen = hip.distanceTo(knee);
    const shinLen = knee.distanceTo(ankle);
    const total = thighLen + shinLen;
    const sK = thighLen / total;
    const rf = legRadius(d);
    const botKind = out.bottom.kind;
    const hemS = botKind === 'shorts' ? 0.4 : botKind === 'capri' ? 0.76 : 2;
    const bandS = ((botKind === 'shorts' ? 0.014 : 0.006) * H) / total;
    const typeAt = (s) => {
      if (s < hemS) return 'cloth';
      if (s < hemS + bandS) return 'trim';
      return 'skin';
    };
    const base = [
      -0.05,
      -0.02,
      0,
      0.12,
      0.24,
      0.36,
      0.44,
      sK,
      sK + 0.02,
      sK + 0.045,
      sK + 0.08,
      sK + 0.14,
      sK + 0.24,
      sK + 0.38,
      0.86,
      0.94,
      1,
    ];
    const bounds = hemS < 1 ? [hemS, hemS + bandS] : [];
    const rows = stack(base, bounds, typeAt);
    const inflOf = {
      cloth: botKind === 'shorts' ? 1.05 : 1.015,
      trim: botKind === 'shorts' ? 1.055 : 1.02,
      skin: 1,
    };
    const colorOf = { cloth: botC, trim: botTrim, skin };
    const rings = rows.map((r) => {
      const s = Math.max(0, r.v);
      const dome = r.v < -0.03 ? 0.4 : r.v < -0.01 ? 0.8 : 1;
      const k = inflOf[r.type] * dome;
      // 선분 위의 점
      const onThigh = s <= sK;
      const u = onThigh ? s / sK : (s - sK) / (1 - sK);
      const a0 = onThigh ? hip : knee;
      const b0 = onThigh ? knee : ankle;
      const c = a0.clone().lerp(b0, u);
      if (r.v < 0) c.y += -r.v * total; // 엉덩이 관절 위로 솟는 둥근 끝
      const { f, bk } = frontOf(s, sK, rf, P.legFit);
      const rx = rf(s) * P.legFit * k;
      const rz = ((f + bk) / 2) * k;
      return {
        c: [c.x, c.y, c.z + (f - bk) / 2],
        a: rx,
        b: rz,
        color: colorOf[r.type],
        w: chainWeights(s * total, [`thigh_${sn}`, `calf_${sn}`], [thighLen], 0.045 * sc),
      };
    });
    kit.addLoft(rings, { seg: segL, capStart: true, capEnd: true, rot0: Math.PI / segL });

    buildShoe(kit, out.shoes, world, sn, sc, col);
  }

  // ---- 팔과 손 ----
  for (const side of [1, -1]) {
    const sn = side > 0 ? 'l' : 'r';
    const sh = world[`upperarm_${sn}`].p;
    const el = world[`lowerarm_${sn}`].p;
    const wr = world[`hand_${sn}`].p;
    const upper = sh.distanceTo(el);
    const fore = el.distanceTo(wr);
    const total = upper + fore;
    const dirU = el.clone().sub(sh).normalize();
    const dirF = wr.clone().sub(el).normalize();
    const at = (v) =>
      v <= upper
        ? sh.clone().addScaledVector(dirU, v)
        : el.clone().addScaledVector(dirF, v - upper);
    const rf = armRadius({ ...d, upper, fore });
    const topKind = out.top.kind;
    const sleeveEnd =
      topKind === 'tee' ? 0.62 * upper : topKind === 'long' ? total - 0.012 * H : -1;
    const typeAt = (s) => {
      if (sleeveEnd < 0) return 'skin';
      if (s < sleeveEnd) return 'cloth';
      if (s < sleeveEnd + band * 0.8) return 'trim';
      return 'skin';
    };
    const base = [
      0,
      0.3 * upper,
      0.62 * upper,
      upper,
      upper + 0.25 * fore,
      upper + 0.75 * fore,
      total,
    ];
    const bounds =
      sleeveEnd > 0 && sleeveEnd < total - 0.02 * H ? [sleeveEnd, sleeveEnd + band * 0.8] : [];
    const rows = stack(
      base.filter((v) => !bounds.some((b) => Math.abs(b - v) < 0.012 * H)),
      bounds,
      typeAt,
    );
    const inflOf = { cloth: 1.09 + 0.06 * fit, trim: 1.095 + 0.06 * fit, skin: 1 };
    const colorOf = { cloth: topC, trim: topTrim, skin };
    const rings = rows.map((r) => {
      const rad = rf(r.v / total) * inflOf[r.type];
      const c = at(r.v);
      return {
        c: [c.x, c.y, c.z],
        a: rad,
        b: rad * 0.96,
        color: colorOf[r.type],
        w: chainWeights(
          r.v,
          [`upperarm_${sn}`, `lowerarm_${sn}`, `hand_${sn}`],
          [upper, total],
          0.03 * sc,
        ),
      };
    });
    kit.addLoft(rings, { seg: segA, capStart: true, capEnd: true });

    // 어깨 둥근 근육
    const dr = d.R.upper * 1.02;
    kit.addEllipsoid(
      [sh.x - side * 0.004 * H, sh.y - 0.012 * H, sh.z],
      [dr, dr * 1.05, dr * 1.02],
      {
        bone: `upperarm_${sn}`,
        color: topC,
        ws: 8,
        hs: 5,
      },
    );

    buildHand(kit, world, sn, side, skin, Math.pow(d.b.armT, 0.5), sc);
  }

  buildHead(THREE, kit, spec, d);
  return kit;
}

// 다리 앞면과 뒷면까지의 거리(뼈 선분에서). 앞면은 포즈가 믿는 LEG_R 과 같다(허벅지는 무릎의 둥근 끝까지).
function legFront(world) {
  const kneeR = LEG_R.thigh[1];
  const shinLen = world.calf_l.p.distanceTo(world.foot_l.p);
  const calfBack = profile([
    [0, 0.07],
    [0.22, 0.082],
    [0.5, 0.06],
    [0.8, 0.046],
    [1, 0.04],
  ]);
  return (s, sK, rf, legFit) => {
    if (s <= sK) {
      const u = s / sK;
      const f = lerp(LEG_R.thigh[0], LEG_R.thigh[1], u);
      // 뒤는 허벅지 너비에 맞춰 둥글게(여자는 앞뒤가 납작해지지 않게 앞만 맞춘다)
      const bk = Math.min(f * 1.04, rf(s) * legFit * 1.15 + 0.004);
      return { f, bk };
    }
    const v = (s - sK) / (1 - sK);
    const dist = v * shinLen;
    const cap = Math.sqrt(Math.max(0, kneeR * kneeR - dist * dist));
    const f = Math.max(lerp(LEG_R.shin[0], LEG_R.shin[1], v), cap);
    const bk = Math.max(f, calfBack(v) * (0.5 + 0.5 * legFit) + (cap > 0.06 ? 0.012 : 0));
    return { f, bk };
  };
}

// 신발: 발등을 덮는 윗부분과 바닥 창. 발볼 뼈(ball)를 지나면서 발 뼈에서 발볼 뼈로 가중치가 넘어간다.
function buildShoe(kit, shoes, world, sn, sc, col) {
  const ank = world[`foot_${sn}`].p;
  const ballZ = world[`ball_${sn}`].p.z;
  const x = ank.x;
  const upperC = col(shoes.color);
  const soleC = col(shoes.sole);
  // [발목에서 앞으로 dz(m), 중심 높이, 반폭, 반높이]: 남자 기준이고 sc 로 줄인다
  const U = [
    [-0.058, 0.05, 0.016, 0.02],
    [-0.04, 0.052, 0.034, 0.036],
    [-0.0, 0.055, 0.044, 0.05],
    [0.045, 0.049, 0.048, 0.046],
    [0.095, 0.04, 0.05, 0.038],
    [0.15, 0.033, 0.049, 0.029],
    [0.2, 0.027, 0.04, 0.022],
    [0.228, 0.022, 0.022, 0.015],
  ];
  const S = [
    [-0.052, 0.0105, 0.026, 0.0105],
    [-0.03, 0.0105, 0.04, 0.0105],
    [0.05, 0.0105, 0.052, 0.0105],
    [0.14, 0.0105, 0.053, 0.0105],
    [0.205, 0.0105, 0.044, 0.0105],
    [0.234, 0.0105, 0.024, 0.0105],
  ];
  const wOf = (z) => chainWeights(z, [`foot_${sn}`, `ball_${sn}`], [ballZ + 0.006 * sc], 0.03 * sc);
  const ring = ([dz, y, a, b], color) => {
    const z = ank.z + dz * sc;
    return { c: [x, y * sc, z], a: a * sc, b: b * sc, color, w: wOf(z) };
  };
  kit.addLoft(
    U.map((r) => ring(r, upperC)),
    { seg: 8, capStart: true, capEnd: true, ref: [0, 1, 0], rot0: Math.PI / 8 },
  );
  kit.addLoft(
    S.map((r) => ring(r, soleC)),
    { seg: 8, capStart: true, capEnd: true, ref: [0, 1, 0], rot0: Math.PI / 8 },
  );
}

// 손: 손바닥, 쥐는 손가락 세 마디(네 손가락을 한 줄로 묶었다), 엄지 세 마디. 뼈 로컬 좌표로 놓는다.
function buildHand(kit, world, sn, side, skin, wt, sc) {
  const put = (bone, lc, r, weightBone = bone, seg = [6, 4]) => {
    const f = world[bone];
    const c = new THREE.Vector3(...lc).applyQuaternion(f.q).add(f.p);
    kit.addEllipsoid([c.x, c.y, c.z], r, {
      bone: weightBone,
      color: skin,
      quat: f.q,
      ws: seg[0],
      hs: seg[1],
    });
  };
  // 손 뼈: 로컬 Y 가 팔 방향, X 가 손바닥 쪽(오른손은 부호가 반대), Z 가 손 너비 방향(엄지 쪽이 +)
  put(
    `hand_${sn}`,
    [side * 0.004 * sc, 0.056 * sc, 0.016 * sc],
    [0.0135 * wt * sc, 0.06 * sc, 0.04 * wt * sc],
  );
  const fl = [0.0375, 0.0301, 0.0305];
  fl.forEach((len, i) => {
    const bone = `middle_0${i + 1}_${sn}`;
    // 손가락 뼈: 로컬 X 가 손가락 너비(굽힘 축), Z 가 두께
    put(
      bone,
      [0, (len / 2) * sc, 0],
      [(0.034 - i * 0.002) * wt * sc, len * 1.05 * sc, (0.0105 - i * 0.0006) * sc],
    );
  });
  const tl = [0.0395, 0.0355, 0.0346];
  tl.forEach((len, i) => {
    const bone = `thumb_0${i + 1}_${sn}`;
    put(
      bone,
      [0, (len / 2) * sc, 0],
      [(0.0092 - i * 0.0008) * sc, len * 1.05 * sc, (0.0092 - i * 0.0008) * sc],
      bone,
      [5, 3],
    );
  });
}
