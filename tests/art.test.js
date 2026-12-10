import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { QUIZ_INTRO_ART, questionArt, scoreArt, typeArt } from '../src/quiz/art.js';
import { QUESTIONS } from '../src/quiz/questions.js';
import { TYPES } from '../src/type-test/questions.js';

const onDisk = (src) => existsSync(new URL(`../public${src}`, import.meta.url));

describe('pixel art', () => {
  it('gives every quiz question a scene that exists', () => {
    for (const question of QUESTIONS) expect(onDisk(questionArt(question)), question.id).toBe(true);
  });

  it('picks the station a question names before its topic', () => {
    const byId = (id) => questionArt(QUESTIONS.find((q) => q.id === id));
    expect(byId('stations-sled-pull-men-open')).toBe('/art/sledpull.gif');
    expect(byId('penalties-wall-ball-warning')).toBe('/art/technician.gif');
    expect(byId('penalties-missed-lap')).toBe('/art/referee.gif');
    expect(byId('doubles-you-go-i-go')).toBe('/art/doubles.gif');
  });

  it('has a scene for the intro, both scores and every type', () => {
    expect(onDisk(QUIZ_INTRO_ART)).toBe(true);
    expect(scoreArt(5, 5)).toBe('/art/survivor.gif');
    expect(scoreArt(3, 5)).toBe('/art/rulebook.gif');
    for (const type of Object.keys(TYPES)) expect(onDisk(typeArt(type)), type).toBe(true);
  });
});
