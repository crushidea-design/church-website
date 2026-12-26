import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Auth, DecodedIdToken } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import type { Storage } from 'firebase-admin/storage';
import { pipeline } from 'node:stream/promises';
import { isVerifiedOwner } from '../../netlify/functions/_shared/firebase-admin.mjs';

export const videoPrefix = '/api/storybook-video';
const lifetime = 30 * 60;
const chunk = 4 * 1024 * 1024;
const cookieFlags = '; Path=' + videoPrefix + '/; HttpOnly; Secure; SameSite=Strict';

interface VideoServices {
  auth: Auth;
  db: Firestore;
  bucket: ReturnType<Storage['bucket']>;
}

export function canWatch(token: DecodedIdToken, member: FirebaseFirestore.DocumentData | undefined,
  releaseAt: unknown, now = Date.now()) {
  if (isVerifiedOwner(token)) return true;
  if (member?.role !== 'member') return false;
  if (member.isNextGenerationAdmin === true) return true;
  const roles = Array.isArray(member.departments) ? member.departments : [];
  if (![member.department, ...roles].some(d => d === '교사' || d === '학부모')) return false;
  if (!releaseAt || typeof releaseAt !== 'object' || !('toMillis' in releaseAt) ||
      typeof releaseAt.toMillis !== 'function') return false;
  const time = releaseAt.toMillis();
  return Number.isFinite(time) && time <= now;
}

export function videoRange(value: string, size: number) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2])) return null;
  const first = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const last = match[1] && match[2] ? Number(match[2]) : size - 1;
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first >= size || last < first) return null;
  return { start: first, end: Math.min(last, size - 1, first + chunk - 1) };
}

// The episode document is the sole release switch. The client cannot supply a storage path.
async function media(services: VideoServices, user: DecodedIdToken, id: number, extension: 'mp4' | 'vtt') {
  const { db, bucket } = services;
  const [member, episode] = await db.getAll(db.doc('next_generation_members/' + user.uid),
    db.doc('next_generation_storybooks/episode-' + id));
  if (episode.get('videoReady') !== true || !canWatch(user, member.data(), episode.get('releaseAt'))) return null;
  const path = 'school-private/storybooks/2027/0' + id + '.' + extension;
  const [meta] = await bucket.file(path).getMetadata();
  const type = extension === 'mp4' ? 'video/mp4' : 'text/vtt';
  const size = Number(meta.size);
  if (meta.contentType?.split(';')[0] !== type || meta.contentEncoding ||
      meta.metadata?.firebaseStorageDownloadTokens || meta.metadata?.schoolPrivate !== 'true' ||
      !Number.isSafeInteger(size) || size <= 0 || !meta.generation ||
      (extension === 'vtt' && size > 1024 * 1024)) return null;
  // Pin to the object generation just checked, including when a file is replaced mid-request.
  return { file: bucket.file(path, { generation: meta.generation }), type, size };
}

export async function serveStoryVideo(path: string, req: IncomingMessage, res: ServerResponse, services: VideoServices) {
  const finish = (status: number) => { res.statusCode = status; res.end(); };
  res.setHeader('Cache-Control', 'private, no-store, no-transform');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') return finish(403);
  try {
    if (path === videoPrefix + '/session') {
      if (req.method === 'DELETE') {
        res.setHeader('Set-Cookie', '__session=; Max-Age=0' + cookieFlags);
        return finish(204);
      }
      if (req.method !== 'POST') return finish(405);
      const token = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
      if (!token) return finish(401);
      const user = await services.auth.verifyIdToken(token, true);
      const ready = await Promise.all([1, 2].map(async id => {
        try {
          return await media(services, user, id, 'mp4') && await media(services, user, id, 'vtt') ? id : null;
        } catch { return null; }
      }));
      const videos = ready.filter(Boolean);
      if (!videos.length) return finish(403);
      // Native video and caption requests cannot attach a custom Authorization header.
      const cookie = await services.auth.createSessionCookie(token, { expiresIn: lifetime * 1000 });
      res.setHeader('Set-Cookie', '__session=' + cookie + '; Max-Age=' + lifetime + cookieFlags);
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ videos }));
      return;
    }
    const match = /^\/api\/storybook-video\/0([12])\.(mp4|vtt)$/.exec(path);
    if (!match) return finish(404);
    if (req.method !== 'GET' && req.method !== 'HEAD') return finish(405);
    const cookie = req.headers.cookie?.match(/(?:^|;\s*)__session=([^; ]+)/)?.[1];
    if (!cookie) return finish(401);
    const user = await services.auth.verifySessionCookie(cookie, true);
    const asset = await media(services, user, Number(match[1]), match[2] === 'mp4' ? 'mp4' : 'vtt');
    if (!asset) return finish(403);
    const { file, type, size } = asset;
    res.setHeader('Content-Type', type);
    res.setHeader('Accept-Ranges', 'bytes');
    if (req.method === 'HEAD') {
      res.setHeader('Content-Length', size);
      return finish(200);
    }
    const range = req.headers.range ? videoRange(req.headers.range, size) : null;
    if (req.headers.range && !range) {
      res.setHeader('Content-Range', 'bytes */' + size);
      return finish(416);
    }
    if (range) {
      res.statusCode = 206;
      res.setHeader('Content-Range', 'bytes ' + range.start + '-' + range.end + '/' + size);
    }
    res.setHeader('Content-Length', range ? range.end - range.start + 1 : size);
    await pipeline(file.createReadStream(range ?? {}), res);
  } catch {
    if (!res.headersSent && !res.destroyed) return finish(403);
    res.destroy();
  }
}
