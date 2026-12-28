import type { Firestore } from 'firebase-admin/firestore';
import { MCCHEYNE_AUTHOR_UID } from '../../netlify/functions/_shared/mccheyne-site-state.mjs';
import { FIRST_SCHOOL_WEEK } from './sunday-school-policy.js';
import { inspectNoticeReceipts, type MaterialTarget, type Notice } from './weekly-material-check.js';

// One inbox item per stable reason, even when several reasons share one push.
// Keep this independent of token availability and never reopen a read item on retry.
export async function stageMaterialNotices(db: Firestore, target: MaterialTarget, notices: Notice[]) {
  const inbox = db.collection('next_generation_notifications');
  const receipts = db.collection('_weekly_material_alerts');
  const messages = new Map(notices.map(n => [n.id, n.message]));
  const refs = [...messages.keys()].map(id => receipts.doc(id));
  return db.runTransaction(async tx => {
    const { pending, needsReview } = inspectNoticeReceipts(await tx.getAll(...refs));
    if (!pending.length) return { pending, needsReview };
    const items = await tx.getAll(...pending.map(doc => inbox.doc('material-' + doc.id)));
    const existing = new Map(items.map(item => [item.id, item]));
    const unread = pending.filter(doc => {
      const item = existing.get('material-' + doc.id)!;
      if (item.exists) {
        if (item.get('uid') !== MCCHEYNE_AUTHOR_UID || item.get('type') !== 'material')
          throw Error('MATERIAL_INBOX_CONFLICT');
        return item.get('isRead') === false;
      }
      tx.create(item.ref, {
        uid: MCCHEYNE_AUTHOR_UID, type: 'material', isRead: false,
        kind: target.kind, week: target.week, message: messages.get(doc.id),
        createdAt: new Date(),
      });
      return true;
    });
    return { pending: unread, needsReview };
  });
}

export async function unreadMaterials(db: Firestore) {
  const result = await db.collection('next_generation_notifications')
    .where('uid', '==', MCCHEYNE_AUTHOR_UID)
    .where('type', '==', 'material')
    .where('isRead', '==', false).count().get();
  return result.data().count;
}

export function materialPush(target: MaterialTarget, messages: string[], badgeCount: number) {
  const url = new URL('https://builttogether.church/next/school');
  if (target.week >= FIRST_SCHOOL_WEEK) url.searchParams.set('date', target.week);
  url.searchParams.set('inbox', 'materials');
  return {
    title: target.week ? target.week + ' 주일 자료 점검' : '가정예배지 파일명 점검',
    body: messages.join('\n'),
    targetUrl: url.toString(),
    appScope: 'next',
    badgeCount,
  };
}
