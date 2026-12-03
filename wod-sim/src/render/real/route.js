// 길 안내선: 땅 위에 은은하게 빛나는 화살표가 흘러가는 띠. data.route.pts([x,z]) 를 따라간다.
// 띠의 uv.y 는 집에서 박스 쪽으로 가며 늘어나는 길이(m)다. 화살표는 uv.y 가 커지는 쪽을 가리키고 그쪽으로 흐른다.
import { buildRibbon } from './route-ribbon.js';

export const ARROW_CELL = 2.6; // 화살표 한 칸 길이(m)
export const ARROW_SPEED = 0.5; // 칸이 흐르는 속도(초당 칸 수)
export const ARROW_SWEEP = 0.42; // 갈매기 양 끝이 가운데보다 뒤로 처지는 정도(칸 비율)

// 셰이더와 같은 식(시험용 거울): 가로 위치 ax(0 가운데, 1 가장자리), 길이 s(m), 시간 t(초)에서의 칸 안 위치 0..1.
// 무늬가 있는 자리는 0.05..0.24 이다. 가운데가 가장자리보다 s 가 큰 쪽(앞)에서 무늬가 되어야 화살표가 앞을 본다.
export function arrowPhase(ax, s, t) {
  const cyc = s / ARROW_CELL - t * ARROW_SPEED + ax * ARROW_SWEEP;
  return cyc - Math.floor(cyc);
}

const VERT = `
  varying vec2 vUv;
  varying vec3 vWp;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWp = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }`;
const FRAG = `
  uniform float uTime;
  uniform vec3 uPlayer;
  uniform vec4 uPitA;
  uniform vec2 uPitB;
  varying vec2 vUv;
  varying vec3 vWp;
  void main() {
    { vec2 d = vWp.xz - uPitA.xy; float pu = dot(d, uPitA.zw); float pv = dot(d, vec2(-uPitA.w, uPitA.z));
      if (uPitB.y > 0.0 && abs(pu) < uPitB.x + 0.3 && abs(pv) < uPitB.y + 0.3) discard; }
    float x = (vUv.x - 0.5) * 2.0;              // -1..1 가로
    float ax = abs(x);
    float cyc = vUv.y / ${ARROW_CELL.toFixed(1)} - uTime * ${ARROW_SPEED.toFixed(1)} + ax * ${ARROW_SWEEP.toFixed(2)};  // 한 칸 2.6m, 앞으로 흐른다
    float chev = fract(cyc);
    // 화살표(진행 방향 +v): 가운데가 가장자리보다 앞(v 가 큰 쪽)에 있는 갈매기 무늬
    float band = smoothstep(0.0, 0.05, chev) * (1.0 - smoothstep(0.17, 0.24, chev));
    band *= 1.0 - smoothstep(0.78, 1.0, ax);
    // 가장자리 은은한 빛줄
    float edge = smoothstep(0.78, 0.96, ax) * (1.0 - smoothstep(0.96, 1.0, ax)) * 0.16;
    float core = (1.0 - smoothstep(0.0, 0.9, ax)) * 0.1;
    float a = clamp(band * 0.6 + edge + core, 0.0, 1.0);
    float d = distance(vWp.xz, uPlayer.xz);
    a *= 1.0 - smoothstep(55.0, 95.0, d);
    vec3 c = mix(vec3(0.35, 0.85, 1.0), vec3(0.9, 0.97, 0.8), band);
    gl_FragColor = vec4(c * (0.8 + 0.4 * band), a * 0.8);
  }`;

export function createRoute(
  THREE,
  route,
  heightAt = () => 0,
  { step = 1.2, width = 1.0, pit = null } = {},
) {
  const group = new THREE.Group();
  group.name = 'real-route';
  const pts = route?.pts ?? [];
  if (pts.length < 2) return { group, update() {}, dispose() {}, length: 0 };
  const { pos, uv, idx, length: acc } = buildRibbon(pts, heightAt, { step, width });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const uniforms = {
    uTime: { value: 0 },
    uPlayer: { value: new THREE.Vector3() },
    uPitA: pit?.pitA ?? { value: new THREE.Vector4(0, 0, 1, 0) },
    uPitB: pit?.pitB ?? { value: new THREE.Vector2(0, 0) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  group.add(mesh);
  return {
    group,
    length: acc,
    update(time, player) {
      uniforms.uTime.value = time;
      if (player) uniforms.uPlayer.value.set(player.x, 0, player.z);
    },
    dispose() {
      geo.dispose();
      mat.dispose();
      group.removeFromParent();
    },
  };
}
