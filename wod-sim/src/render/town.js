// 동네 그리기: map.js 의 town 데이터에서 Three 그룹을 만든다. 기본 도형 조합과 canvas 글자만 쓴다.
// 낮의 밝고 친근한 분위기: 잔디, 보도, 길, 건물 넷(집, 편의점, 꽃집, 크로스핏 박스), 나무, 벤치, 가로등, 화단, 울타리.
// 한 번 만들어 두고 visible 만 바꾼다. 건물과 나무 잎은 선수를 가리면 반투명해지도록 따로 재질을 가진다.

import {
  Color,
  ExtrudeGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Quaternion,
  Shape,
  SphereGeometry,
  Vector3,
} from 'three';
import {
  addBall,
  addBox,
  addCyl,
  addPlane,
  makeCutaway,
  makeFadeable,
  mat,
  newGroup,
  signTexture,
  textTexture,
  tiledTexture,
} from './world-kit.js';
import { boxOf } from './occlusion.js';

// 간판 이름(지도 데이터의 label 과 따로: 화면에 쓰는 글)
const NAMES = { house: '우리 집', store: '편의점', florist: '꽃집', gym: 'CROSSFIT 박스' };

// 결정적 난수(같은 모양이 매번 나오게)
function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const shade = (hex, f) => '#' + new Color(hex).multiplyScalar(f).getHexString();

// ---- 바닥 ----
function grassTexture() {
  return tiledTexture(
    'grass',
    (g, w, h) => {
      const rnd = lcg(7);
      g.fillStyle = '#86b06f';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 700; i += 1) {
        g.fillStyle = rnd() > 0.5 ? 'rgba(120,170,90,0.35)' : 'rgba(90,140,70,0.3)';
        g.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 3, 5 + rnd() * 8);
      }
      g.fillStyle = 'rgba(255,255,255,0.05)';
      g.fillRect(0, 0, w, h / 2);
    },
    128,
    1,
    1,
  );
}

function paveTexture(base, repX, repZ) {
  return tiledTexture(
    `pave|${base}`,
    (g, w, h) => {
      g.fillStyle = base;
      g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(0,0,0,0.13)';
      g.lineWidth = 3;
      g.strokeRect(0, 0, w, h);
      g.beginPath();
      g.moveTo(w / 2, 0);
      g.lineTo(w / 2, h);
      g.stroke();
    },
    64,
    repX,
    repZ,
  );
}

function roadTexture() {
  return tiledTexture(
    'road',
    (g, w, h) => {
      const rnd = lcg(3);
      g.fillStyle = '#5d6068';
      g.fillRect(0, 0, w, h);
      for (let i = 0; i < 220; i += 1) {
        g.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.07)';
        g.fillRect(rnd() * w, rnd() * h, 2, 2);
      }
    },
    128,
    1,
    1,
  );
}

function addGround(g, place) {
  const b = place.bounds;
  const W = b.maxX - b.minX;
  const D = b.maxZ - b.minZ;
  // 맵 밖까지 이어지는 잔디(경계 밖이 비어 보이지 않게)
  const out = grassTexture();
  out.repeat.set(60, 60);
  const outer = new Mesh(new PlaneGeometry(240, 240), mat('#ffffff'));
  outer.material = outer.material.clone();
  outer.material.map = out;
  outer.rotation.x = -Math.PI / 2;
  outer.position.y = -0.04;
  outer.receiveShadow = true;
  g.add(outer);

  // 보도: 맵 전체를 덮는 블록 보도
  const pave = new Mesh(new PlaneGeometry(W, D), mat('#ffffff'));
  pave.material = pave.material.clone();
  pave.material.map = paveTexture('#d6d5d2', W / 1.2, D / 1.2);
  pave.rotation.x = -Math.PI / 2;
  pave.position.set((b.minX + b.maxX) / 2, 0, (b.minZ + b.maxZ) / 2);
  pave.receiveShadow = true;
  g.add(pave);

  // 길(동쪽, 서쪽 바깥): 아스팔트, 연석, 가운데 점선, 건널목
  for (const side of [-1, 1]) {
    const x0 = side > 0 ? b.maxX : b.minX;
    const cx = x0 + side * 5;
    const road = new Mesh(new PlaneGeometry(10, 120), mat('#ffffff'));
    road.material = road.material.clone();
    const tex = roadTexture();
    tex.repeat.set(5, 30);
    road.material.map = tex;
    road.rotation.x = -Math.PI / 2;
    road.position.set(cx, 0.005, 0);
    road.receiveShadow = true;
    g.add(road);
    addBox(g, {
      w: 0.35,
      h: 0.14,
      d: 120,
      x: x0 + side * 0.18,
      z: 0,
      color: '#bdbdb8',
      cast: false,
    });
    for (let z = -58; z <= 58; z += 4) {
      addBox(g, { w: 0.18, h: 0.012, d: 1.8, x: cx, y: 0.005, z, color: '#f1e29a', cast: false });
    }
    // 건널목: 공원 길(z 0) 앞
    for (let i = -3; i <= 3; i += 1) {
      addBox(g, {
        w: 4.6,
        h: 0.014,
        d: 0.5,
        x: cx,
        y: 0.005,
        z: i * 0.95,
        color: '#f4f4f1',
        cast: false,
      });
    }
  }
}

// 바닥 띠(rug)는 그리는 순서대로 조금씩 높게 얹는다
function addRugs(g, place) {
  let k = 0;
  for (const p of place.props) {
    if (p.kind !== 'rug') continue;
    k += 1;
    const top = 0.012 + k * 0.004;
    if (p.id === 'park-lawn') {
      const m = mat('#ffffff').clone();
      const t = grassTexture();
      t.repeat.set(p.w / 3, p.d / 3);
      m.map = t;
      addBox(g, { w: p.w, h: top, d: p.d, x: p.x, z: p.z, color: m, cast: false });
    } else if (p.id === 'park-path') {
      const m = mat('#ffffff').clone();
      const t = paveTexture(p.color, p.w / 1.0, 1.6);
      m.map = t;
      addBox(g, { w: p.w, h: top, d: p.d, x: p.x, z: p.z, color: m, cast: false });
    } else {
      // 디딤돌 길: 돌 몇 개
      addBox(g, { w: p.w, h: top, d: p.d, x: p.x, z: p.z, color: p.color, cast: false });
      const rnd = lcg(11 + k);
      const n = Math.floor(Math.max(p.w, p.d) / 0.8);
      for (let i = 0; i < n; i += 1) {
        const along = p.d >= p.w;
        addBox(g, {
          w: along ? p.w * 0.62 : 0.55,
          h: 0.02,
          d: along ? 0.55 : p.d * 0.62,
          x: p.x + (along ? (rnd() - 0.5) * 0.15 : (i - (n - 1) / 2) * 0.8),
          y: top,
          z: p.z + (along ? (i - (n - 1) / 2) * 0.8 : (rnd() - 0.5) * 0.15),
          color: shade(p.color, 1.08),
          cast: false,
        });
      }
    }
  }
}

// ---- 건물 ----
function windowAt(
  b,
  side,
  u,
  y,
  ww,
  wh,
  { glass = '#a9d6ee', frame = '#f4f1ea', sill = true } = {},
) {
  const d = b.d / 2;
  const zf = side * (d + 0.05);
  addBox(b.g, {
    w: ww + 0.2,
    h: wh + 0.2,
    d: 0.1,
    x: u,
    y: y - 0.1,
    z: zf,
    color: frame,
    cast: false,
  });
  addBox(b.g, {
    w: ww,
    h: wh,
    d: 0.08,
    x: u,
    y,
    z: zf + side * 0.05,
    color: mat(glass, { rough: 0.15, metal: 0.25, emissive: '#35607a', emissiveIntensity: 0.35 }),
    cast: false,
  });
  addBox(b.g, { w: 0.05, h: wh, d: 0.04, x: u, y, z: zf + side * 0.1, color: frame, cast: false });
  addBox(b.g, {
    w: ww,
    h: 0.05,
    d: 0.04,
    x: u,
    y: y + wh / 2,
    z: zf + side * 0.1,
    color: frame,
    cast: false,
  });
  if (sill)
    addBox(b.g, {
      w: ww + 0.4,
      h: 0.1,
      d: 0.3,
      x: u,
      y: y - 0.2,
      z: zf + side * 0.12,
      color: frame,
      cast: false,
    });
}

function windowRow(b, side, count, y, ww, wh, skipU = [], opts) {
  for (let i = 0; i < count; i += 1) {
    const u = -b.w / 2 + ((i + 0.5) * b.w) / count;
    if (skipU.some((s) => Math.abs(u - s) < 1.5)) continue;
    windowAt(b, side, u, y, ww, wh, opts);
  }
}

function signBoard(b, side, { text, u = 0, y, w, h, bg, fg, border }) {
  const d = b.d / 2;
  addBox(b.g, {
    w: w + 0.2,
    h: h + 0.2,
    d: 0.2,
    x: u,
    y: y - 0.1,
    z: side * (d + 0.1),
    color: shade(bg, 0.6),
    cast: false,
  });
  addPlane(b.g, {
    tex: signTexture(text, { bg, fg, border, w: 512, h: Math.round((512 * h) / w) }),
    w,
    h,
    x: u,
    y: y + h / 2,
    z: side * (d + 0.215),
    ry: side > 0 ? 0 : Math.PI,
  });
}

function awning(b, side, u, w, y, colors) {
  const d = b.d / 2;
  const n = Math.max(4, Math.round(w / 0.5));
  const slant = 0.32;
  for (let i = 0; i < n; i += 1) {
    const m = addBox(b.g, {
      w: w / n,
      h: 0.07,
      d: 1.3,
      x: u - w / 2 + ((i + 0.5) * w) / n,
      y,
      z: side * (d + 0.62),
      color: colors[i % colors.length],
      cast: true,
    });
    m.rotation.x = side * slant;
  }
}

function doorAt(
  b,
  side,
  u,
  { leaf = '#7a4a2e', frame = '#f4f1ea', glassy = false, w = 1.5, h = 2.45 },
) {
  const d = b.d / 2;
  const zf = side * (d + 0.05);
  addBox(b.g, { w: w + 0.3, h: h + 0.15, d: 0.12, x: u, y: 0, z: zf, color: frame, cast: false });
  addBox(b.g, {
    w,
    h,
    d: 0.1,
    x: u,
    y: 0,
    z: zf + side * 0.05,
    color: glassy
      ? mat('#b9e0f0', { rough: 0.15, metal: 0.2, emissive: '#35607a', emissiveIntensity: 0.3 })
      : leaf,
    cast: false,
  });
  if (glassy)
    addBox(b.g, {
      w: 0.06,
      h,
      d: 0.05,
      x: u,
      y: 0,
      z: zf + side * 0.12,
      color: frame,
      cast: false,
    });
  addBall(b.g, {
    r: 0.06,
    x: u + w * 0.34,
    y: 1.1,
    z: zf + side * 0.14,
    color: '#e8c14a',
    cast: false,
  });
  addBox(b.g, {
    w: w + 0.9,
    h: 0.12,
    d: 0.8,
    x: u,
    y: 0,
    z: side * (d + 0.4),
    color: '#b9b4a6',
    cast: false,
  }); // 디딤단
}

function prismRoof(b, rise, color) {
  const hw = b.d / 2 + 0.45;
  const s = new Shape();
  s.moveTo(-hw, 0);
  s.lineTo(hw, 0);
  s.lineTo(0, rise);
  s.closePath();
  const len = b.w + 0.9;
  const geo = new ExtrudeGeometry(s, { depth: len, bevelEnabled: false });
  geo.rotateY(-Math.PI / 2);
  geo.translate(len / 2, 0, 0);
  const m = new Mesh(geo, mat(color));
  m.position.y = b.h;
  m.castShadow = true;
  m.receiveShadow = true;
  b.g.add(m);
}

function newBuilding(c) {
  return { g: newGroup(`building-${c.id}`), w: c.w, d: c.d, h: c.h, c };
}

function buildingBase(b, { trim, plinth }) {
  const { c } = b;
  addBox(b.g, { w: c.w, h: c.h, d: c.d, color: c.color });
  addBox(b.g, { w: c.w + 0.15, h: 0.4, d: c.d + 0.15, color: plinth, cast: false });
  if (trim)
    addBox(b.g, { w: c.w + 0.1, h: 0.18, d: c.d + 0.1, y: c.h - 0.18, color: trim, cast: false });
}

function buildHouse(c, doorU) {
  const b = newBuilding(c);
  const side = 1; // 앞이 +z(남쪽)
  buildingBase(b, { plinth: '#a86b53', trim: '#f0d4c3' });
  prismRoof(b, 1.9, '#7d4a3c');
  // 굴뚝
  addBox(b.g, { w: 0.7, h: 1.6, d: 0.7, x: c.w * 0.28, y: c.h + 0.9, z: -0.4, color: '#a35f4d' });
  addBox(b.g, { w: 0.9, h: 0.12, d: 0.9, x: c.w * 0.28, y: c.h + 2.5, z: -0.4, color: '#6e463b' });
  windowRow(b, side, 3, 1.5, 1.25, 1.35, [doorU], {});
  windowRow(b, -side, 3, 1.5, 1.25, 1.35, [], {});
  for (const sx of [-1, 1]) {
    // 옆면 창(가운데 하나)
    addBox(b.g, {
      w: 0.1,
      h: 1.5,
      d: 1.3,
      x: sx * (c.w / 2 + 0.05),
      y: 1.4,
      z: 0,
      color: '#f4f1ea',
      cast: false,
    });
    addBox(b.g, {
      w: 0.08,
      h: 1.3,
      d: 1.1,
      x: sx * (c.w / 2 + 0.1),
      y: 1.5,
      z: 0,
      color: mat('#a9d6ee', { rough: 0.15, emissive: '#35607a', emissiveIntensity: 0.35 }),
      cast: false,
    });
  }
  doorAt(b, side, doorU, { leaf: '#6b4a8a' });
  signBoard(b, side, {
    text: NAMES.house,
    u: doorU,
    y: 2.85,
    w: 2.2,
    h: 0.7,
    bg: '#8b5a3c',
    fg: '#fff3dd',
    border: '#e8c98f',
  });
  signBoard(b, -side, {
    text: NAMES.house,
    u: 0,
    y: 2.6,
    w: 2.4,
    h: 0.75,
    bg: '#8b5a3c',
    fg: '#fff3dd',
    border: '#e8c98f',
  });
  // 창가 화분
  for (const u of [-c.w * 0.3, c.w * 0.3]) {
    if (Math.abs(u - doorU) < 1.6) continue;
    addBox(b.g, {
      w: 1.2,
      h: 0.22,
      d: 0.3,
      x: u,
      y: 1.05,
      z: c.d / 2 + 0.3,
      color: '#8b5a3c',
      cast: false,
    });
    for (let i = 0; i < 4; i += 1)
      addBall(b.g, {
        r: 0.13,
        x: u - 0.45 + i * 0.3,
        y: 1.38,
        z: c.d / 2 + 0.3,
        color: ['#e86a8a', '#f5c542', '#e86a8a', '#ffffff'][i],
        cast: false,
      });
  }
  return b;
}

function buildStore(c, doorU) {
  const b = newBuilding(c);
  const side = 1;
  buildingBase(b, { plinth: '#4b78a3', trim: '#eaf3fb' });
  // 옥상 난간과 실외기
  addBox(b.g, { w: c.w + 0.3, h: 0.5, d: 0.25, y: c.h, z: c.d / 2 + 0.05, color: '#4f86b5' });
  addBox(b.g, { w: c.w + 0.3, h: 0.5, d: 0.25, y: c.h, z: -c.d / 2 - 0.05, color: '#4f86b5' });
  addBox(b.g, { w: 0.25, h: 0.5, d: c.d + 0.3, x: c.w / 2 + 0.05, y: c.h, color: '#4f86b5' });
  addBox(b.g, { w: 0.25, h: 0.5, d: c.d + 0.3, x: -c.w / 2 - 0.05, y: c.h, color: '#4f86b5' });
  addBox(b.g, { w: 1.6, h: 0.8, d: 1.0, x: -2.2, y: c.h + 0.5, z: -1, color: '#c9ced4' });
  addBox(b.g, { w: 1.2, h: 0.6, d: 0.9, x: 1.4, y: c.h + 0.5, z: 0.2, color: '#c9ced4' });
  // 큰 유리 진열창 둘과 유리문
  windowAt(b, side, doorU - 3.2, 0.9, 2.6, 1.7, { sill: false });
  windowAt(b, side, doorU + 3.2, 0.9, 2.6, 1.7, { sill: false });
  doorAt(b, side, doorU, { glassy: true, w: 1.9 });
  windowRow(b, side, 4, 3.0, 1.6, 0.6, [], { sill: false });
  windowRow(b, -side, 4, 1.7, 1.5, 1.0, [], {});
  awning(b, side, doorU, c.w * 0.9, 2.75, ['#f5f5f2', '#3f86c9']);
  signBoard(b, side, {
    text: NAMES.store,
    u: 0,
    y: 3.2,
    w: 4.6,
    h: 0.75,
    bg: '#1f4f8a',
    fg: '#ffffff',
    border: '#9cc8f2',
  });
  signBoard(b, -side, {
    text: NAMES.store,
    u: 0,
    y: 2.7,
    w: 4.6,
    h: 0.9,
    bg: '#1f4f8a',
    fg: '#ffffff',
    border: '#9cc8f2',
  });
  return b;
}

function buildFlorist(c, doorU) {
  const b = newBuilding(c);
  const side = -1; // 앞이 -z(북쪽)
  buildingBase(b, { plinth: '#b99a45', trim: '#fff6d8' });
  addBox(b.g, { w: c.w + 0.5, h: 0.3, d: c.d + 0.5, y: c.h, color: '#c98a2b' });
  // 옥상 화단
  for (let i = 0; i < 5; i += 1) {
    addBox(b.g, {
      w: 1.0,
      h: 0.3,
      d: 0.5,
      x: -3 + i * 1.5,
      y: c.h + 0.3,
      z: 0.5,
      color: '#9a6b3f',
    });
    addBall(b.g, {
      r: 0.4,
      ry: 0.3,
      x: -3 + i * 1.5,
      y: c.h + 0.75,
      z: 0.5,
      color: ['#f08fb4', '#ffd35c', '#ffffff', '#f08fb4', '#ffd35c'][i],
      cast: false,
    });
  }
  windowAt(b, side, doorU - 2.6, 0.8, 2.2, 1.6, { sill: false });
  windowAt(b, side, doorU + 2.6, 0.8, 2.2, 1.6, { sill: false });
  doorAt(b, side, doorU, { leaf: '#d9658a', w: 1.4 });
  windowRow(b, -side, 3, 1.4, 1.5, 1.3, [], {});
  awning(b, side, doorU, c.w * 0.92, 2.7, ['#f6b8cc', '#ffffff']);
  signBoard(b, side, {
    text: NAMES.florist,
    u: 0,
    y: 3.05,
    w: 2.4,
    h: 0.6,
    bg: '#d9658a',
    fg: '#fff8e8',
    border: '#ffd9e6',
  });
  signBoard(b, -side, {
    text: NAMES.florist,
    u: 0,
    y: 2.7,
    w: 2.6,
    h: 0.8,
    bg: '#d9658a',
    fg: '#fff8e8',
    border: '#ffd9e6',
  });
  // 문 앞 꽃통
  const rnd = lcg(41);
  for (let i = 0; i < 5; i += 1) {
    const u = doorU - 3.2 + i * 1.6;
    if (Math.abs(u - doorU) < 1.1) continue;
    addCyl(b.g, { r: 0.28, h: 0.5, x: u, z: side * (c.d / 2 + 0.6), color: '#8aa0a8' });
    for (let k = 0; k < 6; k += 1) {
      addBall(b.g, {
        r: 0.13,
        x: u + (rnd() - 0.5) * 0.4,
        y: 0.65 + rnd() * 0.25,
        z: side * (c.d / 2 + 0.6) + (rnd() - 0.5) * 0.4,
        color: ['#f2557f', '#ffd35c', '#c27ae8', '#ffffff', '#ff9a4a'][(i + k) % 5],
        cast: false,
      });
    }
  }
  return b;
}

function barbellTexture() {
  return textTexture(
    'barbell-sign',
    (g, w, h) => {
      g.fillStyle = '#ff8a1f';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#20232a';
      g.fillRect(w * 0.08, h * 0.08, w * 0.84, h * 0.84);
      g.fillStyle = '#d6dadf';
      g.fillRect(w * 0.18, h * 0.47, w * 0.64, h * 0.06); // 바
      for (const [x, hh, col] of [
        [0.3, 0.56, '#ff8a1f'],
        [0.36, 0.42, '#f2f2f2'],
        [0.64, 0.42, '#f2f2f2'],
        [0.7, 0.56, '#ff8a1f'],
      ]) {
        g.fillStyle = col;
        g.fillRect(w * (x - 0.025), h * (0.5 - hh / 2), w * 0.05, h * hh);
      }
    },
    256,
    256,
  );
}

function whiteboardTexture() {
  return textTexture(
    'whiteboard',
    (g, w, h) => {
      g.fillStyle = '#f4f5f2';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#9aa0a6';
      g.lineWidth = 10;
      g.strokeRect(5, 5, w - 10, h - 10);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const lines = [
        ['TODAY WOD', 64, '#1f3b8a', 80],
        ['AMRAP 12:00', 70, '#111111', 190],
        ['DEADLIFT  BURPEE  ROW', 40, '#111111', 290],
        ['오늘도 운동 가요!', 46, '#d9531e', 390],
      ];
      for (const [t, s, c, y] of lines) {
        g.fillStyle = c;
        g.font = `800 ${s}px "Apple SD Gothic Neo", "Noto Sans KR", Arial, sans-serif`;
        g.fillText(t, w / 2, y);
      }
    },
    512,
    460,
  );
}

function buildGym(c, doorU) {
  const b = newBuilding(c);
  const side = -1;
  buildingBase(b, { plinth: '#2c2f36', trim: '#ff8a1f' });
  // 주황 띠와 지붕
  addBox(b.g, { w: c.w + 0.1, h: 0.35, d: c.d + 0.1, y: 3.55, color: '#ff8a1f', cast: false });
  addBox(b.g, { w: c.w + 0.6, h: 0.35, d: c.d + 0.6, y: c.h, color: '#2a2d33' });
  for (let i = 0; i < 3; i += 1)
    addBox(b.g, {
      w: 1.1,
      h: 0.6,
      d: 1.1,
      x: -3.5 + i * 3.4,
      y: c.h + 0.35,
      z: -0.2,
      color: '#9aa1a8',
    });
  // 큰 유리 앞면 + 문
  windowAt(b, side, doorU - 3.6, 0.7, 3.0, 2.2, {
    sill: false,
    frame: '#1b1d22',
    glass: '#9fcbe0',
  });
  windowAt(b, side, doorU + 3.6, 0.7, 3.0, 2.2, {
    sill: false,
    frame: '#1b1d22',
    glass: '#9fcbe0',
  });
  doorAt(b, side, doorU, { glassy: true, w: 2.0, h: 2.5, frame: '#1b1d22' });
  windowRow(b, -side, 4, 2.3, 2.0, 1.4, [], { frame: '#1b1d22' });
  windowRow(b, side, 3, 3.5, 1.6, 0.4, [], { sill: false, frame: '#1b1d22' });
  // 앞 간판 (큰 글씨) 와 뒤 간판
  signBoard(b, side, {
    text: NAMES.gym,
    u: 0,
    y: 3.5,
    w: 5.4,
    h: 0.75,
    bg: '#1b1d22',
    fg: '#ff9a2e',
    border: '#ff8a1f',
  });
  signBoard(b, -side, {
    text: NAMES.gym,
    u: 0,
    y: 3.1,
    w: 6.0,
    h: 0.95,
    bg: '#1b1d22',
    fg: '#ff9a2e',
    border: '#ff8a1f',
  });
  // 문 옆 바벨 그림 간판(동그란 판)
  const bx = doorU + 1.9;
  addPlane(b.g, {
    tex: barbellTexture(),
    w: 0.95,
    h: 0.95,
    x: bx,
    y: 1.95,
    z: side * (c.d / 2 + 0.07),
    ry: Math.PI,
    double: true,
  });
  // 옥상 간판(뒤에서도 보이게 양면): 바벨 그림
  addBox(b.g, { w: 0.15, h: 1.3, d: 0.15, x: -5.4, y: c.h + 0.3, z: 0, color: '#2a2d33' });
  addBox(b.g, { w: 0.15, h: 1.3, d: 0.15, x: 5.4, y: c.h + 0.3, z: 0, color: '#2a2d33' });
  addPlane(b.g, { tex: barbellTexture(), w: 2.0, h: 2.0, x: 0, y: c.h + 1.6, z: 0, double: true });
  return b;
}

const BUILDERS = { house: buildHouse, store: buildStore, florist: buildFlorist, gym: buildGym };

// ---- 나무, 가로등, 벤치, 화단, 울타리, 간판 ----
const CROWNS = ['#58a85a', '#4c9a52', '#6bb35c', '#5fae6a'];

function makeTree(p, k, withFade) {
  const g = newGroup(`tree-${p.id}`);
  g.position.set(p.x, 0, p.z);
  const trunk = addCyl(g, { r: 0.2, rTop: 0.14, h: p.h * 0.78, color: '#7a5233' });
  trunk.castShadow = true;
  const crown = newGroup('crown');
  const col = CROWNS[k % CROWNS.length];
  const r = p.crown;
  addBall(crown, { r, ry: r * 0.9, y: p.h - 0.1, color: col });
  addBall(crown, {
    r: r * 0.72,
    ry: r * 0.66,
    x: r * 0.25,
    y: p.h + r * 0.55,
    z: -r * 0.1,
    color: shade(col, 1.1),
  });
  g.add(crown);
  return { g, crown, fade: withFade ? makeFadeable(crown) : null };
}

function makeLamp(p) {
  const g = newGroup(`lamp-${p.id}`);
  g.position.set(p.x, 0, p.z);
  addCyl(g, { r: 0.14, h: 0.25, color: '#2a2d34' });
  addCyl(g, { r: 0.05, h: p.h - 0.2, color: '#3a3d45' });
  addBox(g, { w: 0.5, h: 0.06, d: 0.06, x: 0.2, y: p.h - 0.25, color: '#3a3d45' });
  addBall(g, {
    r: 0.17,
    ry: 0.2,
    x: 0.42,
    y: p.h - 0.28,
    color: mat('#fff3c4', { emissive: '#ffe08a', emissiveIntensity: 0.55 }),
    cast: false,
  });
  return g;
}

function makeBench(p) {
  const g = newGroup(`bench-${p.id}`);
  g.position.set(p.x, 0, p.z);
  const back = p.z < 0 ? -1 : 1; // 등받이는 공원 길(z 0) 반대쪽
  const wood = p.color;
  addBox(g, { w: p.w, h: 0.07, d: 0.5, y: 0.42, color: wood });
  addBox(g, { w: p.w, h: 0.4, d: 0.06, y: 0.55, z: back * 0.24, color: shade(wood, 0.92) });
  for (const sx of [-1, 1])
    addBox(g, { w: 0.07, h: 0.42, d: 0.5, x: sx * (p.w / 2 - 0.1), color: '#3a3d45' });
  return g;
}

function makeFlowerbed(p, k) {
  const g = newGroup(`bed-${p.id}`);
  g.position.set(p.x, 0, p.z);
  addBox(g, { w: p.w, h: 0.3, d: p.d, color: '#6b4a2f' });
  addBox(g, { w: p.w + 0.1, h: 0.32, d: 0.1, z: -p.d / 2, color: '#b56a4a' });
  addBox(g, { w: p.w + 0.1, h: 0.32, d: 0.1, z: p.d / 2, color: '#b56a4a' });
  addBox(g, { w: 0.1, h: 0.32, d: p.d, x: -p.w / 2, color: '#b56a4a' });
  addBox(g, { w: 0.1, h: 0.32, d: p.d, x: p.w / 2, color: '#b56a4a' });
  const rnd = lcg(100 + k);
  const base = new Color(p.color);
  for (let i = 0; i < 26; i += 1) {
    const x = (rnd() - 0.5) * (p.w - 0.3);
    const z = (rnd() - 0.5) * (p.d - 0.3);
    addBall(g, { r: 0.16, ry: 0.1, x, y: 0.38, z, color: '#4f9a4d', cast: false });
    const flower = base.clone().offsetHSL((rnd() - 0.5) * 0.06, 0, (rnd() - 0.5) * 0.12);
    addBall(g, {
      r: 0.09,
      x,
      y: 0.5 + rnd() * 0.1,
      z,
      color: '#' + flower.getHexString(),
      cast: false,
    });
  }
  return g;
}

// 울타리: 낮은 산울타리 + 위에 둥근 잎 덩어리(InstancedMesh)
function makeHedge(p) {
  const g = newGroup(`hedge-${p.id}`);
  g.position.set(p.x, 0, p.z);
  addBox(g, { w: p.w, h: p.h * 0.5, d: p.d, color: '#4d9448', cast: true });
  const n = Math.floor(p.w / 0.9);
  const geo = new SphereGeometry(0.5, 8, 6);
  const mesh = new InstancedMesh(geo, mat('#5aa655'), n);
  const m = new Matrix4();
  const q = new Quaternion();
  const rnd = lcg(5 + Math.round(p.x));
  for (let i = 0; i < n; i += 1) {
    const s = 0.9 + rnd() * 0.3;
    m.compose(
      new Vector3(-p.w / 2 + (i + 0.5) * (p.w / n), p.h * 0.5, (rnd() - 0.5) * 0.2),
      q,
      new Vector3(s * 1.05, s * 0.6, 0.85),
    );
    mesh.setMatrixAt(i, m);
  }
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  g.add(mesh);
  return g;
}

// 안내판: 양면 A자 간판. 박스 입구 쪽은 화이트보드, 편의점은 글자판
function makeSign(p) {
  const g = newGroup(`sign-${p.id}`);
  g.position.set(p.x, 0, p.z);
  if (p.id === 'sign-gym') {
    const tex = whiteboardTexture();
    addBox(g, { w: 1.4, h: 0.08, d: 0.5, y: 0.0, color: '#3a3d45' });
    for (const sx of [-1, 1])
      addBox(g, { w: 0.06, h: 1.15, d: 0.06, x: sx * 0.6, color: '#3a3d45' });
    addBox(g, { w: 1.3, h: 1.0, d: 0.06, y: 0.2, z: 0, color: '#d4d7dc' });
    addPlane(g, { tex, w: 1.2, h: 1.07, y: 0.73, z: 0.04, double: false });
    addPlane(g, { tex, w: 1.2, h: 1.07, y: 0.73, z: -0.04, ry: Math.PI });
    return g;
  }
  const tex = signTexture(p.label, {
    bg: '#fff4d6',
    fg: '#3a2c1c',
    border: '#c9a35a',
    w: 512,
    h: 256,
  });
  addBox(g, { w: 1.0, h: 0.8, d: 0.07, y: 0.35, color: '#9a6b3f' });
  addPlane(g, { tex, w: 0.92, h: 0.46, y: 0.78, z: 0.045 });
  addPlane(g, { tex, w: 0.92, h: 0.46, y: 0.78, z: -0.045, ry: Math.PI });
  for (const sx of [-1, 1]) addBox(g, { w: 0.06, h: 0.4, d: 0.06, x: sx * 0.4, color: '#6e4a2a' });
  return g;
}

// 맵 바깥 나무숲: 경계 밖이 비어 보이지 않게 둔다(충돌 없음, 그림자 없음)
function addOuterTrees(g, b) {
  const rnd = lcg(77);
  const out = newGroup('outer-trees');
  const spots = [];
  for (let x = b.minX - 8; x <= b.maxX + 8; x += 4.5) {
    spots.push([x + rnd() * 2, b.minZ - 3 - rnd() * 6]);
    spots.push([x + rnd() * 2, b.maxZ + 3 + rnd() * 6]);
  }
  for (let z = b.minZ; z <= b.maxZ; z += 5) {
    spots.push([b.minX - 11 - rnd() * 4, z + rnd() * 2]);
    spots.push([b.maxX + 11 + rnd() * 4, z + rnd() * 2]);
  }
  spots.forEach(([x, z], i) => {
    const t = makeTree(
      { id: `o${i}`, x, z, h: 3 + rnd() * 1.5, crown: 1.3 + rnd() * 0.6 },
      i,
      false,
    );
    t.g.traverse((o) => {
      if (o.isMesh) o.castShadow = false;
    });
    out.add(t.g);
  });
  g.add(out);
}

// place: PLACES.town. 돌려주는 값: { group, occluders: [{ box, fade }] }
export function buildTown(place) {
  const group = newGroup('town');
  const occluders = [];
  addGround(group, place);
  addRugs(group, place);

  const doorsByBuilding = new Map();
  for (const c of place.colliders) {
    // 건물 앞쪽: 북쪽 줄(z<0)은 +z, 남쪽 줄은 -z 로 문이 난다. 가장 가까운 문의 x 로 문 자리를 정한다.
    const front = c.z < 0 ? c.z + c.d / 2 : c.z - c.d / 2;
    let door = null;
    for (const d of place.doors) {
      if (Math.abs(d.z - front) < 2.5 && Math.abs(d.x - c.x) <= c.w / 2) door = d;
    }
    doorsByBuilding.set(c.id, door);
  }

  for (const c of place.colliders) {
    const build = BUILDERS[c.id];
    if (!build) continue;
    const door = doorsByBuilding.get(c.id);
    const b = build(c, door ? door.x - c.x : c.id === 'store' ? 3.2 : -2.5);
    b.g.position.set(c.x, 0, c.z);
    group.add(b.g);
    occluders.push({
      id: c.id,
      box: boxOf({ ...c, h: c.h + 2.4 }),
      fade: makeCutaway(b.g, {
        cutY: 1.0,
        topY: c.h + 3.5,
        minAlpha: 0.22,
        cap: { w: c.w - 0.3, d: c.d - 0.3, color: '#8b7d6b' },
      }),
    });
  }

  let k = 0;
  for (const p of place.props) {
    k += 1;
    if (p.kind === 'tree') {
      const t = makeTree(p, k, true);
      group.add(t.g);
      occluders.push({
        id: p.id,
        box: boxOf({
          x: p.x,
          z: p.z,
          w: p.crown * 1.7,
          d: p.crown * 1.7,
          h: p.h + p.crown * 1.3,
          yMin: p.h * 0.45,
        }),
        fade: t.fade,
      });
    } else if (p.kind === 'lamp') group.add(makeLamp(p));
    else if (p.kind === 'bench') group.add(makeBench(p));
    else if (p.kind === 'flowerbed') group.add(makeFlowerbed(p, k));
    else if (p.kind === 'hedge') group.add(makeHedge(p));
    else if (p.kind === 'sign') group.add(makeSign(p));
  }
  addOuterTrees(group, place.bounds);

  // 합쳐서 정적으로 두면 행렬 갱신을 건너뛴다
  group.traverse((o) => {
    if (!o.userData.fadeRoot) o.matrixAutoUpdate = false;
    o.updateMatrix();
  });
  return { group, occluders };
}
