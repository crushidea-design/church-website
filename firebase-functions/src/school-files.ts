import { randomUUID } from 'node:crypto';
import { getStorage } from 'firebase-admin/storage';
import {
  getAppDb, initializeFirebaseAdmin, isVerifiedOwner, jsonResponse, verifyRequestUser,
} from '../../netlify/functions/_shared/firebase-admin.mjs';
import { isGuideTab } from '../../src/lib/schoolGuideAccess.js';

const bucket = 'gen-lang-client-0036445484.firebasestorage.app';
const materials = '/api/school/material-upload';
export const config = { path: ['/api/school/family-photo', materials] };
const maxPhoto = 10 * 1024 * 1024;
const images = ['image/jpeg', 'image/png'];
const documents = [...images, 'application/pdf', 'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation'];

function reply(code: string, status: number) {
  return jsonResponse({ code }, status);
}

async function viewerFor(req: Request) {
  const user = await verifyRequestUser(req).catch(() => null);
  if (!user?.uid || user.uid.includes('/')) return null;
  const db = getAppDb();
  const [profile, member] = await Promise.all([
    db.collection('users').doc(user.uid).get(), db.collection('next_generation_members').doc(user.uid).get(),
  ]);
  const school = member.data();
  const approved = school?.role === 'member';
  const manager = isVerifiedOwner(user) || profile.data()?.role === 'admin'
    || (approved && school?.isNextGenerationAdmin === true);
  const teacher = approved && (school?.department === '교사'
    || (Array.isArray(school?.departments) && school.departments.includes('교사')));
  return { uid: user.uid, approved, manager, teacher };
}
type Viewer = NonNullable<Awaited<ReturnType<typeof viewerFor>>>;

async function uploadPhoto(req: Request, week: string, viewer: Viewer) {
  const contentType = req.headers.get('content-type') || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week) || !images.includes(contentType)) return reply('INVALID_PHOTO', 400);
  const bytes = Buffer.from(await req.arrayBuffer());
  const signature = contentType === 'image/png' ? '89504e470d0a1a0a' : 'ffd8ff';
  if (!bytes.length || bytes.length > maxPhoto || !bytes.subarray(0, 8).toString('hex').startsWith(signature)) {
    return reply('INVALID_PHOTO', 400);
  }
  const photoPath = 'family-worship/' + viewer.uid + '/' + week + '_' + randomUUID();
  await getStorage().bucket(bucket).file(photoPath).save(bytes, {
    resumable: false, preconditionOpts: { ifGenerationMatch: 0 },
    metadata: { contentType, cacheControl: 'private, no-store' },
  });
  return jsonResponse({ photoPath });
}

// A log ID stays in the request body. Neither a caller-supplied object path nor a
// saved download URL can select a file. Recheck approval and visibility on every read.
async function familyPhoto(req: Request, viewer: Viewer) {
  const input = await req.json().catch(() => null);
  const id = input?.logId;
  if (typeof id !== 'string' || !/^\d{4}-\d{2}-\d{2}_[^/]{1,128}$/.test(id)) return reply('INVALID_LOG', 400);
  const ref = getAppDb().collection('next_generation_family_worship_logs').doc(id);
  const snap = await ref.get();
  const log = snap.data();
  if (!log || id !== log.weekKey + '_' + log.parentUid) return reply('FORBIDDEN', 403);
  const owner = log.parentUid === viewer.uid;
  if (!viewer.manager && !owner && (req.method === 'DELETE' || (!viewer.teacher && log.isPublic !== true))) {
    return reply('FORBIDDEN', 403);
  }
  const path = log.photoPath;
  const prefix = 'family-worship/' + log.parentUid + '/' + log.weekKey + '_';
  if (typeof path !== 'string' || !path.startsWith(prefix) || path.slice(prefix.length).includes('/')) {
    return reply('NOT_FOUND', 404);
  }
  const file = getStorage().bucket(bucket).file(path);
  if (req.method === 'DELETE') {
    // Never delete a concurrently replaced photo. Removing the log also cuts off access.
    await ref.delete({ lastUpdateTime: snap.updateTime });
    await file.delete({ ignoreNotFound: true }).catch(() => console.warn('Family photo cleanup pending'));
    return jsonResponse({ deleted: true });
  }
  const [meta] = await file.getMetadata();
  if (!images.includes(meta.contentType || '') || Number(meta.size) > maxPhoto) return reply('INVALID_PHOTO', 400);
  const [data] = await getStorage().bucket(bucket).file(path, { generation: meta.generation }).download();
  return new Response(new Uint8Array(data), { headers: {
    'Cache-Control': 'private, no-store', 'Content-Type': meta.contentType!,
    'Content-Security-Policy': "default-src 'none'; sandbox", 'X-Content-Type-Options': 'nosniff',
  } });
}

async function materialUpload(req: Request, url: URL, viewer: Viewer) {
  if (!viewer.manager) return reply('FORBIDDEN', 403);
  const tab = url.searchParams.get('tab') || '';
  const contentType = req.headers.get('content-type') || '';
  if (!/^[a-z0-9_-]{1,64}$/.test(tab) || isGuideTab(tab) || !documents.includes(contentType)) return reply('INVALID_UPLOAD', 400);
  const bytes = Buffer.from(await req.arrayBuffer());
  if (!bytes.length || bytes.length > 20 * 1024 * 1024) return reply('INVALID_SIZE', 400);
  const storagePath = 'pdfs/materials/official/' + randomUUID();
  await getStorage().bucket(bucket).file(storagePath).save(bytes, {
    resumable: false, preconditionOpts: { ifGenerationMatch: 0 },
    metadata: { contentType, metadata: { ownerUid: viewer.uid, schoolMaterial: 'official' } },
  });
  return jsonResponse({ storagePath,
    url: 'https://firebasestorage.googleapis.com/v0/b/' + bucket + '/o/' + encodeURIComponent(storagePath) + '?alt=media' });
}

export default async function schoolFiles(req: Request) {
  const url = new URL(req.url);
  const material = url.pathname === materials;
  if (!(material ? ['POST'] : ['PUT', 'POST', 'DELETE']).includes(req.method)) return reply('METHOD_NOT_ALLOWED', 405);
  if (!req.headers.get('authorization')?.startsWith('Bearer ')) return reply('AUTH_REQUIRED', 401);
  try {
    if (!initializeFirebaseAdmin()) return reply('UNAVAILABLE', 503);
    const viewer = await viewerFor(req);
    if (!viewer) return reply('AUTH_REQUIRED', 401);
    if (!viewer.manager && !viewer.approved) return reply('FORBIDDEN', 403);
    if (material) return await materialUpload(req, url, viewer);
    if (req.method === 'PUT') return await uploadPhoto(req, url.searchParams.get('week') || '', viewer);
    return await familyPhoto(req, viewer);
  } catch {
    return reply('UNAVAILABLE', 503);
  }
}
