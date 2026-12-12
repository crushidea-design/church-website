import type { Firestore } from 'firebase-admin/firestore';
import { FieldValue } from 'firebase-admin/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { buildNotificationMessage, getActiveTokensForUserIds, getAppDb, initializeFirebaseAdmin, sendMulticastInChunks } from '../../netlify/functions/_shared/firebase-admin.mjs';
import { googleReadRequest } from '../../netlify/functions/_shared/mccheyne-drive.mjs';
import { MCCHEYNE_AUTHOR_UID } from '../../netlify/functions/_shared/mccheyne-site-state.mjs';
import { DEFAULT_SCHOOL_CURRICULUM } from '../../src/features/sunday-school/seedData.ts';
import { SCHOOL_CURRICULUM_COLLECTION } from '../../src/features/sunday-school/types.ts';
import { REVIEW_FOLDER } from './family-worship-guide.js';
import { applySyncConfiguration, runtimeAccount } from './mccheyne-sync.js';
import { directChild, FOLDER, PDF, SCHOOL_FOLDER, SCHOOL_CHECK, type SchoolIssue } from './sunday-school-materials.js';
import { schoolDrive } from './sunday-school-publisher.js';
import { materialChecks, materialNotices, missingFamilyMaterials, missingSchoolMaterials, type MaterialTarget as Target, type Notice } from './weekly-material-check.js';

const dayMs = 86400000;

async function publishedTabs(db: Firestore, { week, kind }: Target) {
  const posts = db.collection('posts');
  const fields = ['category', 'isPublished', 'isArchived', 'subCategory', 'nextGenerationTabSlug', 'nextGenerationWeekKey', 'createdAt'];
  const [, month, day] = week.split('-').map(Number);
  const midnight = Date.parse(week + 'T00:00:00+09:00');
  const legacy = kind === 'family'
    ? posts.where('title', '==', month + '월 ' + day + '일 주간 가정예배교안')
    : posts.where('createdAt', '>=', new Date(midnight - 6 * dayMs)).where('createdAt', '<', new Date(midnight + dayMs));
  const [explicit, older] = await Promise.all([
    posts.where('nextGenerationWeekKey', '==', week).select(...fields).get(), legacy.select(...fields).get(),
  ]);
  const tabs = new Set<string>();
  for (const row of [...explicit.docs, ...older.docs]) {
    const p = row.data();
    if (p.category !== 'next_generation' || p.isPublished !== true || p.isArchived === true) continue;
    if (p.nextGenerationWeekKey && p.nextGenerationWeekKey !== week) continue;
    if (!p.nextGenerationWeekKey && kind === 'family' &&
        p.createdAt?.toDate?.().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' }).slice(0, 4) !== week.slice(0, 4)) continue;
    tabs.add(p.nextGenerationTabSlug || p.subCategory);
  }
  return tabs;
}

async function schoolHoliday(db: Firestore, week: string) {
  const curriculum = db.collection(SCHOOL_CURRICULUM_COLLECTION);
  const entry = await curriculum.where('date', '==', week).select('kind').get();
  if (!entry.empty) return entry.docs.some((doc) => doc.get('kind') === 'holiday');
  if (!DEFAULT_SCHOOL_CURRICULUM.some((item) => item.date === week && item.kind === 'holiday')) return false;
  return (await curriculum.orderBy('date').limit(1).select('date').get()).empty;
}

async function missing(target: Target, posted: Set<string>) {
  const { kind, week } = target;
  if (kind === 'family' && posted.has('family_worship')) return [];
  if (kind === 'school' && !missingSchoolMaterials(posted, []).length) return [];
  const drive = schoolDrive(googleReadRequest());
  const parent = kind === 'school' ? SCHOOL_FOLDER : REVIEW_FOLDER;
  const root = await drive.meta(parent);
  if (root.trashed !== false || root.mimeType !== FOLDER) throw Error('MATERIAL_FOLDER_UNAVAILABLE');
  if (kind === 'family') {
    const files = await drive.list(parent, PDF);
    return missingFamilyMaterials(week, files.filter((file) => directChild(file, parent, PDF)));
  }
  const folders = (await drive.list(parent, FOLDER)).filter((folder) => directChild(folder, parent, FOLDER) && folder.name === week);
  if (folders.length > 1) return ['중복된 ' + week + ' 날짜 폴더 정리'];
  const folder = folders[0];
  const files = folder ? (await drive.list(folder.id, PDF)).filter((file) => directChild(file, folder.id, PDF)) : [];
  return missingSchoolMaterials(posted, files.map((file) => file.name));
}

async function notify(db: Firestore, target: Target, notices: Notice[]) {
  const receipts = db.collection('_weekly_material_alerts');
  const messages = new Map(notices.map(({ id, message }) => [id, message]));
  const refs = [...messages.keys()].map((id) => receipts.doc(id));
  if ((await db.getAll(...refs)).every((doc) => doc.exists)) return;
  const tokens = await getActiveTokensForUserIds([MCCHEYNE_AUTHOR_UID]);
  if (!tokens.length) throw Error('PASTOR_PUSH_NOT_REGISTERED');
  // Claim before contacting FCM. An uncertain delivery must not be blindly repeated.
  const claimed = await db.runTransaction(async (tx) => {
    const pending = (await tx.getAll(...refs)).filter((doc) => !doc.exists);
    for (const doc of pending) tx.create(doc.ref, { status: 'sending', startedAt: FieldValue.serverTimestamp() });
    return pending;
  });
  if (!claimed.length) return;
  async function finish(status: 'sent' | 'needs_review') {
    const batch = db.batch();
    for (const doc of claimed) batch.update(doc.ref, {
      status, ...(status === 'sent' ? { sentAt: FieldValue.serverTimestamp() } : {}),
    });
    await batch.commit();
  }
  try {
    const message = buildNotificationMessage({
      title: target.week + ' 주일 자료 점검',
      body: claimed.map((doc) => messages.get(doc.id)).join('\n'),
      targetUrl: 'https://builttogether.church/next/school',
    });
    const sent = await sendMulticastInChunks(message, tokens);
    if (sent.failureCount || !sent.successCount) throw Error('DELIVERY_INCOMPLETE');
    await finish('sent');
  } catch {
    await finish('needs_review');
    throw Error('MATERIAL_PUSH_NEEDS_REVIEW');
  }
}

export const weeklyMaterialMissingAlert = onSchedule({
  schedule: '0 10 * * *', timeZone: 'Asia/Seoul', region: 'asia-northeast1',
  serviceAccount: runtimeAccount, timeoutSeconds: 180, maxInstances: 1, concurrency: 1,
  retryCount: 2, minBackoffSeconds: 60, maxRetrySeconds: 600,
}, async (event) => {
  applySyncConfiguration();
  if (!initializeFirebaseAdmin()) throw Error('FIREBASE_NOT_CONFIGURED');
  const db = getAppDb();
  const snapshot = (await db.doc(SCHOOL_CHECK).get()).data() as { checkedAt: string; issues: SchoolIssue[] } | undefined;
  const checks = materialChecks(event.scheduleTime, snapshot);
  let failed = false;
  for (const { target, regular, issues } of checks) {
    try {
      if (target.kind === 'school' && await schoolHoliday(db, target.week)) continue;
      const posted = await publishedTabs(db, target);
      const items = regular ? await missing(target, posted) : [];
      const notices = materialNotices(target, items, issues, posted);
      if (notices.length) await notify(db, target, notices);
      console.info('Weekly material check', target.kind, target.week, notices.length);
    } catch (error) {
      failed = true;
      console.error('Material check failed', target.kind, target.week, error instanceof Error ? error.name : 'Error');
    }
  }
  if (failed) throw Error('MATERIAL_CHECK_INCOMPLETE');
});
