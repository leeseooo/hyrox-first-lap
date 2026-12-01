// three.js renderer (art v2). Same public surface as ArenaRenderer so main.js can swap it in.
// Game logic and pose math stay in src/race; this file only draws. See docs/art-bible.md.
import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  CanvasTexture,
  Color,
  DoubleSide,
  Fog,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PCFShadowMap,
  PMREMGenerator,
  PerspectiveCamera,
  PlaneGeometry,
  RepeatWrapping,
  Scene,
  SpotLight,
  SRGBColorSpace,
  WebGLRenderer,
  BoxGeometry,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import library from '../../art/materials/materials.json';
import { strainCamera } from '../race/strain.js';
import { cameraFov, exercisePose, layout, participantPose, workerPose } from '../race/pose.js';

const HALL = { width: 106, depth: 68, wall: 5.2 };
const LANE = { width: 3.4, z0: -12, z1: 18 };

// Library entries become MeshStandardMaterial so every asset shares one set of values.
function buildMaterials() {
  return Object.fromEntries(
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
}

// A small noisy canvas so flat floors read as turf or concrete instead of a plain colour.
function noiseTexture(base, spread, repeat) {
  const size = 256,
    canvas = document.createElement('canvas');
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
  texture.anisotropy = 4;
  return texture;
}

function labelTexture(text, color, background) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const g = canvas.getContext('2d');
  g.fillStyle = background;
  g.fillRect(0, 0, 512, 128);
  g.fillStyle = color;
  g.font = '800 72px Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 256, 68);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

// Soft light pool painted on the floor, so a lane reads as lit without one real light per lane.
function poolTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d'),
    grad = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,241,220,0.55)');
  grad.addColorStop(1, 'rgba(255,241,220,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new CanvasTexture(canvas);
}

export class ThreeRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false });
    if (!this.renderer.getContext()) throw new Error('WebGL unavailable');
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;

    this.scene = new Scene();
    this.scene.background = new Color('#0a0a0a');
    this.scene.fog = new Fog('#0a0a0a', 14, 72);
    const pmrem = new PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.3;
    pmrem.dispose();
    this.camera = new PerspectiveCamera(72, 1, 0.055, 170);
    this.camera.rotation.order = 'YXZ';

    this.materials = buildMaterials();
    this.stage = 0;
    this.settled = new Map();
    this.idlePoses = new Map();
    this.sleds = new Map();
    this.dirty = true;
    this.buildHall();
    this.buildLights();
    this.loadSled();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();
  }

  resize() {
    const c = this.canvas;
    this.dpr = Math.min(devicePixelRatio, matchMedia('(pointer: coarse)').matches ? 1.35 : 1.7);
    this.dirty = true;
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(Math.max(1, c.clientWidth), Math.max(1, c.clientHeight), false);
  }

  setStage(p) {
    this.stage = p;
  }

  settleEquipment(i, pose) {
    this.settled.set(i, pose);
    this.dirty = true;
  }

  clearEquipment() {
    this.settled.clear();
    this.idlePoses.clear();
    this.dirty = true;
  }

  configureDivision(profile) {
    this.profile = profile;
    this.clearEquipment();
  }

  // Kept for the ArenaRenderer contract: models load through GLTFLoader here.
  propsLoaded() {
    this.dirty = true;
  }

  buildHall() {
    const m = this.materials,
      hall = new Group(),
      add = (geometry, material, x, y, z, rx = 0) => {
        const mesh = new Mesh(geometry, material);
        mesh.position.set(x, y, z);
        mesh.rotation.x = rx;
        mesh.receiveShadow = true;
        hall.add(mesh);
        return mesh;
      };

    const concrete = m.concrete_floor.clone();
    concrete.color = new Color('#6c6d70');
    concrete.map = noiseTexture('#232426', 60, [HALL.width / 4, HALL.depth / 4]);
    add(new PlaneGeometry(HALL.width, HALL.depth), concrete, 0, 0, 0, -Math.PI / 2);

    const wall = m.concrete_floor.clone();
    wall.color = new Color('#17181a');
    wall.side = DoubleSide;
    const long = new PlaneGeometry(HALL.width, HALL.wall),
      short = new PlaneGeometry(HALL.depth, HALL.wall);
    add(long, wall, 0, HALL.wall / 2, -HALL.depth / 2);
    add(long, wall, 0, HALL.wall / 2, HALL.depth / 2);
    for (const side of [-1, 1]) {
      const mesh = add(short, wall, (side * HALL.width) / 2, HALL.wall / 2, 0);
      mesh.rotation.y = Math.PI / 2;
    }

    // Advertising boards along the wall bases, dark with a yellow top edge.
    const board = new MeshStandardMaterial({ color: '#141414', roughness: 0.6 });
    for (const z of [-33.9, 33.9]) add(new BoxGeometry(105.6, 1.2, 0.08), board, 0, 0.6, z);
    for (const x of [-52.9, 52.9]) add(new BoxGeometry(0.08, 1.2, 67.6), board, x, 0.6, 0);

    // Truss grid above the lanes carries the lights.
    for (let x = -48; x <= 48; x += 12)
      add(new BoxGeometry(0.3, 0.3, HALL.depth), m.steel_black, x, HALL.wall, 0);
    for (let z = -28; z <= 28; z += 14)
      add(new BoxGeometry(HALL.width, 0.3, 0.3), m.steel_black, 0, HALL.wall - 0.1, z);

    // Station lanes: black turf, white edge lines, yellow start and end bars, number plate.
    const turf = m.turf_black.clone();
    turf.color = new Color('#8a8b8d');
    turf.map = noiseTexture('#0f1011', 50, [1, 8]);
    const white = new MeshStandardMaterial({ color: '#d8d8d4', roughness: 0.7 }),
      length = LANE.z1 - LANE.z0,
      zc = (LANE.z0 + LANE.z1) / 2;
    for (let j = 0; j < 8; j++) {
      const x = layout[j][0];
      add(new PlaneGeometry(LANE.width, length), turf, x, 0.004, zc, -Math.PI / 2);
      for (const dx of [-LANE.width / 2, LANE.width / 2])
        add(new PlaneGeometry(0.07, length), white, x + dx, 0.008, zc, -Math.PI / 2);
      for (const z of [LANE.z1 - 1, LANE.z0 + 2])
        add(new PlaneGeometry(LANE.width, 0.12), m.paint_yellow, x, 0.009, z, -Math.PI / 2);
      const plate = new Mesh(
        new PlaneGeometry(0.75, 0.375),
        new MeshBasicMaterial({
          map: labelTexture(String(j + 1).padStart(2, '0'), '#000', '#ffed00'),
        }),
      );
      plate.position.set(x + 2.25, 1.25, LANE.z1 + 0.5);
      hall.add(plate);
    }

    // Finish arch on the final straight.
    for (const x of [36.8, 43.2]) add(new BoxGeometry(0.15, 3.6, 0.15), m.steel_black, x, 1.8, -20);
    const arch = new Mesh(
      new PlaneGeometry(6.5, 0.7),
      new MeshBasicMaterial({ map: labelTexture('FINISH', '#000', '#ffed00') }),
    );
    arch.position.set(40, 3.25, -19.9);
    hall.add(arch);

    this.scene.add(hall);
  }

  buildLights() {
    this.scene.add(new HemisphereLight('#5a6068', '#0a0a0a', 0.3));
    // One spot follows the player, so only a single light casts shadows and the pool stays on the action.
    this.spot = new SpotLight('#fff1dc', 650, 40, 0.4, 0.9, 2);
    this.spot.castShadow = true;
    this.spot.shadow.mapSize.set(1024, 1024);
    this.spot.shadow.bias = -0.0004;
    this.scene.add(this.spot, this.spot.target);
    // Cheap pools on the floor under every lane stand in for the lights that are not real.
    const pool = new MeshBasicMaterial({
      map: poolTexture(),
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      opacity: 0.35,
    });
    for (let j = 0; j < 8; j++) {
      const mesh = new Mesh(new PlaneGeometry(7, 14), pool);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(layout[j][0], 0.012, 6);
      this.scene.add(mesh);
    }
  }

  async loadSled() {
    try {
      const gltf = await new GLTFLoader().loadAsync('/models/props/sled.glb');
      gltf.scene.traverse((node) => {
        if (!node.isMesh) return;
        node.castShadow = node.receiveShadow = true;
        const old = node.material;
        node.material = new MeshStandardMaterial({
          map: old.map,
          color: old.color,
          metalness: node.name === 'plate' ? 0.7 : 0.55,
          roughness: node.name === 'rope' ? 0.95 : 0.46,
        });
      });
      this.sledModel = gltf.scene;
      this.dirty = true;
    } catch (error) {
      console.error('sled model failed to load', error);
    }
  }

  // Stations with a sled show it where the pose math puts it (same numbers as the v1 renderer).
  placeSleds(s) {
    if (!this.sledModel) return;
    const profile = s.profile || this.profile,
      index = participantPose(s).index,
      active = ['workout', 'partner', 'handoff'].includes(s.mode) || (!s.mode && s.phase % 2 === 1),
      live = active ? workerPose(s) : null;
    for (let j = 0; j < 8; j++) {
      if (!this.idlePoses.has(j))
        this.idlePoses.set(
          j,
          exercisePose({ phase: j * 2 + 1, progress: 0, phaseTime: 0, reduced: false, profile }),
        );
      // The worked station follows the live pose; the others rest where they were left.
      const eq = active && index === j ? live : this.settled.get(j) || this.idlePoses.get(j);
      let sled = this.sleds.get(j);
      if (eq.sledZ === undefined) {
        if (sled) sled.visible = false;
        continue;
      }
      if (!sled) {
        sled = this.sledModel.clone(true);
        this.sleds.set(j, sled);
        this.scene.add(sled);
      }
      sled.visible = true;
      sled.position.set(layout[j][0], 0, eq.sledZ);
    }
  }

  render(s) {
    const pose = participantPose(s),
      strain = strainCamera({
        effort: s.sim?.effort,
        blown: s.sim?.blown,
        reduced: s.reduced,
        time: s.time,
      }),
      aspect = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
    this.camera.aspect = aspect;
    this.camera.fov = cameraFov(aspect, pose.fov + strain.fov);
    this.camera.updateProjectionMatrix();
    this.camera.position.set(pose.eye[0], pose.eye[1] + strain.bob, pose.eye[2]);
    this.camera.rotation.set(pose.pitch + strain.pitch, pose.yaw, pose.roll + strain.roll);

    this.spot.position.set(pose.eye[0], 7.4, pose.eye[2] + 1);
    this.spot.target.position.set(pose.eye[0], 0, pose.eye[2] - 3);
    this.placeSleds(s);
    this.renderer.render(this.scene, this.camera);
  }
}
