import { describe, expect, it } from 'vitest';
import { GAIT_BOOST, exercisePose, gaitRate } from '../src/race/pose.js';

describe('gait at the boost speed', () => {
  it('keeps footfalls close to the resting cadence instead of doubling them', () => {
    expect(gaitRate(0.5)).toBe(0.5);
    expect(gaitRate(1)).toBe(1);
    expect(gaitRate(2)).toBe(1 + GAIT_BOOST);
    expect(gaitRate(2)).toBeLessThan(1.5);
  });

  it('thins the run bob out when holding but leaves the resting pose alone', () => {
    const run = { phase: 0, progress: 0.3, phaseTime: 2.2, reduced: false, profile: null };
    const bob = (sim) => exercisePose({ ...run, sim }).eye[1] - 1.68;
    expect(bob({ pace: 0.3 })).toBeCloseTo(bob(undefined), 10);
    expect(Math.abs(bob({ pace: 1 }))).toBeLessThan(Math.abs(bob({ pace: 0.3 })) + 1e-9);
  });

  it('runs the stepping on the gait clock when there is one', () => {
    const run = { phase: 0, progress: 0.3, phaseTime: 2.2, reduced: false, profile: null };
    expect(exercisePose({ ...run, gait: 1.1 }).eye[1]).not.toBe(exercisePose(run).eye[1]);
    expect(exercisePose({ ...run, gait: 2.2 }).eye[1]).toBe(exercisePose(run).eye[1]);
  });
});
