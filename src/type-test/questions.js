// The HYROX type test: questions, options and what each option scores. Entertainment only:
// the answers are about likes and imagined race moments, not fitness, and the result is never
// a diagnosis or a training plan.
//
// Change the questions or scores -> raise QUESTIONS_VERSION. Saved results keep the version
// they were made with, so an old result still shows its type after an update.
export const QUESTIONS_VERSION = 1;

// Fixed order. It is also the last tie-break (see pickType in model.js).
export const TYPE_IDS = ['RUNNER', 'BEAST', 'ENGINE', 'STRATEGIST', 'TECHNICIAN', 'SURVIVOR'];

// `likes`: pages this type might enjoy, best first. Pages that are off are skipped.
export const TYPES = {
  RUNNER: {
    description:
      'You think in kilometres. The runs are where you feel at home, and the stations are short stops between them.',
    likes: ['race', 'predict', 'training'],
  },
  BEAST: {
    description:
      'The stations are your favourite part. Sleds, carries and lunges put a smile on your face.',
    likes: ['race', 'training', 'doubles'],
  },
  ENGINE: {
    description:
      'You like an effort that lasts. Even pace, no drama, all the way to the finish line.',
    likes: ['training', 'predict', 'race'],
  },
  STRATEGIST: {
    description:
      'You like a plan. Splits, pacing and where to save energy are half the fun for you.',
    likes: ['predict', 'doubles', 'quiz'],
  },
  TECHNICIAN: {
    description: 'You care how a rep looks. Clean movement and no wasted effort feel good to you.',
    likes: ['quiz', 'training', 'race'],
  },
  SURVIVOR: {
    description: 'You came to finish and enjoy the day. Crossing the line is the whole point.',
    likes: ['race', 'training', 'quiz'],
  },
};

// Every option gives 2 points in total, split over one or two types.
export const QUESTIONS = [
  {
    id: 'start',
    text: 'The start horn goes. What is your first thought?',
    options: [
      { id: 'start-pace', text: 'Find my running pace.', scores: { RUNNER: 2 } },
      { id: 'start-sled', text: 'I cannot wait for the sled.', scores: { BEAST: 2 } },
      { id: 'start-steady', text: 'Stay steady. It is a long day.', scores: { ENGINE: 2 } },
      { id: 'start-plan', text: 'Check the plan on my watch.', scores: { STRATEGIST: 2 } },
    ],
  },
  {
    id: 'twice',
    text: 'You may do one station twice. Which one?',
    options: [
      { id: 'twice-ski', text: 'SkiErg', scores: { ENGINE: 1, TECHNICIAN: 1 } },
      { id: 'twice-sled', text: 'Sled push', scores: { BEAST: 2 } },
      { id: 'twice-wall', text: 'Wall balls', scores: { TECHNICIAN: 2 } },
      { id: 'twice-none', text: 'None, thank you. Let me finish.', scores: { SURVIVOR: 2 } },
    ],
  },
  {
    id: 'day',
    text: 'Your favourite training day looks like...',
    options: [
      { id: 'day-run', text: 'A long run in the park.', scores: { RUNNER: 2 } },
      { id: 'day-heavy', text: 'Heavy lifts and loud music.', scores: { BEAST: 2 } },
      { id: 'day-drills', text: 'Drills until the movement is clean.', scores: { TECHNICIAN: 2 } },
      { id: 'day-plan', text: 'Whatever the plan says today.', scores: { STRATEGIST: 2 } },
    ],
  },
  {
    id: 'passed',
    text: 'Someone passes you in the Roxzone. You...',
    options: [
      { id: 'passed-run', text: 'Pass them back on the next run.', scores: { RUNNER: 2 } },
      {
        id: 'passed-own',
        text: 'Let them go. My race, my pace.',
        scores: { STRATEGIST: 2 },
      },
      { id: 'passed-sled', text: 'Catch them at the sled.', scores: { BEAST: 2 } },
      { id: 'passed-wave', text: 'Smile and wave. We are all in this.', scores: { SURVIVOR: 2 } },
    ],
  },
  {
    id: 'heavy',
    text: 'Halfway through, your legs feel heavy. You...',
    options: [
      { id: 'heavy-slow', text: 'Slow down a little and keep moving.', scores: { ENGINE: 2 } },
      { id: 'heavy-reps', text: 'Focus on one clean rep at a time.', scores: { TECHNICIAN: 2 } },
      { id: 'heavy-photo', text: 'Think about the finish line photo.', scores: { SURVIVOR: 2 } },
      {
        id: 'heavy-push',
        text: 'Push harder. It is only a feeling.',
        scores: { BEAST: 1, RUNNER: 1 },
      },
    ],
  },
  {
    id: 'before',
    text: 'The week before the race you would rather...',
    options: [
      {
        id: 'before-study',
        text: 'Study the course and the station rules.',
        scores: { STRATEGIST: 1, TECHNICIAN: 1 },
      },
      { id: 'before-run', text: 'Go for one more easy run.', scores: { RUNNER: 1, ENGINE: 1 } },
      { id: 'before-rest', text: 'Sleep, eat well and just show up.', scores: { SURVIVOR: 2 } },
      {
        id: 'before-moves',
        text: 'Practise each station move once more.',
        scores: { TECHNICIAN: 2 },
      },
    ],
  },
  {
    id: 'photo',
    text: 'Which race photo would you put on the wall?',
    options: [
      { id: 'photo-stride', text: 'Mid-stride on the run.', scores: { RUNNER: 2 } },
      { id: 'photo-sled', text: 'Red face, dragging the sled.', scores: { BEAST: 2 } },
      { id: 'photo-finish', text: 'Crossing the line, arms up.', scores: { SURVIVOR: 2 } },
      {
        id: 'photo-splits',
        text: 'My splits, nice and even.',
        scores: { STRATEGIST: 1, ENGINE: 1 },
      },
    ],
  },
  {
    id: 'wallballs',
    text: 'One hundred wall balls are waiting. Your way in:',
    options: [
      { id: 'wall-sets', text: 'Sets of ten with a short breath.', scores: { STRATEGIST: 2 } },
      {
        id: 'wall-unbroken',
        text: 'Unbroken for as long as it lasts.',
        scores: { BEAST: 1, ENGINE: 1 },
      },
      {
        id: 'wall-depth',
        text: 'Full squat and hit the target, every rep.',
        scores: { TECHNICIAN: 2 },
      },
      { id: 'wall-any', text: 'Any way that gets me to one hundred.', scores: { SURVIVOR: 2 } },
    ],
  },
  {
    id: 'music',
    text: 'Your race day music is...',
    options: [
      { id: 'music-steady', text: 'One steady beat all the way.', scores: { ENGINE: 2 } },
      { id: 'music-loud', text: 'Heavy and loud.', scores: { BEAST: 2 } },
      {
        id: 'music-tempo',
        text: 'Songs that match my running pace.',
        scores: { RUNNER: 1, ENGINE: 1 },
      },
      { id: 'music-crowd', text: 'Nothing. I want to hear the crowd.', scores: { SURVIVOR: 2 } },
    ],
  },
  {
    id: 'after',
    text: 'A friend asks how your race went. You say...',
    options: [
      { id: 'after-runs', text: 'My runs were faster than last time.', scores: { RUNNER: 2 } },
      { id: 'after-reps', text: 'Not a single no-rep.', scores: { TECHNICIAN: 2 } },
      { id: 'after-plan', text: 'I stuck to my plan.', scores: { STRATEGIST: 2 } },
      { id: 'after-moving', text: 'I never stopped moving.', scores: { ENGINE: 2 } },
    ],
  },
];
