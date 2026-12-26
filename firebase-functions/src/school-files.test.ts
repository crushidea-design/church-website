import { beforeEach, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  rows: new Map<string, Record<string, unknown>>(), save: vi.fn(), file: vi.fn(), deleteLog: vi.fn(),
  download: vi.fn(), deleteFile: vi.fn(), metadata: vi.fn(),
}));
vi.mock('../../netlify/functions/_shared/firebase-admin.mjs', () => ({
  jsonResponse: (data: unknown, status = 200) => Response.json(data, { status }),
  initializeFirebaseAdmin: () => true, isVerifiedOwner: () => false,
  verifyRequestUser: (req: Request) => Promise.resolve({ uid: req.headers.get('authorization')?.slice(7) }),
  getAppDb: () => ({ collection: (name: string) => ({ doc: (id: string) => ({
    get: async () => ({ data: () => mock.rows.get(name + '/' + id), updateTime: 'current' }),
    delete: mock.deleteLog,
  }) }) }),
}));
vi.mock('firebase-admin/storage', () => ({
  getStorage: () => ({ bucket: () => ({ file: mock.file }) }),
}));
import handler from './school-files';

const id = '2027-01-03_owner';
const path = 'family-worship/owner/2027-01-03_photo.jpg';
const log = 'next_generation_family_worship_logs/' + id;
const call = (uid: string, method = 'POST', target = 'family-photo', bytes?: Uint8Array<ArrayBuffer>) =>
  handler(new Request('https://example.org/api/school/' + target, {
    method, headers: { ...uid ? { Authorization: 'Bearer ' + uid } : {},
      'Content-Type': bytes ? target.startsWith('material') ? 'application/pdf' : 'image/jpeg' : 'application/json' },
    body: bytes || JSON.stringify({ logId: id, photoPath: 'untrusted' }),
  }));

beforeEach(() => {
  vi.resetAllMocks();
  mock.rows.clear();
  for (const name of ['owner', 'parent', 'teacher', 'pastor', 'pending', 'revoked']) {
    mock.rows.set('next_generation_members/' + name, {
      role: name === 'pending' ? 'pending' : name === 'revoked' ? 'rejected' : 'member',
      department: '학부모', departments: name === 'teacher' ? ['교사', '학부모'] : ['학부모'],
      isNextGenerationAdmin: name === 'pastor' || name === 'revoked',
    });
  }
  mock.rows.set(log, { parentUid: 'owner', weekKey: '2027-01-03', photoPath: path });
  mock.file.mockReturnValue({ save: mock.save, download: mock.download, getMetadata: mock.metadata, delete: mock.deleteFile });
  mock.metadata.mockResolvedValue([{ generation: 3, contentType: 'image/jpeg', size: 3 }]);
  mock.download.mockResolvedValue([Buffer.from([255,216,255])]);
  mock.deleteFile.mockResolvedValue(null);
});

it.each(['', 'unknown', 'pending', 'revoked'])('refuses unapproved access for %s before opening a shared photo', async uid => {
  mock.rows.get(log)!.isPublic = true;
  for (const method of ['POST','PUT','DELETE']) {
    expect((await call(uid,method)).status).toBe(uid ? 403 : 401);
  }
  expect(mock.file).not.toHaveBeenCalled();
});

it('rechecks private and shared visibility and never accepts an arbitrary path', async () => {
  expect((await call('parent')).status).toBe(403);
  for (const uid of ['owner','teacher','pastor']) {
    const res = await call(uid);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(mock.file).toHaveBeenLastCalledWith(path, {generation:3});
  }
  mock.rows.get(log)!.isPublic = true;
  expect((await call('parent')).status).toBe(200);
  mock.rows.get(log)!.isPublic = false;
  expect((await call('parent')).status).toBe(403);
  for (const bad of ['family-worship/other/2027-01-03_file','family-worship/owner/2026-12-27_file','pdfs/materials/file']) {
    mock.rows.get(log)!.photoPath = bad;
    expect((await call('owner')).status).toBe(404);
  }
});

it('limits deletion to author or moderator and verifies the current log version', async () => {
  mock.rows.get(log)!.isPublic = true;
  for (const uid of ['parent','teacher']) expect((await call(uid,'DELETE')).status).toBe(403);
  expect(mock.deleteLog).not.toHaveBeenCalled();
  expect((await call('owner','DELETE')).status).toBe(200);
  expect(mock.deleteLog).toHaveBeenCalledWith({lastUpdateTime:'current'});
  expect(mock.deleteFile).toHaveBeenCalledTimes(1);
});

it('keeps uploads token-free and scoped to the approved uploader and week', async () => {
  const target = 'family-photo?week=2027-01-03';
  expect((await call('parent','PUT',target,new Uint8Array([1]))).status).toBe(400);
  const response = await call('parent','PUT',target,new Uint8Array([255,216,255,1]));
  expect(await response.json()).toEqual({photoPath:expect.stringMatching(/^family-worship\/parent\/2027-01-03_/)});
  expect(mock.save.mock.calls[0][1].metadata).toEqual({contentType:'image/jpeg',cacheControl:'private, no-store'});
});

it('only management uploads ordinary materials, and this route cannot select guides', async () => {
  const put = (uid: string, tab = 'workbook_jaram') => call(uid,'POST','material-upload?tab='+tab,new Uint8Array([1]));
  for (const uid of ['parent','teacher','pending','revoked']) expect((await put(uid)).status).toBe(403);
  expect((await put('pastor','guide_jaram')).status).toBe(400);
  expect(mock.save).not.toHaveBeenCalled();
  expect((await put('pastor')).status).toBe(200);
  expect(mock.save.mock.calls[0][1].metadata.metadata).toEqual({ownerUid:'pastor',schoolMaterial:'official'});
});
