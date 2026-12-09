// How a doubles team may share each station, from the official HYROX Doubles rulebook.
// Source: https://hyrox.com/rulebook/ ("HYROX Rulebook Doubles", season 26/27, the PDF dated
// 2026-09-14), checked on 2026-12-09. Every station is "You Go I Go": one partner works at a
// time and they switch after a self selected distance or number of reps. The rulebook sets no
// minimum share, so one partner may do a whole station (0 % or 100 %).
//
// `step` is the smallest amount the planner moves between partners. Every step is a planning
// assumption that keeps the plan easy to follow on race day. For the sleds the rulebook only
// says the sled must pass the 12.5 m mark before it changes direction; switching at each lane
// end is our planning choice, not a rule.
import { season } from '../data/divisions.js';

export const RULES_VERSION = 1;

export const RULES_SOURCE = {
  document: 'HYROX Rulebook Doubles',
  url: 'https://hyrox.com/rulebook/',
  season,
  published: '2026-09-14',
  checked: '2026-12-09',
};

// The rulebook allows a partner to take no share of a station.
export const ALLOW_FULL_SHARE = true;

// id, the official total in the station's unit, the planning step, the short bout used by the
// "short alternation" strategy, whether the step is official, and the switching rule.
export const SPLIT_RULES = [
  {
    id: 'skierg',
    total: 1000,
    unit: 'm',
    step: 50,
    short: 100,
    official: false,
    note: 'Handles are not passed. The resting partner waits in the marked area.',
  },
  {
    id: 'sled-push',
    total: 50,
    unit: 'm',
    step: 12.5,
    short: 12.5,
    official: false,
    note: 'Planned switch at a 12.5 m lane end. The rule is only that the sled passes the 12.5 m mark before it turns.',
  },
  {
    id: 'sled-pull',
    total: 50,
    unit: 'm',
    step: 12.5,
    short: 12.5,
    official: false,
    note: 'Planned switch at a 12.5 m lane end. The rule is only that the sled passes the 12.5 m mark before it turns.',
  },
  {
    id: 'burpee-broad-jumps',
    total: 80,
    unit: 'm',
    step: 10,
    short: 10,
    official: false,
    note: 'The next partner starts with hands where the last feet landed.',
  },
  {
    id: 'rowing',
    total: 1000,
    unit: 'm',
    step: 50,
    short: 100,
    official: false,
    note: 'Handles are not passed. The resting partner waits in the marked area.',
  },
  {
    id: 'farmers-carry',
    total: 200,
    unit: 'm',
    step: 25,
    short: 50,
    official: false,
    note: 'Kettlebells are put down, never passed forward.',
  },
  {
    id: 'sandbag-lunges',
    total: 100,
    unit: 'm',
    step: 10,
    short: 20,
    official: false,
    note: 'The sandbag is put down, never passed forward.',
  },
  {
    id: 'wall-balls',
    total: 100,
    unit: 'reps',
    step: 1,
    short: 10,
    official: false,
    note: 'Hand the ball over or put it on the floor. Catching a bounce does not count.',
  },
];

// Units (steps) in a station: 20 for SkiErg, 4 lanes for a sled, 100 wall balls.
export const unitsOf = (rule) => Math.round(rule.total / rule.step);
