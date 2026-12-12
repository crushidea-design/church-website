import { describe, expect, it } from 'vitest';
import { checkTarget, materialChecks, materialNotices, missingFamilyMaterials, missingSchoolMaterials } from '../firebase-functions/src/weekly-material-check';

describe('pastor weekly material checks', () => {
  const issue = { week: '2026-12-20', code: 'INVALID_WEEK_DESCRIPTION', tab: null };
  const target = { week: issue.week, kind: 'school' as const };
  it('alerts on a Saturday hold even with all files present and ignores cleared or stale results', () => {
    const time = '2026-12-12T01:00:00Z';
    const snapshot = { checkedAt: '2026-12-11T20:25:00Z', issues: [issue] };
    expect(materialChecks(time, snapshot)).toEqual([{ target, regular: false, issues: [issue] }]);
    expect(materialChecks(time, { ...snapshot, issues: [] })).toEqual([]);
    expect(materialChecks('2026-12-13T01:00:00Z', snapshot)).toEqual([]);
    expect(materialNotices(target, [], [issue], new Set())[0].message).toContain('폴더 설명');
  });
  it('combines Friday checks while keeping independent stable receipt ids for missing and held items', () => {
    const time = '2026-12-11T01:00:00Z';
    const checks = materialChecks(time, { checkedAt: time, issues: [issue] });
    expect(checks).toEqual([{ target, regular: true, issues: [issue] }]);
    const combined = materialNotices(target, ['공과'], [issue], new Set());
    expect(combined[0].id).toBe('school-2026-12-20');
    expect(combined.slice(1)).toEqual(materialNotices(target, [], [issue], new Set()));
    expect(materialNotices(target, [], [{ ...issue, code: 'UNKNOWN_TOPIC' }], new Set())[0].id).not.toBe(combined[1].id);
  });
  it('suppresses holds for published tabs and keeps Monday family notices separate', () => {
    const time = '2026-12-21T01:00:00Z';
    expect(materialChecks(time, { checkedAt: time, issues: [issue] }).map(({target}) => target.kind)).toEqual(['family', 'school']);
    const posted = new Set(['elementary_script', 'elementary_workbook', 'elementary_guide', 'family_column']);
    expect(materialNotices(target, [], [issue], posted)).toEqual([]);
    expect(materialNotices(target, [], [{ ...issue, tab: 'family_column' }], new Set(['family_column']))).toEqual([]);
  });
  it('checks nine days ahead on Friday and yesterday on Monday in Seoul', () => {
    expect(checkTarget('2026-12-04T01:00:00Z')).toEqual({ kind: 'school', week: '2026-12-13' });
    expect(checkTarget('2026-12-06T16:00:00Z')).toEqual({ kind: 'family', week: '2026-12-06' });
    expect(checkTarget('2027-01-01T01:00:00Z')?.week).toBe('2027-01-10');
    expect(checkTarget('2026-12-05T01:00:00Z')).toBeNull();
  });
  it('combines posted and newly uploaded school materials once per tab', () => {
    expect(missingSchoolMaterials(new Set(['elementary_script', 'family_column']), ['공과_1.pdf', '공과_2.pdf'])).toEqual(['공과 가이드']);
  });
  it('silences a pending family PDF with a valid video and isolates unrelated weeks', () => {
    const file = { name: '2026-12-06.pdf', description: 'https://youtu.be/abcdefghijk' };
    expect(missingFamilyMaterials('2026-12-06', [file])).toEqual([]);
    expect(missingFamilyMaterials('2026-12-13', [file])).toEqual(['가정예배교안 PDF']);
    expect(missingFamilyMaterials('2026-12-06', [{...file, description: ''}])).toEqual(['가정예배교안 PDF 설명의 유튜브 링크']);
  });
});
