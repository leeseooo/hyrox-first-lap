// 재질과 셰이더 갈고리. 텍스처는 여기서 한 번만 그려 모든 청크가 함께 쓴다(최대 1024).
import {
  createCanvas,
  paintAsphalt,
  paintFacadeAtlas,
  paintFloor,
  paintGrass,
  paintGravel,
  paintPaintMask,
  paintPaving,
  paintRoof,
  paintTile,
  SignAtlas,
} from './textures.js';
import { paintTreeAtlas } from './tree-texture.js';

export const MAX_FADE = 8;

const GLSL_NOISE = /* glsl */ `
float rHash(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float rNoise(vec2 p){
  vec2 i = floor(p); vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rHash(i), rHash(i + vec2(1.0, 0.0)), f.x), mix(rHash(i + vec2(0.0, 1.0)), rHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float rIgn(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

export function createMaterials(THREE, opts = {}) {
  const makeCanvas = opts.makeCanvas ?? createCanvas;
  const textures = {};
  const dispose = [];

  const tex = (name, w, h, painter, { repeat = true, aniso = 8 } = {}) => {
    const c = makeCanvas(w, h);
    painter(c);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
    t.needsUpdate = true;
    textures[name] = t;
    dispose.push(t);
    return t;
  };

  const small = !!opts.lowTex;
  const S = (n) => (small ? Math.max(128, n / 2) : n);
  tex('asphalt', S(512), S(512), (c) => paintAsphalt(c));
  tex('paving', S(256), S(256), (c) => paintPaving(c));
  tex('floor', S(512), S(512), (c) => paintFloor(c));
  tex('grass', S(512), S(512), (c) => paintGrass(c));
  tex('gravel', S(512), S(512), (c) => paintGravel(c));
  tex('paintMask', 128, 128, (c) => paintPaintMask(c));
  tex('roof', S(256), S(256), (c) => paintRoof(c));
  tex('tile', S(256), S(256), (c) => paintTile(c));
  if (opts.kit?.trees?.atlas) {
    // 외부 모델로 구운 나무 질감(kit.js)을 그대로 쓴다. 코드로 그리지 않는다.
    textures.tree = opts.kit.trees.atlas;
    dispose.push(textures.tree);
  } else {
    tex('tree', 1024, 512, (c) => paintTreeAtlas(c), { repeat: false, aniso: 4 });
  }
  tex('facade', 1024, 1024, (c) => paintFacadeAtlas(c), { repeat: false });
  const signCanvas = makeCanvas(1024, 1024);
  const signAtlas = new SignAtlas(signCanvas);
  const signTex = new THREE.CanvasTexture(signCanvas);
  signTex.colorSpace = THREE.SRGBColorSpace;
  signTex.anisotropy = 8;
  textures.signs = signTex;
  dispose.push(signTex);

  // 모든 재질이 함께 쓰는 값
  const fadeUniform = { value: Array.from({ length: MAX_FADE }, () => new THREE.Vector2(-99, 1)) };
  const timeUniform = { value: 0 };
  const pitA = { value: new THREE.Vector4(0, 0, 1, 0) }; // 중심 x z, 길이 방향 ux uz
  const pitB = { value: new THREE.Vector2(0, 0) }; // 반길이, 반폭(0 이면 꺼짐)
  const shared = { fadeUniform, timeUniform, pitA, pitB };

  // 셰이더 갈고리. 옵션: fade(건물 번호 디더), interior(뒷면 어둡게), blotch(색 얼룩), pit(계단 구멍)
  const hook = (mat, o = {}) => {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uFade = fadeUniform;
      shader.uniforms.uTime = timeUniform;
      shader.uniforms.uPitA = pitA;
      shader.uniforms.uPitB = pitB;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute float aBid;\nvarying float vBid;\nvarying vec3 vWp;',
        )
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvBid = aBid;\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;',
        );
      let frag = '';
      if (o.pit) {
        frag += `
          { vec2 d = vWp.xz - uPitA.xy; float pu = dot(d, uPitA.zw); float pv = dot(d, vec2(-uPitA.w, uPitA.z));
            if (uPitB.y > 0.0 && abs(pu) < uPitB.x && abs(pv) < uPitB.y) discard; }`;
      }
      if (o.fade) {
        frag += `
          { float fa = 1.0; for (int i = 0; i < ${MAX_FADE}; i++) { if (abs(vBid - uFade[i].x) < 0.5) fa = uFade[i].y; }
            if (fa < 0.999 && vWp.y > 1.9 && fa < rIgn(gl_FragCoord.xy)) discard; }`;
      }
      if (o.interior) frag += '\nif (!gl_FrontFacing) diffuseColor.rgb *= 0.5;';
      if (o.blotch) {
        const k = o.blotch;
        frag += `
          { float n1 = rNoise(vWp.xz * 0.011); float n2 = rNoise(vWp.xz * 0.043 + 7.3); float n3 = rNoise(vWp.xz * 0.26 + 3.1);
            float b = (n1 - 0.5) * ${(0.34 * k).toFixed(3)} + (n2 - 0.5) * ${(0.2 * k).toFixed(3)} + (n3 - 0.5) * ${(0.08 * k).toFixed(3)};
            diffuseColor.rgb *= (1.0 + b) * mix(vec3(1.02, 0.99, 0.94), vec3(0.95, 0.99, 1.03), n1); }`;
      }
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>\nuniform vec2 uFade[${MAX_FADE}];\nuniform vec4 uPitA;\nuniform vec2 uPitB;\nvarying float vBid;\nvarying vec3 vWp;\n${GLSL_NOISE}`,
        )
        .replace('#include <color_fragment>', `#include <color_fragment>\n${frag}`);
    };
    return mat;
  };

  const lam = (params, o) => hook(new THREE.MeshLambertMaterial(params), o);
  const mats = {
    asphalt: lam({ map: textures.asphalt, vertexColors: true }, { blotch: 1, pit: true }),
    paving: lam({ map: textures.paving, vertexColors: true }, { blotch: 0.7, pit: true }),
    floor: lam({ map: textures.floor, vertexColors: true }, { blotch: 1.1, pit: true }),
    grass: lam({ map: textures.grass, vertexColors: true }, { blotch: 1, pit: true }),
    gravel: lam({ map: textures.gravel, vertexColors: true }, { blotch: 1, pit: true }),
    paint: lam(
      {
        map: textures.paintMask,
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      },
      { pit: true },
    ),
    solid: lam({ vertexColors: true }, { fade: true }),
    facade: lam(
      { map: textures.facade, vertexColors: true, side: THREE.DoubleSide },
      { fade: true, interior: true },
    ),
    roof: lam(
      { map: textures.roof, vertexColors: true, side: THREE.DoubleSide },
      { fade: true, interior: true, blotch: 0.5 },
    ),
    roofTile: lam(
      { map: textures.tile, vertexColors: true, side: THREE.DoubleSide },
      { fade: true, interior: true, blotch: 0.4 },
    ),
    signs: lam({ map: textures.signs, vertexColors: true }, { fade: true }),
  };
  mats.floor.name = 'floor';

  // 나무: 질감(알파 테스트) + 바람 흔들림 + 인스턴스별 색 흔들림과 디더 페이드.
  // 잎 카드는 앞뒤 어느 쪽에서 봐도 같은 부드러운 법선으로 밝히려고 뒷면 법선 뒤집기를 끈다.
  const tree = new THREE.MeshLambertMaterial({
    map: textures.tree,
    vertexColors: true,
    side: THREE.DoubleSide,
    alphaTest: 0.45,
    // 외부 질감(kit)은 가장자리 번짐이 옅은 테두리로 보여서 알파 테스트만 쓴다.
    alphaToCoverage: !opts.kit?.trees?.atlas,
  });
  tree.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = timeUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aFade;\nattribute vec3 aTint;\nattribute float aBid;\nvarying float vFade;\nvarying vec3 vTint;\nvarying float vLeaf;\nuniform float uTime;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vFade = aFade;
        vTint = aTint;
        vLeaf = aBid > 0.5 ? 1.0 : 0.0;
        float swH = max(transformed.y - 1.6, 0.0);
        float swP = instanceMatrix[3].x * 0.71 + instanceMatrix[3].z * 0.93;
        transformed.x += (sin(uTime * 1.4 + swP) * 0.5 + sin(uTime * 2.9 + swP * 1.7) * 0.2) * 0.05 * swH;
        transformed.z += cos(uTime * 1.1 + swP * 1.3) * 0.04 * swH;
        if (aBid > 0.5) {
          transformed += 0.025 * vec3(sin(uTime * 2.3 + position.x * 5.0 + position.y * 3.0 + swP),
            sin(uTime * 1.9 + position.z * 4.0 + swP * 1.3), cos(uTime * 2.1 + position.y * 5.0 + position.z * 3.0));
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying float vFade;\nvarying vec3 vTint;\nvarying float vLeaf;\n${GLSL_NOISE}`,
      )
      .replace(
        '#include <normal_fragment_begin>',
        'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;',
      )
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\ndiffuseColor.rgb *= mix(vec3(1.0), vTint, vLeaf);\nif (vFade < 0.999 && vFade < rIgn(gl_FragCoord.xy)) discard;',
      );
  };
  mats.tree = tree;

  // 자동차 같은 인스턴스 소품: 정점 색 x 인스턴스 색
  const car = new THREE.MeshLambertMaterial({ vertexColors: true });
  car.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aTint;\nvarying vec3 vTint;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTint = aTint;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTint;')
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\n#ifdef USE_COLOR_ALPHA\ndiffuseColor.rgb *= mix(vec3(1.0), vTint, vColor.a);\n#endif',
      );
  };
  mats.car = car;

  // 계단 구멍 안쪽(그림자 없는 어두운 정점 색)
  mats.pit = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });

  for (const m of Object.values(mats)) dispose.push(m);

  const signUv = (slot) => signAtlas.uv(slot);
  const flushSigns = () => {
    if (signAtlas.dirty) {
      signTex.needsUpdate = true;
      signAtlas.dirty = false;
    }
  };

  return {
    mats,
    textures,
    shared,
    signAtlas,
    signUv,
    flushSigns,
    setFade(list) {
      // list: [{ bid, a }] 최대 MAX_FADE 개
      for (let i = 0; i < MAX_FADE; i++) {
        const v = fadeUniform.value[i];
        if (i < list.length) v.set(list[i].bid, list[i].a);
        else v.set(-99, 1);
      }
    },
    setPit(rect) {
      if (!rect) pitB.value.set(0, 0);
      else {
        pitA.value.set(rect.x, rect.z, rect.ux, rect.uz);
        pitB.value.set(rect.halfLen, rect.halfWid);
      }
    },
    dispose() {
      for (const d of dispose) d.dispose();
    },
  };
}
