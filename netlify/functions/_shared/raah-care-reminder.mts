import { getAuth } from 'firebase-admin/auth';
import { FieldValue } from 'firebase-admin/firestore';
import { getActiveTokensForUserIds, getAppDb, initializeFirebaseAdmin, sendMulticastInChunks } from './firebase-admin.mjs';
import { MCCHEYNE_AUTHOR_EMAIL, MCCHEYNE_AUTHOR_UID } from './mccheyne-site-state.mjs';
import { hasActiveRaahPastorGrant, RAAH_WORKSPACE_ID } from './raah-access.mjs';
import { isCommunionEnabled, upstream } from './raah-rpc.mjs';

const recipient = MCCHEYNE_AUTHOR_UID;
const entryPath = '/raah?view=care-due';

async function hasDueCare(date: string) {
  const query = new URLSearchParams({
    select: 'due_on', workspace_id: 'eq.' + RAAH_WORKSPACE_ID,
    assignee_uid: 'eq.' + recipient, due_on: 'eq.' + date, status: 'in.(open,deferred)', limit: '1',
  });
  const result = await upstream('raah_care_tasks?' + query);
  if (result.response || !Array.isArray(result.data)) throw Error('CARE_LOOKUP_UNAVAILABLE');
  return result.data.some((row) => row?.due_on === date);
}

async function eligiblePastor() {
  const user = await getAuth().getUser(recipient);
  if (user.disabled || !user.emailVerified || user.email !== MCCHEYNE_AUTHOR_EMAIL) return false;
  return hasActiveRaahPastorGrant(recipient);
}

async function sendReminder(date: string) {
  const db = getAppDb();
  const ref = db.collection('_raah_care_reminders').doc(date);
  if ((await ref.get()).exists) return;
  const tokens = await getActiveTokensForUserIds([recipient]);
  if (!tokens.length) throw Error('REMINDER_DEVICE_UNAVAILABLE');
  // Claim the day before contacting FCM. An ambiguous send cannot be safely repeated.
  const claimed = await db.runTransaction(async (tx) => {
    if ((await tx.get(ref)).exists) return false;
    tx.create(ref, { status: 'sending' });
    return true;
  });
  if (!claimed) return;
  try {
    const result = await sendMulticastInChunks({
      notification: { title: '라아', body: '오늘 라아에서 확인할 돌봄 일정이 있습니다.' },
      data: { url: entryPath },
      webpush: {
        headers: { TTL: '43200' },
        notification: { tag: 'raah-care-' + date },
        fcmOptions: { link: 'https://builttogether.church' + entryPath },
      },
    }, tokens);
    if (result.failureCount || !result.successCount) throw Error('DELIVERY_INCOMPLETE');
    await ref.update({ status: 'sent', sentAt: FieldValue.serverTimestamp() });
  } catch {
    await ref.update({ status: 'needs_review' });
    throw Error('REMINDER_DELIVERY_UNCERTAIN');
  }
}

export async function checkDueCare(scheduleTime: string, now = new Date()) {
  if (!isCommunionEnabled()) return;
  const inSeoul = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
  const date = inSeoul(new Date(scheduleTime));
  if (date !== inSeoul(now)) return;
  if (!initializeFirebaseAdmin()) throw Error('AUTH_UNAVAILABLE');
  if (!await eligiblePastor() || !await hasDueCare(date)) return;
  // An operator's off-schedule smoke check can exercise the read path without sending.
  const slot = new Date(scheduleTime).toLocaleTimeString('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit' });
  if (slot === '10:00') await sendReminder(date);
}
