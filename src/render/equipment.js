// Station equipment for the three.js renderer. The placement maths is the v1 logic (see
// ArenaRenderer.stationProps and stationHolds) and still reads the pure pose functions; this file
// only turns the resulting [prop, part, matrix] list into instanced meshes.
import { Color, Frustum, InstancedMesh, Matrix4, MeshStandardMaterial, Sphere } from 'three';
import { place } from '../race/props.js';
import { vec } from '../race/rig.js';
import { STATION_PROPS, layout } from '../race/pose.js';

// Where a point given in the athlete's own frame (x right, y up, z back) lands in the world.
export function worldPoint(pose, v) {
  const [x, y, z] = v,
    c = Math.cos(pose.yaw),
    s = Math.sin(pose.yaw);
  return [pose.root[0] + x * c + z * s, y, pose.root[2] - x * s + z * c];
}

// Where a station's baked prop stands: the model origin in the arena.
export function propOrigin(j) {
  const [x, z] = layout[j];
  return j === 0 ? [x, 0, z + 1.93] : j === 4 ? [x, 0, z + 1] : [x, 0, z];
}

// The sandbag rests across the upper back, just behind the head; on the floor when idle.
export function sandbagCentre(eq, profile, active) {
  const scale = profile?.bag === 10 ? 0.85 : 1;
  return active
    ? worldPoint(eq, [0, eq.shoulderY + 0.15, 0.16])
    : worldPoint(eq, [0, 0.15 * scale, 0.06]);
}

// The hands as they close on the kit: where the arms reached, or the pose targets.
export const heldHands = (eq, reached) =>
  [0, 1].map((k) => reached?.[k] || worldPoint(eq, eq.hands[k]));

// What each hand closes round while the player works station j, in world space (see poseArms),
// or null when the hands are free. Handle axes point to the end by the thumb.
export function stationHolds(j, eq, s, { assets, profile }) {
  const name = STATION_PROPS[j];
  if (!assets.ready(name)) return null;
  const [x] = layout[j],
    right = [Math.cos(eq.yaw), 0, -Math.sin(eq.yaw)],
    hand = (k) => worldPoint(eq, eq.hands[k]);
  if (j === 0) {
    // The cords leave the top of the fists, by the thumbs, towards the pulleys.
    const origin = propOrigin(0);
    return ['pulley_L', 'pulley_R'].map((node, k) => ({
      point: hand(k),
      axis: vec.normalize(vec.sub(vec.add(origin, assets.anchor(name, node)), hand(k))),
      radius: 0.018,
      free: true,
    }));
  }
  if (j === 1)
    return ['grip_L', 'grip_R'].map((node, k) => {
      const grip = vec.add([x, 0, eq.sledZ], assets.anchor(name, node));
      // Anywhere up the rubber sleeve, level with the hand.
      grip[1] = Math.min(1.26, Math.max(0.98, hand(k)[1]));
      return { point: grip, axis: [0, 1, 0], radius: 0.024 };
    });
  if (j === 2) {
    // The rope comes in from the sled by the thumbs.
    const eye = vec.add([x, 0, eq.sledZ], assets.anchor(name, 'rope_eye'));
    return [0, 1].map((k) => ({
      point: hand(k),
      axis: vec.normalize(vec.sub(eye, hand(k))),
      radius: 0.016,
      free: true,
    }));
  }
  if (j === 4) {
    // An overhand grip: both thumbs point in along the bar.
    const h = eq.hands[0],
      centre = worldPoint(eq, [0, h[1], h[2]]);
    return [-1, 1].map((side) => ({
      point: vec.add(centre, vec.scale(right, side * 0.225)),
      axis: vec.scale(right, -side),
      radius: 0.02,
    }));
  }
  if (j === 5)
    return [0, 1].map((k) => ({
      point: hand(k),
      axis: [-Math.sin(eq.yaw), 0, -Math.cos(eq.yaw)],
      radius: profile?.carry === 16 ? 0.016 : 0.018,
    }));
  if (j === 7) {
    // Round the ball, and once it flies round the same space between the palms as they follow
    // through and come back for the catch: letting go and catching then do not move the hands.
    const radius = 0.175 * (profile?.ball === 4 ? 0.94 : 1);
    return [0, 1].map(() => ({ point: eq.cup, radius, sphere: true }));
  }
  return null;
}

const apply = (m, p) =>
  [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);

// The prop parts of one station as [prop, part, model matrix], posed like the v1 renderer.
// reached and handles come from the posed arms when they hold the kit.
export function stationItems(j, eq, s, active, o) {
  const { assets, profile, reached = null, holds = null, handles = null } = o,
    held = heldHands(eq, reached),
    name = STATION_PROPS[j],
    [x, z] = layout[j],
    items = [];
  // The target has its own model, so it still shows if the ball's fails to load.
  if (j === 7 && assets.ready('target')) {
    const mixed = profile?.id === 'mixed-doubles',
      heights = mixed ? [3, 2.7] : [profile?.targetHeight || 3];
    for (const h of heights)
      items.push(['target', 'target', place.at([x, h, z - 0.64], 0, mixed ? 0.55 : 1)]);
  }
  if (!assets.ready(name)) return items;
  const t = s.phaseTime,
    right = [Math.cos(eq.yaw), 0, -Math.sin(eq.yaw)],
    anchor = (node, origin) => vec.add(origin, assets.anchor(name, node));
  if (j === 0) {
    const origin = propOrigin(0);
    items.push([name, 'frame', place.at(origin)]);
    ['pulley_L', 'pulley_R'].forEach((node, k) => {
      const pulley = anchor(node, origin),
        // Idle handles hang just under their pulleys.
        hand = active ? held[k] : vec.add(pulley, [0, -0.42, 0.03]),
        // In the fist the handle lies as the hand holds it; otherwise it hangs from the cord.
        handle = place.frame(hand, right, (active && handles?.[k]) || vec.sub(pulley, hand)),
        top = apply(handle, assets.anchor(name, 'handle.cord'));
      items.push([name, 'handle', handle], [name, 'cord', place.between(top, pulley)]);
    });
  }
  if (j === 1 || j === 2) {
    const load = j === 1 ? profile?.push : profile?.pull,
      origin = [x, 0, eq.sledZ],
      base = anchor('plates', origin);
    items.push([name, 'sled', place.at(origin)]);
    // Three plates of one grey read as a single lump from a few metres, so each gets its own tone.
    for (let k = 0; k < (load <= 102 ? 2 : 3); k++)
      items.push([
        name,
        'plate',
        place.at(vec.add(base, [0, k * 0.062, 0]), k * 0.7),
        PLATE_TINTS[k],
      ]);
    if (j === 2) {
      const from = anchor('rope_eye', origin),
        // Held, the rope runs through both fists: the one nearer the sled first.
        [front, back] = reached
          ? [...held].sort((a, b) => vec.length(vec.sub(a, from)) - vec.length(vec.sub(b, from)))
          : [[held[0][0], held[0][1] - 0.03, held[0][2]], null],
        point = (q) => {
          const p = from.map((v, k) => v + (front[k] - v) * q);
          p[1] -= Math.sin(q * Math.PI) * 0.12;
          return p;
        };
      for (let k = 0; k < ROPE_SEGMENTS; k++)
        items.push([
          name,
          'rope',
          place.between(point(k / ROPE_SEGMENTS), point((k + 1) / ROPE_SEGMENTS)),
          strand(k),
        ]);
      if (back) {
        // On through the back fist, then hanging down to the pile.
        const drop = vec.add(back, vec.scale(vec.normalize(vec.sub(back, front)), 0.12));
        drop[1] = Math.max(0.05, drop[1] - 0.35);
        items.push([name, 'rope', place.between(front, back)]);
        items.push([name, 'rope', place.between(back, drop)]);
      }
      // The pulled-in rope piles up behind the athlete.
      for (let k = 0; k < 10; k++) {
        const a = k * Math.PI * 0.48,
          b = (k + 1) * Math.PI * 0.48;
        items.push([
          name,
          'rope',
          place.between(
            [x + Math.cos(a) * 0.32, 0.02, 16.9 + Math.sin(a) * 0.32],
            [x + Math.cos(b) * 0.32, 0.02, 16.9 + Math.sin(b) * 0.32],
          ),
          strand(k),
        ]);
      }
    }
  }
  if (j === 4) {
    const origin = propOrigin(4),
      exit = anchor('chain_exit', origin),
      // Idle, the handle rests on its hook by the flywheel.
      grip = active
        ? reached
          ? vec.scale(vec.add(held[0], held[1]), 0.5)
          : worldPoint(eq, [0, eq.hands[0][1], eq.hands[0][2]])
        : vec.add(exit, [0, 0.02, 0.07]),
      handle = place.frame(grip, reached ? vec.sub(held[1], held[0]) : right, [0, 1, 0]);
    items.push(
      [name, 'frame', place.at(origin)],
      [name, 'seat', place.at([x, 0.46, eq.root[2] + 0.12])],
      [name, 'handle', handle],
      [name, 'chain', place.between(exit, apply(handle, assets.anchor(name, 'handle.chain')))],
    );
  }
  if (j === 5) {
    const scale = profile?.carry === 16 ? 0.88 : 1;
    for (let k = 0; k < 2; k++) {
      const h = held[k].slice();
      if (!active) h[1] = 0.34 * scale;
      // The handle runs front to back in a farmer's grip.
      items.push([name, 'kettlebell', place.at(h, eq.yaw + Math.PI / 2, scale)]);
    }
  }
  if (j === 6)
    items.push([
      name,
      'sandbag',
      place.at(sandbagCentre(eq, profile, active), eq.yaw, profile?.bag === 10 ? 0.85 : 1),
    ]);
  if (j === 7) {
    const spin = active ? t * 3 : 0,
      c = Math.cos(spin),
      sn = Math.sin(spin),
      k = profile?.ball === 4 ? 0.94 : 1,
      // Between the palms while it is held.
      ball = reached && holds && eq.held ? vec.scale(vec.add(held[0], held[1]), 0.5) : eq.ball;
    items.push([
      name,
      'ball',
      new Float32Array([k, 0, 0, 0, 0, c * k, sn * k, 0, 0, -sn * k, c * k, 0, ...ball, 1]),
    ]);
  }
  return items;
}

// Instance tints (they multiply the atlas colour). The rope is one unit tube repeated, so every
// other segment is darker to give it the lay of a twisted strand.
const PLATE_TINTS = [
  [1.5, 1.45, 1.4],
  [0.95, 1.0, 1.15],
  [1.25, 1.25, 1.25],
];
const strand = (k) => (k % 2 ? [0.7, 0.7, 0.7] : [1.15, 1.15, 1.15]);
// The rope is long, so many short segments are what let the strands alternate within sight.
const ROPE_SEGMENTS = 48;
const WHITE = [1, 1, 1];
const TINTED_PARTS = new Set(['plate', 'rope']);

const counterText = (j, s, active, settled) =>
  active ? String(Math.floor(s.progress * 1000)).padStart(4, '0') : settled ? '1000' : '0000';

// The numbers on a station: [slot, text, [x, y, z], height, colour] with labels facing the player.
export function stationLabels(j, eq, s, active, o) {
  const { assets, profile, reached = null, settled = false } = o,
    name = STATION_PROPS[j],
    held = heldHands(eq, reached),
    [x, z] = layout[j],
    out = [];
  const counter = (fallback) =>
    assets.ready(name)
      ? vec.add(propOrigin(j), vec.add(assets.anchor(name, 'counter'), [0, 0, 0.012]))
      : fallback;
  if (j === 1 || j === 2) {
    const load = j === 1 ? profile?.push : profile?.pull;
    // Light text above the plates: black on the dark plates could not be read, and a label at the
    // height of the rope eye sat on top of the ring.
    out.push([`sled-${j}`, `${load || 152} KG`, [x, 0.36, eq.sledZ + 0.68], 0.14, '#ffffff']);
  }
  if (j === 0)
    out.push([
      'ski-counter',
      counterText(j, s, active, settled),
      counter([x, 1.52, z + 2.155]),
      0.07,
      '#ffed00',
    ]);
  if (j === 4)
    out.push([
      'row-counter',
      counterText(j, s, active, settled),
      counter([x, 1.15, z - 0.24]),
      0.068,
      '#ffed00',
    ]);
  if (j === 5)
    for (const side of [-1, 1]) {
      const h = held[side === -1 ? 0 : 1].slice(),
        scale = profile?.carry === 16 ? 0.88 : 1;
      if (!active) h[1] = 0.34 * scale;
      out.push([
        `kb-${side}`,
        `${profile?.carry || 24}`,
        [h[0], h[1] - 0.225 * scale, h[2] + 0.115 * scale],
        0.07,
        '#ffffff',
      ]);
    }
  if (j === 6) {
    const centre = sandbagCentre(eq, profile, active),
      at = worldPoint({ ...eq, root: centre }, [0, 0, 0.16]);
    out.push(['bag-load', `${profile?.bag || 20} KG`, [at[0], centre[1], at[2]], 0.1, '#ffffff']);
  }
  if (j === 7)
    out.push([
      'ball-load',
      `${profile?.ball || 6}`,
      [eq.ball[0], eq.ball[1] - 0.045, eq.ball[2] + 0.18],
      0.09,
      '#ffffff',
    ]);
  return out;
}

// One shared material per prop: the baked atlas as colour, and the baked shine steering roughness
// and metalness per vertex, so rubber, paint and steel on one atlas still read as different stuff.
export function propMaterial(map) {
  const material = new MeshStandardMaterial({ map, metalness: 0, roughness: 0.6 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float shine;\nvarying float vShine;',
      )
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShine = shine;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vShine;')
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.9, 0.3, vShine);',
      )
      .replace(
        '#include <metalnessmap_fragment>',
        '#include <metalnessmap_fragment>\nmetalnessFactor = vShine * 0.6;',
      )
      // Near-black parts (SkiErg, rower, sled frame, handles, kettlebells, the wall target board)
      // read as one black mass in the dark hall. A material term, the scene lights stay as locked:
      // a floor of light that follows the surface (tops lighter than sides), split by what the
      // part is made of, plus an edge glow. Steel (high shine) leans cool and glossy, rubber and
      // cloth (low shine) leans warm and flat, so a steel rail and its rubber grip part from
      // each other even when the baked colours differ by a few levels.
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
float facing = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
float edge = pow(1.0 - facing, 3.0);
float dark = 1.0 - smoothstep(0.02, 0.12, dot(diffuseColor.rgb, vec3(0.333)));
float skyward = inverseTransformDirection(normalize(normal), viewMatrix).y * 0.5 + 0.5;
vec3 tone = mix(vec3(0.34, 0.30, 0.27), vec3(0.28, 0.33, 0.42), vShine);
totalEmissiveRadiance += dark * tone * (0.03 + 0.1 * skyward * skyward + edge * mix(0.5, 0.9, vShine));`,
      );
  };
  return material;
}

const frustum = new Frustum(),
  viewProjection = new Matrix4(),
  ball = new Sphere(),
  CULL_FAR = 50,
  NEAR_KEEP = 6,
  PART_RADIUS = 2.5,
  // The shadow light hangs 7.4 m over the player and leans toward -z, so its cone lights a patch
  // up to about 7 m ahead and 4.5 m aside; parts that cannot touch it stay out of the shadow pass
  // (a whole instanced pool is drawn into it otherwise).
  SHADOW_AHEAD = 9.5,
  SHADOW_BEHIND = 3.6,
  SHADOW_ASIDE = 7;

// Parts outside the view still matter when they sit close to the player, because the lit pool
// of the shadow light lies there; everything else must touch the view frustum.
function inRange(eye, m, far) {
  const dx = m[12] - eye.x,
    dy = m[13] - eye.y,
    dz = m[14] - eye.z,
    d2 = dx * dx + dy * dy + dz * dz;
  if (d2 > far * far) return false;
  if (d2 < NEAR_KEEP * NEAR_KEEP) return true;
  ball.center.set(m[12], m[13], m[14]);
  ball.radius = PART_RADIUS;
  return frustum.intersectsSphere(ball);
}

// Draws a [prop, part, matrix] list: one InstancedMesh per prop part, so a part used by several
// stations (the sled) or many times (rope segments) is a single draw call.
export class EquipmentLayer {
  constructor(scene, assets, capacity = 96) {
    this.scene = scene;
    this.assets = assets;
    this.capacity = capacity;
    // Parts farther than this from the camera are skipped.
    this.far = CULL_FAR;
    this.pools = new Map();
    this.materials = new Map();
  }
  pool(name, part) {
    const key = `${name}/${part}`;
    let pool = this.pools.get(key);
    if (pool) return pool;
    const geometry = this.assets.part(name, part);
    if (!geometry) return null;
    if (!this.materials.has(name))
      this.materials.set(name, propMaterial(this.assets.props.get(name).map));
    pool = new InstancedMesh(geometry, this.materials.get(name), this.capacity);
    pool.castShadow = pool.receiveShadow = true;
    // Near parts come first in the pool, so the shadow pass can draw just that prefix.
    pool.onBeforeShadow = () => {
      pool.drawn = pool.count;
      pool.count = pool.shadowCount;
    };
    pool.onAfterShadow = () => {
      pool.count = pool.drawn;
    };
    pool.shadowCount = 0;
    if (TINTED_PARTS.has(part)) pool.setColorAt(0, new Color(1, 1, 1));
    // Instances move every frame and the bounds come from the geometry alone.
    pool.frustumCulled = false;
    this.pools.set(key, pool);
    this.scene.add(pool);
    return pool;
  }
  // Items outside the view and away from the player are skipped, and so are their shadows. The camera is optional so tests can feed plain lists.
  update(items, camera = null) {
    const counts = new Map();
    if (camera) {
      camera.updateMatrixWorld();
      viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(viewProjection);
    }
    // Two passes: parts that can reach the shadow map first, then the rest.
    const near = [],
      far = [];
    for (const item of items) {
      const matrix = item[2];
      if (camera && !inRange(camera.position, matrix, this.far)) continue;
      if (!camera) {
        near.push(item);
        continue;
      }
      const dx = matrix[12] - camera.position.x,
        dz = matrix[14] - camera.position.z;
      (Math.abs(dx) < SHADOW_ASIDE && dz > -SHADOW_AHEAD && dz < SHADOW_BEHIND ? near : far).push(
        item,
      );
    }
    const shadowed = new Map();
    for (const list of [near, far])
      for (const [name, part, matrix, tint] of list) {
        const pool = this.pool(name, part);
        if (!pool) continue;
        const n = counts.get(pool) || 0;
        if (n >= this.capacity) continue;
        pool.instanceMatrix.array.set(matrix, n * 16);
        if (pool.instanceColor) pool.instanceColor.array.set(tint ?? WHITE, n * 3);
        counts.set(pool, n + 1);
        if (list === near) shadowed.set(pool, n + 1);
      }
    for (const pool of this.pools.values()) {
      pool.count = counts.get(pool) || 0;
      pool.shadowCount = shadowed.get(pool) || 0;
      pool.visible = pool.count > 0;
      // A pool with no near part skips the shadow pass whole (the Field turns shadows off for its own).
      pool.castShadow = !this.noShadow && pool.shadowCount > 0;
      pool.instanceMatrix.needsUpdate = true;
      if (pool.instanceColor) pool.instanceColor.needsUpdate = true;
    }
  }
}
