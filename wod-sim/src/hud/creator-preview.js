// 캐릭터 만들기의 선수 미리보기: 별도 작은 three 렌더러와 캔버스에 선수 하나를 세워 천천히 돌린다.
// 선수는 게임과 같은 createPlayer 와 applyLook 으로 만들고, 서 있기 포즈(applyWalk)를 입힌다.
// 게임 장면(main.js 의 렌더러)과 따로라서 만들기 화면이 닫히면 통째로 버린다(dispose).
//
// const preview = createPreview(canvas, look)      // WebGL 이 안 되면 null
// preview.setLook(look)                            // 색, 머리 모양, 성별을 바로 바꾼다
// preview.start() / preview.stop()                 // 돌리기를 켜고 끈다
// preview.resize()                                 // 캔버스 크기가 바뀐 뒤
// preview.dispose()
import {
  AmbientLight,
  CircleGeometry,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from 'three';
import {
  applyLook,
  createPlayer,
  disposePlayer,
  ensurePlayerBase,
  playerBaseReady,
} from '../render/player/index.js';
import { applyWalk } from '../render/pose-walk.js';
import { createRig } from '../render/pose.js';

const FOV = 28;
const TARGET_Y = 0.93; // 보는 높이(m): 서 있는 키의 가운데쯤
const FIT_HEIGHT = 2.2; // 화면에 꼭 들어와야 하는 높이(m): 키와 머리 위 여유
const SPIN = 0.7; // 도는 속도(rad/s)
const START_YAW = 0.5; // 처음에 살짝 비스듬히(정면은 0)

export function createPreview(canvas, look) {
  let renderer;
  try {
    renderer = new WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
  } catch {
    return null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);

  const scene = new Scene();
  scene.add(new HemisphereLight(0xcfd8ff, 0x1a1410, 0.8), new AmbientLight(0xffffff, 0.2));
  const key = new DirectionalLight(0xfff0dd, 2.4);
  key.position.set(2.5, 4, 3.5);
  const rim = new DirectionalLight(0x9fb8ff, 1.4);
  rim.position.set(-3, 2.5, -3);
  scene.add(key, rim);

  const floor = new Mesh(
    new CircleGeometry(0.8, 48),
    new MeshStandardMaterial({ color: 0x23262e, roughness: 0.9, metalness: 0 }),
  );
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  const camera = new PerspectiveCamera(FOV, 1, 0.1, 30);
  // 선수 틀(GLB)을 아직 읽는 중이면 읽힌 뒤에 세운다. 그동안 setLook 값은 모아 둔다.
  let player = null;
  let rig = null;
  let wanted = look;
  let gone = false;
  function mount() {
    player = createPlayer(wanted);
    scene.add(player.scene);
    rig = createRig(player.scene);
    api.player = player;
    render();
  }
  let yaw = START_YAW;
  let time = 0;
  let last = 0;
  let raf = 0;
  let dragging = false;
  let dragX = 0;

  function frameCamera() {
    const half = Math.tan((FOV * Math.PI) / 360);
    const dist = Math.max(FIT_HEIGHT / 2 / half, 0.95 / (half * camera.aspect)); // 폭 0.95 m 는 꼭 들어오게
    camera.position.set(0, TARGET_Y + 0.12, dist);
    camera.lookAt(0, TARGET_Y, 0);
  }

  function resize() {
    const w = Math.max(1, canvas.clientWidth);
    const h = Math.max(1, canvas.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    frameCamera();
  }

  function render() {
    if (!player) {
      renderer.render(scene, camera);
      return;
    }
    // 포즈는 선수가 원점에 정면(+Z)으로 서 있다고 보고 월드 좌표로 푼다. 먼저 되돌리고 자세를 만든 뒤에 돌린다(월드 화면과 같다)
    player.scene.position.set(0, 0, 0);
    player.scene.rotation.y = 0;
    player.scene.updateMatrixWorld(true);
    const out = applyWalk(rig, { moving: false, speed: 0, phase: 0, time });
    player.scene.position.y = out?.rootY ?? 0;
    player.scene.rotation.y = yaw;
    scene.updateMatrixWorld(true);
    renderer.render(scene, camera);
  }

  function tick(now) {
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
    last = now;
    time += dt;
    if (!dragging) yaw += SPIN * dt;
    render();
    raf = requestAnimationFrame(tick);
  }

  // 끌어서 돌린다(마우스, 터치)
  const onDown = (e) => {
    dragging = true;
    dragX = e.clientX;
    canvas.setPointerCapture?.(e.pointerId);
  };
  const onMove = (e) => {
    if (!dragging) return;
    yaw += (e.clientX - dragX) * 0.012;
    dragX = e.clientX;
  };
  const onUp = () => {
    dragging = false;
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);

  resize();
  const api = {
    player: null,
    setLook(next) {
      wanted = next;
      if (!player) return { rigChanged: false, regenerated: false };
      const r = applyLook(player, next);
      render();
      return r;
    },
    setYaw(v) {
      yaw = v;
      render();
    },
    start() {
      if (raf) return;
      last = 0;
      raf = requestAnimationFrame(tick);
    },
    stop() {
      cancelAnimationFrame(raf);
      raf = 0;
    },
    resize() {
      resize();
      render();
    },
    render,
    dispose() {
      cancelAnimationFrame(raf);
      raf = 0;
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      gone = true;
      if (player) disposePlayer(player);
      floor.geometry.dispose();
      floor.material.dispose();
      renderer.dispose();
      renderer.forceContextLoss?.();
    },
  };
  if (playerBaseReady()) mount();
  else
    ensurePlayerBase().then((base) => {
      if (base && !gone) mount();
    });
  render();
  return api;
}
