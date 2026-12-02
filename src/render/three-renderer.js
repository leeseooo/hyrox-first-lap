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
import { ThreeArms, armPose } from './arms.js';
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
import { Boards } from './boards.js';
import { Judges } from './judges.js';
import { Crowd } from './crowd.js';
import { Field } from './field.js';
import { People } from './people.js';
import { nextFrame, prepareObjects, warmScene } from './prepare.js';
import { Roxzone } from './roxzone.js';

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
    this.scene.environmentIntensity = 0.3;
    // Far plane just past the fog end (60 m): what lies beyond is the background colour anyway.
    this.camera = new PerspectiveCamera(72, 1, 0.055, 62);
    this.camera.rotation.order = 'YXZ';

    this.materials = buildMaterials();
    this.stage = 0;
    this.settled = new Map();
    this.idlePoses = new Map();
    this.dirty = true;
    if (import.meta.env?.DEV) window.__three = this;

    const hall = buildHall(this.scene, this.materials, () => (this.dirty = true));
    // Touch devices get the cheaper tier: a quarter of the shadow map and a lower pixel ratio cap.
    this.coarse = matchMedia('(pointer: coarse)').matches;
    this.spots = buildLights(this.scene, this.coarse ? 1024 : 2048);
    this.assets = new Assets();
    this.equipment = new EquipmentLayer(this.scene, this.assets);
    this.people = new People(this.scene, () => (this.dirty = true), this.assets);
    // Lazy parts compile their shaders only once the environment map is on the scene, or the
    // programs would be built twice.
    this.environment = this.makeEnvironment();
    const prepare = async (objects) => {
      await this.environment;
      await prepareObjects(this.renderer, this.camera, this.scene, objects);
    };
    this.crowd = new Crowd(this.scene, this.assets, () => (this.dirty = true), prepare);
    this.boards = new Boards(this.scene, this.assets, () => (this.dirty = true), prepare);
    this.field = new Field(this.scene, this.assets, () => (this.dirty = true), {
      coarse: this.coarse,
    });
    this.labels = new Labels(this.scene);
    this.judges = new Judges(this.scene, this.assets, this.labels, () => (this.dirty = true));
    this.signs = new Labels(this.scene);
    this.arms = new ThreeArms(this.scene, this.assets, () => (this.dirty = true));
    this.route = new RouteRibbon(this.scene, library.materials.paint_yellow.color);
    this.confetti = new Confetti(this.scene, library.materials.paint_yellow.color);
    this.signs.show('out', 'OUT', [-40, 1.6, 23], 0.35, '#d8d8d4');
    this.roxzone = new Roxzone(this.scene, hall, () => (this.dirty = true), this.signs, prepare);
    this.hall = hall;
    this.warm = false;
    this.warming = false;
    this.born = performance.now();
    this.assets.loadProps().then(() => {
      this.propsReady = true;
      this.propsLoaded();
    });

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    this.resize();
  }

  // The room environment (PMREM) is built one frame after the constructor, off the module's own
  // long frame; the first draw waits for it.
  async makeEnvironment() {
    await nextFrame();
    try {
      const pmrem = new PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
    } catch (error) {
      console.warn('environment map failed', error);
    }
  }

  // Nothing is drawn until the hall, the props and the environment are in: the shaders of what the
  // first frame shows link in parallel and its textures upload across frames, so the first drawn
  // frame is not the one that builds them (it used to take 200 ms and more). The canvas stays the
  // page's own dark colour meanwhile.
  warmUp() {
    const waited = performance.now() - this.born;
    if (this.warming || !(waited > 8000 || (this.hall.visible && this.propsReady))) return;
    this.warming = true;
    this.environment
      .then(() => warmScene(this.renderer, this.camera, this.scene))
      .catch((error) => console.warn('warm-up failed', error))
      .finally(() => {
        this.warm = true;
        this.dirty = true;
      });
  }

  resize() {
    const c = this.canvas;
    this.dpr = Math.min(devicePixelRatio, this.coarse ? 1.35 : 1.7);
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
    return this.arms.draw(profile.playerSex, armPose(pose, holds));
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
    this.crowd.update(this.camera, finishing);
    this.boards.update(this.camera);
    this.confetti.update(t, Boolean(pose.celebrating));
    this.field.update(this.camera, s, profile);
    this.judges.field = this.field.working();
    this.judges.update(this.camera, s, worker);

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

    this.equipment.update(items, this.camera);
    this.people.end();
    this.labels.end();
    if (!this.warm) this.warmUp();
    else this.renderer.render(this.scene, this.camera);
  }
}
