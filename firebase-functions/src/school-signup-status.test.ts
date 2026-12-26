import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import handler from './school-signup-status';

const sdk = vi.hoisted(() => ({
  verify: vi.fn(), users: vi.fn(), request: vi.fn(), db: vi.fn(), access: vi.fn(),
}));
vi.mock('firebase-admin/app', () => ({
  getApps: () => [{}], getApp: () => ({ options: { credential: { getAccessToken: sdk.access } } }),
  initializeApp: vi.fn(), applicationDefault: vi.fn(), cert: vi.fn(),
}));
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({ verifyIdToken: sdk.verify, getUsers: sdk.users }) }));
vi.mock('../../netlify/functions/_shared/firebase-admin.mjs', async importOriginal => ({
  ...await importOriginal<typeof import('../../netlify/functions/_shared/firebase-admin.mjs')>(),
  initializeFirebaseAdmin: () => true,
  getAppDb: sdk.db,
  verifyRequestUser: (req: Request) => sdk.verify(req.headers.get('authorization')?.slice(7), true),
}));

const owner = { uid: 'owner', aud: 'test', email: 'crushidea@gmail.com', email_verified: true };
const account = { uid: 'applicant', email: 'anon@example.org' };
const call = (method = 'GET', body?: object) => handler(new Request('https://test.invalid/api/school/signup-status', {
  method, headers: { Authorization: 'Bearer test' }, body: body && JSON.stringify(body),
}));

const tx = { get: vi.fn(), set: vi.fn(), delete: vi.fn() };
const school = new Map<string, object>();
const site = new Set<string>();
let started: string[];
const now = Date.now();
const recent = (localId: string, days = 0) => ({
  localId, createdAt: String(now - days * 86400000), providerUserInfo: [{ providerId: 'google.com' }],
});

beforeEach(() => {
  vi.resetAllMocks();
  school.clear();
  site.clear();
  started = ['form'];
  sdk.verify.mockResolvedValue(owner);
  sdk.access.mockResolvedValue({ access_token: 'test' });
  vi.stubGlobal('fetch', sdk.request);
  sdk.request.mockResolvedValue(Response.json({ userInfo: [] }));
  sdk.users.mockImplementation(async (ids: { uid: string }[]) => ({
    users: ids.filter(x => x.uid !== 'removed').map(({ uid }) => ({
      uid, email: 'private@example.org', disabled: uid === 'disabled',
      displayName: 'Test', providerData: [{ providerId: 'google.com' }], phoneNumber: 'secret',
    })),
  }));
  const starts = {
    where: () => starts, orderBy: () => starts, limit: () => starts,
    get: async () => ({
      docs: started.map(id => ({ id, get: () => ({ toMillis: () => now }) })), size: started.length,
    }),
  };
  sdk.db.mockReturnValue({
    collection: (name: string) => ({
      ...starts, doc: (id: string) => ({ name, id, get: async () => ({ data: () => school.get(id) }) }),
    }),
    runTransaction: (fn: (t: typeof tx) => Promise<void>) => fn(tx),
    getAll: async (...refs: { name: string; id: string }[]) => refs.slice(0, -1).map(({ name, id }) => ({
      id, exists: name === 'users' ? site.has(id) : school.has(id),
    })),
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('school signup status', () => {
  it('rejects missing, revoked and cross-site requests without writes', async () => {
    const url = 'https://test.invalid/api/school/signup-status';
    expect((await handler(new Request(url, { method: 'POST' }))).status).toBe(401);
    expect((await handler(new Request(url, { headers: { 'Sec-Fetch-Site': 'cross-site' } }))).status).toBe(403);
    sdk.verify.mockRejectedValue(Error('revoked'));
    expect((await call()).status).toBe(401);
    expect(sdk.db).not.toHaveBeenCalled();
    expect(sdk.users).not.toHaveBeenCalled();
  });

  it.each([{}, { role: 'member' }, { role: 'pending', isNextGenerationAdmin: true },
    { role: 'rejected', isNextGenerationAdmin: true }])('rejects non-admin %j', async profile => {
    sdk.verify.mockResolvedValue({ ...owner, email_verified: false });
    school.set('owner', profile);
    expect((await call()).status).toBe(403);
    expect(sdk.users).not.toHaveBeenCalled();
    expect(sdk.request).not.toHaveBeenCalled();
  });

  it('records only the signed-in account and deletes only its marker after submission', async () => {
    sdk.verify.mockResolvedValue(account);
    tx.get.mockResolvedValueOnce({ exists: false }).mockResolvedValueOnce({ exists: true });
    expect((await call('POST', { uid: 'victim', role: 'member' })).status).toBe(200);
    const self = expect.objectContaining({ name: '_school_signup_starts', id: 'applicant' });
    expect(tx.set).toHaveBeenCalledWith(self, { openedAt: expect.any(Date) });
    await call('POST');
    expect(tx.delete).toHaveBeenCalledWith(self);
    expect(tx.set).toHaveBeenCalledTimes(1);
    expect(sdk.users).not.toHaveBeenCalled();
  });

  it('allows approved delegated admins to see school starts only', async () => {
    sdk.verify.mockResolvedValue(account);
    school.set('applicant', { role: 'member', isNextGenerationAdmin: true });
    const response = await call();
    expect(response.status).toBe(200);
    expect((await response.json()).rows).toMatchObject([{ uid: 'form', source: 'school' }]);
    expect(sdk.request).not.toHaveBeenCalled();
    expect(sdk.access).not.toHaveBeenCalled();
  });

  it('separates login-only accounts, omits members and site-only users, and masks email', async () => {
    started = ['form', 'pending', 'approved', 'rejected', 'disabled', 'removed'];
    for (const id of ['pending', 'approved', 'rejected']) school.set(id, {});
    site.add('site'); site.add('form');
    sdk.request.mockResolvedValue(Response.json({ userInfo: [
      recent('login', 1), recent('site'), recent('form'), recent('pending'), recent('old', 31),
      { ...recent('disabled2'), disabled: true },
    ] }));
    const response = await call();
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const data = await response.json();
    expect(data.rows).toMatchObject([
      { uid: 'form', source: 'school', email: 'pr***@example.org' },
      { uid: 'login', source: 'unknown' },
    ]);
    expect(JSON.stringify(data)).not.toMatch(/private@|secret|access_token/);
    expect(sdk.request.mock.calls[0][0].searchParams.get('fields')).not.toMatch(/email|password|phone/i);
  });

  it('reports partial results on account service failure and fails closed on database error', async () => {
    sdk.request.mockRejectedValue(Error('unavailable'));
    expect(await (await call()).json()).toMatchObject({ unknownUnavailable: true, rows: [{ uid: 'form' }] });
    sdk.db.mockImplementation(() => { throw Error('secret'); });
    const response = await call();
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain('secret');
  });
});
