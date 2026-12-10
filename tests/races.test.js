import { describe, expect, it } from 'vitest';
import { RACES, raceById, raceDays, upcomingRaces } from '../src/data/races.js';
import { isValidDate, isValidTimeZone } from '../src/training/dates.js';
import { checkGoal, goalFromForm } from '../src/app/training.js';
import { isStoredGoal, validateGoal } from '../src/training/model.js';

describe('official race list', () => {
  it('has whole, unique rows from hyrox.com', () => {
    expect(new Set(RACES.map((race) => race.id)).size).toBe(RACES.length);
    for (const race of RACES) {
      expect(isValidDate(race.start) && isValidDate(race.end)).toBe(true);
      expect(race.start <= race.end).toBe(true);
      expect(isValidTimeZone(race.timeZone)).toBe(true);
      expect(race.url).toMatch(/^https:\/\/hyrox\.com\/event\/[a-z0-9-]+\/$/);
      expect(race.id).toMatch(/^[a-z0-9-]{1,64}$/);
    }
  });
  it('knows the Incheon race as the official page states it', () => {
    expect(raceById('incheon-2027')).toMatchObject({
      name: 'BYD HYROX Incheon',
      start: '2027-05-13',
      end: '2027-05-16',
      timeZone: 'Asia/Seoul',
    });
  });
  it('lists each day of a race', () => {
    expect(raceDays(raceById('incheon-2027'))).toEqual([
      '2027-05-13',
      '2027-05-14',
      '2027-05-15',
      '2027-05-16',
    ]);
  });
  it('puts Korea first and drops races that are over in their own zone', () => {
    const list = upcomingRaces(new Date('2026-12-10T03:00:00Z'));
    expect(list[0].id).toBe('incheon-2027');
    expect(list.map((race) => race.id)).toContain('melbourne-2026');
    // 13 Dec has ended in Melbourne (UTC+11) but not yet in Kuala Lumpur (UTC+8).
    const late = upcomingRaces(new Date('2026-12-13T14:30:00Z')).map((race) => race.id);
    expect(late).not.toContain('melbourne-2026');
    expect(late).toContain('kuala-lumpur-2026');
    expect(upcomingRaces(new Date('2028-01-01T00:00:00Z'))).toEqual([]);
  });
});

describe('goal from the race picker', () => {
  const base = { division: 'women-single', goalTime: '', active: false };
  it('fills name, date and zone from the official race', () => {
    const checked = checkGoal({ ...base, raceId: 'incheon-2027', raceDay: '2027-05-15' });
    expect(checked).toEqual({
      ok: true,
      value: {
        raceId: 'incheon-2027',
        name: 'BYD HYROX Incheon',
        date: '2027-05-15',
        timeZone: 'Asia/Seoul',
        division: 'women-single',
        active: false,
      },
    });
  });
  it('asks for a race when none is picked', () => {
    expect(checkGoal({ ...base, raceId: '' }).errors).toEqual({ raceId: 'Choose a race.' });
  });
  it('keeps a typed-in race without an id', () => {
    const values = {
      ...base,
      raceId: 'custom',
      name: 'Local HYROX sim',
      date: '2027-02-01',
      timeZone: 'Asia/Seoul',
    };
    expect(goalFromForm(values).raceId).toBeUndefined();
    expect(checkGoal(values).value).not.toHaveProperty('raceId');
  });
  it('still accepts goals saved before the picker, and rejects a broken id', () => {
    const old = {
      id: 'g',
      name: 'HYROX Seoul',
      date: '2027-03-14',
      timeZone: 'Asia/Seoul',
      division: 'men-single',
    };
    expect(isStoredGoal(old)).toBe(true);
    expect(isStoredGoal({ ...old, raceId: 'incheon-2027' })).toBe(true);
    expect(validateGoal({ ...old, raceId: 'Bad Id!' }).errors.raceId).toBeTruthy();
  });
});
