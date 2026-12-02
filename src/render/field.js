// The other runners of the race, drawn. The pure field (src/race/field.js) says where everybody is
// at a time; this file clothes them (one shirt colour each, bib on the back), keeps only the visible
// ones, and puts the kit of the neighbour lanes (the same stationItems the hall uses, moved sideways)
// where they work. Nothing here touches the player's pose, the camera or the race logic.
import { BoxGeometry, Frustum, Matrix4, Mesh, MeshStandardMaterial, Sphere } from 'three';
import library from '../../art/materials/materials.json';
import {
  SHIRTS,
  SLOT_COUNT,
  buildField,
  nominalTime,
  slotAt,
  slotX,
  stateAt,
  workPose,
} from '../race/field.js';
import { EquipmentLayer, stationItems, worldPoint } from './equipment.js';
import { Labels } from './labels.js';
import { People } from './people.js';

// Metres: how far a runner is drawn, how near one casts a shadow, how near a bib is read.
const RANGE = 62,
  SHADOW_RANGE = 7,
  FINE_RANGE = 4.5,
  FINE_BODIES = 1,
  BIB_RANGE = 9,
  BIBS = 4,
  SLOT_RANGE = 24,
  KIT_RANGE = 34; // neighbour kit beyond this is mostly fog
// Bib and shirt of runners moving upright; bent over a sled or a rower the back is no place for it.
const UPRIGHT = new Set(['run', 'enter', 'exit', 'finish']);

const frustum = new Frustum(),
  viewProjection = new Matrix4(),
  bound = new Sphere(),
  NO_PROFILE = {};

export class Field {
  constructor(scene, assets, onReady = () => {}, { coarse = false, seed } = {}) {
    this.scene = scene;
    this.assets = assets;
    this.onReady = onReady;
    // Fewer people, fewer bodies and a smaller pool on touch devices.
    this.count = coarse ? 9 : 12;
    this.limit = coarse ? 6 : 9;
    this.pool = [];
    this.layer = new EquipmentLayer(scene, assets, 160);
    // Neighbour kit only receives shadows: casting them would double its cost for little gain.
    this.layer.noShadow = true;
    this.layer.far = KIT_RANGE;
    this.labels = new Labels(scene);
    // The target of the last lane (x = 32) hangs on a frame that stops at the hall's last station.
    this.frame = new Mesh(
      new BoxGeometry(4.4, 4.5, 0.065),
      new MeshStandardMaterial({
        color: library.materials.steel_black.color,
        metalness: library.materials.steel_black.metalness,
        roughness: library.materials.steel_black.roughness,
      }),
    );
    this.frame.position.set(slotX(8), 2.25, 11.3);
    this.frame.castShadow = this.frame.receiveShadow = true;
    this.frame.visible = false;
    scene.add(this.frame);
    this.time = 0;
    this.anchor = 0;
    this.lastRace = 0;
    this.wasComplete = false;
    this.last = performance.now();
    this.reseed(seed ?? Math.floor(Math.random() * 2 ** 31));
  }
  // A new field: the seed decides who runs how fast, where they queue and what they wear.
  reseed(seed) {
    this.seed = seed;
    this.field = buildField(seed, this.count);
    this.onReady();
  }
  // The field clock follows the race clock; before the first hold it sits where the player's own
  // phase would be, so jumping to a station finds the field around it.
  tick(s, dt) {
    if ((this.wasComplete && !s.complete) || s.raceTime < this.lastRace - 0.01)
      this.reseed(Math.floor(Math.random() * 2 ** 31));
    this.lastRace = s.raceTime;
    this.wasComplete = Boolean(s.complete);
    if (s.complete || s.mode === 'celebrate' || s.mode === 'complete') this.time += dt;
    else if (s.started) this.time = this.anchor + s.raceTime;
    else {
      this.time = nominalTime(s.phase, s.mode, s.progress);
      this.anchor = this.time - s.raceTime;
    }
  }
  member(k, sex) {
    // One new body per frame at most: building a skinned body is the costly part.
    if (!this.pool[k] && this.pool.length === k) {
      this.pool.push(new People(this.scene, this.onReady, this.assets, { primitives: false }));
      this.pool[k].loadBody(sex);
    }
    return this.pool[k];
  }
  update(camera, s, profile) {
    const now = performance.now(),
      dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.tick(s, dt);
    camera.updateMatrixWorld();
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(viewProjection);
    const sex = profile?.playerSex || 'male',
      eye = camera.position,
      seen = [];
    for (const a of this.field.athletes) {
      const st = stateAt(a, this.time);
      if (!st) continue;
      const [x, , z] = st.pose.root,
        d = Math.hypot(x - eye.x, z - eye.z);
      if (d > RANGE) continue;
      bound.center.set(x, 0.9, z);
      bound.radius = 1.5;
      if (d > 2 && !frustum.intersectsSphere(bound)) continue;
      seen.push({ st, d });
    }
    seen.sort((p, q) => p.d - q.d);
    for (const member of this.pool) member.begin();
    this.labels.begin();
    seen.slice(0, this.limit).forEach(({ st, d }, k) => {
      const member = this.member(k, sex);
      if (!member) return;
      const { pose, athlete } = st,
        look = { shirt: SHIRTS[athlete.shirt], tone: athlete.skin, shadow: d < SHADOW_RANGE };
      member.body(
        pose,
        pose.index ?? st.station,
        st.time,
        sex,
        d < FINE_RANGE && k < FINE_BODIES ? 'fine' : 'coarse',
        look,
      );
      if (k < BIBS && d < BIB_RANGE && UPRIGHT.has(st.mode)) this.bib(athlete, pose);
    });
    this.lanes(camera);
    this.labels.end();
  }
  // Who is working a station now, in the shape the judges watch: { lane, root, yaw, phaseTime, progress, who }.
  working() {
    const out = [];
    for (const a of this.field.athletes) {
      const st = stateAt(a, this.time);
      if (!st || st.mode !== 'workout' || st.standing) continue;
      out.push({
        lane: st.station,
        root: st.pose.root,
        yaw: st.pose.yaw,
        phaseTime: st.time,
        progress: st.q,
        who: a.id + 1,
      });
    }
    return out;
  }
  // The number on the runner's back, facing the way their back faces.
  bib(athlete, pose) {
    const [x, , z] = worldPoint(pose, [0, 0, 0.24]),
      mesh = this.labels.show(
        `bib-${athlete.id}`,
        String(athlete.bib),
        [x, pose.shoulderY - 0.5, z],
        0.17,
        '#16181c',
        '#ecece6',
      );
    mesh.rotation.y = pose.yaw;
  }
  // The kit in the neighbour lanes, as each lane's latest athlete left it or is working it.
  lanes(camera) {
    const eye = camera.position,
      items = [];
    let frame = false;
    for (let slot = 0; slot < SLOT_COUNT; slot++) {
      const x = slotX(slot);
      if (Math.abs(x - eye.x) > SLOT_RANGE || Math.abs(14 - eye.z) > SLOT_RANGE + 12) continue;
      bound.center.set(x, 1.5, 14);
      bound.radius = 10;
      if (!frustum.intersectsSphere(bound) && Math.abs(x - eye.x) > 12) continue;
      // A lane is dressed before its first athlete arrives, with the kit idle.
      const first = this.field.slots[slot][0],
        lane =
          slotAt(this.field, slot, this.time) || (first && slotAt(this.field, slot, first.start));
      if (!lane) continue;
      const j = lane.station,
        eq = workPose(j, lane.q, lane.time),
        list = stationItems(
          j,
          eq,
          { phaseTime: lane.time, progress: lane.q },
          lane.state === 'active',
          { assets: this.assets, profile: NO_PROFILE, settled: lane.state === 'settled' },
        );
      for (const [name, part, matrix, tint] of list) {
        const moved = Float32Array.from(matrix);
        moved[12] += lane.dx;
        items.push([name, part, moved, tint]);
      }
      if (slot === SLOT_COUNT - 1) frame = true;
    }
    this.frame.visible = frame;
    this.layer.update(items, camera);
  }
}
