import { describe, expect, it } from 'vitest';
import { divisions } from '../src/data/divisions.js';
import { coursePlan } from '../src/race/course.js';
import { createPacing, speedOf, stepPacing } from '../src/race/pacing.js';
import { RACE_SCALE } from '../src/race/record.js';

const DT = 1 / 60;
// Walks one race the way main.js frame() does and returns the race clock.
// Effort still reads the 0..1 pace and only the screen progress goes through speedOf. Holding
// all the way is now twice as fast while it lasts, so PACING.rise and blownMin were retuned to
// keep the old shape: the red line still pays, holding all the way still blows up and loses.
function simulate(doubles, holdWhen) {
  let sim = createPacing(),
    time = 0;
  for (const segment of coursePlan(doubles)) {
    let phaseTime = 0;
    while (phaseTime < segment.length) {
      sim = stepPacing(sim, { holding: holdWhen(sim), segment, dt: DT });
      if (segment.clock) time += DT;
      phaseTime += DT * speedOf(sim.pace);
    }
  }
  return { time, blowups: sim.blowups };
}
const ride = (cap) => (sim) => sim.effort < cap;

describe.each(divisions)('balance — $label', ({ doubles }) => {
  const rides = [0.6, 0.8, 0.95].map((cap) => simulate(doubles, ride(cap)));
  const hold = simulate(doubles, () => true);
  const ease = simulate(doubles, () => false);

  it('rewards riding closer to the red line', () => {
    expect(rides[1].time).toBeLessThan(rides[0].time);
    expect(rides[2].time).toBeLessThan(rides[1].time);
    for (const r of rides) expect(r.blowups).toBe(0);
  });
  it('makes holding all the way blow up and land 15-30% behind the best ride', () => {
    expect(hold.blowups).toBeGreaterThanOrEqual(3);
    expect(hold.time).toBeGreaterThan(rides[2].time * 1.15);
    expect(hold.time).toBeLessThan(rides[2].time * 1.3);
  });
  it('makes never pushing the slowest', () => {
    expect(ease.time).toBeGreaterThan(hold.time);
  });
  it('keeps the race clock readable: a well-paced ride lands near a first-timer finish', () => {
    const clock = rides[2].time * RACE_SCALE;
    expect(clock).toBeGreaterThan(75 * 60);
    expect(clock).toBeLessThan(95 * 60);
  });
  it('lets the resting speed alone finish in under two and a half hours of race time', () => {
    expect(ease.time * RACE_SCALE).toBeLessThan(150 * 60);
  });
});
