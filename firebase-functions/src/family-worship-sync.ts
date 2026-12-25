import { FIRST_SCHOOL_WEEK, familyEligible, koreaDay } from './sunday-school-policy.js';
import { familyApproved, type FamilySource } from './family-worship-approval.js';
import { recordAutomationStatus } from './automation-status.js';
import { createHash, randomUUID } from 'node:crypto';
import { FieldValue, type Firestore, type Transaction } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { getAppDb, initializeFirebaseAdmin } from '../../netlify/functions/_shared/firebase-admin.mjs';
import {
  googleReadRequest,
  type ReadRequest,
} from '../../netlify/functions/_shared/mccheyne-drive.mjs';
import { MCCHEYNE_AUTHOR_EMAIL, MCCHEYNE_AUTHOR_UID } from '../../netlify/functions/_shared/mccheyne-site-state.mjs';
import { generateSortOrder } from '../../src/lib/sortUtils.ts';
import { applySyncConfiguration, runtimeAccount } from './mccheyne-sync.js';
import { FAMILY_CHECK, type FamilyIssue, GuideHold, PDF_LIMIT, REVIEW_FOLDER, currentGuideForWeek, hymnLink, readGuide, sundayFromName } from './family-worship-guide.js';

const bucketName = 'gen-lang-client-0036445484.firebasestorage.app';
const drive = 'https://www.googleapis.com/drive/v3/files';
const fields = 'id,name,parents,mimeType,trashed,description,size,version,md5Checksum,modifiedTime,createdTime,lastModifyingUser(emailAddress)';
const resource = 'family_worship';
type File = FamilySource & {
  name: string;
  mimeType: string;
  trashed: boolean;
  description?: string;
  size: string;
  version: string;
  md5Checksum: string;
};

async function listPdfs(request: ReadRequest) {
  const folder = await request(drive + '/' + REVIEW_FOLDER + '?fields=id,mimeType,trashed');
  if (
    folder.id !== REVIEW_FOLDER ||
    folder.trashed !== false ||
    folder.mimeType !== 'application/vnd.google-apps.folder'
  )
    throw Error('FOLDER_UNAVAILABLE');
  const files = new Map<string, File>();
  let pageToken = '';
  do {
    const query = new URLSearchParams({
      q: "'" + REVIEW_FOLDER + "' in parents and trashed = false and mimeType = 'application/pdf'",
      fields: 'incompleteSearch,nextPageToken,files(' + fields + ')',
      pageSize: '100',
      ...(pageToken ? { pageToken } : {}),
    });
    const page = await request(drive + '?' + query);
    if (page.incompleteSearch || !Array.isArray(page.files)) throw Error('INCOMPLETE_LIST');
    for (const file of page.files) files.set(file.id, file);
    pageToken = page.nextPageToken || '';
  } while (pageToken);
  return [...files.values()];
}

function assertPdf(file: File) {
  if (
    !/^[\w-]{10,200}$/.test(file.id) ||
    file.trashed !== false ||
    file.mimeType !== 'application/pdf' ||
    file.parents?.length !== 1 ||
    file.parents[0] !== REVIEW_FOLDER
  )
    throw new GuideHold('OUTSIDE_APPROVED_FOLDER');
  if (
    !file.version ||
    !/^[a-f0-9]{32}$/i.test(file.md5Checksum) ||
    !Number.isFinite(Date.parse(file.modifiedTime)) ||
    !/^\d+$/.test(file.size) ||
    +file.size <= 0 ||
    +file.size > PDF_LIMIT
  )
    throw new GuideHold('INVALID_PDF_METADATA');
}

function signature(file: File) {
  assertPdf(file);
  return createHash('sha256')
    .update(JSON.stringify([file.id, file.name, file.version, file.modifiedTime, file.md5Checksum, file.description]))
    .digest('hex');
}

async function readPdf(request: ReadRequest, file: File) {
  const stream = await request(drive + '/' + file.id + '?alt=media', undefined, { responseType: 'stream' });
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of stream) {
    length += chunk.length;
    if (length > +file.size || length > PDF_LIMIT) throw new GuideHold('PDF_SIZE_CHANGED');
    chunks.push(Buffer.from(chunk));
  }
  const bytes = Buffer.concat(chunks);
  if (bytes.length !== +file.size || createHash('md5').update(bytes).digest('hex') !== file.md5Checksum.toLowerCase())
    throw new GuideHold('PDF_CHANGED');
  return bytes;
}

async function checkWeek(tx: Transaction, db: Firestore, week: string, title: string) {
  // Older manually posted guides may carry only a subcategory or a title/date.
  const posts = db.collection('posts');
  const fields = ['category', 'title', 'nextGenerationWeekKey', 'createdAt', 'isPublished', 'isArchived'];
  const found = new Set<string>();
  for (const field of ['subCategory', 'nextGenerationTabSlug']) {
    const docs = await tx.get(
      posts.where(field, '==', resource).select(...fields),
    );
    for (const doc of docs.docs) {
      const post = doc.data();
      const year =
        post.nextGenerationWeekKey?.slice(0, 4) ||
        post.createdAt?.toDate?.().toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' }).slice(0, 4);
      if (
        post.category === 'next_generation' &&
        (post.nextGenerationWeekKey === week || (post.title === title && year === week.slice(0, 4)))
      ) {
        if (week < FIRST_SCHOOL_WEEK) throw new GuideHold('EXISTING_WEEK');
        if (post.isPublished !== true || post.isArchived === true) throw new GuideHold('UNPUBLISHED_CONFLICT');
        found.add(doc.id);
        if (post.nextGenerationWeekKey !== week || found.size > 1) throw new GuideHold('EXISTING_WEEK');
      }
    }
  }
  return found.size === 1;
}

async function publish(request: ReadRequest, db: Firestore, file: File, week: string) {
  const fingerprint = signature(file);
  const receipt = db.collection('_family_worship_sources').doc(file.id);
  if ((await receipt.get()).get('published')) return 'skipped';
  const expectedTitle = week.split('-').slice(1).map(Number);
  if (week >= FIRST_SCHOOL_WEEK && await db.runTransaction(tx =>
    checkWeek(tx, db, week, expectedTitle[0] + '월 ' + expectedTitle[1] + '일 주간 가정예배교안')))
    return 'skipped';
  const video = hymnLink(file.description || '');
  if (!(await familyApproved(request, file, week, process.env.MCCHEYNE_APPROVER_PERSON ?? '',
    code => console.warn('Family worship approval', week, code))))
    throw new GuideHold('APPROVAL_EVIDENCE_REQUIRED');
  const assertCurrent = async (checkDuplicates = false) => {
    const current: File = checkDuplicates
      ? currentGuideForWeek(await listPdfs(request), week, file.id)
      : await request(drive + '/' + file.id + '?fields=' + fields);
    if (signature(current) !== fingerprint) throw new GuideHold('SOURCE_CHANGED');
  };
  const bytes = await readPdf(request, file);
  const guide = await readGuide(bytes, week);
  await assertCurrent();
  const token = await db.runTransaction(async (tx) => {
    const previous = (await tx.get(receipt)).data();
    if (previous?.published) return null;
    if (await checkWeek(tx, db, week, guide.title)) return null;
    if (previous?.fingerprint === fingerprint && previous.uploadToken) return previous.uploadToken as string;
    const uploadToken = randomUUID();
    tx.set(receipt, { fingerprint, week, uploadToken });
    return uploadToken;
  });
  if (!token) return 'skipped';
  // A retry reuses its private download token and may only create the object.
  const path = 'pdfs/materials/family-worship/' + fingerprint + '.pdf';
  const object = getStorage().bucket(bucketName).file(path);
  try {
    await object.save(bytes, {
      resumable: false,
      preconditionOpts: { ifGenerationMatch: 0 },
      metadata: {
        contentType: 'application/pdf',
        metadata: { firebaseStorageDownloadTokens: token, ownerUid: MCCHEYNE_AUTHOR_UID },
      },
    });
  } catch (error) {
    if (Number((error as { code?: unknown }).code) !== 412) throw error;
  }
  await assertCurrent(true);
  const url =
    'https://firebasestorage.googleapis.com/v0/b/' +
    bucketName +
    '/o/' +
    encodeURIComponent(path) +
    '?alt=media&token=' +
    token;
  const post = db.collection('posts').doc('family-worship-' + week);
  return db.runTransaction(async (tx) => {
    const previous = (await tx.get(receipt)).data();
    if (previous?.published) return 'skipped';
    if (previous?.uploadToken !== token || previous.fingerprint !== fingerprint) throw new GuideHold('SOURCE_CHANGED');
    if (await checkWeek(tx, db, week, guide.title)) return 'skipped';
    const author = (await tx.get(db.collection('users').doc(MCCHEYNE_AUTHOR_UID))).data();
    if (author?.email !== MCCHEYNE_AUTHOR_EMAIL || author.role !== 'admin' || !author.displayName)
      throw Error('AUTHOR_NOT_CONFIGURED');
    const at = FieldValue.serverTimestamp();
    tx.create(post, {
      ...guide,
      category: 'next_generation',
      subCategory: resource,
      nextGenerationTabSlug: resource,
      nextGenerationDepartmentSlug: 'elementary',
      nextGenerationWeekKey: week,
      isArchived: false,
      isPublished: true,
      sortOrder: generateSortOrder(guide.title),
      authorId: MCCHEYNE_AUTHOR_UID,
      authorName: author.displayName,
      commentCount: 0,
      viewCount: 0,
      youtubeUrl: video,
      attachmentCount: 1,
      createdAt: at,
      updatedAt: at,
    });
    const attachment = {
      name: file.name,
      url,
      type: 'pdf',
      contentType: 'application/pdf',
      size: bytes.length,
      storagePath: path,
    };
    tx.create(db.collection('next_generation_post_files').doc(post.id), {
      postId: post.id,
      updatedAt: at,
      pdfUrl: url,
      pdfName: file.name,
      pdfBase64: 'material-attachments:' + JSON.stringify([attachment]),
    });
    tx.set(receipt, { published: true, week, postId: post.id, fingerprint, updatedAt: at });
    return 'published';
  });
}

export const familyWorshipApprovedSync = onSchedule(
  {
    region: 'asia-northeast1',
    schedule: '15 5 * * *',
    timeZone: 'Asia/Seoul',
    serviceAccount: runtimeAccount,
    timeoutSeconds: 540,
    memory: '512MiB',
    maxInstances: 1,
    concurrency: 1,
    retryCount: 0,
  },
  async () => {
    let failed: boolean;
    try {
      applySyncConfiguration();
      if (!initializeFirebaseAdmin()) throw Error('FIREBASE_NOT_CONFIGURED');
      const request = googleReadRequest();
      const db = getAppDb();
      const files = await listPdfs(request);
      const today = koreaDay();
      const activeWeeks = new Set<string>();
      const weeks = new Map<string, File[]>();
      const counts = { listed: files.length, published: 0, skipped: 0, future: 0, held: 0, failed: 0 };
      let reason: string | undefined;
      let problemWeek: string | undefined;
      const issues: FamilyIssue[] = [];
      function report(error: unknown, week?: string) {
        issues.push({ week: week ?? null, code: error instanceof GuideHold ? error.message : 'PROCESSING_FAILED' });
        if (!reason || !(error instanceof GuideHold)) {
          reason = error instanceof GuideHold ? error.message : 'PROCESSING_FAILED';
          problemWeek = week;
        }
        if (error instanceof GuideHold) {
          counts.held++;
          console.warn('Family worship guide held', error.message);
        } else {
          counts.failed++;
          console.error('Family worship guide processing failed');
        }
      }
      for (const file of files) {
        try {
          const week = sundayFromName(file.name);
          if (!familyEligible(week, today)) {
            activeWeeks.add(week);
            counts.future++;
            continue;
          }
          const group = weeks.get(week) || [];
          group.push(file);
          weeks.set(week, group);
        } catch (error) {
          report(error);
        }
      }
      for (const [week, group] of [...weeks].sort(([a], [b]) => a.localeCompare(b))) {
        try {
          if (group.length !== 1) throw new GuideHold('MULTIPLE_PDFS_FOR_WEEK');
          const status = await publish(request, db, group[0], week);
          if (status === 'published') {
            activeWeeks.add(week);
            counts.published++;
          }
          else counts.skipped++;
        } catch (error) {
          report(error, week);
        }
      }
      await db.doc(FAMILY_CHECK).set({ checkedAt: new Date().toISOString(), issues });
      const targets = activeWeeks.size ? activeWeeks : new Set(weeks.keys());
      await recordAutomationStatus('familyWorship', {
        status: counts.failed ? 'error' : counts.held || counts.future ? 'pending' : 'ok',
        success: counts.published, skipped: counts.skipped, held: counts.held, failed: counts.failed, pending: counts.future,
        weekKey: problemWeek ?? (targets.size === 1 ? [...targets][0] : undefined),
        reason: reason ?? (counts.future ? 'NOT_RELEASED' : undefined),
      });
      console.info('Family worship daily sync', counts);
      failed = counts.failed > 0;
    } catch (error) {
      await recordAutomationStatus('familyWorship', { status: 'error', failed: 1, reason: 'CHECK_FAILED' });
      throw error;
    }
    if (failed) throw Error('FAMILY_WORSHIP_SYNC_INCOMPLETE');
  },
);
