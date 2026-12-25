import { expect, it } from 'vitest';
import { isSunday, schoolUploadHold } from './uploadPolicy';

const input = { tab: 'workbook_seum', elementary: true, hidden: true, enabled: true, today: '2027-01-10', week: '2027-01-10' };

it('opens only prepared school tabs after launch and only for the current or earlier Sunday', () => {
  expect(schoolUploadHold(input)).toBeNull();
  expect(schoolUploadHold({ ...input, enabled: false })).toBeTruthy();
  expect(schoolUploadHold({ ...input, week: '2027-01-17' })).toBeTruthy();
  expect(schoolUploadHold({ ...input, tab: 'other' })).toBeTruthy();
  expect(schoolUploadHold({ ...input, elementary: false })).toBeTruthy();
  expect(schoolUploadHold({ ...input, week: '2026-12-27' })).toBeTruthy();
});

it('opens class guides one Sunday ahead but not the workbook or the unassigned guide', () => {
  const guide = { ...input, tab: 'guide_seum', week: '2027-01-17' };
  expect(schoolUploadHold(guide)).toBeNull();
  expect(schoolUploadHold({ ...guide, today: '2027-01-09' })).toContain('2027-01-10');
  expect(schoolUploadHold({ ...guide, week: '2027-01-24' })).toBeTruthy();
  expect(schoolUploadHold({ ...guide, enabled: false })).toBeTruthy();
  expect(schoolUploadHold({ ...guide, tab: 'elementary_guide', hidden: false })).toBeTruthy();
});

it('keeps the family service independent of the switch and preserves 2026 preparation', () => {
  const family = { ...input, hidden: false, enabled: false, tab: 'family_worship', week: '2027-01-03' };
  expect(schoolUploadHold({ ...family, today: '2027-01-03' })).toBeNull();
  expect(schoolUploadHold({ ...family, today: '2027-01-02' })).toBeTruthy();
  expect(schoolUploadHold({ ...family, week: '2026-12-27', today: '2026-12-12' })).toBeNull();
  expect(isSunday('2027-01-03')).toBe(true);
  expect(isSunday('2027-01-04')).toBe(false);
  expect(isSunday('2027-02-30')).toBe(false);
});
