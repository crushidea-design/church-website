import { readFileSync } from 'node:fs';
import { assertFails, initializeTestEnvironment, type RulesTestContext } from '@firebase/rules-unit-testing';
import { expect, it, vi } from 'vitest';
import { saveAssignment } from '../src/features/sunday-school/admin/saveAssignment';
import type { AssignmentRow } from '../src/features/sunday-school/admin/classAssignments';

const projectId = 'demo-church-review';
const port = Number(/^(?:127\.0\.0\.1|localhost):(\d+)$/.exec(process.env.FIRESTORE_EMULATOR_HOST ?? '')?.[1]);
let client: ReturnType<RulesTestContext['firestore']>;
vi.mock('../src/lib/firebase', () => ({ get db() { return client; } }));

it.runIf(process.env.GCLOUD_PROJECT === projectId && port > 0)(
  'saves class assignments under the existing rules and keeps linked children in sync', async () => {
    const env = await initializeTestEnvironment({
      projectId,
      firestore: { host: '127.0.0.1', port, rules: readFileSync('firestore.rules', 'utf8') },
    });
    const teacher: AssignmentRow = { uid: 'check-teacher', name: '교사 예시', detail: '', kind: 'teacher', classes: ['seed'] };
    const student: AssignmentRow = { uid: 'check-student', name: '학생 예시', detail: '', kind: 'student', classes: [] };
    const child: AssignmentRow = { uid: 'check-child', name: '자녀 예시', detail: '', kind: 'child', classes: ['didim2'], previous: 'didim2' };
    const memberPath = 'next_generation_members/';
    const childPath = 'next_generation_children/' + child.uid;
    const parent = 'check-parent';
    const sibling = { id: 'other-child', groupId: 'seed' };
    try {
      await env.withSecurityRulesDisabled(async ctx => {
        const db = ctx.firestore();
        const batch = db.batch();
        batch.set(db.doc('users/check-admin'), { role: 'admin' });
        batch.set(db.doc(memberPath + teacher.uid), { role: 'member', department: '교사', groupIds: ['legacy', 'seed'] });
        batch.set(db.doc(memberPath + student.uid), { role: 'member', department: '학생' });
        batch.set(db.doc(memberPath + parent), { role: 'member', department: '학부모',
          proxyChildren: [{ id: child.uid, groupId: 'didim2' }, sibling] });
        batch.set(db.doc(childPath), { groupId: 'didim2', parentUids: [parent] });
        await batch.commit();
      });
      client = env.authenticatedContext(teacher.uid).firestore();
      await assertFails(saveAssignment(teacher, 'jaram'));
      client = env.authenticatedContext('check-admin').firestore();
      await saveAssignment(teacher, 'jaram');
      await saveAssignment(teacher, 'seed');
      await saveAssignment(student, 'seum1');
      await saveAssignment(child, 'jaram');
      await expect(saveAssignment(child, 'seed')).rejects.toThrow('CLASS_CHANGED');
      const read = async (path: string) => (await client.doc(path).get({ source: 'server' })).data();
      expect(await read(memberPath + teacher.uid)).toMatchObject({ groupIds: ['legacy', 'jaram'] });
      expect(await read(memberPath + student.uid)).toMatchObject({ groupId: 'seum1' });
      expect(await read(childPath)).toMatchObject({ groupId: 'jaram' });
      expect((await read(memberPath + parent))?.proxyChildren).toEqual([{ id: child.uid, groupId: 'jaram' }, sibling]);
    } finally {
      await env.cleanup();
    }
  }, 30_000,
);
