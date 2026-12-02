// Lane judges: one per station, in an orange vest with a clipboard. They watch the athlete, nod and
// check the board on each rep, say the count above their head (rep stations), and raise an arm with a
// NO REP label on the calls src/race/reps.js schedules. Pure visuals: nothing here writes to the race.
//
// The bodies are the coarse mesh of the people GLB (the same rig and pose maths as athletes), with
// the torso colours changed to a vest. The hand-held props are a few boxes and a cylinder.
import {
  Bone,
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DetachedBindMode,
  Float32BufferAttribute,
  Frustum,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Skeleton,
  SkinnedMesh,
  Sphere,
  Vector3,
} from 'three';
import library from '../../art/materials/materials.json';
import { exercisePose, layout } from '../race/pose.js';
import { stations } from '../data/stations.js';
import { CALL_WINDOW, NO_REP_WINDOW, REP_TOTALS, countLabel, judgeCall } from '../race/reps.js';
import { modelFrame, rigMeshOf } from './arms.js';
import { FIT, planAthlete } from './bodyplan.js';
import { bodyRig, poseBody } from './bodyrig.js';
import { worldPoint } from './equipment.js';
import { flatMaterial } from './skin.js';

const { materials: M } = library;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const ramp = (x, a, b) => clamp((x - a) / (b - a), 0, 1);
const smooth = (x) => x * x * (3 - 2 * x);
// 0 before a, up to 1 at the middle of [a, b], back to 0 at b.
const bump = (x, a, b) => {
  const m = (a + b) / 2;
  return smooth(ramp(x, a, m)) * (1 - smooth(ramp(x, m, b)));
};
const lerp = (a, b, k) => a + (b - a) * k;
const mix = (a, b, k) => a.map((v, i) => lerp(v, b[i], k));
const turnTo = (from, to) => ((to - from + Math.PI * 3) % (Math.PI * 2)) - Math.PI;

// Where each judge stands, in metres: dx beside the lane centre, ahead of the athlete's start, and
// whether the judge walks along with a moving athlete.
const SPOTS = [
  { dx: 1.6, ahead: 2.8, walk: false }, // SkiErg: by the monitor
  { dx: 2.35, ahead: 3.2, walk: true }, // sled push
  { dx: 2.35, ahead: 3.4, walk: false }, // sled pull
  { dx: 2.3, ahead: 3.0, walk: true }, // burpee broad jumps
  { dx: 1.55, ahead: 1.4, walk: false }, // rowing: by the monitor
  { dx: 2.35, ahead: 3.2, walk: true }, // farmers carry
  { dx: 2.3, ahead: 3.0, walk: true }, // sandbag lunges
  { dx: 2.1, ahead: 2.7, walk: false }, // wall balls
];
const EYE = [1.7, 1.66, 1.72, 1.68, 1.7, 1.64, 1.7, 1.67];
const WALK_SPEED = 3.2; // m/s while keeping up with an athlete
const RETURN_SPEED = 2.0; // m/s back to the home spot
const STRIDE = 1.5; // metres per full stride of the legs
const SHOW_RADIUS = 2.6; // m around a judge that counts as visible
const FAR = 46; // beyond this the fog has eaten them
const UP = new Vector3(0, 1, 0);
const frustum = new Frustum(),
  clip = new Matrix4(),
  bounds = new Sphere(new Vector3(), SHOW_RADIUS),
  quat = new Quaternion(),
  axis = new Vector3();

const vestColor = new Color(M.vest_orange?.color ?? '#ff6a00'),
  stripeColor = new Color(M.nylon_white.color);

// The coarse body with its torso recoloured. The model carries vertex colours (alpha 1 is skin) and
// the shirt is the mid-dark cloth between the waist and the neck; on the trunk it becomes the vest,
// with two pale bands, while the sleeves stay as they are.
function vestGeometry(geometry) {
  const out = geometry.clone(),
    pos = out.getAttribute('position'),
    old = out.getAttribute('color'),
    colors = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    const c = [0, 1, 2, 3].map((k) => (k < old.itemSize ? old.getComponent(i, k) : 1)),
      y = pos.getY(i),
      shirt = c[3] < 0.5 && c[0] > 0.05 && c[0] < 0.12 && y > 0.78 && y < 1.5;
    if (shirt && Math.abs(pos.getX(i)) < 0.2) {
      const stripe = (y > 1.0 && y < 1.06) || (y > 1.3 && y < 1.35),
        col = stripe ? stripeColor : vestColor;
      c[0] = col.r;
      c[1] = col.g;
      c[2] = col.b;
    }
    colors.set(c, i * 4);
  }
  out.setAttribute('color', new Float32BufferAttribute(colors, 4));
  return out;
}

// A clipboard of three boxes in one mesh (board, paper, clip), coloured per vertex.
function clipboardGeometry() {
  const parts = [
    [new BoxGeometry(0.23, 0.31, 0.014), M.urethane_grey.color, [0, 0, 0]],
    [new BoxGeometry(0.2, 0.26, 0.004), M.nylon_white.color, [0, -0.01, -0.009]],
    [new BoxGeometry(0.1, 0.035, 0.022), M.steel_chrome.color, [0, 0.15, 0]],
  ];
  const position = [],
    normal = [],
    color = [],
    index = [];
  for (const [box, hex, [x, y, z]] of parts) {
    const base = position.length / 3,
      c = new Color(hex),
      p = box.getAttribute('position'),
      n = box.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      position.push(p.getX(i) + x, p.getY(i) + y, p.getZ(i) + z);
      normal.push(n.getX(i), n.getY(i), n.getZ(i));
      color.push(c.r, c.g, c.b);
    }
    for (const i of box.index.array) index.push(base + i);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(color, 3));
  geometry.setIndex(index);
  return geometry;
}

export class Judges {
  // labels: the renderer's Labels (called between its begin and end). assets: the shared loader.
  constructor(scene, assets, labels, onReady = () => {}) {
    this.scene = scene;
    this.assets = assets;
    this.labels = labels;
    this.onReady = onReady;
    this.entries = null;
    this.loading = false;
    // Athletes of the field to judge in their own lanes: { lane, root, yaw, phaseTime, progress, who }.
    this.field = [];
    this.last = 0;
    const idle = (j) =>
      exercisePose({ phase: j * 2 + 1, progress: 0, phaseTime: 0, reduced: false, profile: null });
    this.homes = SPOTS.map((spot, j) => [layout[j][0] + spot.dx, idle(j).root[2] - spot.ahead]);
    this.props = {
      board: clipboardGeometry(),
      pen: new CylinderGeometry(0.006, 0.006, 0.15, 6, 1),
      boardMaterial: new MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.6,
        metalness: 0.1,
      }),
      penMaterial: new MeshStandardMaterial({
        color: M.steel_black.color,
        roughness: M.steel_black.roughness,
        metalness: M.steel_black.metalness,
      }),
    };
    this.material = flatMaterial();
    this.sex = 'male';
  }

  load(sex) {
    if (this.loading) return;
    this.loading = true;
    this.sex = sex;
    this.assets.loadPeople(sex).then((gltf) => {
      if (!gltf) return;
      this.build(gltf);
      this.onReady();
    });
  }

  build(gltf) {
    const parsed = rigMeshOf(gltf),
      rig = bodyRig(parsed.nodes, parsed.skin);
    let coarse = null;
    gltf.scene.traverse((node) => {
      if (node.isSkinnedMesh && node.name.endsWith('_coarse')) coarse = node;
    });
    if (!coarse) return;
    const geometry = vestGeometry(coarse.geometry);
    this.rig = rig;
    this.skin = new Float32Array(rig.count * 16);
    this.entries = SPOTS.map((spot, j) => {
      const bones = rig.names.map(() => new Bone()),
        skeleton = new Skeleton(
          bones,
          bones.map(() => new Matrix4()),
        ),
        mesh = new SkinnedMesh(geometry, this.material),
        board = new Mesh(this.props.board, this.props.boardMaterial),
        pen = new Mesh(this.props.pen, this.props.penMaterial);
      mesh.bindMode = DetachedBindMode;
      mesh.bind(skeleton, new Matrix4());
      mesh.castShadow = true;
      mesh.frustumCulled = false;
      mesh.scale.setScalar(FIT);
      board.rotation.order = 'YXZ';
      for (const m of [mesh, board, pen]) {
        m.visible = false;
        this.scene.add(m);
      }
      return {
        j,
        bones,
        mesh,
        board,
        pen,
        x: this.homes[j][0],
        z: this.homes[j][1],
        yaw: Math.atan2(-(layout[j][0] - this.homes[j][0]), 0.0001),
        walk: 0,
        speed: 0,
        facing: 1,
      };
    });
  }

  // worker: the pose of the athlete working this frame (the player or the partner), or null.
  update(camera, s, worker = null) {
    if (!this.entries) {
      this.load(s.profile?.playerSex || 'male');
      return;
    }
    const now = performance.now(),
      dt = clamp((now - this.last) / 1000, 0, 0.1);
    this.last = now;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(
      clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    const time = s.time ?? 0;
    for (const entry of this.entries) {
      const athlete = this.athleteOf(entry.j, s, worker);
      this.move(entry, athlete, camera, dt);
      bounds.center.set(entry.x, 1, entry.z);
      const near = Math.hypot(camera.position.x - entry.x, camera.position.z - entry.z) < FAR;
      entry.shown = near && frustum.intersectsSphere(bounds);
      if (!entry.shown) {
        entry.mesh.visible = entry.board.visible = entry.pen.visible = false;
        continue;
      }
      // Only a judge near the player can fall inside the shadow map.
      entry.mesh.castShadow =
        Math.hypot(camera.position.x - entry.x, camera.position.z - entry.z) < 14;
      this.draw(entry, athlete, camera, time);
    }
  }

  // The athlete this judge is watching now: { root, eye, who, phaseTime, progress } or null.
  athleteOf(j, s, worker) {
    if (worker && worker.index === j) {
      const half = stations[j].duration / 2,
        phaseTime =
          s.mode === 'partner' ? half + s.phaseTime : s.mode === 'handoff' ? half : s.phaseTime;
      return {
        root: worker.root,
        eye: worker.eye[1],
        who: 0,
        phaseTime,
        progress: s.progress ?? 0,
      };
    }
    const f = this.field.find((entry) => entry.lane === j);
    return f
      ? { root: f.root, eye: 1.68, who: f.who ?? 1, phaseTime: f.phaseTime, progress: f.progress }
      : null;
  }

  // Walks to the spot for this frame, and turns to face the athlete (or the player passing by).
  move(entry, athlete, camera, dt) {
    const spot = SPOTS[entry.j],
      [hx, hz] = this.homes[entry.j],
      keep = athlete && spot.walk,
      tx = hx,
      tz = keep ? clamp(athlete.root[2] - spot.ahead, -9, hz) : hz,
      dx = tx - entry.x,
      dz = tz - entry.z,
      gap = Math.hypot(dx, dz),
      step = Math.min(gap, (keep ? WALK_SPEED : RETURN_SPEED) * dt);
    if (gap > 1e-4 && dt > 0) {
      entry.x += (dx / gap) * step;
      entry.z += (dz / gap) * step;
    }
    entry.speed = dt > 0 ? step / dt : 0;
    entry.walk += step;
    // Face the athlete, or the camera when it passes close, or the lane.
    const watch = athlete
      ? [athlete.root[0], athlete.root[2]]
      : Math.hypot(camera.position.x - entry.x, camera.position.z - entry.z) < 14
        ? [camera.position.x, camera.position.z]
        : [layout[entry.j][0], entry.z];
    entry.target = watch;
    const want = Math.atan2(-(watch[0] - entry.x), -(watch[1] - entry.z));
    entry.yaw += clamp(turnTo(entry.yaw, want), -3.5 * dt, 3.5 * dt);
    // Walking backwards when the motion is against the way the judge faces.
    const forward = [-Math.sin(entry.yaw), -Math.cos(entry.yaw)];
    if (step > 1e-4) entry.facing = (dx * forward[0] + dz * forward[1]) / gap >= 0 ? 1 : -1;
  }

  draw(entry, athlete, camera, time) {
    const j = entry.j,
      rig = this.rig,
      eye = EYE[j],
      moving = entry.speed > 0.3,
      call = athlete ? judgeCall(j, athlete.who, athlete.phaseTime, athlete.progress) : null,
      since = call ? call.stroke.since : Infinity,
      rep = call && call.stroke.n > 0 && !call.noRep ? since : Infinity,
      bad = call && call.noRep ? since : Infinity,
      pointing = call?.distance ? call.distance.since / (CALL_WINDOW + 0.4) : Infinity,
      raise =
        smooth(ramp(bad, 0.1, 0.4)) * (1 - smooth(ramp(bad, NO_REP_WINDOW - 0.3, NO_REP_WINDOW))),
      point = Number.isFinite(pointing) ? bump(pointing, 0, 1) : 0,
      check = Math.max(bump(rep, 0, 0.5), bump(bad, 0, 0.4) * 0.5),
      sway = Math.sin(time * 1.3 + j) * 0.01;
    const shoulder = eye - 0.27,
      clipHand = [-0.17, shoulder - 0.3 + sway, -0.3],
      penRest = [0.07 - check * 0.03, shoulder - 0.35 + sway - check * 0.05, -0.3 + check * 0.02];
    let penHand = mix(penRest, [0.1, shoulder - 0.12, -0.5], point);
    penHand = mix(penHand, [0.36, shoulder + 0.52, -0.05], raise);
    const pose = {
        root: [entry.x, 0, entry.z],
        yaw: entry.yaw,
        eye: [entry.x, eye, entry.z],
        shoulderY: shoulder,
        pitch: 0,
        hands: [clipHand, penHand],
        run: false,
        following: moving,
        watching: true,
        index: -1,
        action: 0,
      },
      frame = modelFrame(pose.root, pose.yaw),
      place = (v) => frame.toModel(worldPoint(pose, v)).map((c) => c / FIT),
      stride = (entry.walk / STRIDE) * Math.PI * 2 * entry.facing,
      plan = planAthlete(pose, -1, stride / 5.4, place);
    // Gaze: the head turns to the athlete (or camera), and nods on each rep.
    const target = entry.target,
      look = frame.toModel([target[0], athlete ? athlete.eye - 0.1 : camera.position.y, target[1]]),
      range = Math.hypot(look[0], look[2]) || 1;
    plan.yaw = clamp(Math.atan2(look[0], look[2]), -0.9, 0.9);
    plan.pitch = clamp(Math.atan2(look[1] - eye, range), -0.35, 0.4) - bump(rep, 0, 0.5) * 0.28;
    poseBody(rig, plan, this.skin);
    entry.bones.forEach((bone, i) => bone.matrixWorld.fromArray(this.skin, i * 16));
    entry.mesh.position.set(entry.x, 0, entry.z);
    entry.mesh.rotation.y = frame.turn;
    entry.mesh.visible = true;

    // The clipboard rides on the left hand, tilted back to its reader.
    const hold = worldPoint(pose, [clipHand[0] + 0.1, clipHand[1] + 0.07, clipHand[2] - 0.04]);
    entry.board.position.set(hold[0], hold[1], hold[2]);
    entry.board.rotation.set(0.35, entry.yaw, 0);
    entry.board.visible = true;
    // The pen points on from the right hand, upright while the arm is raised.
    const tip = mix([-0.45, -0.25, -0.3], [0, 1, 0.1], raise),
      grip = worldPoint(pose, penHand),
      dir = [
        tip[0] * Math.cos(entry.yaw) + tip[2] * Math.sin(entry.yaw),
        tip[1],
        -tip[0] * Math.sin(entry.yaw) + tip[2] * Math.cos(entry.yaw),
      ];
    axis.set(dir[0], dir[1], dir[2]).normalize();
    entry.pen.quaternion.copy(quat.setFromUnitVectors(UP, axis));
    entry.pen.position.set(
      grip[0] + axis.x * 0.07,
      grip[1] + axis.y * 0.07,
      grip[2] + axis.z * 0.07,
    );
    entry.pen.visible = true;
    this.say(entry, call, eye);
  }

  // The words above the head: the count (in the HUD's unit) after a good rep, NO REP after a bad one, or the distance mark.
  say(entry, call, eye) {
    if (!call) return;
    const at = [entry.x, eye + 0.4, entry.z],
      key = `judge-${entry.j}`;
    if (call.noRep && call.stroke.since < NO_REP_WINDOW)
      this.labels.show(`${key}-no`, 'NO REP', at, 0.2, '#ffffff', '#2b2d30');
    else if (REP_TOTALS[entry.j] && call.stroke.n > 0 && call.stroke.since < CALL_WINDOW)
      this.labels.show(
        `${key}-count`,
        countLabel(entry.j, call.count),
        at,
        0.24,
        '#ffffff',
        '#2b2d30',
      );
    else if (call.distance)
      this.labels.show(`${key}-dist`, call.distance.text, at, 0.2, '#ffffff', '#2b2d30');
  }
}
