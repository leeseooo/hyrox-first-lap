// A data file with one saved row in every list, built from the same model functions the pages
// use, plus a file the way Step 2 (training only) exported it. Used by the integration test
// and by the browser import check.
import { applyRound } from '../../src/quiz/model.js';
import { QUESTIONS } from '../../src/quiz/questions.js';
import {
  DEFAULT_ASSUMPTIONS,
  SCENARIOS,
  STATION_IDS as PREDICT_IDS,
  predict,
  snapshot as predictionSnapshot,
  validateInputs as predictInputs,
} from '../../src/predictor/model.js';
import {
  STATION_IDS as DOUBLES_IDS,
  planRace,
  snapshot as doublesSnapshot,
  validateInputs as doublesInputs,
} from '../../src/doubles/model.js';
import { resultFor, resultRow } from '../../src/type-test/model.js';
import { QUESTIONS as TYPE_QUESTIONS } from '../../src/type-test/questions.js';

const CREATED = '2026-12-09T03:00:00.000Z';

const checked = (result) => {
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.value;
};

export function step02Data() {
  return {
    schemaVersion: 1,
    athleteProfile: null,
    raceGoals: [
      {
        id: 'goal-1',
        name: 'HYROX Seoul',
        date: '2027-03-14',
        timeZone: 'Asia/Seoul',
        division: 'women-single',
        goalTime: 5340,
        active: true,
        createdAt: CREATED,
      },
    ],
    trainingEntries: [
      {
        id: 'entry-1',
        date: '2026-12-08',
        exercise: 'run',
        sessionType: 'single',
        distance: 1000,
        time: 270,
        note: 'easy',
        createdAt: CREATED,
      },
    ],
    predictions: [],
  };
}

function prediction() {
  const form = {
    division: 'women-single',
    goal: '1:29:00',
    run: '5:00',
    penalty: '',
    ...Object.fromEntries(
      Object.entries(DEFAULT_ASSUMPTIONS).flatMap(([name, row]) =>
        SCENARIOS.map((scenario, i) => [
          `${name}-${scenario}`,
          name === 'roxzone' ? `${Math.floor(row[i] / 60)}:00` : String(row[i]),
        ]),
      ),
    ),
    ...Object.fromEntries(PREDICT_IDS.map((id) => [`station-${id}`, '5:00'])),
  };
  const value = checked(predictInputs(form));
  return { id: 'prediction-1', createdAt: CREATED, ...predictionSnapshot(value, predict(value)) };
}

function doublesPlan() {
  const a = ['4:00', '3:00', '4:30', '5:00', '4:10', '2:00', '4:30', '5:00'],
    b = ['4:40', '2:30', '4:00', '6:00', '4:50', '1:50', '5:00', '6:30'];
  const form = {
    division: 'mixed-doubles',
    handoff: '5',
    roxzone: '6:00',
    slow: '0',
    maxShare: '60',
    'run-a': '4:30',
    'run-b': '4:50',
  };
  DOUBLES_IDS.forEach((id, i) => {
    form[`station-a-${id}`] = a[i];
    form[`station-b-${id}`] = b[i];
  });
  const value = checked(doublesInputs(form));
  return { id: 'doubles-1', createdAt: CREATED, ...doublesSnapshot(value, planRace(value)) };
}

export function fullData() {
  const typeAnswers = TYPE_QUESTIONS.map((question) => question.options[0].id),
    quizRound = {
      ids: QUESTIONS.slice(0, 3).map((q) => q.id),
      answers: Object.fromEntries(QUESTIONS.slice(0, 3).map((q) => [q.id, q.correctOptionIds[0]])),
    };
  return {
    ...step02Data(),
    predictions: [prediction()],
    doublesPlans: [doublesPlan()],
    typeTestResults: [{ id: 'type-1', createdAt: CREATED, ...resultRow(resultFor(typeAnswers)) }],
    challengeAttempts: [
      {
        id: 'challenge-1',
        createdAt: CREATED,
        updatedAt: CREATED,
        day: '2026-12-09',
        challengeId: 'daily-2026-12-09',
        version: 1,
        challengeVersion: 1,
        template: 'roxzone-flow',
        status: 'finished',
        time: 40.5,
        blowups: 0,
        success: true,
      },
    ],
    quizProgress: applyRound(null, quizRound, new Date(CREATED)),
  };
}
