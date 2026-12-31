import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { NextGenerationMember } from '../../../lib/nextGenerationAuth';
import { classRoster, homeroomOverview, matchesClass } from './classAssignments';
import { saveAssignment } from './saveAssignment';
import SchoolClassAssignments, { ClassAssignmentEditor } from './SchoolClassAssignments';

const tx = vi.hoisted(() => ({ get: vi.fn(), update: vi.fn() }));
vi.mock('../../../lib/firebase', () => ({ db: {} }));
vi.mock('../../word-fruit/WordFruitSettings', () => ({ FamilyLinks: () => null }));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, name: string, uid: string) => name + '/' + uid,
  runTransaction: (_db: unknown, work: (t: typeof tx) => Promise<void>) => work(tx),
  serverTimestamp: () => 'now',
  arrayUnion: (id: string) => ({ add: id }),
  arrayRemove: (id: string) => ({ remove: id }),
}));

const teacher = { uid: 't', displayName: '교사 예시', role: 'member', department: '학부모',
  departments: ['학부모', '교사'], groupIds: ['legacy', 'seed', 'didim2'] } as NextGenerationMember;
const student = { uid: 's', displayName: '학생 예시', role: 'member',
  department: '학생', groupId: 'legacy' } as NextGenerationMember;
const child = { id: 'c', displayName: '자녀 예시', parentUids: ['t'], groupId: 'seum1' };
const members: NextGenerationMember[] = [teacher, student, { ...student, role: 'pending', uid: 'p' },
  { ...teacher, uid: 'r', role: 'rejected' }];
const rows = classRoster(members, [child]);
const snap = (data: object, ref = '') => ({ data: () => data, ref });

describe('주일학교 반 편성', () => {
  it('counts approved people once per role, including children, and flags legacy-only groups', () => {
    expect(rows).toHaveLength(3);
    for (const id of ['seed', 'didim2'] as const) {
      expect(rows.filter(row => matchesClass(row, id)).map(r => r.uid)).toEqual(['t']);
    }
    expect(rows.filter(row => matchesClass(row, 'unassigned')).map(r => r.uid)).toEqual(['s']);
    expect(rows.filter(row => matchesClass(row, 'seum1')).map(r => r.uid)).toEqual(['c']);
    expect(rows.filter(row => matchesClass(row, 'jaram'))).toHaveLength(0);
  });

  it('opens on a read-only roster of six rooms without emails, IDs or editing controls', () => {
    const list = [{ ...teacher, email: 'teacher@example.test' },
      { ...student, groupId: 'seed', email: 'student@example.test' }, { ...student, uid: 'unassigned' }];
    const html = renderToStaticMarkup(<SchoolClassAssignments members={list} childrenList={[child]} />);
    expect(html.match(/<article /g)).toHaveLength(6);
    expect(html).toContain('반별 명단');
    expect(html).toContain('배정 관리');
    const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    expect(text).toContain('배정 학생 2명 보호자 연결 1명 미연결 1명');
    expect(html).toContain('>미연결<');
    expect(html).toContain('>담임<');
    expect(html).toContain('>연결된 보호자<');
    expect(html).toContain('>교사 예시</td>');
    expect(html).toContain('>자녀 예시</th>');
    expect(html).toContain('배정된 학생이 없습니다');
    expect(html).not.toMatch(/@|legacy|<select|학생 계정 연결|교사 담당 반/);
  });

  it('uses only approved parent links, deduplicated per account and specific to each type of student', () => {
    const parents: NextGenerationMember[] = [
      { ...teacher, childIds: ['s', 's'] },
      { ...teacher, uid: 'b', displayName: '가족 예시', departments: ['학부모'], childIds: ['s'] },
      { ...teacher, uid: 'p', role: 'pending', childIds: ['s'] },
      { ...teacher, uid: 'r', role: 'rejected', childIds: ['s'] },
      { ...teacher, uid: 'x', departments: ['교사'], childIds: ['s'] },
    ];
    const list = classRoster([...parents, { ...student, groupId: 'seed' }], [
      { ...child, parentUids: ['b', 't', 'b', 'r', 'p', 'x', 'missing'] },
      { ...child, id: 'other', parentName: '가족 예시', parentUids: ['r', 'missing'] },
    ]);
    expect(list.find(row => row.uid === 's')?.guardians).toEqual(['가족 예시', '교사 예시']);
    expect(list.find(row => row.uid === 'c')?.guardians).toEqual(['가족 예시', '교사 예시']);
    expect(list.find(row => row.uid === 'other')?.guardians).toEqual([]);
    expect(homeroomOverview(list, '가족').map(room => room.id)).toEqual(['seed', 'seum1']);
    expect(homeroomOverview(list, '', true).flatMap(room => room.students.map(row => row.uid))).toEqual(['other']);
    expect(homeroomOverview(list, '', true)[0].total).toBe(2);
    expect(homeroomOverview(list, '가족', true)).toEqual([]);
  });

  it('keeps split rooms, namesakes and multiple teaching assignments distinct', () => {
    const list = classRoster([teacher, { ...teacher, uid: 'other', groupIds: ['seed'] }], [
      { ...child, groupId: 'seed' }, { ...child, id: 'another', groupId: 'seed', parentUids: [] },
      { ...child, id: 'third', groupId: 'didim1', parentUids: [] },
    ]);
    const rooms = homeroomOverview(list, '교사예시');
    expect(rooms.map(room => room.id)).toEqual(['seed', 'didim2']);
    expect(rooms[0].teachers.get(teacher.displayName)).toBe(2);
    expect(rooms[1].teachers.get(teacher.displayName)).toBe(1);
    expect(rooms[0].students).toHaveLength(2);
    expect(homeroomOverview(list, '디딤1')[0].students[0].uid).toBe('third');
    expect(homeroomOverview(list, '자녀 예시').map(room => room.id)).toEqual(['seed', 'didim1']);
    expect(homeroomOverview(list, '찾을 수 없음')).toHaveLength(0);
  });

  it('renders all six class choices with no progress controls or arbitrary group creation', () => {
    const html = renderToStaticMarkup(<ClassAssignmentEditor roster={rows} initialFilter="all" onBack={vi.fn()} />);
    for (const name of ['씨앗반', '자람반', '세움 1반(남)', '세움 2반(여)', '디딤 1반(남)', '디딤 2반(여)', '교사 담당 반', '학생 반 배정', '미배정']) {
      expect(html).toContain(name);
    }
    expect(html).not.toMatch(/말씀 열매|반 추가|legacy|누적 열매/);
  });

  it('links school-created entries with or without guardians, never parent-created entries', () => {
    const standalone = { ...child, parentUids: [], careType: 'teacher_assigned', createdByAdmin: true };
    const list = [standalone, { ...standalone, id: 'linked', parentUids: ['t'] },
      { ...standalone, id: 'unassigned', groupId: '' }, { ...standalone, id: 'family', createdByAdmin: false }];
    expect(classRoster(members, list).filter(r => r.linkable).map(r => r.uid)).toEqual(['c', 'linked']);
    const html = renderToStaticMarkup(<ClassAssignmentEditor roster={classRoster(members, list)} initialFilter="seum1" onBack={vi.fn()} />);
    expect(html.match(/>학생 계정 연결</g)).toHaveLength(2);
    expect(html).toContain('보호자 교사 예시');
    expect(html).toContain('이름만 등록');
  });

  it('toggles one class without replacing other teacher assignments', async () => {
    const row = rows.find(r => r.uid === 't')!;
    tx.get.mockResolvedValue(snap(teacher));
    await saveAssignment(row, 'seum1');
    expect(tx.update).toHaveBeenLastCalledWith('next_generation_members/t', { groupIds: { add: 'seum1' } });
    await saveAssignment(row, 'seed');
    expect(tx.update).toHaveBeenLastCalledWith('next_generation_members/t', { groupIds: { remove: 'seed' } });
  });

  it('refuses stale student changes and revoked roles', async () => {
    const row = rows.find(r => r.uid === 's')!;
    tx.update.mockClear();
    tx.get.mockResolvedValueOnce(snap({ ...student, groupId: 'jaram' }));
    await expect(saveAssignment(row, 'seum1')).rejects.toThrow('CLASS_CHANGED');
    tx.get.mockResolvedValueOnce(snap({ ...student, role: 'rejected' }));
    await expect(saveAssignment(row, 'seum1')).rejects.toThrow('ROLE_CHANGED');
    expect(tx.update).not.toHaveBeenCalled();
    tx.get.mockResolvedValueOnce(snap(student));
    await saveAssignment(row, 'didim2');
    expect(tx.update).toHaveBeenCalledWith('next_generation_members/s', { groupId: 'didim2' });
  });

  it('changes a child and the existing parent summary together and leaves siblings alone', async () => {
    const current = { id: 'c', name: '자녀 예시', grade: '초4', groupId: 'seum1' };
    const other = { id: 'sibling', groupId: 'seed' };
    tx.update.mockClear();
    tx.get.mockResolvedValueOnce(snap(child)).mockResolvedValueOnce(snap({ proxyChildren: [current, other] }, 'parent'));
    await saveAssignment(rows.find(r => r.uid === 'c')!, 'jaram');
    expect(tx.update).toHaveBeenCalledWith('next_generation_children/c', { groupId: 'jaram', updatedAt: 'now' });
    expect(tx.update).toHaveBeenCalledWith('parent', { proxyChildren: [{ ...current, groupId: 'jaram' }, other] });
    expect(tx.update).toHaveBeenCalledTimes(2);
  });
});
