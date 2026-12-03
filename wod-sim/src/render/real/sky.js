// 하늘, 땅 가장자리(apron), 먼 건물 실루엣. 지도 끝이 보이지 않게 한다.
import { MeshData } from './mesh-data.js';
import { mulberry32 } from './rng.js';

export const SKY_TOP = 0x6fb0ee;
export const SKY_HAZE = 0xd3e6f4;
export const FOG_COLOR = 0xc6dcee;

function gradientTexture(THREE, top, haze) {
  const c =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(4, 256)
      : Object.assign(document.createElement('canvas'), { width: 4, height: 256 });
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  const hex = (n) => '#' + n.toString(16).padStart(6, '0');
  g.addColorStop(0, hex(top));
  g.addColorStop(0.55, hex(haze));
  g.addColorStop(1, hex(haze));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createSky(THREE, data, mats, opts = {}) {
  const group = new THREE.Group();
  group.name = 'real-sky';
  const disposables = [];

  // 하늘 반구(안개 무시, 늘 플레이어를 따라간다)
  const skyTex = gradientTexture(THREE, SKY_TOP, SKY_HAZE);
  disposables.push(skyTex);
  const skyGeo = new THREE.SphereGeometry(900, 24, 16);
  const skyMat = new THREE.MeshBasicMaterial({
    map: skyTex,
    side: THREE.BackSide,
    fog: false,
    depthWrite: false,
  });
  const sky = new THREE.Mesh(skyGeo, skyMat);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  // 구 위쪽이 하늘 색, 지평선이 안개 색이 되도록 uv.y 를 높이로 쓴다(구의 v 가 위로 갈수록 커진다)
  group.add(sky);
  disposables.push(skyGeo, skyMat);

  // 땅 가장자리: 지도 바깥도 같은 바닥으로 깔고, 안개가 삼킨다
  const R = 900;
  const m = new MeshData();
  const g = [0.84, 0.84, 0.82, 1];
  m.quad(
    [
      [-R, 0, -R],
      [R, 0, -R],
      [R, 0, R],
      [-R, 0, R],
    ],
    [
      [-R / 12, -R / 12],
      [R / 12, -R / 12],
      [R / 12, R / 12],
      [-R / 12, R / 12],
    ],
    g,
    -1,
    true,
  );
  const aGeo = new THREE.BufferGeometry();
  aGeo.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
  aGeo.setAttribute('normal', new THREE.Float32BufferAttribute(m.nor, 3));
  aGeo.setAttribute('uv', new THREE.Float32BufferAttribute(m.uv, 2));
  aGeo.setAttribute('color', new THREE.Float32BufferAttribute(m.col, 4));
  aGeo.setAttribute('aBid', new THREE.Float32BufferAttribute(m.bid, 1));
  aGeo.setIndex(m.idx);
  const apron = new THREE.Mesh(aGeo, mats.floor);
  apron.position.y = -0.03;
  apron.receiveShadow = true;
  apron.frustumCulled = false;
  group.add(apron);
  disposables.push(aGeo);

  // 먼 건물 실루엣 한 바퀴(인스턴스 한 번에)
  const rnd = mulberry32(777);
  const N = 120;
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  boxGeo.translate(0, 0.5, 0);
  const boxMat = new THREE.MeshLambertMaterial({ color: 0xaebfce });
  const sil = new THREE.InstancedMesh(boxGeo, boxMat, N);
  const mtx = new THREE.Matrix4();
  const col = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 + rnd() * 0.05;
    const r = 420 + rnd() * 200;
    const w = 14 + rnd() * 30;
    const h = 18 + rnd() * rnd() * 90;
    mtx.compose(
      new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * 3),
      new THREE.Vector3(w, h, w * (0.6 + rnd() * 0.8)),
    );
    sil.setMatrixAt(i, mtx);
    col.setHSL(0.58, 0.18, 0.62 + rnd() * 0.16);
    sil.setColorAt(i, col);
  }
  sil.frustumCulled = false;
  group.add(sil);
  disposables.push(boxGeo, boxMat, sil);

  const sun = { x: 0.55, y: 0.78, z: 0.4 };
  return {
    group,
    sun,
    follow(px, pz) {
      sky.position.set(px, 0, pz);
      sil.position.set(px, -0.5, pz);
      apron.position.set(Math.round(px / 12) * 12, -0.03, Math.round(pz / 12) * 12);
    },
    dispose() {
      for (const d of disposables) d.dispose?.();
      void opts;
    },
  };
}
