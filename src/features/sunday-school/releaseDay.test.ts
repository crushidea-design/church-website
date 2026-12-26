import { expect, it } from 'vitest';
import { canReadGuide } from '../../lib/schoolGuideAccess';
import { lessonDate, releaseDay } from './releaseDay';

it('opens only class guides seven days early, across month and year ends', () => {
  expect(releaseDay('2027-01-10', 'guide_jaram')).toBe('2027-01-03');
  expect(releaseDay('2027-01-03', 'guide_didim')).toBe('2026-12-27');
  for (const tab of ['workbook_jaram', 'elementary_guide', 'family_worship', undefined]) expect(releaseDay('2027-01-10', tab)).toBe('2027-01-10');
  expect(releaseDay('invalid', 'guide_jaram')).toBe('invalid');
});

it('never opens the answer key by date or by the class of a child', () => {
  const parent = { role: 'member', department: '학부모', groupIds: ['seum'] };
  const teacher = { ...parent, departments: ['학부모', '교사'] };
  for (const post of [{ subCategory: 'guide_seum' }, { nextGenerationTabSlug: 'elementary_guide' },
    { subCategory: 'guide_seum', nextGenerationTabSlug: 'workbook_seum' }]) {
    expect(canReadGuide(post, parent)).toBe(false);
    expect(canReadGuide(post)).toBe(false);
    expect(canReadGuide(post, teacher)).toBe(true);
    expect(canReadGuide(post, { ...teacher, role: 'rejected' })).toBe(false);
  }
  expect(canReadGuide({ subCategory: 'guide_didim' }, teacher)).toBe(false);
  expect(canReadGuide({ subCategory: 'workbook_didim' }, parent)).toBe(true);
});

it('labels a material with its Sunday, and leaves undated ones to the upload date', () => {
  expect(lessonDate('2027-01-10')).toBe('2027.01.10 주일');
  expect(lessonDate(undefined)).toBe('');
  expect(lessonDate('unknown')).toBe('');
});
