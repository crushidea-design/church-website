import { describe, expect, it } from 'vitest';
import { DEFAULT_SCHOOL_CURRICULUM } from '../seedData';
import { sundayKeyFromDateParam } from '../classScreen';
import { schoolDay } from './useSchoolDay';
import { upcomingSchoolEvents } from './weekHero';

describe('opening week in Korea', () => {
  it.each([
    ['2027-01-02T14:59:59Z', '2026-12-27'],
    ['2027-01-02T15:00:00Z', '2027-01-03'],
    ['2027-01-09T14:59:59Z', '2027-01-03'],
    ['2027-01-09T15:00:00Z', '2027-01-10'],
  ])('uses the Sunday already preached at %s', (instant, sunday) => {
    expect(schoolDay(new Date(instant)).sunday).toBe(sunday);
  });

  it('previews the retreat before it happens and keeps the first class intact', () => {
    for (const date of ['2027-01-03', '2027-01-09']) {
      expect(upcomingSchoolEvents(DEFAULT_SCHOOL_CURRICULUM, '2027-01-03', date)).toMatchObject([{title:'개강 수련회'}]);
    }
    expect(upcomingSchoolEvents(DEFAULT_SCHOOL_CURRICULUM, '2027-01-10','2027-01-10')).toEqual([]);
    expect(sundayKeyFromDateParam('2027-02-30')).toBeNull();
  });
});
