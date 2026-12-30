import { arrayRemove, arrayUnion, doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { db } from '../../../lib/firebase';
import type { NextGenerationMember } from '../../../lib/nextGenerationAuth';
import { hasDepartment } from '../../../lib/nextGenerationRoles';
import type { AssignmentRow } from './classAssignments';
import { isHomeroom, type HomeroomId } from '../../../lib/schoolHomerooms';

export async function saveAssignment(row: AssignmentRow, groupId: HomeroomId | '') {
  if (groupId && !isHomeroom(groupId)) throw new Error('INVALID_GROUP');
  const child = row.kind === 'child';
  const ref = doc(db, child ? 'next_generation_children' : 'next_generation_members', row.uid);
  await runTransaction(db, async tx => {
    const record = (await tx.get(ref)).data();
    if (!record) throw new Error('MISSING');
    if (!child && (record.role !== 'member' ||
      !hasDepartment(record as NextGenerationMember, row.kind === 'teacher' ? '교사' : '학생'))) {
      throw new Error('ROLE_CHANGED');
    }
    if (row.kind === 'teacher') {
      if (!groupId) throw new Error('INVALID_GROUP');
      // Toggle just this class, preserving old groups and concurrent assignments.
      tx.update(ref, { groupIds: row.classes.includes(groupId) ? arrayRemove(groupId) : arrayUnion(groupId) });
      return;
    }
    if ((record.groupId ?? '') !== (row.previous ?? '')) throw new Error('CLASS_CHANGED');
    if (!child) {
      tx.update(ref, { groupId });
      return;
    }
    // The parent form pre-fills from proxyChildren. Keep it in sync without
    // replacing sibling records or creating new parent-child relationships.
    const parentIds: string[] = record.parentUids ?? [];
    const parents = await Promise.all(parentIds.map(uid => tx.get(doc(db, 'next_generation_members', uid))));
    for (const parent of parents) {
      const summaries = parent.data()?.proxyChildren as NextGenerationMember['proxyChildren'];
      if (!summaries?.some(item => item.id === row.uid)) continue;
      tx.update(parent.ref, { proxyChildren: summaries.map(item => item.id === row.uid ? { ...item, groupId } : item) });
    }
    tx.update(ref, { groupId, updatedAt: serverTimestamp() });
  });
}
