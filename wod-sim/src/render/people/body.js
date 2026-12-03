// 몸통, 팔, 다리, 손, 신발을 킷에 쌓는다. 옷은 따로 덧씌우지 않고 같은 관의 정점 색과 반지름 차이로 표현한다.
// (옷이 바뀌는 자리는 같은 높이에 반지름이 다른 고리 두 개를 겹쳐 선명한 끝단을 만든다)
import { armDir, armRadius, legRadius, torsoAt, torsoKeys, smooth01 } from './dims.js';
import { chainWeights } from './mesh-kit.js';
import { makeColors } from './colors.js';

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

export function buildBody(THREE, kit, spec, d, opt = {}) {
  const { col, mix } = makeColors(THREE);
  const H = d.H;
  const J = d.joints;
  const out = spec.outfit;
  const topKind = out.top.kind;
  const botKind = out.bottom.kind;
  const skin = col(spec.skin);
  const topC = col(out.top.color);
  const topTrim = col(out.top.trim);
  const botC = col(out.bottom.color);
  const botTrim = col(out.bottom.trim);
  const fit = out.top.fit ?? 0;
  const segT = opt.segTorso ?? 12;
  const segL = opt.segLeg ?? 8;
  const segA = opt.segArm ?? 7;
  const band = 0.012 * H;

  // ---- 몸통 ----
  {
    const keys = torsoKeys(d);
    const tl = d.shoulderY - d.hipY;
    const hemY = d.hipY - 0.025 * H;
    const collarY = topKind === 'tank' ? d.hipY + tl * 0.935 : d.hipY + tl * 1.06;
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
    const blend = 0.05 * H;
    const bounds = [d.waistY, d.chestY, d.shoulderY + 0.035 * H];
    const rings = rows.map((r) => {
      const t = torsoAt(keys, r.v);
      const k = infl[r.type];
      return {
        c: [0, r.v, t.cz],
        a: t.rx * k,
        b: t.rz * k,
        color: colors[r.type],
        w: chainWeights(r.v, ['pelvis', 'spine', 'chest', 'neck'], bounds, blend),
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
    const rings = [
      {
        c: [0, y0, z],
        a: r * 1.2,
        b: r * 1.15,
        w: [
          ['neck', 0.6],
          ['chest', 0.4],
        ],
      },
      { c: [0, y0 * 0.6 + y1 * 0.4, z + 0.004 * H], a: r, b: r * 0.98, w: 'neck' },
      {
        c: [0, d.chinY - 0.01 * H, z + 0.01 * H],
        a: r * 0.95,
        b: r * 0.96,
        w: [
          ['neck', 0.5],
          ['head', 0.5],
        ],
      },
      { c: [0, y1, z + 0.012 * H], a: r * 0.9, b: r * 0.95, w: 'head' },
    ];
    kit.addLoft(
      rings.map((q) => ({ ...q, color: skin })),
      { seg: 8, capEnd: true },
    );
  }

  // ---- 다리와 신발 ----
  for (const side of [1, -1]) {
    const sn = side > 0 ? 'L' : 'R';
    const rf = legRadius(d);
    const x = side * d.hipX;
    const hemS = botKind === 'shorts' ? 0.4 : botKind === 'capri' ? 0.76 : 2;
    const bandS = ((botKind === 'shorts' ? 0.014 : 0.006) * H) / d.legLen;
    const typeAt = (s) => {
      if (s < hemS) return 'cloth';
      if (s < hemS + bandS) return 'trim';
      return 'skin';
    };
    const base = [-0.05, -0.02, 0, 0.14, 0.28, 0.42, 0.505, 0.62, 0.76, 0.9, 1.0];
    const bounds = hemS < 1 ? [hemS, hemS + bandS] : [];
    const rows = stack(base, bounds, typeAt);
    const inflOf = {
      cloth: botKind === 'shorts' ? 1.05 : 1.015,
      trim: botKind === 'shorts' ? 1.055 : 1.02,
      skin: 1,
    };
    const colorOf = { cloth: botC, trim: botTrim, skin };
    const rings = rows.map((r) => {
      const dome = r.v < -0.03 ? 0.4 : r.v < -0.01 ? 0.8 : 1;
      const rad = rf(Math.max(0, r.v)) * dome * inflOf[r.type];
      return {
        c: [x, d.hipY - r.v * d.legLen, 0],
        a: rad,
        b: rad * 0.97,
        color: colorOf[r.type],
        w: chainWeights(r.v * d.legLen, [`hip${sn}`, `knee${sn}`], [d.thigh], 0.045 * H),
      };
    });
    kit.addLoft(rings, { seg: segL, capStart: true, capEnd: true, rot0: Math.PI / segL });

    // 신발
    const sh = out.shoes;
    const ax = x;
    const bone = `ankle${sn}`;
    const footZ = 0.045 * H;
    kit.addEllipsoid(
      [ax, 0.036 * H, footZ],
      [0.036 * H * Math.pow(d.b.legT, 0.35), 0.033 * H, 0.085 * H],
      {
        bone,
        color: col(sh.color),
        ws: 8,
        hs: 5,
      },
    );
    kit.addEllipsoid(
      [ax, 0.0125 * H, footZ + 0.004 * H],
      [0.039 * H * Math.pow(d.b.legT, 0.35), 0.0145 * H, 0.09 * H],
      {
        bone,
        color: col(sh.sole),
        ws: 8,
        hs: 3,
      },
    );
  }

  // ---- 팔과 손 ----
  for (const side of [1, -1]) {
    const sn = side > 0 ? 'L' : 'R';
    const dir = armDir(d, side);
    const sh = J[`shoulder${sn}`];
    const wr = J[`wrist${sn}`];
    const total = d.upper + d.fore;
    const rf = armRadius(d);
    const sleeveEnd =
      topKind === 'tee' ? 0.62 * d.upper : topKind === 'long' ? total - 0.012 * H : -1;
    const typeAt = (s) => {
      if (sleeveEnd < 0) return 'skin';
      if (s < sleeveEnd) return 'cloth';
      if (s < sleeveEnd + band * 0.8) return 'trim';
      return 'skin';
    };
    const base = [
      0,
      0.3 * d.upper,
      0.62 * d.upper,
      d.upper,
      d.upper + 0.25 * d.fore,
      d.upper + 0.75 * d.fore,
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
      return {
        c: [sh[0] + dir[0] * r.v, sh[1] + dir[1] * r.v, 0],
        a: rad,
        b: rad * 0.96,
        color: colorOf[r.type],
        w: chainWeights(
          r.v,
          [`shoulder${sn}`, `elbow${sn}`, `wrist${sn}`],
          [d.upper, total],
          0.03 * H,
        ),
      };
    });
    kit.addLoft(rings, { seg: segA, capStart: true, capEnd: true });

    // 어깨 둥근 근육
    const dr = d.R.upper * 1.18;
    kit.addEllipsoid([sh[0] + side * 0.004 * H, sh[1] + 0.003 * H, 0], [dr, dr * 1.12, dr * 1.05], {
      bone: `shoulder${sn}`,
      color: topKind === 'tank' ? skin : topC,
      ws: 8,
      hs: 5,
    });

    // 손
    const q = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(-dir[0], -dir[1], -dir[2]).normalize(),
    );
    const along = (p, k) => [p[0] + dir[0] * k, p[1] + dir[1] * k, p[2] + dir[2] * k];
    const wt = Math.pow(d.b.armT, 0.5);
    const palmC = along(wr, 0.032 * H);
    kit.addEllipsoid(palmC, [0.0115 * H * wt, 0.034 * H, 0.0175 * H * wt], {
      bone: `wrist${sn}`,
      color: skin,
      quat: q,
      ws: 6,
      hs: 4,
    });
    const fC = along(J[`fingers${sn}`], 0.024 * H);
    kit.addEllipsoid(fC, [0.0098 * H * wt, 0.03 * H, 0.0155 * H * wt], {
      bone: `fingers${sn}`,
      color: skin,
      quat: q,
      ws: 6,
      hs: 4,
    });
    const th = along(wr, 0.034 * H);
    kit.addEllipsoid(
      [th[0] - side * 0.011 * H, th[1], th[2] + 0.011 * H],
      [0.0062 * H, 0.0185 * H, 0.0062 * H],
      {
        bone: `wrist${sn}`,
        color: skin,
        quat: q,
        ws: 5,
        hs: 3,
      },
    );
  }
  void smooth01;
  void mix;
}
