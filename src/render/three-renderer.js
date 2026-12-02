// three.js renderer (art v2). Same public surface as ArenaRenderer so main.js can swap it in.
// Game logic and pose math stay in src/race; this file wires the scene together and draws it.
// See docs/art-bible.md for the locked look values.
import {
  ACESFilmicToneMapping,
  Color,
  Fog,
  MeshStandardMaterial,
  PCFShadowMap,
  PMREMGenerator,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import library from '../../art/materials/materials.json';
import { strainCamera } from '../race/strain.js';
import { vec } from '../race/rig.js';
import {
  blend,
  cameraFov,
  ease,
  exercisePose,
  layout,
  lerp,
  participantPose,
  watchPose,
  workerPose,
} from '../race/pose.js';
import { Assets } from './assets.js';
import { ThreeArms } from './arms.js';
import { Confetti, RouteRibbon } from './effects.js';
import {
  EquipmentLayer,
  stationHolds,
  stationItems,
  stationLabels,
  worldPoint,
} from './equipment.js';
import { SPOT_OFFSETS, buildHall, buildLights } from './hall.js';
import { Labels } from './labels.js';
import { People } from './people.js';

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

// Which way the left palm faces in the athlete's own frame (x right, y up, -z ahead).
const PALMS = [
  [0.7, -0.7, 0.2],
  [0.2, 0, -1],
  [0.6, -0.8, 0],
  [0, -1, 0],
  [0, -1, 0.2],
  [1, 0, 0],
  [0.4, 0.3, -0.85],
  // Facing the ball between the hands, as when holding it, so letting go does not turn the hands.
  [0.9, 0.3, -0.15],
];
// How tightly the hands close per station: handles and bells are gripped, pushes stay open.
const GRIPS = [0.85, 0.15, 0.85, 0.1, 0.85, 0.9, 0.6, 0.25];
function gripFor(pose) {
  if (pose.celebrating) return 0.1;
  if (pose.run || pose.travel || pose.watching) return 0.45;
  return GRIPS[pose.index] ?? 0.45;
}
function palmFor(pose) {
  if (pose.celebrating) return [0.3, 0, -1];
  if (pose.run || pose.travel || pose.watching) return [1, -0.2, 0];
  return PALMS[pose.index] || [1, -0.2, 0];
}

const SIDES = [-1, 1];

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
    this.scene.fog = new Fog('#0a0a0a', 12, 60);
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
    this.dirty = true;
    if (import.meta.env?.DEV) window.__three = this;

    buildHall(this.scene, this.materials, () => (this.dirty = true));
    this.spots = buildLights(this.scene);
    this.assets = new Assets();
    this.equipment = new EquipmentLayer(this.scene, this.assets);
    this.people = new People(this.scene);
    this.labels = new Labels(this.scene);
    this.signs = new Labels(this.scene);
    this.arms = new ThreeArms(this.scene, this.assets, () => (this.dirty = true));
    this.route = new RouteRibbon(this.scene, library.materials.paint_yellow.color);
    this.confetti = new Confetti(this.scene, library.materials.paint_yellow.color);
    this.signs.show('out', 'OUT', [-40, 1.6, 23], 0.35, '#d8d8d4');
    this.assets.loadProps().then(() => this.propsLoaded());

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
    if (profile?.playerSex) this.arms.load(profile.playerSex);
    this.clearEquipment();
  }

  // The props arrived: finished stations keep their settled equipment, so a redraw is enough.
  propsLoaded() {
    this.dirty = true;
  }

  // The modelled arms for the player; returns false while they load so drawn arms stand in.
  playerArms(pose, profile, holds = null) {
    if (!profile?.playerSex) return false;
    const palm = palmFor(pose),
      c = Math.cos(pose.yaw),
      s = Math.sin(pose.yaw),
      turn = (d) => [d[0] * c + d[2] * s, d[1], -d[0] * s + d[2] * c];
    return this.arms.draw(profile.playerSex, {
      root: pose.root,
      yaw: pose.yaw,
      shoulders: SIDES.map((side) => worldPoint(pose, [side * 0.22, pose.shoulderY, 0.1])),
      elbows: SIDES.map((side, j) =>
        worldPoint(pose, [
          side * 0.42,
          lerp(pose.shoulderY, pose.hands[j][1], 0.58) - 0.14,
          lerp(0.1, pose.hands[j][2], 0.47) + 0.12,
        ]),
      ),
      hands: SIDES.map((_, j) => worldPoint(pose, pose.hands[j])),
      palms: SIDES.map((side) => turn([-side * palm[0], palm[1], palm[2]])),
      grip: gripFor(pose),
      holds,
    });
  }

  // The partner in doubles, posed like v1: working, resting, handing over or following.
  teammatePose(s, pose, worker) {
    if (s.mode === 'partner') return worker;
    if (s.mode === 'handoff') {
      const parked = watchPose({ ...s, mode: 'partner', progress: 0.5, phaseTime: 0 }),
        q = ease(s.progress);
      return {
        ...worker,
        root: blend(parked.root, worker.root, q),
        eye: blend(parked.eye, worker.eye, q),
        hands: worker.hands.map((h, j) => blend(parked.hands[j], h, q)),
        shoulderY: lerp(parked.shoulderY, worker.shoulderY, q),
      };
    }
    if (s.mode === 'workout') return watchPose(s);
    const teammate = { ...pose, root: [...pose.root], eye: [...pose.eye] },
      c = Math.cos(pose.yaw),
      sn = Math.sin(pose.yaw),
      dx = 1.1 * c - 2.2 * sn,
      dz = -1.1 * sn - 2.2 * c;
    teammate.root[0] += dx;
    teammate.root[2] += dz;
    teammate.eye[0] += dx;
    teammate.eye[2] += dz;
    return teammate;
  }

  // Station labels from the equipment layer, plus the target heights on the wall ball lane.
  showLabels(list) {
    for (const [slot, text, at, height, color] of list)
      this.labels.show(slot, text, at, height, color);
  }

  targetLabels(profile) {
    const [x, z] = layout[7],
      heights = profile?.id === 'mixed-doubles' ? [3, 2.7] : [profile?.targetHeight || 3];
    heights.forEach((h, k) =>
      this.labels.show(
        `target-${k}`,
        `${h.toFixed(2)} M`,
        [x + 1.1, h - 0.05, z - 0.62],
        0.18,
        '#9a9a9a',
      ),
    );
    this.labels.show('target-title', 'TARGET', [x, 4.1, z - 0.62], 0.25, '#9a9a9a');
  }

  render(s) {
    const pose = participantPose(s),
      i = pose.index,
      t = s.phaseTime,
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

    // The lights ride along with the player, so the shadow pool stays on the action.
    this.spots.forEach((spot, k) => {
      const z = pose.eye[2] + SPOT_OFFSETS[k];
      spot.position.set(pose.eye[0], 7.4, z);
      spot.target.position.set(pose.eye[0], 0, z - 3);
    });

    const active =
        ['workout', 'partner', 'handoff'].includes(s.mode) || (!s.mode && s.phase % 2 === 1),
      worker = active ? workerPose(s) : null,
      profile = s.profile || this.profile,
      assets = this.assets,
      items = [];
    this.labels.begin();
    this.people.begin();

    for (let j = 0; j < 8; j++) {
      // The worked station is built after the arms, which decide where the hands are.
      if (active && i === j) continue;
      if (!this.idlePoses.has(j))
        this.idlePoses.set(
          j,
          exercisePose({ phase: j * 2 + 1, progress: 0, phaseTime: 0, reduced: false, profile }),
        );
      const eq = this.settled.get(j) || this.idlePoses.get(j),
        o = { assets, profile, settled: this.settled.has(j) };
      items.push(...stationItems(j, eq, s, false, o));
      this.showLabels(stationLabels(j, eq, s, false, o));
    }

    this.route.set(s.route);
    this.route.show(Boolean(s.route && pose.travel));

    const finishing = ['finish', 'celebrate', 'complete'].includes(s.mode);
    this.people.crowd(s.time || 0, finishing, this.camera);
    this.confetti.update(t, Boolean(pose.celebrating));

    if (profile?.doubles) {
      const teammate = this.teammatePose(s, pose, worker),
        index =
          s.mode === 'partner'
            ? workerPose({
                ...s,
                profile: { ...profile, targetHeight: profile.partnerTargetHeight },
              }).index
            : pose.index;
      this.people.athlete(teammate, index, t, profile.partnerSex, this.camera);
      this.labels.show(
        'teammate-label',
        'TEAM',
        [teammate.root[0], teammate.eye[1] + 0.3, teammate.root[2]],
        0.13,
        '#ffed00',
      );
    }

    // When the player is the one working, the hands close round the equipment and the equipment
    // sits where the arms reached.
    const own =
        active &&
        [0, 1].every(
          (k) =>
            vec.length(
              vec.sub(worldPoint(pose, pose.hands[k]), worldPoint(worker, worker.hands[k])),
            ) < 0.01,
        ),
      holds = own ? stationHolds(i, worker, s, { assets, profile }) : null,
      armed = this.playerArms(pose, profile, holds);
    if (!armed) this.people.arms(pose, 'fine');
    if (active) {
      const reached = armed && own ? this.arms.reached : null,
        handles = armed && own ? this.arms.handles : null,
        o = { assets, profile, reached, holds, handles };
      items.push(...stationItems(i, worker, s, true, o));
      this.showLabels(stationLabels(i, worker, s, true, o));
    }
    this.targetLabels(profile);

    this.equipment.update(items);
    this.people.end();
    this.labels.end();
    this.renderer.render(this.scene, this.camera);
  }
}
