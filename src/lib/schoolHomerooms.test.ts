import { expect, it } from 'vitest';
import { manageableClassIds } from '../features/sunday-school/classScreen';
import { canCheckReading, isReadingClass } from '../features/sunday-school/reading/reading';
import { canReadGuideTab } from './schoolGuideAccess';
import { HOMEROOM_IDS, manageableHomerooms, materialClass } from './schoolHomerooms';

it('keeps attendance rooms separate even when both rooms use the same material', () => {
  const groups = ['legacy', 'seum2', 'seum1', 'didim1', 'seum1'];
  expect(manageableHomerooms(true)).toEqual(HOMEROOM_IDS);
  expect(manageableHomerooms(false, groups)).toEqual(['seum1', 'seum2', 'didim1']);
  expect(manageableHomerooms(false, ['seum', 'didim'])).toEqual([]);
  expect(manageableClassIds(false, groups)).toEqual(['seum', 'didim']);
  expect(materialClass('seum3')).toBeUndefined();
  expect(materialClass('constructor')).toBeUndefined();
});

it.each([
  ['seum1', 'seum', 'didim'], ['seum2', 'seum', 'didim'],
  ['didim1', 'didim', 'seum'], ['didim2', 'didim', 'seum'],
] as const)('resolves materials but never widens the roster for %s', (room, level, other) => {
  const teacher = { role: 'member', departments: ['청년', '교사'], groupIds: [room] };
  expect(manageableHomerooms(false, teacher.groupIds)).toEqual([room]);
  expect(materialClass(room)).toBe(level);
  expect(canReadGuideTab('guide_' + level, teacher)).toBe(true);
  expect(canReadGuideTab('guide_' + other, teacher)).toBe(false);
  expect(canReadGuideTab('guide_' + level, { ...teacher, role: 'pending' })).toBe(false);
  expect(canReadGuideTab('guide_' + level, { ...teacher, departments: ['학부모'] })).toBe(false);
  expect(isReadingClass(room)).toBe(true);
  expect(canCheckReading({ classId: room, viewer: 'parent' })).toBe(level === 'seum');
});
