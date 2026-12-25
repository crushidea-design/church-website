import { expect, it } from 'vitest';
import { guideOpenFor, lessonDate, releaseDay } from './releaseDay';

it('opens only class guides seven days early, across month and year ends', () => {
  expect(releaseDay('2027-01-10', 'guide_jaram')).toBe('2027-01-03');
  expect(releaseDay('2027-01-03', 'guide_didim')).toBe('2026-12-27');
  for (const tab of ['workbook_jaram', 'elementary_guide', 'family_worship', undefined]) expect(releaseDay('2027-01-10', tab)).toBe('2027-01-10');
  expect(releaseDay('invalid', 'guide_jaram')).toBe('invalid');
});

it('reserves the early week for teachers of that class', () => {
  const guide = { nextGenerationTabSlug: 'guide_seum', nextGenerationWeekKey: '2027-01-10' };
  expect(guideOpenFor(guide, '2027-01-09', [])).toBe(false);
  expect(guideOpenFor(guide, '2027-01-09', ['jaram'])).toBe(false);
  expect(guideOpenFor(guide, '2027-01-03', ['seum'])).toBe(true);
  expect(guideOpenFor(guide, '2027-01-10', [])).toBe(true);
  expect(guideOpenFor({ subCategory: 'guide_seum', nextGenerationWeekKey: '2027-01-10' }, '2027-01-09', [])).toBe(false);
  expect(guideOpenFor({ ...guide, nextGenerationTabSlug: 'workbook_seum' }, '2027-01-09', [])).toBe(true);
});

it('labels a material with its Sunday, and leaves undated ones to the upload date', () => {
  expect(lessonDate('2027-01-10')).toBe('2027.01.10 주일');
  expect(lessonDate(undefined)).toBe('');
  expect(lessonDate('unknown')).toBe('');
});
