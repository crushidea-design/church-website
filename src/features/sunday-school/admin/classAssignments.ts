import type { NextGenerationMember } from '../../../lib/nextGenerationAuth';
import { hasDepartment } from '../../../lib/nextGenerationRoles';
import type { VirtualChildProfile } from '../../next-generation/virtualChildren';
import { GROUP_NAMES, HOMEROOM_IDS, isHomeroom, type HomeroomId } from '../../../lib/schoolHomerooms';

export type RosterFilter = 'all' | 'unassigned' | HomeroomId;
type Member = Pick<NextGenerationMember, 'uid' | 'displayName' | 'email' | 'role' | 'department' | 'departments' | 'groupId' | 'groupIds' | 'childIds'>;

export interface AssignmentRow {
  kind: 'teacher' | 'student' | 'child';
  uid: string;
  name: string;
  detail: string;
  classes: HomeroomId[];
  previous?: string;
  linkable?: boolean;
}

export type RosterRow = AssignmentRow & { guardians: string[] };

export function classRoster(members: Member[], children: VirtualChildProfile[]): RosterRow[] {
  const rows: RosterRow[] = [];
  // Student accounts are linked on the parent. A pre-registered child has its own parentUids.
  const parentNames = new Map<string, string>();
  const studentParents = new Map<string, string[]>();
  for (const parent of members) {
    if (parent.role !== 'member' || !hasDepartment(parent, '학부모')) continue;
    parentNames.set(parent.uid, parent.displayName || '이름 없음');
    if (!Array.isArray(parent.childIds)) continue;
    for (const uid of parent.childIds) {
      const ids = studentParents.get(uid) ?? [];
      ids.push(parent.uid);
      studentParents.set(uid, ids);
    }
  }
  const guardiansFor = (ids?: string[]) => [...new Set(ids)]
    .flatMap(id => parentNames.get(id) ?? [])
    .sort((a, b) => a.localeCompare(b, 'ko'));

  for (const member of members) {
    if (member.role !== 'member') continue;
    const person = { uid: member.uid, name: member.displayName || '이름 없음', detail: member.email };
    if (hasDepartment(member, '교사')) {
      rows.push({ ...person, kind: 'teacher', guardians: [], classes: HOMEROOM_IDS.filter(id => member.groupIds?.includes(id)) });
    }
    if (hasDepartment(member, '학생')) {
      rows.push({ ...person, kind: 'student', guardians: guardiansFor(studentParents.get(member.uid)), previous: member.groupId,
        classes: isHomeroom(member.groupId) ? [member.groupId] : [] });
    }
  }
  for (const child of children) {
    const guardians = guardiansFor(child.parentUids);
    const linkable = child.createdByAdmin === true && child.careType === 'teacher_assigned' &&
      isHomeroom(child.groupId);
    rows.push({ kind: 'child', linkable, guardians, uid: child.id, name: child.displayName || '이름 없음',
      detail: guardians.length ? '보호자 ' + guardians.join(', ') : linkable ? '이름만 등록' : child.careType === 'teacher_assigned' ? '교사 전담' : '등록 자녀',
      previous: child.groupId, classes: isHomeroom(child.groupId) ? [child.groupId] : [] });
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}

export function matchesClass(row: AssignmentRow, filter: RosterFilter) {
  if (filter === 'all') return true;
  return filter === 'unassigned' ? row.classes.length === 0 : row.classes.includes(filter);
}

export function homeroomOverview(rows: RosterRow[], query = '', onlyUnlinked = false) {
  const normalize = (value: string) => value.replace(/\s+/g, '').toLowerCase();
  const search = normalize(query);
  const matches = (name: string) => normalize(name).includes(search);
  return HOMEROOM_IDS.flatMap(id => {
    const assigned = rows.filter(row => row.classes.includes(id));
    // Count same-name accounts within this room only. Keep every student row separate.
    const teachers = new Map<string, number>();
    for (const row of assigned) {
      if (row.kind === 'teacher') teachers.set(row.name, (teachers.get(row.name) ?? 0) + 1);
    }
    const roomMatches = matches(GROUP_NAMES[id]) || [...teachers.keys()].some(matches);
    const allStudents = assigned.filter(row => row.kind !== 'teacher');
    const students = allStudents.filter(row => (!onlyUnlinked || !row.guardians.length)
      && (roomMatches || matches(row.name) || row.guardians.some(matches)));
    if (!students.length && (!roomMatches || onlyUnlinked)) return [];
    return [{ id, teachers, students, total: allStudents.length }];
  });
}
