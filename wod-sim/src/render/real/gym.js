// 체육관 입구: 지하로 내려가는 계단 구멍, 난간, 세움 간판, 멀리서 보이는 세로 간판, 아주 옅게 깜빡이는 빛.
// 자료: data.gym { x, z, yaw, doorX, doorZ }. 문(door)은 건물 벽 위, 건물은 yaw 방향(dx=sin, dz=cos) 안쪽에 있다.
import { MeshData, addBoxData } from './mesh-data.js';
import { addWireData, col, faceQuad } from './props-geom.js';
import { toGeometry } from './to-geometry.js';

const STEPS = 9;
const DROP = 2.7;
const LEN = 2.2;
const HALF_W = 0.72;
const BLADE_TEXT = ['C', 'R', 'O', 'S', 'S', 'F', 'I', 'T'];

const UV4 = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

function glowTexture(THREE) {
  const c =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(64, 64)
      : Object.assign(document.createElement('canvas'), { width: 64, height: 64 });
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,214,70,1)');
  gr.addColorStop(0.35, 'rgba(255,200,50,0.45)');
  gr.addColorStop(1, 'rgba(255,190,40,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function planGym(gym) {
  const dx = Math.sin(gym.yaw);
  const dz = Math.cos(gym.yaw);
  const tx = dz; // 벽을 따라가는 방향(d 에 수직)
  const tz = -dx;
  return { dx, dz, tx, tz, ox: gym.doorX, oz: gym.doorZ };
}

// 계단 구멍 사각형(셰이더가 바닥을 오려 낸다)
export function pitRect(gym) {
  const f = planGym(gym);
  return {
    x: f.ox - f.dx * (LEN / 2),
    z: f.oz - f.dz * (LEN / 2),
    ux: f.dx,
    uz: f.dz,
    halfLen: LEN / 2,
    halfWid: HALF_W,
  };
}

export function createGym(THREE, gym, M, signs, { heightAt = () => 0 } = {}) {
  const group = new THREE.Group();
  group.name = 'real-gym';
  const f = planGym(gym);
  // 지역 좌표: s 는 d 방향(벽 쪽이 +, 벽에서 s=0), t 는 옆
  const W = (s, y, t) => [f.ox + f.dx * s + f.tx * t, y, f.oz + f.dz * s + f.tz * t];
  const base = heightAt(f.ox - f.dx * 1.2, f.oz - f.dz * 1.2);

  // 구멍 안쪽(그림자 없이 구워 둔 색)
  const pit = new MeshData();
  const shade = (k) => col(0x8d8c86).map((v, i) => (i < 3 ? v * k : v));
  const toward = (n) => [n[0], 0, n[1]];
  const dn = [-f.dx, -f.dz];
  const stepLen = LEN / STEPS;
  const rise = DROP / STEPS;
  for (let i = 0; i < STEPS; i++) {
    const s0 = -LEN + i * stepLen;
    const s1 = s0 + stepLen;
    const yt = -rise * (i + 1);
    const k = 0.42 - 0.035 * i;
    // 디딤판
    pit.quadFacing(
      [W(s0, yt, -HALF_W), W(s1, yt, -HALF_W), W(s1, yt, HALF_W), W(s0, yt, HALF_W)],
      UV4,
      shade(k),
      [0, 1, 0],
    );
    // 챌판(위쪽 사람이 보는 면, 법선은 -d)
    pit.quadFacing(
      [W(s0, yt + rise, -HALF_W), W(s0, yt + rise, HALF_W), W(s0, yt, HALF_W), W(s0, yt, -HALF_W)],
      UV4,
      shade(k * 0.82),
      [dn[0], 0, dn[1]],
    );
    // 양쪽 벽(안쪽을 본다)
    for (const sg of [-1, 1]) {
      pit.quadFacing(
        [
          W(s0, yt, sg * HALF_W),
          W(s1, yt, sg * HALF_W),
          W(s1, 0, sg * HALF_W),
          W(s0, 0, sg * HALF_W),
        ],
        UV4,
        shade(0.34 - 0.03 * i),
        [-f.tx * sg, 0, -f.tz * sg],
      );
    }
  }
  // 끝 벽(건물 쪽): 콘크리트 + 어두운 문
  const wallS = 0.0;
  pit.quadFacing(
    [W(wallS, -DROP, -HALF_W), W(wallS, -DROP, HALF_W), W(wallS, 0, HALF_W), W(wallS, 0, -HALF_W)],
    UV4,
    shade(0.34),
    [dn[0], 0, dn[1]],
  );
  // 문 구멍과 틀
  const dw = 0.5;
  const dh = 1.95;
  pit.quadFacing(
    [
      W(wallS - 0.01, -DROP, -dw),
      W(wallS - 0.01, -DROP, dw),
      W(wallS - 0.01, -DROP + dh, dw),
      W(wallS - 0.01, -DROP + dh, -dw),
    ],
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    [
      [0.1, 0.07, 0.05, 1],
      [0.1, 0.07, 0.05, 1],
      [0.012, 0.012, 0.012, 1],
      [0.012, 0.012, 0.012, 1],
    ],
    [dn[0], 0, dn[1]],
  );
  // 바닥 얼룩진 마지막 칸
  pit.quadFacing(
    [
      W(-0.3, -DROP + 0.01, -HALF_W),
      W(0, -DROP + 0.01, -HALF_W),
      W(0, -DROP + 0.01, HALF_W),
      W(-0.3, -DROP + 0.01, HALF_W),
    ],
    UV4,
    shade(0.2),
    [0, 1, 0],
  );
  // 입구 둘레 턱(바닥 높이 위로 살짝)
  const rim = shade(0.95);
  for (const sg of [-1, 1]) {
    pit.quadFacing(
      [
        W(-LEN, 0.035, sg * HALF_W),
        W(0, 0.035, sg * HALF_W),
        W(0, 0.035, sg * (HALF_W + 0.14)),
        W(-LEN, 0.035, sg * (HALF_W + 0.14)),
      ],
      UV4,
      rim,
      [0, 1, 0],
    );
  }
  void toward;
  const pitGeo = toGeometry(THREE, pit);
  const pitMesh = new THREE.Mesh(pitGeo, M.mats.pit);
  pitMesh.position.y = base;
  pitMesh.name = 'gym-pit';
  group.add(pitMesh);

  // 난간(밝은 쇠 막대) + 문 위 작은 불빛
  const solid = new MeshData();
  const steel = col(0xb9bec4);
  const dark = col(0x2c3036);
  for (const sg of [-1, 1]) {
    const t = sg * (HALF_W - 0.1);
    const a = W(-LEN - 0.5, 0.95, t);
    const b = W(-LEN, 0.95, t);
    const c1 = W(-0.15, 0.95 - DROP + 0.25, t);
    addWireData(solid, a, b, 0.022, steel);
    addWireData(solid, b, c1, 0.022, steel);
    const lo = (p, k) => [p[0], p[1] - k, p[2]];
    addWireData(solid, lo(b, 0.45), lo(c1, 0.45), 0.014, steel);
    for (let i = 0; i <= 3; i++) {
      const tt = i / 3;
      const p = [
        b[0] + (c1[0] - b[0]) * tt,
        b[1] + (c1[1] - b[1]) * tt,
        b[2] + (c1[2] - b[2]) * tt,
      ];
      addWireData(solid, [p[0], p[1] - 0.95 - 0.0, p[2]], p, 0.02, steel);
    }
    addWireData(solid, [a[0], 0, a[2]], a, 0.022, steel);
  }
  const lampW = W(-0.05, -DROP + 2.25, 0);
  addBoxData(solid, {
    x: lampW[0],
    z: lampW[2],
    y: lampW[1],
    w: 0.3,
    h: 0.12,
    d: 0.08,
    ry: Math.atan2(-f.tz, f.tx),
    c: col(0xfff0b0),
  });
  void dark;
  const solidGeo = toGeometry(THREE, solid);
  const solidMesh = new THREE.Mesh(solidGeo, M.mats.solid);
  solidMesh.position.y = base;
  solidMesh.castShadow = true;
  group.add(solidMesh);

  // 간판 판들
  const signM = new MeshData();
  const propM = new MeshData();
  const sgnUv = signs.uv(
    gym.name ? `CROSSFIT ${gym.name.replace(/^크로스핏\s*/, '').split(/\s+/)[0]}` : 'CROSSFIT BOX',
    'gym',
  );
  // 세움 간판: 구멍 옆 보도, 카메라 쪽(남쪽)을 보는 방향으로
  const cands = [
    { nx: -f.dx, nz: -f.dz },
    { nx: f.tx, nz: f.tz },
    { nx: -f.tx, nz: -f.tz },
  ];
  cands.sort((p, q) => q.nz - p.nz);
  const nrm = cands[0];
  const sx = f.ox - f.dx * 2.8 + f.tx * 1.7;
  const sz = f.oz - f.dz * 2.8 + f.tz * 1.7;
  const sy = heightAt(sx, sz);
  const bw = 0.95;
  // 판 뒷받침(어두운 상자) + 앞면 글자 + 화살표
  addBoxData(propM, {
    x: sx,
    z: sz,
    y: sy + 0.12,
    w: bw,
    h: 1.55,
    d: 0.06,
    ry: Math.atan2(nrm.nx, nrm.nz),
    c: col(0x16171a),
  });
  const along = (ex, ez, s, y, off) => ({ x: sx + ex * off, z: sz + ez * off, y: sy + y, s });
  void along;
  // 양면 간판: 앞뒤 모두 글자와 화살표를 붙인다
  const yel = col(0xffd424);
  for (const sg of [1, -1]) {
    const nx0 = nrm.nx * sg;
    const nz0 = nrm.nz * sg;
    const fx = nx0 * 0.035;
    const fz = nz0 * 0.035;
    faceQuad(signM, {
      x: sx + fx,
      y: sy + 1.38,
      z: sz + fz,
      nx: nx0,
      nz: nz0,
      w: bw - 0.08,
      h: (bw - 0.08) / 4,
      uv: sgnUv,
    });
    const rx = nz0;
    const rz = -nx0;
    const P = (s, y) => [sx + fx * 1.4 + rx * s, sy + y, sz + fz * 1.4 + rz * s];
    const want = [nx0, 0, nz0];
    propM.quadFacing(
      [P(-0.12, 0.62), P(0.12, 0.62), P(0.12, 1.12), P(-0.12, 1.12)],
      UV4,
      yel,
      want,
    );
    const tri = [P(-0.32, 0.62), P(0.32, 0.62), P(0, 0.2)];
    propM.quadFacing([tri[0], tri[1], tri[2], tri[2]], UV4, yel, want);
  }
  // 받침 발
  addBoxData(propM, {
    x: sx,
    z: sz,
    y: sy,
    w: bw * 0.9,
    h: 0.12,
    d: 0.34,
    ry: Math.atan2(nrm.nx, nrm.nz),
    c: col(0x2c3036),
  });

  // 세로 간판: 벽 위쪽, 문 곁. 글자를 한 칸씩 쌓는다
  const bx = f.ox + f.tx * 1.3 - f.dx * 0.32;
  const bz = f.oz + f.tz * 1.3 - f.dz * 0.32;
  const bwid = 0.6;
  const bY0 = 3.1;
  const letter = 0.62;
  const ang = Math.atan2(-f.dz, f.dx);
  addBoxData(propM, {
    x: bx,
    z: bz,
    y: bY0 - 0.1,
    w: 0.62,
    h: letter * BLADE_TEXT.length + 0.2,
    d: 0.2,
    ry: ang,
    c: col(0x15161a),
  });
  // 벽에 붙이는 팔
  addBoxData(propM, {
    x: f.ox + f.tx * 1.3 - f.dx * 0.1,
    z: f.oz + f.tz * 1.3 - f.dz * 0.1,
    y: bY0 + 1.2,
    w: 0.34,
    h: 0.08,
    d: 0.1,
    ry: ang,
    c: col(0x2c3036),
  });
  for (let i = 0; i < BLADE_TEXT.length; i++) {
    const uv = signs.uv(BLADE_TEXT[i], 'gym');
    const um = (uv.u0 + uv.u1) / 2;
    const uh = (uv.u1 - uv.u0) * 0.19;
    const sub = { u0: um - uh, u1: um + uh, v0: uv.v0, v1: uv.v1 };
    const yy = bY0 + (BLADE_TEXT.length - i - 0.5) * letter;
    for (const sg of [-1, 1]) {
      faceQuad(signM, {
        x: bx + f.tx * sg * 0.106,
        z: bz + f.tz * sg * 0.106,
        y: yy,
        nx: f.tx * sg,
        nz: f.tz * sg,
        w: bwid - 0.06,
        h: letter - 0.04,
        uv: sub,
      });
    }
  }
  const propGeo = toGeometry(THREE, propM);
  const propMesh = new THREE.Mesh(propGeo, M.mats.solid);
  propMesh.castShadow = true;
  group.add(propMesh);
  const signGeo = toGeometry(THREE, signM);
  const signMesh = new THREE.Mesh(signGeo, M.mats.signs);
  signMesh.renderOrder = 1;
  group.add(signMesh);

  // 아주 옅은 노란 빛(깜빡)
  const tex = glowTexture(THREE);
  const glows = [];
  const mkGlow = (x, y, z, size, phase) => {
    const mat = new THREE.SpriteMaterial({
      map: tex,
      color: 0xffd23a,
      transparent: true,
      opacity: 0.1,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.position.set(x, y, z);
    sp.scale.set(size, size, 1);
    sp.renderOrder = 3;
    group.add(sp);
    glows.push({ sp, mat, phase });
  };
  mkGlow(bx, bY0 + 2.4, bz, 4.2, 0);
  mkGlow(sx, sy + 1.1, sz, 2.3, 1.7);
  const mouth = W(-LEN - 0.2, 0.6, 0);
  mkGlow(mouth[0], base + 0.5, mouth[2], 2.4, 3.1);

  return {
    group,
    rect: pitRect(gym),
    update(time) {
      for (const g of glows) {
        const k = 0.5 + 0.5 * Math.sin(time * 2.4 + g.phase);
        g.mat.opacity = 0.04 + 0.1 * k * k;
      }
    },
    dispose() {
      for (const g of [pitGeo, solidGeo, propGeo, signGeo]) g.dispose();
      for (const g of glows) g.mat.dispose();
      tex.dispose();
      group.removeFromParent();
    },
  };
}
