import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { once } from 'node:events';
import { expect, it, describe } from 'vitest';
import { serveStoryVideo, videoPrefix, videoRange } from '../firebase-functions/src/storybook-video';
import { slideVersion } from '../scripts/storybook-source.mjs';

function fixture() {
  const user = { uid: 'member' };
  const member = { role: 'member', departments: ['학생'], isNextGenerationAdmin: false };
  const state = { ready: false, time: Date.now() + 3600000, exposed: false, captions: false, revoked: false };
  const services = {
    auth: {
      async verifyIdToken(value: string, check: boolean) {
        if (!check || value !== 'test') throw Error();
        return user;
      },
      async createSessionCookie() { return 'test-cookie'; },
      async verifySessionCookie(value: string, check: boolean) {
        if (!check || value !== 'test-cookie' || state.revoked) throw Error();
        return user;
      },
    },
    db: {
      doc: (key: string) => key,
      getAll: async (_uid: string, episode: string) => [
        { data: () => member },
        { get: (field: string) => field === 'releaseAt' ? { toMillis: () => state.time } :
          state.ready && episode === 'next_generation_storybooks/episode-1' },
      ],
    },
    bucket: {
      file(path: string) {
        const movie = path.endsWith('.mp4');
        return {
          async getMetadata() {
            if (!movie && !state.captions) throw Error();
            return [{ generation: '123', size: 10, contentType: movie ? 'video/mp4' : 'text/vtt',
              metadata: { schoolPrivate: 'true', firebaseStorageDownloadTokens: state.exposed ? 'unsafe' : undefined } }];
          },
          createReadStream({ start = 0, end = 9 }) {
            return Readable.from([Buffer.from('0123456789').subarray(start, end + 1)]);
          },
        };
      },
    },
  };
  const server = createServer((req, res) => {
    void serveStoryVideo(req.url!, req, res, services as never);
  });
  return { member, state, server };
}

describe('private storybook videos', () => {
  it('authorizes registration, role, date and membership again on every seek and caption request', async () => {
    const { member, state, server } = fixture();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw Error();
      const api = 'http://127.0.0.1:' + address.port + videoPrefix;
      const session = () => fetch(api + '/session', { method: 'POST', headers: { Authorization: 'Bearer test' } });
      const headers = { Cookie: '__session=test-cookie', Range: 'bytes=2-4' };
      const open = (name = '01.mp4') => fetch(api + '/' + name, { headers });
      expect((await fetch(api + '/01.mp4')).status).toBe(401);
      expect((await session()).status).toBe(403);
      member.departments = ['학부모'];
      state.ready = true;
      state.captions = true;
      expect((await session()).status).toBe(403);
      expect((await open()).status).toBe(403);
      member.isNextGenerationAdmin = true;
      expect((await session()).status).toBe(200);
      member.isNextGenerationAdmin = false;
      state.time = 1;
      state.ready = false;
      expect((await session()).status).toBe(403);
      state.ready = true;
      state.exposed = true;
      expect((await session()).status).toBe(403);
      state.exposed = false;
      state.captions = false;
      expect((await session()).status).toBe(403);
      state.captions = true;
      const response = await session();
      expect(await response.json()).toEqual({ videos: [1] });
      expect(response.headers.get('set-cookie')).toContain('HttpOnly; Secure; SameSite=Strict');
      const bytes = await open();
      expect(bytes.status).toBe(206);
      expect(bytes.headers.get('content-range')).toBe('bytes 2-4/10');
      expect(bytes.headers.get('cache-control')).toContain('no-store');
      expect(await bytes.text()).toBe('234');
      expect((await open('01.vtt')).headers.get('content-type')).toBe('text/vtt');
      expect((await open('02.mp4')).status).toBe(403);
      expect((await open('03.mp4')).status).toBe(404);
      expect((await fetch(api + '/01.mp4', { headers: { ...headers, Range: 'bytes=20-' } })).status).toBe(416);
      member.role = 'pending';
      expect((await open()).status).toBe(403);
      expect((await open('01.vtt')).status).toBe(403);
      member.role = 'member';
      member.departments = ['학생'];
      expect((await open()).status).toBe(403);
      member.departments = ['청년', '교사'];
      expect((await open()).status).toBe(206);
      state.revoked = true;
      expect((await open()).status).toBe(403);
    } finally {
      server.close();
      server.closeAllConnections();
    }
  });

  it('supports native range probes and bounds open-ended requests', () => {
    expect(videoRange('bytes=0-1', 500)).toEqual({ start: 0, end: 1 });
    expect(videoRange('bytes=-10', 500)).toEqual({ start: 490, end: 499 });
    expect(videoRange('bytes=200-', 80000000)).toEqual({ start: 200, end: 200 + 4 * 1024 * 1024 - 1 });
    for (const range of ['bytes=0-2,50-70', 'bytes=5-1', 'bytes=-0', 'bytes=-', 'bytes=500-']) {
      expect(videoRange(range, 500)).toBeNull();
    }
  });

  it('keeps slide editions immutable and tied to their original release', () => {
    const id = slideVersion(Buffer.from('first'), 1);
    expect(slideVersion(Buffer.from('first'), 1)).toBe(id);
    expect(slideVersion(Buffer.from('second'), 1)).not.toBe(id);
    expect(slideVersion(Buffer.from('first'), 2)).not.toBe(id);
  });
});
