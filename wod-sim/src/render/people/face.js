// 머리, 얼굴(눈, 눈썹, 코, 입, 귀), 머리카락을 킷에 쌓는다.
// 머리는 값으로 변형한 타원체 곡면이고, 얼굴 부품은 그 곡면 위 각도(phi 방위, theta 위에서 잰 각)로 자리를 잡는다.
import { smooth01 } from './dims.js';
import { makeColors } from './colors.js';

export const BASE_FACE = {
  width: 1,
  depth: 1,
  jaw: 1,
  eye: 1,
  eyeGap: 1,
  eyeTilt: 0,
  noseLen: 1,
  noseW: 1,
  noseTip: 1,
  mouth: 1,
  smile: 0,
  ear: 1,
  browThick: 1,
  browTilt: 0,
  browGap: 1,
  cheek: 1,
};

const RAD = Math.PI / 180;
const TAU = Math.PI * 2;
const THETA_EYE = Math.acos(-0.04);
const THETA_MOUTH = Math.acos(-0.46);

// 머리카락 종류별 값. front/back 은 앞과 뒤의 경계 각(theta), infl 은 부풀림, flare 는 아래로 퍼짐
export const HAIR_KINDS = {
  buzz: { front: 1.0, back: 1.95, infl: 1.022, flare: 0 },
  short: { front: 0.92, back: 1.95, infl: 1.07, flare: 0 },
  slick: { front: 0.78, back: 1.9, infl: 1.075, flare: 0 },
  curly: { front: 0.92, back: 1.9, infl: 1.1, flare: 0 },
  bob: { front: 0.9, back: 2.38, infl: 1.07, flare: 0.34 },
  ponytail: { front: 0.86, back: 1.75, infl: 1.06, flare: 0 },
};

export function buildHead(THREE, kit, spec, d) {
  const { col, mix, shade } = makeColors(THREE);
  const F = { ...BASE_FACE, ...spec.face };
  const hd = d.head;
  const hh = d.headH;
  const skin = col(spec.skin);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const Z = V(0, 0, 1);

  // 머리 곡면 위의 점. infl 로 중심에서 부풀린다.
  function headPt(phi, th, infl = 1) {
    const sy = Math.cos(th);
    const sx = Math.sin(th) * Math.sin(phi);
    const sz = Math.sin(th) * Math.cos(phi);
    const low = smooth01((-sy - 0.05) / 0.6);
    let xm = F.width * (1 + (F.jaw - 1) * low) * (1 - 0.14 * low);
    const front = Math.max(0, Math.cos(phi));
    const cheekBell = Math.exp(-(((sy + 0.3) / 0.22) ** 2));
    xm *= 1 + (F.cheek - 1) * 0.13 * cheekBell * front;
    const chin = (1 - Math.min(1, F.jaw)) * 0.12 * low * front;
    const zm = F.depth * (1 + chin);
    return [hd.rx * sx * xm * infl, hd.cy + hd.ry * sy * infl, hd.cz + hd.rz * sz * zm * infl];
  }

  // 곡면 위 점과 바깥 법선
  function frame(phi, th) {
    const p = headPt(phi, th);
    const a = headPt(phi + 0.02, th);
    const b = headPt(phi, th + 0.02);
    const u = V(a[0] - p[0], a[1] - p[1], a[2] - p[2]);
    const v = V(b[0] - p[0], b[1] - p[1], b[2] - p[2]);
    const n = new THREE.Vector3().crossVectors(v, u).normalize();
    const out = V(p[0] - 0, p[1] - hd.cy, p[2] - hd.cz);
    if (n.dot(out) < 0) n.negate();
    return { p: V(p[0], p[1], p[2]), n };
  }

  const orient = (n, roll = 0) => {
    const q = new THREE.Quaternion().setFromUnitVectors(Z, n);
    if (roll) q.multiply(new THREE.Quaternion().setFromAxisAngle(Z, roll));
    return q;
  };
  const at = (fr, off) => fr.p.clone().addScaledVector(fr.n, off);

  // ---- 머리 곡면(피부) ----
  const stubble = spec.hair?.stubble ?? 0;
  const blush = col(0xe58a7a);
  const stubC = col(spec.hair?.color ?? 0x222222);
  kit.addSurface({
    nu: 12,
    nv: 10,
    poleTop: false,
    bone: 'head',
    color: skin,
    colorFn: (p) => {
      const ry = (p[1] - hd.cy) / hd.ry;
      const z = (p[2] - hd.cz) / hd.rz;
      const c = skin.clone();
      const faceMask = smooth01((z + 0.1) / 0.6);
      if (stubble > 0) {
        const m = smooth01((-ry - 0.15) / 0.5) * faceMask * stubble * 0.32;
        c.lerp(stubC, m);
      }
      const b = Math.exp(-(((ry + 0.28) / 0.2) ** 2)) * faceMask * 0.1 * (F.cheek > 1 ? 1.4 : 1);
      c.lerp(blush, b);
      return c;
    },
    fn: (u, v) => {
      const phi = u * TAU;
      const th = 0.04 + v * (Math.PI - 0.08);
      return headPt(phi, th);
    },
  });
  // 정수리와 턱 아래를 닫는다
  kit.addEllipsoid(
    [0, hd.cy + hd.ry * 0.88, hd.cz],
    [hd.rx * 0.4 * F.width, hd.ry * 0.1, hd.rz * 0.4],
    {
      bone: 'head',
      color: skin,
      ws: 6,
      hs: 3,
    },
  );

  // ---- 눈 ----
  const eyeR = 0.108 * hh * F.eye;
  const phiEye = 0.36 * F.eyeGap;
  const white = col(0xf3efe6);
  const iris = col(spec.eyeColor ?? 0x2b1b12);
  const gloss = col(0xffffff);
  for (const side of [1, -1]) {
    const fr = frame(side * phiEye, THETA_EYE);
    const q = orient(fr.n, side * (F.eyeTilt * RAD));
    const c = at(fr, -0.12 * eyeR);
    kit.addEllipsoid([c.x, c.y, c.z], [eyeR, eyeR * 0.84, eyeR * 0.46], {
      bone: 'eyes',
      color: white,
      quat: q,
      ws: 8,
      hs: 5,
    });
    const ic = at(fr, 0.22 * eyeR);
    const iq = q.clone();
    kit.addEllipsoid([ic.x, ic.y - eyeR * 0.04, ic.z], [eyeR * 0.52, eyeR * 0.6, eyeR * 0.36], {
      bone: 'eyes',
      color: iris,
      quat: iq,
      ws: 7,
      hs: 4,
    });
    const gc = ic
      .clone()
      .addScaledVector(fr.n, 0.17 * eyeR)
      .add(V(side * 0.0 - 0.0, 0.2 * eyeR, 0).applyQuaternion(q))
      .add(V(0.18 * eyeR, 0, 0).applyQuaternion(q));
    kit.addEllipsoid([gc.x, gc.y, gc.z], [eyeR * 0.15, eyeR * 0.15, eyeR * 0.1], {
      bone: 'eyes',
      color: gloss,
      quat: q,
      ws: 4,
      hs: 3,
    });
  }

  // 눈꺼풀(눈 위쪽을 덮는다)
  for (const side of [1, -1]) {
    const fr = frame(side * phiEye, THETA_EYE);
    const q = orient(fr.n, side * (F.eyeTilt * RAD));
    const c = at(fr, 0.05 * eyeR).add(V(0, eyeR * 0.8, 0).applyQuaternion(q));
    kit.addEllipsoid([c.x, c.y, c.z], [eyeR * 1.06, eyeR * 0.36, eyeR * 0.52], {
      bone: 'head',
      color: shade(skin, 0.96),
      quat: q,
      ws: 7,
      hs: 3,
    });
  }

  // ---- 눈썹 ----
  const browC = col(spec.brow ?? 0x2a1c14);
  for (const side of [1, -1]) {
    const th = THETA_EYE - 0.3 * F.browGap;
    const fr = frame(side * phiEye * 1.02, th);
    const q = orient(fr.n, side * (F.browTilt * RAD));
    const c = at(fr, 0.008 * hh);
    kit.addEllipsoid(
      [c.x, c.y, c.z],
      [eyeR * 1.3, eyeR * 0.2 * F.browThick, eyeR * 0.3 + eyeR * 0.08 * F.browThick],
      { bone: 'head', color: browC, quat: q, ws: 6, hs: 3 },
    );
  }

  // ---- 코 ----
  {
    const prot = 0.14 * hh * F.noseLen;
    const tipFr = frame(0, Math.acos(-0.31));
    const topFr = frame(0, Math.acos(-0.02));
    const tip = at(tipFr, prot * 0.75);
    const top = at(topFr, prot * 0.12);
    const mid = top.clone().add(tip).multiplyScalar(0.5);
    const axis = tip.clone().sub(top);
    const len = axis.length();
    const q = new THREE.Quaternion().setFromUnitVectors(
      V(0, 1, 0),
      axis.clone().normalize().negate(),
    );
    const bw = 0.04 * hh * F.noseW;
    const nc = shade(skin, 0.98);
    kit.addEllipsoid([mid.x, mid.y, mid.z], [bw, len * 0.62, bw * 0.95], {
      bone: 'head',
      color: nc,
      quat: q,
      ws: 6,
      hs: 3,
    });
    const tr = 0.062 * hh * F.noseW * Math.pow(F.noseTip, 0.8);
    kit.addEllipsoid([tip.x, tip.y - tr * 0.1, tip.z], [tr, tr * 0.78, tr * 0.9], {
      bone: 'head',
      color: shade(skin, 1.0),
      ws: 7,
      hs: 4,
    });
  }

  // ---- 입 ----
  {
    const mw = 0.42 * F.mouth; // 방위 폭(rad)
    const lipC = mix(spec.skin, 0xb4423f, 0.62);
    const rings = [];
    const n = 7;
    for (let i = 0; i < n; i++) {
      const t = (i / (n - 1)) * 2 - 1;
      const sm = F.smile + 0.3;
      const lift = sm * 0.1 * t * t - sm * 0.03;
      const fr = frame(t * mw, THETA_MOUTH - lift);
      const c = at(fr, 0.014 * hh);
      const taper = 1 - 0.35 * t * t;
      rings.push({
        c: [c.x, c.y, c.z],
        a: 0.03 * hh * taper,
        b: 0.04 * hh * taper,
        color: lipC,
        w: 'head',
      });
    }
    kit.addLoft(rings, { seg: 5, bone: 'head', ref: [0, 1, 0], capStart: true, capEnd: true });
    const fr0 = frame(0, THETA_MOUTH);
    const mc = at(fr0, 0.004 * hh);
    kit.addEllipsoid([mc.x, mc.y, mc.z], [0.17 * hh * F.mouth, 0.045 * hh, 0.03 * hh], {
      bone: 'mouth',
      color: col(0x3a1414),
      ws: 7,
      hs: 4,
    });
  }

  // ---- 귀 ----
  for (const side of [1, -1]) {
    const fr = frame(side * 1.5, Math.PI / 2 + 0.12);
    const c = at(fr, 0.004 * hh);
    const q = orient(fr.n, 0);
    const e = F.ear;
    kit.addEllipsoid([c.x, c.y, c.z], [0.075 * hh * e, 0.13 * hh * e, 0.05 * hh * e], {
      bone: 'head',
      color: shade(skin, 0.97),
      quat: q
        .clone()
        .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, side * 0.45, 0))),
      ws: 6,
      hs: 4,
    });
  }

  // ---- 머리카락 ----
  const hair = spec.hair;
  if (hair) buildHair();

  function buildHair() {
    const K = HAIR_KINDS[hair.kind] ?? HAIR_KINDS.short;
    const hc = col(hair.color);
    const light = mix(hair.color, 0xffffff, 0.12);
    let front = K.front;
    if (hair.kind === 'bob' && hair.bangs) front = 1.28;
    const thMax = (phi) => {
      const k = ((1 - Math.cos(phi)) / 2) ** 1.2;
      return front + (K.back - front) * k;
    };
    kit.addSurface({
      nu: 14,
      nv: 6,
      poleTop: true,
      bone: 'head',
      color: hc,
      colorFn: (p) => {
        const ry = (p[1] - hd.cy) / hd.ry;
        const wob = 0.06 * Math.sin(p[0] * 90 + p[2] * 70 + p[1] * 50);
        return hc
          .clone()
          .lerp(light, Math.max(0, ry * 0.8) * 0.8)
          .multiplyScalar(1 + wob);
      },
      fn: (u, v) => {
        const phi = u * TAU;
        const th = Math.max(0.0001, v * thMax(phi));
        let infl = K.infl;
        if (K.flare) {
          const k = (1 - Math.cos(phi)) / 2;
          infl *= 1 + K.flare * smooth01((th - 1.45) / 0.85) * (0.35 + 0.65 * Math.min(1, k * 1.6));
        }
        return headPt(phi, th, infl);
      },
    });
    const hr = 1;
    if (hair.kind === 'curly') {
      const spots = [
        [0, 0.15],
        [0.5, 0.75],
        [1.7, 0.75],
        [3.3, 0.75],
        [4.8, 0.75],
        [0.9, 1.15],
        [2.5, 1.25],
        [3.9, 1.25],
        [5.4, 1.15],
      ];
      for (const [phi, th] of spots) {
        const p = headPt(phi, th, 1.11);
        const r = 0.22 * hh * hr;
        kit.addEllipsoid(p, [r, r * 0.9, r], {
          bone: 'head',
          color: mix(hair.color, 0xffffff, 0.06),
          ws: 6,
          hs: 4,
        });
      }
    }
    if (hair.kind === 'ponytail') {
      const t0 = V(...headPt(Math.PI, 1.15, 1.08));
      const tie = col(spec.outfit?.top?.trim ?? 0xffffff);
      const tail = [
        [0.1, 0.1, 0.17, 0.2, 0.17],
        [0.1, 0.4, 0.15, 0.3, 0.14],
        [0.05, 0.78, 0.1, 0.3, 0.1],
      ];
      kit.addEllipsoid([t0.x, t0.y + 0.0, t0.z - 0.02 * hh], [0.13 * hh, 0.07 * hh, 0.13 * hh], {
        bone: 'head',
        color: tie,
        ws: 6,
        hs: 3,
      });
      for (const [, dy, rx, ry, rz] of tail) {
        kit.addEllipsoid(
          [t0.x, t0.y - dy * hh, t0.z - (0.14 + dy * 0.22) * hh],
          [rx * hh, ry * hh, rz * hh],
          {
            bone: 'head',
            color: hc,
            ws: 6,
            hs: 4,
          },
        );
      }
    }
  }
}
