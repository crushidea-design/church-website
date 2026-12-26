// Opt-in, local role preview only. No static mount, cloud upload or public download URLs.
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readFile, realpath, stat } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import assert from 'node:assert/strict';
import express from 'express';
import { readStories } from './storybook-source.mjs';

export const prefix = '/api/local-storybooks';
const lifetime = 30 * 60 * 1000;

export async function verifiedVideos(root, episodes) {
  const dir = join(root, 'videos');
  const manifest = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.version, 1);
  const files = new Map();
  for (const id of [1, 2]) {
    const rows = manifest.videos.filter(video => video.id === id);
    assert.equal(rows.length, 1);
    const video = rows[0];
    assert.equal(video.title, JSON.parse(episodes[id - 1][1]).book.title);
    assert(Number.isFinite(video.duration) && video.duration > 0);
    assert.equal(video.file, '0' + id + '.mp4');
    assert.equal(video.captions, '0' + id + '.vtt');
    for (const name of [video.file, video.captions]) {
      const path = join(dir, name);
      assert.equal(await realpath(path), path);
      const info = await stat(path);
      assert(info.isFile());
      const hash = createHash('sha256');
      for await (const bytes of createReadStream(path)) hash.update(bytes);
      const movie = name === video.file;
      assert.equal(hash.digest('hex'), movie ? video.sha256 : video.captionsSha256);
      if (movie) {
        assert.equal(info.size, video.bytes);
      } else {
        const vtt = await readFile(path, 'utf8');
        assert(vtt.startsWith('WEBVTT') && video.cues > 0);
        assert.equal(vtt.match(/ --> /g)?.length, video.cues);
      }
      files.set(name, { id, path, movie, size: info.size, modified: info.mtimeMs });
    }
  }
  return files;
}

export async function previewSource(directory) {
  const root = await realpath(directory);
  const repo = await realpath(resolve('.'));
  assert(!root.startsWith(repo + sep) && root !== repo, 'Keep originals outside the project');
  const { episodes, files } = await readStories(root);
  const videos = await verifiedVideos(root, episodes);
  const assets = new Map(files.map(([id, data, date]) => [id, { data, date }]));
  const dates = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric' });
  const chapters = episodes.map(([, data, date, camera, slides]) => {
    const { book, reading } = JSON.parse(data);
    return {
      book: { ...book, camera: camera && JSON.parse(camera), release: dates.format(date),
        video: videos.has('0' + book.id + '.mp4') },
      reading, date, slides: slides ? JSON.parse(slides) : {},
    };
  });
  return { chapters, assets, videos };
}

function access(member) {
  if (member?.role !== 'member') return null;
  if (member.isNextGenerationAdmin === true) return 'pastor';
  const departments = Array.isArray(member.departments) ? member.departments : [];
  return [member.department, ...departments].some(d => d === '교사' || d === '학부모') ? 'reader' : null;
}

// Resolve membership afresh on each request (including Range and captions).
// The server supplies the clock. A preview date in the browser never unlocks a chapter.
export function storyRouter({ chapters, assets, videos }, lookupMember, clock = Date.now) {
  const router = express.Router();
  const sessions = new Map();
  router.use((req, res, next) => {
    res.set({ 'Cache-Control': 'private, no-store', 'Cross-Origin-Resource-Policy': 'same-origin',
      'X-Content-Type-Options': 'nosniff' });
    if (!['127.0.0.1', 'localhost'].includes(req.hostname) ||
        req.socket.remoteAddress !== '127.0.0.1' ||
        (req.get('sec-fetch-site') && req.get('sec-fetch-site') !== 'same-origin')) {
      return res.sendStatus(403);
    }
    next();
  });
  router.use(async (req, res) => {
    try {
      const now = clock();
      for (const [key, value] of sessions) if (value.expires <= now) sessions.delete(key);
      const cookie = req.get('cookie')?.match(/(?:^|;\s*)storyPreview=([a-f0-9-]+)/)?.[1];
      if (req.path === '/session' && req.method === 'DELETE') {
        sessions.delete(cookie);
        return res.clearCookie('storyPreview', { path: prefix }).sendStatus(204);
      }
      if (!['GET', 'HEAD'].includes(req.method)) return res.sendStatus(405);
      const library = req.path === '/library';
      const token = library ? req.get('authorization')?.match(/^Bearer (\S+)$/)?.[1] : sessions.get(cookie)?.token;
      if (!token) return res.sendStatus(401);
      const role = access(await lookupMember(token));
      if (!role) return res.sendStatus(403);
      const allowed = date => role === 'pastor' || +date <= now;
      if (library) {
        const key = randomUUID();
        sessions.delete(cookie);
        sessions.set(key, { token, expires: now + lifetime });
        res.cookie('storyPreview', key, { httpOnly: true, sameSite: 'strict', path: prefix, maxAge: lifetime });
        const visible = chapters.filter(chapter => allowed(chapter.date));
        return res.json({
          books: visible.map(chapter => chapter.book),
          reading: Object.fromEntries(visible.map(chapter => [chapter.book.id, chapter.reading])),
          slides: Object.assign({}, ...visible.map(chapter => chapter.slides)),
          localPreview: true,
        });
      }
      const asset = req.path.startsWith('/images/') && assets.get(req.path.slice('/images/'.length));
      if (asset && allowed(asset.date)) {
        return res.type(req.path.includes('/motion-') ? 'application/octet-stream' : 'image/webp').send(asset.data);
      }
      const file = req.path.startsWith('/videos/') && videos.get(req.path.slice('/videos/'.length));
      if (!file || !allowed(chapters[file.id - 1].date)) return res.sendStatus(404);
      const current = await stat(file.path);
      if (await realpath(file.path) !== file.path || current.size !== file.size || current.mtimeMs !== file.modified) {
        return res.sendStatus(409);
      }
      // Native iOS playback needs byte ranges. Express streams from disk without a full MP4 Blob.
      res.type(file.movie ? 'video/mp4' : 'text/vtt');
      return res.sendFile(file.path, { cacheControl: false, lastModified: false, acceptRanges: true }, err => {
        if (!err || res.destroyed) return;
        if (res.headersSent) return res.destroy();
        if (err.status === 416) res.set('Content-Range', 'bytes */' + file.size);
        res.status(err.status === 416 ? 416 : 404).end();
      });
    } catch {
      if (!res.headersSent) res.sendStatus(403);
    }
  });
  return router;
}
