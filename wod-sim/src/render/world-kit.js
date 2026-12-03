// 월드 그리기 공용 도구: 재질 캐시, 기본 도형 쌓기, canvas 글자 텍스처(간판).
// Blender 에셋 없이 기본 도형 조합으로 집과 동네를 만든다. 장면에 한 번 만들어 두고 계속 쓴다(해제하지 않는다).

import {
  BoxGeometry,
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Plane,
  PlaneGeometry,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
} from 'three';

const mats = new Map();
// 색마다 하나만 만들어 같이 쓴다. 투명도를 바꿀 물체는 cloneMats 로 따로 가진다.
export function mat(color, opts = {}) {
  const { rough = 0.88, metal = 0, emissive = null, emissiveIntensity = 1 } = opts;
  const key = `${color}|${rough}|${metal}|${emissive}|${emissiveIntensity}`;
  let m = mats.get(key);
  if (!m) {
    m = new MeshStandardMaterial({ color, roughness: rough, metalness: metal });
    if (emissive) {
      m.emissive.set(emissive);
      m.emissiveIntensity = emissiveIntensity;
    }
    mats.set(key, m);
  }
  return m;
}

const boxGeo = new BoxGeometry(1, 1, 1);
const cylGeo = new CylinderGeometry(1, 1, 1, 14);
const sphereGeo = new SphereGeometry(1, 14, 10);

// 상자: 가운데 (x, z), 바닥 높이 y, 크기 w(x) h(y) d(z). color 는 색 문자열 또는 재질.
export function addBox(
  parent,
  { w, h, d, x = 0, y = 0, z = 0, color, cast = true, receive = true, ry = 0 },
) {
  const m = new Mesh(boxGeo, typeof color === 'string' ? mat(color) : color);
  m.scale.set(w, h, d);
  m.position.set(x, y + h / 2, z);
  m.rotation.y = ry;
  m.castShadow = cast;
  m.receiveShadow = receive;
  parent.add(m);
  return m;
}

// 원기둥: 가운데 (x, z), 바닥 높이 y, 반지름 r, 높이 h
export function addCyl(
  parent,
  { r, h, x = 0, y = 0, z = 0, color, cast = true, receive = true, rTop = null },
) {
  const g = rTop === null ? cylGeo : new CylinderGeometry(rTop, r, 1, 14);
  const m = new Mesh(g, typeof color === 'string' ? mat(color) : color);
  m.scale.set(rTop === null ? r : 1, h, rTop === null ? r : 1);
  m.position.set(x, y + h / 2, z);
  m.castShadow = cast;
  m.receiveShadow = receive;
  parent.add(m);
  return m;
}

// 공(타원도 됨): 가운데 (x, y, z), 반지름 rx ry rz
export function addBall(parent, { r, ry = r, rz = r, x = 0, y = 0, z = 0, color, cast = true }) {
  const m = new Mesh(sphereGeo, typeof color === 'string' ? mat(color) : color);
  m.scale.set(r, ry, rz);
  m.position.set(x, y, z);
  m.castShadow = cast;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

// 글자 텍스처: 둥근 판 하나에 한 줄 또는 여러 줄. 한글이 나오도록 시스템 한글 글꼴을 앞에 둔다.
const FONT =
  '"Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", "Helvetica Neue", Arial, sans-serif';
const texCache = new Map();

export function textTexture(key, draw, w = 512, h = 160) {
  let t = texCache.get(key);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  texCache.set(key, t);
  return t;
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

// 간판 글자판 텍스처: 바탕색 둥근 판 + 테두리 + 가운데 글자(글자 크기는 판에 맞게 줄인다)
export function signTexture(
  text,
  { bg, fg, border = null, w = 512, h = 160, font = FONT, bold = 800 },
) {
  return textTexture(
    `sign|${text}|${bg}|${fg}|${w}x${h}`,
    (g) => {
      g.fillStyle = bg;
      roundRect(g, 0, 0, w, h, h * 0.16);
      g.fill();
      if (border) {
        g.strokeStyle = border;
        g.lineWidth = h * 0.06;
        roundRect(g, h * 0.05, h * 0.05, w - h * 0.1, h * 0.9, h * 0.12);
        g.stroke();
      }
      let size = h * 0.56;
      g.font = `${bold} ${size}px ${font}`;
      while (g.measureText(text).width > w * 0.86 && size > 12) {
        size -= 2;
        g.font = `${bold} ${size}px ${font}`;
      }
      g.fillStyle = fg;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(text, w / 2, h / 2 + h * 0.03);
    },
    w,
    h,
  );
}

// 글자판 한 장(양면): 가운데 (x, y, z), 크기 w h, 앞이 +z 를 보면 ry = 0. 켜진 느낌이라 조명을 받지 않는다.
export function addPlane(
  parent,
  { tex, w, h, x = 0, y = 0, z = 0, ry = 0, rx = 0, double = false, color = 0xffffff },
) {
  const m = new Mesh(
    new PlaneGeometry(w, h),
    new MeshBasicMaterial({ map: tex, transparent: true, side: double ? DoubleSide : 0, color }),
  );
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, 0);
  parent.add(m);
  return m;
}

// 가로로 반복되는 바닥 텍스처(널빤지, 보도 블록, 풀)
export function tiledTexture(key, draw, size, repeatX, repeatY) {
  const base = textTexture(key, draw, size, size);
  base.wrapS = RepeatWrapping;
  base.wrapT = RepeatWrapping;
  const t = base.clone();
  t.needsUpdate = true;
  t.repeat.set(repeatX, repeatY);
  t.wrapS = RepeatWrapping;
  t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// 가림 때문에 투명도를 바꿀 그룹: 안의 재질을 이 그룹 몫으로 복제해서 따로 쓴다.
// 돌려주는 setAlpha(a)는 그룹 안 모든 재질의 투명도를 한꺼번에 바꾼다.
export function makeFadeable(group) {
  const list = [];
  const cloned = new Map();
  group.traverse((o) => {
    if (!o.isMesh) return;
    const src = o.material;
    let m = cloned.get(src);
    if (!m) {
      m = src.clone();
      m.userData.baseOpacity = src.opacity;
      m.userData.baseDepthWrite = src.depthWrite;
      // transparent 는 처음부터 켜 둔다: 껐다 켜면 셰이더를 다시 짜야 해서(three 의 OPAQUE 정의) 처음 가려질 때 멈칫한다
      m.transparent = true;
      cloned.set(src, m);
      list.push(m);
    }
    o.material = m;
  });
  let alpha = 1;
  return {
    get alpha() {
      return alpha;
    },
    setAlpha(a) {
      if (Math.abs(a - alpha) < 0.002) return;
      alpha = a;
      for (const m of list) {
        m.opacity = m.userData.baseOpacity * a;
        m.depthWrite = m.userData.baseDepthWrite && a > 0.6;
      }
    },
  };
}

// 건물 가림: 카메라 쪽(남쪽) 벽이 선수를 가리면 투명하게 만드는 대신 위쪽을 잘라 낸다(단면 뚫기).
// 반투명 겹침이 지저분해지는 것을 피한다. 재질은 이 그룹 몫으로 복제하고 자르는 평면을 처음부터 달아 둔다(셰이더를 다시 짜지 않으려고).
// setAlpha(a): 1 이면 그대로, minAlpha 면 cutY 높이까지만 남긴다(사이는 부드럽게 낮아진다). 가림 처리와 같은 인터페이스다.
export function makeCutaway(group, { cutY, topY, minAlpha, cap = null }) {
  const plane = new Plane(new Vector3(0, -1, 0), 1000);
  const cloned = new Map();
  group.traverse((o) => {
    if (!o.isMesh) return;
    const src = o.material;
    let m = cloned.get(src);
    if (!m) {
      m = src.clone();
      m.clippingPlanes = [plane];
      m.clipShadows = true; // 잘려 나간 지붕이 그림자를 드리우지 않게
      cloned.set(src, m);
    }
    o.material = m;
  });
  // 잘린 단면이 비어 까맣게 보이지 않도록, 자른 높이에 바닥판을 깐다(잘렸을 때만 보인다)
  let capMesh = null;
  if (cap) {
    capMesh = new Mesh(new PlaneGeometry(cap.w, cap.d), mat(cap.color, { rough: 0.95 }));
    capMesh.rotation.x = -Math.PI / 2;
    capMesh.position.y = cutY - 0.04;
    capMesh.receiveShadow = true;
    capMesh.visible = false;
    group.add(capMesh);
  }
  let alpha = 1;
  return {
    get alpha() {
      return alpha;
    },
    setAlpha(a) {
      if (Math.abs(a - alpha) < 0.002) return;
      alpha = a;
      const t = Math.min(1, Math.max(0, (a - minAlpha) / (1 - minAlpha)));
      plane.constant = t >= 0.999 ? 1000 : cutY + (topY - cutY) * t;
      if (capMesh) {
        capMesh.visible = t < 0.999;
        capMesh.position.y = Math.min(cutY - 0.04, plane.constant - 0.04);
      }
    },
  };
}

export function newGroup(name) {
  const g = new Group();
  g.name = name;
  return g;
}
