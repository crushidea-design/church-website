import { randomUUID } from 'node:crypto';
import { getStorage } from 'firebase-admin/storage';
import {
  getAppDb, initializeFirebaseAdmin, isVerifiedOwner, jsonResponse, verifyRequestUser,
} from '../../netlify/functions/_shared/firebase-admin.mjs';
import { canReadGuide, isGuidePost, isGuideTab } from '../../src/lib/schoolGuideAccess.js';

const bucket = 'gen-lang-client-0036445484.firebasestorage.app';
const uploadPath = '/api/school/guide-upload';
const listPath = '/api/school/materials';
export const config = { path: [listPath, uploadPath, '/api/school/guide-file'] };

function result(data: unknown, status = 200) {
  const response = jsonResponse(data, status);
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

async function access(req: Request) {
  if (!req.headers.has('authorization')) return { uid: '', manager: false, member: null };
  const user = await verifyRequestUser(req).catch(() => null);
  if (!user?.uid || user.uid.includes('/')) return null;
  if (isVerifiedOwner(user)) return { uid: user.uid, manager: true, member: null };
  const db = getAppDb();
  const [profile, school] = await Promise.all([
    db.collection('users').doc(user.uid).get(), db.collection('next_generation_members').doc(user.uid).get(),
  ]);
  const member = school.data();
  return {
    uid: user.uid,
    manager: profile.data()?.role === 'admin' || (member?.role === 'member' && member.isNextGenerationAdmin === true),
    member,
  };
}

type Viewer = NonNullable<Awaited<ReturnType<typeof access>>>;

// A Firestore list cannot safely return mixed public and teacher documents.
// Keep the existing index and latest-300 window, projecting only library fields.
async function library(url: URL, viewer: Viewer) {
  // The profile's old cross-category author query could also contain guides.
  if (url.searchParams.get('scope') === 'mine') {
    if (!viewer.uid) return result({ code: 'AUTH_REQUIRED' }, 401);
    const own = await getAppDb().collection('posts').where('isPublished', '==', true)
      .where('authorId', '==', viewer.uid).orderBy('createdAt', 'desc').limit(20)
      .select('title', 'category', 'commentCount', 'subCategory', 'nextGenerationTabSlug', 'createdAt').get();
    return result({ posts: own.docs.flatMap(doc => {
      const p = doc.data();
      if (!canReadGuide(p, viewer.member, viewer.manager)) return [];
      return [{ ...p, id: doc.id, createdAt: p.createdAt?.toMillis?.() ?? null }];
    }) });
  }
  const tabs = new Set(url.searchParams.getAll('tab').filter(tab => /^[a-z0-9_-]{1,64}$/.test(tab)));
  if (!tabs.size || tabs.size > 100) return result({ code: 'INVALID_TABS' }, 400);
  const snapshot = await getAppDb().collection('posts').where('isPublished', '==', true)
    .where('category', '==', 'next_generation').orderBy('createdAt', 'desc').limit(300)
    .select('title', 'content', 'subCategory', 'nextGenerationTabSlug', 'nextGenerationDepartmentSlug',
      'nextGenerationTopicId', 'nextGenerationWeekKey', 'createdAt', 'attachmentCount', 'isArchived', 'sortOrder').get();
  return result({ posts: snapshot.docs.flatMap(doc => {
    const p = doc.data();
    if (p.isArchived === true || !tabs.has(p.nextGenerationTabSlug || p.subCategory) ||
        !canReadGuide(p, viewer.member, viewer.manager)) return [];
    return [{ ...p, id: doc.id, isPublished: true, category: 'next_generation',
      content: typeof p.content === 'string' ? p.content.slice(0, 400) : '',
      createdAt: p.createdAt?.toMillis?.() ?? null }];
  }) });
}

export function filePath(files: FirebaseFirestore.DocumentData, index: number) {
  const prefix = 'material-attachments:';
  let items = files.attachments;
  if (!Array.isArray(items) && typeof files.pdfBase64 === 'string' && files.pdfBase64.startsWith(prefix)) {
    items = JSON.parse(files.pdfBase64.slice(prefix.length));
  }
  const item = Array.isArray(items) ? items[index] : index === 0 ? { url: files.pdfUrl } : null;
  if (!item) return;
  let path = item.storagePath;
  if (!path && typeof item.url === 'string') {
    const u = new URL(item.url);
    const start = '/v0/b/' + bucket + '/o/';
    if (u.origin !== 'https://firebasestorage.googleapis.com' || !u.pathname.startsWith(start)) return;
    path = decodeURIComponent(u.pathname.slice(start.length));
  }
  if (typeof path === 'string' && path.startsWith('pdfs/') && !path.split('/').includes('..')) return path;
}

async function guideFile(url: URL, viewer: Viewer) {
  const id = url.searchParams.get('post') || '';
  const index = url.searchParams.get('index') || '';
  if (!/^[a-zA-Z0-9_-]{1,160}$/.test(id) || !/^\d$/.test(index)) return result({ code: 'INVALID_FILE' }, 400);
  const db = getAppDb();
  const post = (await db.collection('posts').doc(id).get()).data();
  if (!post || post.category !== 'next_generation' || !isGuidePost(post) ||
      (!viewer.manager && (post.isPublished !== true || post.isArchived === true || !canReadGuide(post, viewer.member)))) {
    return result({ code: 'FORBIDDEN' }, 403);
  }
  const files = (await db.collection('next_generation_post_files').doc(id).get()).data();
  const path = files?.postId === id && filePath(files, Number(index));
  if (!path) return result({ code: 'NOT_FOUND' }, 404);
  const object = getStorage().bucket(bucket).file(path);
  const [meta] = await object.getMetadata();
  const tab = meta.metadata?.schoolGuide;
  if (typeof tab !== 'string' || !isGuideTab(tab) || tab !== (post.nextGenerationTabSlug || post.subCategory) ||
      (meta.metadata?.schoolGuidePost && meta.metadata.schoolGuidePost !== id) || Number(meta.size) > 20 * 1024 * 1024) {
    return result({ code: 'FORBIDDEN' }, 403);
  }
  const [data] = await getStorage().bucket(bucket).file(path, { generation: meta.generation }).download();
  return new Response(new Uint8Array(data), { headers: {
    'Content-Type': types.includes(meta.contentType || '') ? meta.contentType! : 'application/octet-stream',
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': 'attachment', 'Content-Security-Policy': "default-src 'none'; sandbox",
  } });
}

const types = ['application/pdf', 'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'image/jpeg', 'image/png'];

async function upload(req: Request, url: URL, viewer: Viewer) {
  if (!viewer.manager) return result({ code: 'FORBIDDEN' }, 403);
  const tab = url.searchParams.get('tab') || '';
  const contentType = req.headers.get('content-type') || '';
  if (!isGuideTab(tab) || !types.includes(contentType)) return result({ code: 'INVALID_UPLOAD' }, 400);
  const data = Buffer.from(await req.arrayBuffer());
  if (!data.length || data.length > 20 * 1024 * 1024) return result({ code: 'INVALID_SIZE' }, 400);
  const storagePath = 'pdfs/materials/private-guides/' + randomUUID();
  await getStorage().bucket(bucket).file(storagePath).save(data, {
    resumable: false, preconditionOpts: { ifGenerationMatch: 0 },
    metadata: { contentType, cacheControl: 'private, no-store', metadata: { schoolGuide: tab, ownerUid: viewer.uid } },
  });
  // Inert metadata reference for the existing editor and completeness checks.
  return result({ storagePath, url: 'https://firebasestorage.googleapis.com/v0/b/' + bucket + '/o/' + encodeURIComponent(storagePath) });
}

export default async function schoolMaterials(req: Request) {
  const url = new URL(req.url);
  const list = url.pathname === listPath;
  const uploading = url.pathname === uploadPath;
  if (req.method !== (uploading ? 'POST' : 'GET')) return result({ code: 'METHOD_NOT_ALLOWED' }, 405);
  if (!list && !req.headers.get('authorization')?.startsWith('Bearer ')) return result({ code: 'AUTH_REQUIRED' }, 401);
  try {
    if (!initializeFirebaseAdmin()) return result({ code: 'UNAVAILABLE' }, 503);
    const viewer = await access(req);
    if (!viewer) return result({ code: 'AUTH_REQUIRED' }, 401);
    if (uploading) return await upload(req, url, viewer);
    return await (list ? library(url, viewer) : guideFile(url, viewer));
  } catch {
    return result({ code: 'UNAVAILABLE' }, 503);
  }
}
