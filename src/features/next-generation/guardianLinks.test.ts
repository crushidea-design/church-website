import { describe, expect, it } from 'vitest';
import { guardianDraft, matchesOriginal, needsGuardianReview, updateProxySummary } from './guardianLinks';

const child = { id: 'roster', displayName: '가상 학생', groupId: 'didim1', createdByAdmin: true,
  parentUids: ['first', 'second'], assignedTeacherUids: ['teacher'] };
const sibling = { id: 'sibling', name: '다른 자녀', grade: '초4', groupId: 'jaram', usesPhone: false };

describe('보호자 연결', () => {
  it('requires a family review before using an email from a new signup', () => {
    expect(needsGuardianReview([child], '가상학생')).toBe(true);
    expect(needsGuardianReview([{ ...child, parentUids: [] }], child.displayName)).toBe(false);
    expect(needsGuardianReview([child], '다른 학생')).toBe(false);
  });
  it('keeps both guardians and detects a stale selection', () => {
    const draft = guardianDraft(child);
    expect(draft.parentUids).toEqual(['first', 'second']);
    expect(matchesOriginal(child, draft.original)).toBe(true);
    expect(matchesOriginal({ ...child, parentUids: ['first'] }, draft.original)).toBe(false);
    expect(matchesOriginal({ ...child, groupId: 'seed' }, draft.original)).toBe(false);
  });
  it('updates only this child without losing grade information or other children', () => {
    const previous = { id: child.id, name: '기존', grade: '고2', groupId: 'didim', usesPhone: false };
    for (const uid of child.parentUids) {
      const saved = updateProxySummary([previous, sibling], child, uid);
      expect(saved).toEqual([{ ...previous, name: child.displayName, groupId: child.groupId, managedBySchool: true }, sibling]);
      expect(updateProxySummary(saved, child, uid)).toEqual(saved);
      expect(updateProxySummary(saved, { ...child, parentUids: [] }, uid)).toEqual([sibling]);
    }
  });
  it('locks school rows even with one guardian and leaves family-only children editable', () => {
    const one = { ...child, parentUids: ['first'] };
    expect(updateProxySummary([], one, 'first')[0].managedBySchool).toBe(true);
    expect(updateProxySummary([], { ...one, createdByAdmin: false }, 'first')[0].managedBySchool).toBe(false);
    expect(updateProxySummary([], { ...child, createdByAdmin: false }, 'second')[0].managedBySchool).toBe(true);
  });
});
