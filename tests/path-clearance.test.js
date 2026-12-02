// The camera never walks through the hall: on every run lap and every enter, exit, handoff and
// finish route it keeps clear of the walls, stands, fences, boards, gates and post of the hall.
// Pure maths on the same GLB geometry the renderer draws, so no WebGL is needed.
import { beforeAll, describe, expect, it } from 'vitest';
import { RUN_PATH } from '../src/race/pose.js';
import { buildIndex, nearest } from './support/clearance.js';
import { runLap, travelRoutes, walk } from './support/paths.js';
import { loadSolids } from './support/solids.js';

const HALL = { x: 53, z: 34 };
// The body round the eye: the camera plus its shoulders and hands, checked from the knee up.
const BODY = 0.3;
const HEIGHTS = (eyeY) => [0.45, 0.9, 1.35, eyeY];
// The strain bob lifts the camera by at most this much.
const BOB = 0.05;

let index;
beforeAll(async () => {
  index = buildIndex(await loadSolids());
});

function scan(samples) {
  const hits = [];
  for (const { progress, pose } of samples) {
    const [x, y, z] = pose.eye;
    let worst = null;
    for (const h of HEIGHTS(y + BOB)) {
      const hit = nearest(index, [x, Math.min(h, y + BOB), z], BODY);
      if (hit && (!worst || hit.distance < worst.distance)) worst = hit;
    }
    const wall = Math.min(HALL.x - Math.abs(x), HALL.z - Math.abs(z));
    if (wall < BODY) worst = { distance: wall, name: 'hall wall' };
    if (worst) hits.push({ progress, x, z, ...worst });
  }
  return hits;
}

// A short readable summary for a failing assertion: count and the first few spots.
const describeHits = (hits) =>
  hits.length
    ? `${hits.length} hits: ` +
      hits
        .slice(0, 4)
        .map(
          (h) => `${h.name} at p=${h.progress.toFixed(3)} (${h.x.toFixed(1)}, ${h.z.toFixed(1)})`,
        )
        .join('; ')
    : 'clear';

describe('run lap', () => {
  it('is exactly 280 m and closes on itself', () => {
    let length = 0;
    for (let k = 1; k < RUN_PATH.length; k++)
      length += Math.hypot(
        RUN_PATH[k][0] - RUN_PATH[k - 1][0],
        RUN_PATH[k][1] - RUN_PATH[k - 1][1],
      );
    expect(length).toBeCloseTo(280, 6);
    expect(RUN_PATH.at(-1)).toEqual(RUN_PATH[0]);
  });

  for (let i = 0; i < 8; i++)
    it(`keeps clear of the hall before station ${i + 1}`, () => {
      expect(describeHits(scan(runLap(i)))).toBe('clear');
    });
});

describe.each([
  ['singles', false],
  ['doubles', true],
])('%s travel routes', (_, doubles) => {
  const routes = travelRoutes({ doubles });

  it('covers enter, exit and the finish of every station', () => {
    const modes = new Set(routes.map((r) => r.mode));
    expect(modes).toContain('enter');
    expect(modes).toContain('exit');
    expect(modes).toContain('finish');
    if (doubles) expect(modes).toContain('handoff');
  });

  it('starts and ends exactly where the poses on either side are', () => {
    for (const r of routes) {
      const samples = walk(r, 2),
        first = samples[0].pose.eye,
        last = samples.at(-1).pose.eye;
      expect(Math.hypot(first[0] - r.from.eye[0], first[2] - r.from.eye[2])).toBeLessThan(0.05);
      expect(Math.hypot(last[0] - r.to.eye[0], last[2] - r.to.eye[2])).toBeLessThan(0.05);
    }
  });

  it('keeps clear of the hall on every route', () => {
    const bad = routes
      .map((r) => ({ r, hits: scan(walk(r)) }))
      .filter((x) => x.hits.length)
      .map((x) => `station ${x.r.station} ${x.r.label}: ${describeHits(x.hits)}`);
    expect(bad).toEqual([]);
  });
});
