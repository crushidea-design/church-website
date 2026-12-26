import type { NextGenerationMember } from '../../../lib/nextGenerationAuth';
import { hasDepartment } from '../../../lib/nextGenerationRoles';
import type { VirtualChildProfile } from '../../next-generation/virtualChildren';
import { SCHOOL_CLASS_IDS, isSchoolClassId } from '../signupClass';
import type { SchoolClassId } from '../types';

export type RosterFilter = 'all' | 'unassigned' | SchoolClassId;
type Member = Pick<NextGenerationMember, 'uid' | 'displayName' | 'email' | 'role' | 'department' | 'departments' | 'groupId' | 'groupIds'>;

export interface AssignmentRow {
  kind: 'teacher' | 'student' | 'child';
  uid: string;
  name: string;
  detail: string;
  classes: SchoolClassId[];
  previous?: string;
}

export function classRoster(members: Member[], children: VirtualChildProfile[]): AssignmentRow[] {
  const rows: AssignmentRow[] = [];
  const names = new Map(members.map(m => [m.uid, m.displayName]));
  for (const member of members) {
    if (member.role !== 'member') continue;
    const person = { uid: member.uid, name: member.displayName || '이름 없음', detail: member.email };
    if (hasDepartment(member, '교사')) {
      rows.push({ ...person, kind: 'teacher', classes: SCHOOL_CLASS_IDS.filter(id => member.groupIds?.includes(id)) });
    }
    if (hasDepartment(member, '학생')) {
      rows.push({ ...person, kind: 'student', previous: member.groupId,
        classes: isSchoolClassId(member.groupId) ? [member.groupId] : [] });
    }
  }
  for (const child of children) {
    const parents = child.parentUids?.map(id => names.get(id)).filter(Boolean).join(', ');
    rows.push({ kind: 'child', uid: child.id, name: child.displayName || '이름 없음',
      detail: parents ? '보호자 ' + parents : child.careType === 'teacher_assigned' ? '교사 전담' : '등록 자녀',
      previous: child.groupId, classes: isSchoolClassId(child.groupId) ? [child.groupId] : [] });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}

export function matchesClass(row: AssignmentRow, filter: RosterFilter) {
  if (filter === 'all') return true;
  return filter === 'unassigned' ? row.classes.length === 0 : row.classes.includes(filter);
}
