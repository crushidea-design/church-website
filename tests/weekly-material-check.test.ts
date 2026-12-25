import { describe, expect, it } from 'vitest';
import { checkTarget, finalNotices, inspectNoticeReceipts, materialChecks, materialNotices, missingFamilyMaterials, missingSchoolMaterials } from '../firebase-functions/src/weekly-material-check';

describe('pastor weekly material checks', () => {
  it('reports the exact family hold instead of repeating a generic Monday reminder', () => {
    const time = '2026-12-14T01:00:00Z';
    const week = '2026-12-13';
    const snapshot = { checkedAt: '2026-12-13T20:15:00Z', issues: [{ week, code: 'APPROVAL_EVIDENCE_REQUIRED' }] };
    const checks = materialChecks(time, undefined, snapshot);
    expect(checks).toHaveLength(1);
    const { target, issues } = checks[0];
    const notices = materialNotices(target, ['가정예배교안 PDF'], issues, new Set());
    expect(notices).toHaveLength(1);
    expect(notices[0].message).toContain('검수자 계정');
    expect(materialNotices(target, [], issues, new Set(['family_worship']))).toEqual([]);
    expect(materialChecks('2026-12-15T01:00:00Z', undefined, snapshot)).toEqual([]);
  });
  it('alerts on weekday family holds and keeps undated files separate', () => {
    const time = '2026-12-15T01:00:00Z';
    const checks = materialChecks(time, undefined, { checkedAt: time, issues: [
      { week: '2026-12-13', code: 'INVALID_HYMN_LINK' }, { week: null, code: 'MISSING_WEEK' },
    ] });
    expect(checks).toHaveLength(2);
    const messages = checks.map(({ target, issues }) => materialNotices(target, [], issues, new Set())[0].message);
    expect(messages[0]).toContain('유튜브');
    expect(messages[1]).toContain('파일명');
  });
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
  it('counts repeated holds by receipt and directs 2027 topic checks to the schedule', () => {
    const week = '2027-01-10';
    const invalid = { week, code: 'INVALID_CLASS', tab: null };
    const notices = materialNotices({ ...target, week }, [], [invalid, invalid, { ...invalid, code: 'UNKNOWN_TOPIC' }], new Set());
    expect(notices).toHaveLength(2);
    expect(notices[1].message).toContain('진도표');
    expect(notices[1].message).not.toContain('공개 여부');
  });
  it.each(['sending', 'needs_review'])('keeps a %s push visible on retry without sending it twice', status => {
    const claim = { exists: true, get: () => status };
    const sent = { exists: true, get: () => 'sent' };
    const fresh = { exists: false, get: () => undefined };
    expect(inspectNoticeReceipts([sent])).toEqual({ pending: [], needsReview: false });
    expect(inspectNoticeReceipts([claim])).toEqual({ pending: [], needsReview: true });
    expect(inspectNoticeReceipts([sent, claim, fresh])).toEqual({ pending: [fresh], needsReview: true });
  });
  it('checks nine days ahead on Friday and yesterday on Monday in Seoul', () => {
    expect(checkTarget('2026-12-04T01:00:00Z')).toEqual({ kind: 'school', week: '2026-12-13' });
    expect(checkTarget('2026-12-06T16:00:00Z')).toEqual({ kind: 'family', week: '2026-12-06' });
    expect(checkTarget('2027-01-01T01:00:00Z')?.week).toBe('2027-01-10');
    expect(checkTarget('2026-12-05T01:00:00Z')).toBeNull();
  });
  it('looks at the coming Sunday again on Friday with separate receipts from the first look', () => {
    const time = '2027-01-01T01:00:00Z';
    const hold = { week: '2027-01-03', code: 'APPROVAL_EVIDENCE_REQUIRED', tab: 'workbook_jaram' as const };
    const checks = materialChecks(time, { checkedAt: time, issues: [hold] });
    expect(checks.map(c => [c.target.week, c.final])).toEqual([['2027-01-10', undefined], ['2027-01-03', true]]);
    expect(checks[1].issues).toEqual([hold]);
    const first = materialNotices(checks[1].target, ['강의원고'], checks[1].issues, new Set());
    const last = finalNotices(first);
    expect(last.map(n => n.id)).toEqual(['final-school-2027-01-03', 'final-hold-2027-01-03-workbook_jaram-APPROVAL_EVIDENCE_REQUIRED']);
    expect(last[0].message).toContain('강의원고');
    // The first 2027 Sunday is not looked at twice before its own check exists.
    expect(materialChecks('2026-12-25T01:00:00Z').map(c => c.target.week)).toEqual(['2027-01-03']);
    expect(materialChecks('2027-01-04T01:00:00Z').some(c => c.final)).toBe(false);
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
