import { FIRST_SCHOOL_WEEK, readSchoolPlan, schoolReleased } from './sunday-school-policy.js';
import { preparationBatch, previewTab } from './school-preparation.js';
import { createHash, randomUUID } from 'node:crypto';
import { FieldValue, type Firestore, type Transaction, type QuerySnapshot } from 'firebase-admin/firestore';
import { isGuideTab } from '../../src/lib/schoolGuideAccess.js';
import { getStorage } from 'firebase-admin/storage';
import { verifyApprovedMove, type ReadRequest } from '../../netlify/functions/_shared/mccheyne-drive.mjs';
import { reviewerApproved } from './family-worship-approval.js';
import { MCCHEYNE_AUTHOR_UID, MCCHEYNE_AUTHOR_EMAIL } from '../../netlify/functions/_shared/mccheyne-site-state.mjs';
import { generateSortOrder } from '../../src/lib/sortUtils.ts';
import {
  FOLDER,
  PDF,
  SCHOOL_FOLDER,
  MaterialHold,
  directChild,
  parseWeek,
  tabFromName,
  type Candidate,
  type DriveItem,
} from './sunday-school-materials.js';

const bucketName = 'gen-lang-client-0036445484.firebasestorage.app';
const drive = 'https://www.googleapis.com/drive/v3/files';
const fields = 'id,name,mimeType,description,parents,trashed,md5Checksum,version,createdTime,modifiedTime,size,lastModifyingUser(emailAddress)';
const maxPdfBytes = 20 * 1024 * 1024;

export function schoolDrive(request: ReadRequest) {
  async function meta(id: string): Promise<DriveItem> {
    if (!/^[\w-]{10,200}$/.test(id)) throw new MaterialHold('INVALID_DRIVE_ID');
    const item = await request(drive + '/' + id + '?fields=' + fields);
    if (item.id !== id) throw new MaterialHold('SOURCE_CHANGED');
    return item;
  }
  async function list(parent: string, mime: string): Promise<DriveItem[]> {
    if (!/^[\w-]{10,200}$/.test(parent)) throw new MaterialHold('INVALID_DRIVE_ID');
    const items = new Map<string, DriveItem>();
    let token = '';
    do {
      const q = new URLSearchParams({
        q: "'" + parent + "' in parents and trashed = false and mimeType = '" + mime + "'",
        fields: 'nextPageToken,incompleteSearch,files(' + fields + ')',
        pageSize: '100',
        ...(token ? { pageToken: token } : {}),
      });
      const page = await request(drive + '?' + q);
      if (page.incompleteSearch || !Array.isArray(page.files)) throw Error('INCOMPLETE_LIST');
      for (const file of page.files) items.set(file.id, file);
      token = page.nextPageToken || '';
    } while (token);
    return [...items.values()];
  }
  async function current({ folder, file, tab }: Candidate) {
    // A second folder can appear between the initial scan and the final post.
    const sameDate = folder.name >= FIRST_SCHOOL_WEEK
      ? (await list(SCHOOL_FOLDER, FOLDER)).filter(f => f.name === folder.name && directChild(f, SCHOOL_FOLDER, FOLDER))
      : [await meta(folder.id)];
    if (sameDate.length > 1) throw new MaterialHold('DUPLICATE_DATE_FOLDER');
    const [latest] = sameDate;
    if (
      !latest || latest.id !== folder.id ||
      !directChild(latest, SCHOOL_FOLDER, FOLDER) ||
      latest.name !== folder.name ||
      latest.description !== folder.description ||
      (folder.name >= FIRST_SCHOOL_WEEK && latest.modifiedTime !== folder.modifiedTime)
    )
      throw new MaterialHold('SOURCE_CHANGED');
    const group = (await list(folder.id, PDF)).filter((f) => tabFromName(f.name, folder.name) === tab);
    if (
      group.length !== 1 ||
      !directChild(group[0], folder.id, PDF) ||
      group[0].id !== file.id ||
      group[0].version !== file.version ||
      group[0].name !== file.name ||
      group[0].md5Checksum !== file.md5Checksum
    )
      throw new MaterialHold('SOURCE_CHANGED');
  }
  async function download(file: DriveItem) {
    const size = Number(file.size);
    if (
      !Number.isSafeInteger(size) ||
      size <= 0 ||
      size > maxPdfBytes ||
      !file.version ||
      !/^[a-f0-9]{32}$/i.test(file.md5Checksum || '')
    )
      throw new MaterialHold('INVALID_PDF_METADATA');
    const stream = await request(drive + '/' + file.id + '?alt=media', undefined, { responseType: 'stream' });
    const chunks: Buffer[] = [];
    let length = 0;
    for await (const chunk of stream) {
      length += chunk.length;
      if (length > size) throw new MaterialHold('PDF_CHANGED');
      chunks.push(Buffer.from(chunk));
    }
    const bytes = Buffer.concat(chunks);
    if (
      length !== size ||
      !bytes.subarray(0, 1024).includes(Buffer.from('%PDF-')) ||
      createHash('md5').update(bytes).digest('hex') !== file.md5Checksum!.toLowerCase()
    )
      throw new MaterialHold('INVALID_PDF');
    return bytes;
  }
  // The reviewer approves a PDF by moving it into its Sunday folder or uploading
  // it there, and may replace or rename it later. The folder description is
  // published with every post, so the reviewer must also be its last editor.
  // Otherwise only a move made after every change counts.
  async function approved({ file, folder, tab }: Candidate) {
    const fileTime = Date.parse(file.modifiedTime ?? '');
    const folderTime = Date.parse(folder.modifiedTime ?? '');
    if (!Number.isFinite(fileTime) || !Number.isFinite(folderTime)) return false;
    // Fixed codes only: no file ids, names or accounts.
    const report = (reason: string, changed = '') => console.warn('Sunday school approval', folder.name, tab, reason, changed);
    const editor = folder.lastModifyingUser?.emailAddress;
    if (editor === MCCHEYNE_AUTHOR_EMAIL) {
      return reviewerApproved(request, {
        id: file.id, parents: file.parents ?? [], modifiedTime: new Date(fileTime).toISOString(),
        createdTime: file.createdTime ?? '', lastModifyingUser: file.lastModifyingUser,
      }, { folderId: folder.id, approver: process.env.MCCHEYNE_APPROVER_PERSON ?? '' }, report);
    }
    const after = Math.max(fileTime, folderTime);
    return verifyApprovedMove(request, { id: file.id, modifiedTime: new Date(after).toISOString() }, folder.id, ({ approved, reason }) => {
      if (!approved) report(reason, reason !== 'MODIFIED_NOT_BEFORE_MOVE' ? ''
        : fileTime >= folderTime ? 'FILE' : editor ? 'FOLDER_OTHER_EDITOR' : 'FOLDER_EDITOR_HIDDEN');
    });
  }
  return { meta, list, current, download, approved };
}

type SchoolDrive = ReturnType<typeof schoolDrive>;
type Upload = (path: string, bytes: Buffer, token: string, tab: string, postId: string) => Promise<void>;

function topicCatalog(snapshot: QuerySnapshot) {
  return snapshot.docs.map((doc) => {
    const d = doc.data();
    return {
      id: doc.id,
      name: d.name || doc.id,
      departmentSlug: d.departmentSlug || '',
      isVisible: d.isVisible !== false,
    };
  });
}

async function uploadPdf(path: string, bytes: Buffer, token: string, tab: string, postId: string) {
  try {
    await getStorage()
      .bucket(bucketName)
      .file(path)
      .save(bytes, {
        resumable: false,
        preconditionOpts: { ifGenerationMatch: 0 },
        metadata: {
          contentType: PDF,
          ...(isGuideTab(tab) ? {
            cacheControl: 'private, no-store',
            metadata: { ownerUid: MCCHEYNE_AUTHOR_UID, schoolGuide: tab, schoolGuidePost: postId },
          } : { metadata: { ownerUid: MCCHEYNE_AUTHOR_UID, firebaseStorageDownloadTokens: token } }),
        },
      });
  } catch (e) {
    if (Number((e as { code?: unknown }).code) !== 412) throw e;
  }
}

export function schoolPublisher(db: Firestore, source: SchoolDrive, upload: Upload = uploadPdf,
  preparation?: Pick<ReturnType<typeof preparationBatch>, 'week' | 'stage'>) {
  const catalog = db.collection('next_generation_topics').select('name', 'departmentSlug', 'isVisible');
  const posts = db.collection('posts');
  async function alreadyPosted(tx: Transaction, { week, tab }: Candidate) {
    const fields = ['category', 'nextGenerationTabSlug', 'subCategory', 'nextGenerationWeekKey'];
    const sameTab = (r: FirebaseFirestore.DocumentData) =>
      r.category === 'next_generation' && (r.nextGenerationTabSlug || r.subCategory) === tab;
    if (week.date >= FIRST_SCHOOL_WEEK) fields.push('isPublished', 'isArchived');
    const explicit = await tx.get(posts.where('nextGenerationWeekKey', '==', week.date).select(...fields));
    const matches = explicit.docs.filter((row) => sameTab(row.data()));
    if (week.date >= FIRST_SCHOOL_WEEK) {
      if (matches.length > 1) throw new MaterialHold('EXISTING_WEEK');
      if (matches.some(row => row.get('isPublished') !== true || row.get('isArchived') === true))
        throw new MaterialHold('UNPUBLISHED_CONFLICT');
    }
    if (matches.length) return true;
    // The legacy UI assigns a creation timestamp to its upcoming Sunday in Korea.
    const midnight = Date.parse(week.date + 'T00:00:00+09:00');
    const day = 86400000;
    const legacy = await tx.get(
      posts
        .where('createdAt', '>=', new Date(midnight - 6 * day))
        .where('createdAt', '<', new Date(midnight + day))
        .select(...fields),
    );
    const collision = legacy.docs.some((row) => !row.get('nextGenerationWeekKey') && sameTab(row.data()));
    if (week.date >= FIRST_SCHOOL_WEEK && collision) throw new MaterialHold('EXISTING_WEEK');
    return collision;
  }
  async function publish(candidate: Candidate): Promise<'published' | 'skipped' | 'pending'> {
    const { week, folder, tab, file } = candidate;
    const slot = week.date + '-' + tab;
    const receipt = db.collection('_sunday_school_materials').doc(slot);
    const school = week.date >= FIRST_SCHOOL_WEEK;
    const flag = db.doc('settings/next_generation_flags');
    if (school) {
      if ((await receipt.get()).get('finished')) return 'skipped';
      if (!(await source.approved(candidate))) throw new MaterialHold('APPROVAL_EVIDENCE_REQUIRED');
      const enabled = (await flag.get()).get('sunday_school_2027') === true;
      if (!schoolReleased(week.date, tab, enabled)) {
        if (enabled && preparation?.week === week.date && previewTab(tab)) {
          if (await db.runTransaction(tx => alreadyPosted(tx, candidate))) return 'pending';
          await source.current(candidate);
          const bytes = await source.download(file);
          await source.current(candidate);
          await preparation.stage(week.date, tab, bytes);
        }
        return 'pending';
      }
    }
    const hash = createHash('sha256')
      .update(JSON.stringify([folder.id, week, file.id, file.name, file.version, file.md5Checksum]))
      .digest('hex');
    const reserve = await db.runTransaction(async (tx) => {
      const state = (await tx.get(receipt)).data();
      if (state?.finished) return null;
      if (await alreadyPosted(tx, candidate)) {
        tx.set(receipt, { finished: true, reason: 'EXISTING_POST' });
        return null;
      }
      if (state?.hash === hash && state.token) return state.token as string;
      const token = randomUUID();
      tx.set(receipt, { hash, token });
      return token;
    });
    if (!reserve) return 'skipped';
    await source.current(candidate);
    const bytes = await source.download(file);
    const path =
      'pdfs/materials/sunday-school/' + slot + '/' + createHash('sha256').update(isGuideTab(tab) ? 'private:' + reserve : reserve).digest('hex') + '.pdf';
    await upload(path, bytes, reserve, tab, 'school-' + slot);
    await source.current(candidate);
    const post = posts.doc('school-' + slot);
    return db.runTransaction(async (tx) => {
      const state = (await tx.get(receipt)).data();
      if (state?.finished) return 'skipped';
      if (await alreadyPosted(tx, candidate)) {
        tx.set(receipt, { finished: true, reason: 'EXISTING_POST' });
        return 'skipped';
      }
      if (state?.hash !== hash || state.token !== reserve) throw new MaterialHold('SOURCE_CHANGED');
      const plan = school ? await readSchoolPlan(db, week.date, tx) : undefined;
      if (plan) {
        if (!schoolReleased(week.date, tab, (await tx.get(flag)).get('sunday_school_2027') === true))
          throw new MaterialHold('NOT_RELEASED');
        if (!plan.tabs.includes(tab) || tabFromName(file.name, week.date) !== tab) throw new MaterialHold('INVALID_CLASS');
      }
      // The schedule may supply the title and introduction, so compare all of them.
      const latest = parseWeek(folder, topicCatalog(await tx.get(catalog)), plan);
      if (latest.topicId !== week.topicId || latest.title !== week.title || latest.content !== week.content)
        throw new MaterialHold('TOPIC_CHANGED');
      const author = (await tx.get(db.collection('users').doc(MCCHEYNE_AUTHOR_UID))).data();
      if (author?.email !== MCCHEYNE_AUTHOR_EMAIL || author.role !== 'admin' || !author.displayName)
        throw Error('AUTHOR_NOT_CONFIGURED');
      const at = FieldValue.serverTimestamp();
      const long = Buffer.byteLength(week.content) > 1400;
      tx.create(post, {
        title: week.title,
        content: long ? week.content.slice(0, 400) : week.content,
        ...(long ? { isLongContent: true, fullContentLength: week.content.length } : {}),
        category: 'next_generation',
        subCategory: tab,
        nextGenerationTabSlug: tab,
        nextGenerationDepartmentSlug: 'elementary',
        nextGenerationWeekKey: week.date,
        nextGenerationTopicId: week.topicId,
        isArchived: false,
        isPublished: true,
        authorId: MCCHEYNE_AUTHOR_UID,
        authorName: author.displayName,
        sortOrder: generateSortOrder(week.title),
        commentCount: 0,
        viewCount: 0,
        attachmentCount: 1,
        createdAt: at,
        updatedAt: at,
      });
      if (long) {
        for (let offset = 0; offset < week.content.length; offset += 10000) {
          const index = offset / 10000;
          tx.create(db.collection('post_contents').doc(post.id + '_' + index), {
            postId: post.id,
            index,
            content: week.content.slice(offset, offset + 10000),
            createdAt: at,
          });
        }
      }
      const url =
        'https://firebasestorage.googleapis.com/v0/b/' +
        bucketName +
        '/o/' +
        encodeURIComponent(path) +
        (isGuideTab(tab) ? '' : '?alt=media&token=' + reserve);
      const attachment = { name: file.name, url, type: 'pdf', contentType: PDF, size: bytes.length, storagePath: path };
      tx.create(db.collection('next_generation_post_files').doc(post.id), {
        postId: post.id,
        pdfUrl: url,
        pdfName: file.name,
        pdfBase64: 'material-attachments:' + JSON.stringify([attachment]),
        updatedAt: at,
      });
      tx.set(receipt, { finished: true, reason: 'PUBLISHED', hash, postId: post.id, sourceId: file.id, updatedAt: at });
      return 'published';
    });
  }
  return { publish, plan: (date: string) => readSchoolPlan(db, date), topics: async () => topicCatalog(await catalog.get()) };
}

export function scheduledSchoolPublisher(db: Firestore, source: SchoolDrive) {
  const preparation = preparationBatch(db, bucketName);
  return { ...schoolPublisher(db, source, uploadPdf, preparation), commit: preparation.commit };
}
