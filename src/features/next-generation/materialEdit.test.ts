import { describe, expect, it } from 'vitest';
import { materialFields, materialMetadataPatch, materialWeekError } from './materialEdit';

const start = '2027-01-03';
const next = '2027-01-10';
const school = { nextGenerationDepartmentSlug: 'elementary', nextGenerationWeekKey: start };

describe('material editing', () => {
  it.each(['family_worship', 'workbook_jaram', 'workbook_seum', 'workbook_didim',
    'guide_jaram', 'guide_seum', 'guide_didim',
    'elementary_script', 'elementary_guide', 'elementary_workbook', 'family_column'])(
    'keeps the original week and topic for %s even before CMS data loads', tab => {
      const post = { ...school, nextGenerationTabSlug: tab, subCategory: 'legacy', nextGenerationTopicId: 'heidelberg-ld-01' };
      const fields = materialFields(post, []);
      expect(fields).toMatchObject({ tab, weekly: true, school: true });
      expect(materialMetadataPatch(fields, post, start, null)).toEqual({});
      expect(materialMetadataPatch(fields, post, next, null)).toEqual({ nextGenerationWeekKey: next });
      expect(materialWeekError(fields, post, '', start)).toBeTruthy();
      expect(materialWeekError(fields, post, '2027-01-04', start)).toBeTruthy();
      expect(materialWeekError(fields, post, '2027-02-30', start)).toBeTruthy();
    });

  it('supports author-selected topics in hidden CMS tabs without deriving a new topic from edited text', () => {
    const source = { subCategory: 'workbook_seum', nextGenerationTopicId: 'heidelberg-ld-01' };
    const fields = materialFields(source, [{ id: 'different-id', slug: 'workbook_seum', isVisible: false }]);
    expect(fields.topic).toBe(true);
    expect(materialMetadataPatch(fields, source, '', 'heidelberg-ld-02')).toEqual({ nextGenerationTopicId: 'heidelberg-ld-02' });
    expect(materialWeekError(fields, source, '2026-12-27', start)).toBeTruthy();
  });

  it('protects future Sundays on public material and allows preparation in private', () => {
    const post = { ...school, subCategory: 'family_worship', isPublished: true };
    const fields = materialFields(post, []);
    expect(materialWeekError(fields, post, next, start)).toContain('미래');
    expect(materialWeekError(fields, { ...post, isPublished: false }, next, start)).toBeNull();
    expect(materialWeekError(fields, post, next, next)).toBeNull();
  });

  it('respects department-specific CMS settings and preserves undated legacy posts', () => {
    const young = { nextGenerationDepartmentSlug: 'young-adults', subCategory: 'youth' };
    const custom = materialFields(young, [{ id: 'youth', useWeekKey: true, useTopic: true }]);
    expect(custom).toMatchObject({ weekly: true, topic: true, school: false });
    expect(materialWeekError(custom, young, next, start)).toBeNull();
    expect(materialFields({ ...young, subCategory: 'family_worship' }, []).weekly).toBe(false);
    const old = { subCategory: 'elementary_workbook' };
    expect(materialWeekError(materialFields(old, []), old, '', start)).toBeNull();
    expect(materialMetadataPatch(materialFields({ subCategory: 'school_events' }, []), school, next, null)).toEqual({});
  });
});
