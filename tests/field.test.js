import { describe, expect, it } from 'vitest';
import { Color } from 'three';
import {
  FIELD_MAX,
  FIELD_MIN,
  LANE_GAP,
  SHIRTS,
  buildField,
  nominalTime,
  fieldAt,
  progressAt,
  slotAt,
  slotX,
  stateAt,
} from '../src/race/field.js';
import { RUN_PATH, layout } from '../src/race/pose.js';

const TIMES = Array.from({ length: 1400 }, (_, k) => k * 0.5);

describe('the field', () => {
  it('is the same for the same seed and different for another', () => {
    const a = buildField(5, 12),
      b = buildField(5, 12),
      c = buildField(6, 12);
    for (const t of [0, 7.5, 60, 140, 333]) {
      expect(JSON.stringify(fieldAt(a, t))).toBe(JSON.stringify(fieldAt(b, t)));
    }
    expect(JSON.stringify(fieldAt(a, 60))).not.toBe(JSON.stringify(fieldAt(c, 60)));
  });

  it('keeps 8 to 14 athletes', () => {
    expect(buildField(1, 3).athletes).toHaveLength(FIELD_MIN);
    expect(buildField(1, 12).athletes).toHaveLength(12);
    expect(buildField(1, 40).athletes).toHaveLength(FIELD_MAX);
  });

  it('only ever moves forward along the course', () => {
    for (const seed of [1, 2, 3]) {
      for (const a of buildField(seed, 14).athletes) {
        let last = -1;
        for (const t of TIMES) {
          const p = progressAt(a, t);
          expect(p).toBeGreaterThanOrEqual(last);
          last = p;
        }
        expect(last).toBe(a.segs.length - 1 + 1);
      }
    }
  });

  it('runs on the lap of the course, beside the player track', () => {
    const field = buildField(4, 12);
    let runs = 0;
    for (const a of field.athletes)
      for (const t of TIMES) {
        const s = stateAt(a, t);
        if (!s || s.mode !== 'run') continue;
        runs++;
        // Take the sideways move back off: what is left is the player's own lap.
        const { root, yaw } = s.pose,
          side = a.lateral,
          x = root[0] - side * Math.cos(yaw),
          z = root[2] + side * Math.sin(yaw),
          onLap = RUN_PATH.slice(1).some((b, k) => {
            const a = RUN_PATH[k],
              q = Math.max(
                0,
                Math.min(
                  1,
                  ((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) /
                    ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2),
                ),
              );
            return (
              Math.hypot(x - (a[0] + q * (b[0] - a[0])), z - (a[1] + q * (b[1] - a[1]))) < 1e-6
            );
          });
        // The pack is also staged on the run-up behind the start line.
        const behind = Math.abs(z - RUN_PATH[0][1]) < 1e-6 && x >= -50 && x <= RUN_PATH[0][0];
        expect(onLap || behind).toBe(true);
        expect(Math.abs(side)).toBeGreaterThanOrEqual(1.2);
      }
    expect(runs).toBeGreaterThan(500);
  });

  it('never works in the lane of the player', () => {
    for (const seed of [1, 2, 3, 4]) {
      const field = buildField(seed, 14);
      for (const a of field.athletes)
        for (const t of TIMES) {
          const s = stateAt(a, t);
          if (!s || s.mode !== 'workout') continue;
          // The player stands at layout x of the station; the neighbour lane is half way to the next.
          expect(Math.abs(s.pose.root[0] - layout[s.station][0])).toBeGreaterThanOrEqual(
            LANE_GAP - 0.3,
          );
        }
    }
  });

  it('gives each neighbour lane to one athlete at a time', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const field = buildField(seed, 14);
      field.slots.forEach((list) => {
        for (let k = 1; k < list.length; k++)
          expect(list[k].start).toBeGreaterThan(list[k - 1].end);
      });
      for (const t of TIMES.filter((_, k) => k % 4 === 0)) {
        const working = fieldAt(field, t).filter((s) => s?.mode === 'workout'),
          lanes = working.map((s) => Math.round(s.pose.root[0] * 10) / 10 + `/${s.station}`);
        // No two athletes work at the same spot.
        for (let i = 0; i < working.length; i++)
          for (let j = i + 1; j < working.length; j++) {
            const a = working[i].pose.root,
              b = working[j].pose.root;
            expect(Math.hypot(a[0] - b[0], a[2] - b[2])).toBeGreaterThan(1.5);
          }
        expect(lanes.length).toBe(working.length);
      }
    }
  });

  it('puts the equipment of a lane where the athlete works', () => {
    const field = buildField(2, 12);
    let seen = 0;
    for (const a of field.athletes)
      for (const t of TIMES) {
        const s = stateAt(a, t);
        if (!s || s.mode !== 'workout') continue;
        const slot = field.slots.findIndex((list) =>
          list.some(
            (e) =>
              e.athlete === a.id && e.station === s.station && e.workStart <= t && t < e.workEnd,
          ),
        );
        expect(slot).toBeGreaterThanOrEqual(0);
        const lane = slotAt(field, slot, t);
        expect(lane.station).toBe(s.station);
        expect(lane.state).toBe('active');
        expect(lane.x).toBe(slotX(slot));
        expect(s.pose.root[0] - layout[s.station][0]).toBeCloseTo(lane.dx, 0);
        seen++;
      }
    expect(seen).toBeGreaterThan(100);
  });

  it('starts as a pack and spreads out, with athletes ahead of and behind a steady player', () => {
    for (const seed of [1, 2, 3]) {
      const field = buildField(seed, 12),
        spread = (t) => {
          const p = field.athletes.map((a) => progressAt(a, t));
          return Math.max(...p) - Math.min(...p);
        };
      expect(spread(0)).toBeLessThan(0.01);
      expect(spread(250)).toBeGreaterThan(spread(5));
      expect(spread(250)).toBeGreaterThan(4);
      // A player at pace 0.8 needs about 294 s of the nominal 235: some finish before, some after.
      const times = field.athletes.map((a) => a.finish);
      expect(Math.min(...times)).toBeLessThan(294);
      expect(Math.max(...times)).toBeGreaterThan(294);
    }
  });

  it('dresses athletes in colours that are not yellow, with their own bib', () => {
    expect(SHIRTS.length).toBeGreaterThanOrEqual(5);
    expect(SHIRTS.length).toBeLessThanOrEqual(6);
    for (const hex of SHIRTS) {
      const hsl = new Color(hex).getHSL({});
      const hue = hsl.h * 360;
      expect(hue < 45 || hue > 75 || hsl.s < 0.2).toBe(true);
    }
    const bibs = buildField(9, 14).athletes.map((a) => a.bib);
    expect(new Set(bibs).size).toBe(bibs.length);
  });
});

describe('nominalTime', () => {
  it('grows along the course and starts at zero', () => {
    expect(nominalTime(0, 'run', 0)).toBe(0);
    const a = nominalTime(0, 'run', 0.5),
      b = nominalTime(1, 'enter', 0),
      c = nominalTime(1, 'workout', 0.5),
      d = nominalTime(14, 'run', 0);
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeGreaterThan(b);
    expect(d).toBeGreaterThan(c);
  });
  it('treats the doubles modes like the workout', () => {
    expect(nominalTime(3, 'partner', 0.4)).toBe(nominalTime(3, 'workout', 0.4));
  });
});
