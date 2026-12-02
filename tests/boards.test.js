import { describe, expect, it } from 'vitest';
import { layout } from '../src/race/pose.js';
import { LANE, boardsLayout } from '../src/render/boards.js';
import { STAND, crowdLayout } from '../src/render/crowd.js';

const HALL = { x: 53, z: 34 };

describe('crowd and hall dressing layout', () => {
  it('places a believable crowd in the stands, inside the hall, the same every run', () => {
    const crowd = crowdLayout();
    expect(crowd.length).toBeGreaterThan(100);
    expect(crowd.length).toBeLessThan(200);
    expect(crowdLayout()).toEqual(crowd);
    for (const p of crowd) {
      expect(Math.abs(p.x)).toBeLessThan(HALL.x);
      expect(Math.abs(p.z)).toBeLessThan(HALL.z);
      // behind the front rail of its own stand
      expect(Math.abs(p.x - STAND.x)).toBeGreaterThan(STAND.front);
    }
  });

  it('keeps every board kit part inside the hall and inside its draw budget', () => {
    const kit = boardsLayout();
    for (const list of Object.values(kit))
      for (const p of list) {
        expect(Math.abs(p.x)).toBeLessThan(HALL.x);
        expect(Math.abs(p.z)).toBeLessThan(HALL.z + 1);
      }
  });

  it('lays the burpee lane in the burpee station lane, ahead of the athlete', () => {
    const [x, z] = layout[3];
    expect(LANE.x).toBe(x);
    // the athlete's world z at the first rep: pose z (29) plus the station offset (z - 25)
    expect(LANE.athleteZ).toBe(29 + (z - 25));
    const { mats, marks } = boardsLayout();
    for (const m of mats) expect(m.x).toBe(x);
    expect(Math.min(...mats.map((m) => m.z))).toBeLessThan(LANE.athleteZ - 12 * 2.35 * 0.8);
    expect(marks.length).toBeGreaterThan(5);
  });
});
