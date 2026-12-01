// P1 look spike: judges three.js lighting and PBR materials on the current sled model.
// It is not part of the game build. View it with `npm run dev` at /spike/look/?shot=game
// Shots: game (player view), hero (3/4), side, wide (hall), swatches (material library).
import {
  ACESFilmicToneMapping,
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PCFSoftShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  PointLight,
  RepeatWrapping,
  Scene,
  SphereGeometry,
  SpotLight,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import library from '../../art/materials/materials.json';

const query = new URLSearchParams(location.search);
const shot = query.get('shot') ?? 'game';
const looping = query.has('loop');

const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = ACESFilmicToneMapping;
renderer.toneMappingExposure = Number(query.get('exposure') ?? 1.1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFSoftShadowMap;
document.body.append(renderer.domElement);

const scene = new Scene();
scene.background = new Color('#0a0a0a');
scene.fog = new Fog('#0a0a0a', 12, 60);
const pmrem = new PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = Number(query.get('env') ?? 0.3);

// Material library entries become MeshStandardMaterial, so every asset shares one set of values.
const materials = Object.fromEntries(
  Object.entries(library.materials).map(([name, m]) => [
    name,
    new MeshStandardMaterial({
      color: m.color,
      metalness: m.metalness,
      roughness: m.roughness,
      emissive: m.emissive ?? '#000000',
      emissiveIntensity: m.emissiveIntensity ?? 0,
    }),
  ]),
);

// A small noisy canvas texture so flat floors read as turf or concrete instead of a plain colour.
function noise(base, spread, size = 256, repeat = [8, 8]) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < size * size * 0.9; i++) {
    const v = Math.floor(Math.random() * spread);
    g.fillStyle = `rgba(${v},${v},${v},${Math.random() * 0.35})`;
    g.fillRect(Math.random() * size, Math.random() * size, 1 + Math.random() * 2, 1);
  }
  const texture = new CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.repeat.set(...repeat);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function label(text, width = 0.55) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const g = canvas.getContext('2d');
  g.fillStyle = '#e8e8e8';
  g.font = '600 44px Arial, sans-serif';
  g.textAlign = 'center';
  g.fillText(text, 256, 62);
  const mesh = new Mesh(
    new PlaneGeometry(width, (width * 96) / 512),
    new MeshBasicMaterial({ map: new CanvasTexture(canvas), transparent: true }),
  );
  mesh.material.map.colorSpace = SRGBColorSpace;
  return mesh;
}

const box = (w, h, d, material, x, y, z) => {
  const mesh = new Mesh(new BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
};

function hall() {
  const group = new Group();
  const concrete = materials.concrete_floor.clone();
  concrete.color = new Color('#6c6d70');
  concrete.map = noise('#232426', 60, 256, [10, 14]);
  const floor = new Mesh(new PlaneGeometry(40, 60), concrete);
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = -10;
  floor.receiveShadow = true;
  group.add(floor);

  // Station lane: black turf with white edge lines and yellow start and finish bars.
  const turf = materials.turf_black.clone();
  turf.color = new Color('#8a8b8d');
  turf.map = noise('#0f1011', 50, 256, [2, 6]);
  const lane = new Mesh(new PlaneGeometry(2.2, 16.1), turf);
  lane.rotation.x = -Math.PI / 2;
  lane.position.set(0, 0.004, -6.2);
  lane.receiveShadow = true;
  group.add(lane);
  const white = new MeshStandardMaterial({ color: '#d8d8d4', roughness: 0.7 });
  for (const x of [-1.1, 1.1]) {
    const line = new Mesh(new PlaneGeometry(0.06, 16.1), white);
    line.rotation.x = -Math.PI / 2;
    line.position.set(x, 0.008, -6.2);
    line.receiveShadow = true;
    group.add(line);
  }
  // Start and finish bars are 12.5 m apart, the push distance of one length.
  for (const z of [0.9, 0.9 - 12.5]) {
    const bar = new Mesh(new PlaneGeometry(2.2, 0.1), materials.paint_yellow);
    bar.rotation.x = -Math.PI / 2;
    bar.position.set(0, 0.009, z);
    group.add(bar);
  }

  // Shell: walls, ceiling, and a steel truss grid that carries the lights.
  const wall = materials.concrete_floor.clone();
  wall.color = new Color('#17181a');
  const back = new Mesh(new PlaneGeometry(40, 10), wall);
  back.position.set(0, 5, -17);
  back.receiveShadow = true;
  group.add(back);
  for (const x of [-12, 12]) {
    const side = new Mesh(new PlaneGeometry(60, 10), wall);
    side.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2;
    side.position.set(x, 5, -10);
    group.add(side);
  }
  const ceiling = new Mesh(new PlaneGeometry(40, 60), wall);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, 9, -10);
  group.add(ceiling);
  for (let z = 4; z >= -16; z -= 4)
    group.add(box(24, 0.35, 0.35, materials.steel_black, 0, 7.6, z));
  for (const x of [-6, -3, 0, 3, 6])
    group.add(box(0.3, 0.3, 24, materials.steel_black, x, 7.8, -8));
  // LED strip along the back wall, and a banner band with generic lane text.
  const banner = new Mesh(
    new PlaneGeometry(9, 1.2),
    new MeshStandardMaterial({
      color: '#e6d200',
      roughness: 0.55,
      emissive: '#e6d200',
      emissiveIntensity: 0.25,
    }),
  );
  banner.position.set(0, 4.2, -16.95);
  group.add(banner);
  const title = label('SLED PUSH  50 M', 6);
  title.material.color = new Color('#111111');
  title.position.set(0, 4.2, -16.9);
  group.add(title);
  return group;
}

function lights() {
  const group = new Group();
  if (shot === 'swatches') {
    // Neutral studio light so the materials can be compared without the hall getting in the way.
    group.add(new HemisphereLight('#aab2bb', '#2a2a2a', 0.9));
    const key = new DirectionalLight('#fff6ea', 2.6);
    key.position.set(-3, 5, 6);
    group.add(key);
    return group;
  }
  group.add(new HemisphereLight('#5a6068', '#0a0a0a', 0.3));
  // Overhead spots along the lane, like the rig above a real arena.
  [
    [0, 7.4, 1, true],
    [0, 7.4, -5, false],
    [0, 7.4, -11, false],
  ].forEach(([x, y, z, shadow]) => {
    const spot = new SpotLight('#fff1dc', Number(query.get('spot') ?? 650), 40, 0.4, 0.9, 2);
    spot.position.set(x, y, z);
    spot.target.position.set(x, 0, z - 0.5);
    if (shadow) {
      spot.castShadow = true;
      spot.shadow.mapSize.set(2048, 2048);
      spot.shadow.bias = -0.0004;
      spot.shadow.radius = 4;
    }
    group.add(spot, spot.target);
    group.add(box(0.9, 0.12, 0.3, materials.led_white, x, y + 0.08, z));
  });
  // A faint yellow glow from the banner band lifts the back wall without lighting the floor.
  const glow = new PointLight('#ffd900', Number(query.get('glow') ?? 26), 9, 2);
  glow.position.set(0, 4.2, -15.6);
  group.add(glow);
  return group;
}

function applySled(root) {
  root.traverse((node) => {
    if (!node.isMesh) return;
    node.castShadow = node.receiveShadow = true;
    const old = node.material;
    const metal = node.name === 'plate' ? 0.7 : 0.55;
    node.material = new MeshStandardMaterial({
      map: old.map,
      color: old.color,
      metalness: metal,
      roughness: node.name === 'rope' ? 0.95 : 0.46,
    });
  });
}

function dummy() {
  // A 1.8 m figure so scale is judged in the same frame as the equipment.
  const group = new Group();
  const body = new Mesh(new CylinderGeometry(0.2, 0.17, 1.45, 16), materials.nylon_grey);
  body.position.y = 0.725;
  const head = new Mesh(new SphereGeometry(0.11, 16, 16), materials.skin_medium);
  head.position.y = 1.7;
  group.add(body, head);
  group.traverse((n) => (n.castShadow = true));
  return group;
}

const camera = new PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.05, 120);
const views = {
  game: { fov: 72, eye: [0, 1.3, 1.25], look: [0, 0.3, -0.9] },
  hero: { fov: 38, eye: [2.7, 1.35, 2.5], look: [0, 0.45, 0] },
  side: { fov: 34, eye: [3.8, 0.9, 0.2], look: [0, 0.5, 0] },
  wide: { fov: 72, eye: [0, 1.68, 6.5], look: [0, 1.4, -6] },
  swatches: { fov: 38, eye: [0, 1.55, 6.2], look: [0, 1.1, 0] },
};
const view = views[shot] ?? views.game;
camera.fov = view.fov;
camera.position.set(...view.eye);
camera.lookAt(...view.look);
camera.updateProjectionMatrix();

scene.add(lights());
if (shot === 'swatches') {
  scene.fog = null;
  scene.background = new Color('#161718');
  scene.environmentIntensity = 0.7;
  const names = Object.keys(materials);
  names.forEach((name, i) => {
    const row = Math.floor(i / 8),
      col = i % 8;
    const x = (col - 3.5) * 0.62,
      y = 1.55 - row * 0.85;
    const ball = new Mesh(new SphereGeometry(0.22, 48, 32), materials[name]);
    ball.position.set(x, y, 0);
    ball.castShadow = true;
    const text = label(name.replace('_', ' '), 0.6);
    text.position.set(x, y - 0.33, 0.05);
    scene.add(ball, text);
  });
} else {
  scene.add(hall());
  if (query.has('dummy') || shot === 'side') {
    const person = dummy();
    person.position.set(-1.6, 0, 0.2);
    scene.add(person);
  }
}

const ready =
  shot === 'swatches' ? Promise.resolve() : new GLTFLoader().loadAsync('/models/props/sled.glb');
const sled = await ready;
if (sled) {
  applySled(sled.scene);
  scene.add(sled.scene);
}

const draw = () => {
  renderer.render(scene, camera);
  window.__info = {
    calls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    textures: renderer.info.memory.textures,
    geometries: renderer.info.memory.geometries,
  };
};
draw();
draw();
if (looping) renderer.setAnimationLoop(draw);
window.__ready = true;
