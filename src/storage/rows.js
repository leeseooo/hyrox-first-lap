// Whether a whole data file holds only rows the pages can show. Used before an import
// replaces everything, so a hand-edited or damaged file cannot break a page.
import { isStoredChallengeAttempt } from '../challenge/records.js';
import { isStoredDoublesPlan } from '../doubles/model.js';
import { isStoredPrediction } from '../predictor/model.js';
import { isStoredQuizProgress } from '../quiz/progress.js';
import { isStoredEntry, isStoredGoal } from '../training/model.js';
import { isStoredTypeTestResult } from '../type-test/model.js';

export const isUsableData = (data) =>
  data.raceGoals.every(isStoredGoal) &&
  data.trainingEntries.every(isStoredEntry) &&
  data.predictions.every(isStoredPrediction) &&
  (data.doublesPlans ?? []).every(isStoredDoublesPlan) &&
  (data.typeTestResults ?? []).every((row) => isStoredTypeTestResult(row)) &&
  (data.challengeAttempts ?? []).every((row) => isStoredChallengeAttempt(row)) &&
  isStoredQuizProgress(data.quizProgress);
