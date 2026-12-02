import { describe, expect, it } from 'vitest';
import { stations } from '../src/data/stations.js';
import { exercisePose } from '../src/race/pose.js';
import {
  REP_TOTALS,
  STROKES,
  countAt,
  countLabel,
  judgeCall,
  milestone,
  noRepStrokes,
  strokeTotal,
  strokesDone,
} from '../src/race/reps.js';

// Walks a station the way main.js does: phaseTime in steps, progress = phaseTime / duration.
function walk(index, step = 0.05) {
  const { duration } = stations[index],
    out = [];
  for (let t = 0; t <= duration + 1e-9; t += step)
    out.push({ phaseTime: t, progress: t / duration });
  return out;
}

describe('strokes', () => {
  it('has a stroke clock for all eight stations', () => {
    expect(STROKES).toHaveLength(8);
    stations.forEach((_, i) => expect(strokeTotal(i)).toBeGreaterThan(3));
  });

  it('runs on the same clock as exercisePose', () => {
    // The pose repeats after one stroke of the stroke clock (checked on the stations that stay put).
    for (const index of [0, 4, 7]) {
      const progress = 0.4,
        { period } = STROKES[index],
        pose = (clock) =>
          exercisePose({
            phase: index * 2 + 1,
            progress,
            phaseTime: clock / (1.04 * (1 - 0.055 * progress)),
            reduced: false,
            profile: null,
          });
      for (const start of [3, 4.7]) {
        const a = pose(start),
          b = pose(start + period);
        expect(b.eye[1]).toBeCloseTo(a.eye[1], 2);
        expect(b.hands[0][1]).toBeCloseTo(a.hands[0][1], 2);
      }
    }
  });

  it('only ever moves forward and ends on the last stroke', () => {
    stations.forEach((_, i) => {
      let last = 0;
      for (const { phaseTime, progress } of walk(i)) {
        const { n } = strokesDone(i, phaseTime, progress);
        expect(n).toBeGreaterThanOrEqual(last);
        expect(n - last).toBeLessThanOrEqual(1);
        last = n;
      }
      expect(last).toBe(strokeTotal(i));
    });
  });

  it('reports how long ago the last stroke finished', () => {
    const before = strokesDone(7, 0.2, 0.01);
    expect(before.n).toBe(0);
    expect(before.since).toBe(Infinity);
    for (const { phaseTime, progress } of walk(7)) {
      const { n, since } = strokesDone(7, phaseTime, progress);
      if (n > 0) {
        expect(since).toBeGreaterThanOrEqual(-1e-9);
        expect(since).toBeLessThan(STROKES[7].period + 1e-9);
      }
    }
  });
});

describe('the count', () => {
  it('follows the HUD number and ends on the target', () => {
    for (const [index, target] of Object.entries(REP_TOTALS)) {
      expect(countAt(Number(index), 0)).toBe(0);
      expect(countAt(Number(index), 0.5)).toBe(target / 2);
      expect(countAt(Number(index), 1)).toBe(target);
      expect(target).toBe(stations[Number(index)].target);
    }
  });

  it('speaks in the unit the HUD shows: meters for burpees and lunges, bare reps for wall balls', () => {
    expect(countLabel(3, countAt(3, 0.15))).toBe('12 M');
    expect(countLabel(6, countAt(6, 0.37))).toBe('37 M');
    expect(countLabel(7, countAt(7, 0.37))).toBe('37');
  });

  it('is null for the stations judged by distance', () => {
    for (const i of [0, 1, 2, 4, 5]) expect(countAt(i, 0.5)).toBeNull();
  });

  it('never goes down through a whole walk, and reaches the target at the end', () => {
    for (const index of [3, 6, 7]) {
      let last = 0;
      for (const { phaseTime, progress } of walk(index, 0.02)) {
        const call = judgeCall(index, 0, phaseTime, progress);
        expect(call.count).toBeGreaterThanOrEqual(last);
        last = call.count;
      }
      expect(last).toBe(REP_TOTALS[index]);
    }
  });
});

describe('no rep calls', () => {
  it('are the same every time for the same seed', () => {
    for (let i = 0; i < 8; i++) {
      const total = strokeTotal(i);
      expect([...noRepStrokes(i, 0, total)]).toEqual([...noRepStrokes(i, 0, total)]);
    }
  });

  it('are one or two per station, inside the stroke range and apart from each other', () => {
    let sum = 0,
      count = 0;
    for (let i = 0; i < 8; i++)
      for (const who of [0, 1, 2, 3, 4, 5]) {
        const total = strokeTotal(i),
          picks = [...noRepStrokes(i, who, total)].sort((a, b) => a - b);
        expect(picks.length).toBeGreaterThanOrEqual(1);
        expect(picks.length).toBeLessThanOrEqual(2);
        for (const k of picks) {
          expect(k).toBeGreaterThanOrEqual(2);
          expect(k).toBeLessThan(total);
        }
        if (picks.length === 2) expect(picks[1] - picks[0]).toBeGreaterThan(1);
        sum += picks.length;
        count++;
      }
    expect(sum / count).toBeGreaterThan(1.2);
    expect(sum / count).toBeLessThan(1.8);
  });

  it('differ between athletes of a lane', () => {
    const lanes = new Set();
    for (let who = 0; who < 8; who++) lanes.add([...noRepStrokes(7, who, strokeTotal(7))].join());
    expect(lanes.size).toBeGreaterThan(2);
  });

  it('come up in a walk at the stroke they were scheduled for, once', () => {
    for (let i = 0; i < 8; i++) {
      const bad = noRepStrokes(i, 0, strokeTotal(i)),
        seen = new Set();
      for (const { phaseTime, progress } of walk(i, 0.02)) {
        const call = judgeCall(i, 0, phaseTime, progress);
        if (call.noRep) {
          expect(bad.has(call.stroke.n)).toBe(true);
          seen.add(call.stroke.n);
        }
      }
      expect([...seen].sort()).toEqual([...bad].sort());
    }
  });

  it('never touch the count, whoever is called', () => {
    for (const who of [0, 1, 2])
      for (const { phaseTime, progress } of walk(7, 0.25))
        expect(judgeCall(7, who, phaseTime, progress).count).toBe(countAt(7, progress));
  });
});

describe('distance marks', () => {
  it('fall on the quarters of a distance station', () => {
    expect(milestone(0, 0.1)).toBeNull();
    expect(milestone(0, 0.26).text).toBe('250 M');
    expect(milestone(0, 0.5).text).toBe('500 M');
    expect(milestone(0, 0.8).text).toBe('750 M');
    expect(milestone(1, 0.3).text).toBe('13 M');
  });

  it('are left to the rep count on the rep stations', () => {
    for (const i of [3, 6, 7]) expect(milestone(i, 0.6)).toBeNull();
  });

  it('show for a moment only', () => {
    const duration = stations[0].duration;
    expect(judgeCall(0, 0, duration * 0.26, 0.26).distance?.text).toBe('250 M');
    expect(judgeCall(0, 0, duration * 0.4, 0.4).distance).toBeNull();
  });
});
