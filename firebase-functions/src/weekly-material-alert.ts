import { FIRST_SCHOOL_WEEK, LEGACY_TABS, readSchoolPlan, koreaDay, type Tab } from './sunday-school-policy.js';
import { materialPush, stageMaterialNotices, unreadMaterials } from './material-inbox.js';
import { recordAutomationStatus } from './automation-status.js';
import type { Firestore } from 'firebase-admin/firestore';
import { FieldValue } from 'firebase-admin/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { buildNotificationMessage, getActiveTokensForUserIds, getAppDb, initializeFirebaseAdmin, sendMulticastInChunks } from '../../netlify/functions/_shared/firebase-admin.mjs';
import { googleReadRequest } from '../../netlify/functions/_shared/mccheyne-drive.mjs';
import { MCCHEYNE_AUTHOR_UID } from '../../netlify/functions/_shared/mccheyne-site-state.mjs';
import { DEFAULT_SCHOOL_CURRICULUM } from '../../src/features/sunday-school/seedData.ts';
import { SCHOOL_CURRICULUM_COLLECTION } from '../../src/features/sunday-school/types.ts';
import { FAMILY_CHECK, type FamilyIssue, REVIEW_FOLDER } from './family-worship-guide.js';
import { applySyncConfiguration, runtimeAccount } from './mccheyne-sync.js';
import { directChild, FOLDER, PDF, SCHOOL_FOLDER, SCHOOL_CHECK, type SchoolIssue } from './sunday-school-materials.js';
import { schoolDrive } from './sunday-school-publisher.js';
import { finalNotices, hasPublishedMaterial, inspectNoticeReceipts, materialChecks, materialNotices, missingFamilyMaterials, missingSchoolMaterials, type MaterialTarget as Target, type Notice } from './weekly-material-check.js';

const dayMs = 86400000;

async function publishedTabs(db: Firestore, { week, kind }: Target) {
  const posts = db.collection('posts');
  const fields = ['category', 'isPublished', 'isArchived', 'subCategory', 'nextGenerationTabSlug', 'nextGenerationWeekKey', 'createdAt'];
  if (week >= FIRST_SCHOOL_WEEK) {
    const postsForWeek = await posts.where('nextGenerationWeekKey', '==', week).select(...fields, 'youtubeUrl').get();
    const published = new Set<string>();
    const seen = new Set<string>();
    for (const row of postsForWeek.docs) {
      const data = row.data();
      const tab = data.nextGenerationTabSlug || data.subCategory;
      if (data.category !== 'next_generation' || data.isPublished !== true || data.isArchived === true ||
          !tab || (tab === 'family_worship') !== (kind === 'family')) continue;
      if (seen.has(tab)) {
        published.delete(tab);
        continue;
      }
      seen.add(tab);
      const file = await db.collection('next_generation_post_files').doc(row.id).get();
      if (hasPublishedMaterial(week, data, kind === 'family', file.get('pdfUrl'))) published.add(tab);
    }
    return published;
  }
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

async function missing(target: Target, posted: Set<string>, expected: readonly Tab[], verifyPublished: boolean) {
  const { kind, week } = target;
  if (kind === 'family' && posted.has('family_worship')) return [];
  const absent = missingSchoolMaterials(posted, [], expected, week);
  if (verifyPublished) return kind === 'family' ? ['가정예배교안 PDF와 찬송 링크'] : absent;
  if (kind === 'school' && !absent.length) return [];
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
  return missingSchoolMaterials(posted, files.map((file) => file.name), expected, week);
}

async function notify(db: Firestore, target: Target, notices: Notice[]) {
  const messages = new Map(notices.map(({ id, message }) => [id, message]));
  const initial = await stageMaterialNotices(db, target, notices);
  const refs = initial.pending.map(doc => doc.ref);
  if (!initial.pending.length) return { sent: 0, needsReview: initial.needsReview };
  const tokens = await getActiveTokensForUserIds([MCCHEYNE_AUTHOR_UID]);
  if (!tokens.length) throw Error('PASTOR_PUSH_NOT_REGISTERED');
  const badgeCount = await unreadMaterials(db);
  if (!badgeCount) return { sent: 0, needsReview: initial.needsReview };
  // Claim before contacting FCM. An uncertain delivery must not be blindly repeated.
  const { pending: claimed, needsReview: claimNeedsReview } = await db.runTransaction(async (tx) => {
    const state = inspectNoticeReceipts(await tx.getAll(...refs));
    for (const doc of state.pending) tx.create(doc.ref, { status: 'sending', startedAt: FieldValue.serverTimestamp() });
    return state;
  });
  const needsReview = initial.needsReview || claimNeedsReview;
  if (!claimed.length) return { sent: 0, needsReview };
  async function finish(status: 'sent' | 'needs_review') {
    const batch = db.batch();
    for (const doc of claimed) batch.update(doc.ref, {
      status, ...(status === 'sent' ? { sentAt: FieldValue.serverTimestamp() } : {}),
    });
    await batch.commit();
  }
  try {
    const message = buildNotificationMessage(materialPush(
      target, claimed.map(doc => messages.get(doc.id)!), badgeCount,
    ));
    const sent = await sendMulticastInChunks(message, tokens);
    if (sent.failureCount || !sent.successCount) throw Error('DELIVERY_INCOMPLETE');
    await finish('sent');
    return { sent: 1, needsReview };
  } catch {
    await finish('needs_review');
    return { sent: 0, needsReview: true };
  }
}

export const weeklyMaterialMissingAlert = onSchedule({
  schedule: '0 10 * * *', timeZone: 'Asia/Seoul', region: 'asia-northeast1',
  serviceAccount: runtimeAccount, timeoutSeconds: 180, maxInstances: 1, concurrency: 1,
  retryCount: 2, minBackoffSeconds: 60, maxRetrySeconds: 600,
}, async (event) => {
  let failed = 0, pending = 0, sent = 0, success = 0;
  let reason: string | undefined;
  let reviewWeek: string | undefined;
  let weekKey: string | undefined;
  try {
    applySyncConfiguration();
    if (!initializeFirebaseAdmin()) throw Error('FIREBASE_NOT_CONFIGURED');
    const db = getAppDb();
    const snapshot = (await db.doc(SCHOOL_CHECK).get()).data() as { checkedAt: string; issues: SchoolIssue[] } | undefined;
    const family = (await db.doc(FAMILY_CHECK).get()).data() as { checkedAt: string; issues: FamilyIssue[] } | undefined;
    const checks = materialChecks(event.scheduleTime, snapshot, family);
    if (new Set(checks.map(({ target }) => target.week)).size === 1) weekKey = checks[0].target.week;
    for (const { target, regular, issues, final } of checks) {
      try {
        const { kind, week } = target;
        let expected: readonly Tab[] = LEGACY_TABS;
        if (kind === 'school') {
          if (week >= FIRST_SCHOOL_WEEK) {
            expected = (await readSchoolPlan(db, week)).tabs;
            if (!expected.length) continue;
          } else if (await schoolHoliday(db, week)) continue;
        }
        const verifyPublished = week >= FIRST_SCHOOL_WEEK && week < koreaDay(new Date(event.scheduleTime));
        const posted = week ? await publishedTabs(db, target) : new Set<string>();
        const items = regular && !(kind === 'family' && issues.length) ? await missing(target, posted, expected, verifyPublished) : [];
        const found = materialNotices(target, items, issues, posted, expected, verifyPublished);
        const notices = final ? finalNotices(found) : found;
        if (notices.length) {
          pending += notices.length;
          reason ??= items.length ? (verifyPublished ? 'PUBLICATION_UNCONFIRMED' : 'MISSING_MATERIAL') : issues[0]?.code;
          const delivery = await notify(db, target, notices);
          sent += delivery.sent;
          if (delivery.needsReview) {
            reviewWeek ??= week;
            failed++;
            continue;
          }
        }
        success++;
        console.info('Weekly material check', kind, week, notices.length);
      } catch (error) {
        failed++;
        console.error('Material check failed', target.kind, target.week, error instanceof Error ? error.name : 'Error');
      }
    }
  } catch {
    failed++;
  }
  await recordAutomationStatus('missingAlert', {
    weekKey: reviewWeek ?? weekKey, success, pending, failed, sent,
    reason: reviewWeek ? 'MATERIAL_PUSH_NEEDS_REVIEW' : failed ? 'CHECK_FAILED' : reason,
    status: failed ? 'error' : pending ? 'pending' : success ? 'ok' : 'skipped',
  });
  if (failed) throw Error('MATERIAL_CHECK_INCOMPLETE');
});
