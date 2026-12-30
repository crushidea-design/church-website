import type { NextGenerationMember } from '../../lib/nextGenerationAuth';
import type { VirtualChildProfile } from './virtualChildren';

const nameKey = (name: string) => name.normalize('NFC').replace(/\s+/g, '');

export function needsGuardianReview(rows: VirtualChildProfile[], name: string) {
  return rows.some(row => row.createdByAdmin && row.parentUids?.length &&
    nameKey(row.displayName) === nameKey(name));
}

export type GuardianDraft = {
  original: VirtualChildProfile;
  displayName: string;
  groupId: string;
  parentUids: string[];
  teacherUid: string;
};

export function guardianDraft(child: VirtualChildProfile): GuardianDraft {
  return {
    original: child, displayName: child.displayName, groupId: child.groupId ?? '',
    parentUids: child.parentUids ?? [], teacherUid: child.assignedTeacherUids?.[0] ?? '',
  };
}

export function matchesOriginal(child: Partial<VirtualChildProfile>, original: VirtualChildProfile) {
  return child.displayName === original.displayName && (child.groupId ?? '') === (original.groupId ?? '') &&
    JSON.stringify(child.parentUids ?? []) === JSON.stringify(original.parentUids ?? []) &&
    JSON.stringify(child.assignedTeacherUids ?? []) === JSON.stringify(original.assignedTeacherUids ?? []);
}

// Only replace this child's summary. Other children and their grade data may
// have changed since the administrator opened the page.
export function updateProxySummary(
  current: NextGenerationMember['proxyChildren'] = [], child: VirtualChildProfile, parentUid: string,
) {
  const parents = child.parentUids ?? [];
  if (!parents.includes(parentUid)) return current.filter(c => c.id !== child.id);
  const previous = current.find(c => c.id === child.id);
  const item = {
    ...previous, id: child.id, name: child.displayName, usesPhone: false, groupId: child.groupId ?? '',
    managedBySchool: !!child.createdByAdmin || child.careType === 'teacher_assigned' || parents.length > 1,
  };
  return previous ? current.map(c => c.id === child.id ? item : c) : [...current, item];
}
