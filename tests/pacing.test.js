import { describe, expect, it } from 'vitest';
import {
  PACING,
  RULES_VERSION,
  SPEED,
  createPacing,
  speedOf,
  stepPacing,
} from '../src/race/pacing.js';

const run = { mode: 'run', length: 9, threshold: 0.75, auto: false, clock: true };
const partner = {
  mode: 'partner',
  length: 6,
  threshold: 1,
  auto: true,
  autoPace: 0.8,
  clock: true,
};
const at = (overrides) => ({ ...createPacing(), ...overrides });
const step = (sim, holding, segment = run, dt = 0.1) => stepPacing(sim, { holding, segment, dt });

describe('stepPacing', () => {
  it('accelerates toward full pace while holding', () => {
    expect(step(createPacing(), true).pace).toBeCloseTo(0.3);
  });

  it('eases toward the breathing pace when released', () => {
    expect(step(at({ pace: 1 }), false).pace).toBeCloseTo(0.8);
  });

  it('raises effort above the threshold', () => {
    expect(step(at({ pace: 1, effort: 0.5 }), true, run, 1).effort).toBeCloseTo(
      0.5 + 0.25 * PACING.rise,
    );
  });

  it('recovers faster from a higher effort', () => {
    const low = step(at({ pace: 0.3, effort: 0.4 }), false),
      high = step(at({ pace: 0.3, effort: 0.8 }), false);
    expect(0.8 - high.effort).toBeCloseTo(2 * (0.4 - low.effort));
  });

  it('blows up at full effort and counts it', () => {
    expect(step(at({ pace: 1, effort: 0.999 }), true)).toMatchObject({
      effort: 1,
      blown: true,
      blowups: 1,
    });
  });

  it('holds the blown pace whatever the input', () => {
    const next = step(at({ pace: 0.15, effort: 0.9, blown: true }), true);
    expect(next.pace).toBeCloseTo(0.15);
    expect(next.blown).toBe(true);
  });

  it('needs both the minimum blown time and effort under 0.7 to recover', () => {
    expect(step(at({ pace: 0.15, effort: 0.5, blown: true, blownFor: 2 }), true).blown).toBe(true);
    expect(step(at({ pace: 0.15, effort: 0.95, blown: true, blownFor: 5 }), true).blown).toBe(true);
    expect(
      step(at({ pace: 0.15, effort: 0.5, blown: true, blownFor: PACING.blownMin - 0.05 }), true),
    ).toMatchObject({
      blown: false,
      blownFor: 0,
    });
  });

  it('lets the teammate work while you recover', () => {
    const next = step(at({ pace: 1, effort: 0.6 }), true, partner, 1);
    expect(next.pace).toBe(0.8);
    expect(next.effort).toBeCloseTo(0.45);
  });

  it('keeps effort between 0 and 1', () => {
    expect(step(at({ pace: 1, effort: 0.99 }), true, run, 10).effort).toBe(1);
    expect(step(at({ pace: 0.3, effort: 0.01 }), false, run, 10).effort).toBe(0);
  });
});

describe('speedOf', () => {
  it('moves at the resting speed when released and doubles it when held', () => {
    expect(speedOf(PACING.ease)).toBe(SPEED.rest);
    expect(speedOf(PACING.hold)).toBe(SPEED.boost);
    expect(SPEED.boost / SPEED.rest).toBe(2);
  });

  it('blends smoothly between the two', () => {
    const mid = (PACING.ease + PACING.hold) / 2;
    expect(speedOf(mid)).toBeCloseTo(1.5);
    let previous = 0;
    for (let pace = 0; pace <= 1.2; pace += 0.01) {
      const speed = speedOf(pace);
      expect(speed).toBeGreaterThanOrEqual(previous);
      previous = speed;
    }
  });

  it('slows to half speed when blown up and never passes the boost', () => {
    expect(speedOf(PACING.blownPace)).toBeCloseTo(0.5);
    expect(speedOf(0)).toBe(0);
    expect(speedOf(5)).toBe(SPEED.boost);
  });

  it('ties the old records to a rules version that changed with the speed', () => {
    expect(RULES_VERSION).toBeGreaterThan(1);
  });
});
