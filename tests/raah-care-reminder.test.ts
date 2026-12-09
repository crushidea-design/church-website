import { beforeEach, describe, expect, it, vi } from 'vitest';

const f = vi.hoisted(() => ({
  lookup: vi.fn(), grant: vi.fn(), user: vi.fn(), tokens: vi.fn(), send: vi.fn(),
  get: vi.fn(), txGet: vi.fn(), create: vi.fn(), update: vi.fn(), enabled: vi.fn(),
}));
vi.mock('../netlify/functions/_shared/raah-rpc.mjs', () => ({ upstream: f.lookup, isCommunionEnabled: f.enabled }));
vi.mock('../netlify/functions/_shared/raah-access.mjs', () => ({ RAAH_WORKSPACE_ID: 'default', hasActiveRaahPastorGrant: f.grant }));
vi.mock('firebase-admin/auth', () => ({ getAuth: () => ({ getUser: f.user }) }));
vi.mock('../netlify/functions/_shared/firebase-admin.mjs', () => ({
  initializeFirebaseAdmin: () => true, getActiveTokensForUserIds: f.tokens, sendMulticastInChunks: f.send,
  getAppDb: () => ({
    collection: () => ({ doc: () => ({ get: f.get, update: f.update }) }),
    runTransaction: (run: (tx: object) => Promise<boolean>) => run({ get: f.txGet, create: f.create }),
  }),
}));
import { checkDueCare } from '../netlify/functions/_shared/raah-care-reminder.mjs';
import { MCCHEYNE_AUTHOR_EMAIL, MCCHEYNE_AUTHOR_UID } from '../netlify/functions/_shared/mccheyne-site-state.mjs';

const morning = '2026-12-04T01:00:00Z';
const check = () => checkDueCare(morning, new Date(morning));
beforeEach(() => {
  vi.resetAllMocks();
  f.enabled.mockReturnValue(true);
  f.user.mockResolvedValue({ email: MCCHEYNE_AUTHOR_EMAIL, emailVerified: true, disabled: false });
  f.grant.mockResolvedValue(true);
  f.lookup.mockResolvedValue({ data: [{due_on: '2026-12-04'}] });
  f.tokens.mockResolvedValue(['device']);
  f.get.mockResolvedValue({exists: false});
  f.txGet.mockResolvedValue({exists: false});
  f.send.mockResolvedValue({successCount: 1, failureCount: 0});
});

describe('RAAH due-date reminder', () => {
  it('reads only the current recipient’s due date, sending one neutral notification', async () => {
    await check();
    const url = new URL(f.lookup.mock.calls[0][0], 'https://fixture.invalid/');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      select: 'due_on', workspace_id: 'eq.default', assignee_uid: 'eq.' + MCCHEYNE_AUTHOR_UID,
      due_on: 'eq.2026-12-04', status: 'in.(open,deferred)', limit: '1',
    });
    expect(f.tokens).toHaveBeenCalledWith([MCCHEYNE_AUTHOR_UID]);
    expect(f.send).toHaveBeenCalledTimes(1);
    const [message, devices] = f.send.mock.calls[0];
    expect(message.notification).toEqual({title: '라아', body: '오늘 라아에서 확인할 돌봄 일정이 있습니다.'});
    expect(message.data).toEqual({url: '/raah?view=care-due'});
    expect(devices).toEqual(['device']);
  });
  it('exercises the read path without notifying during off-schedule checks', async () => {
    const afternoon = '2026-12-04T06:00:00Z';
    await checkDueCare(afternoon, new Date(afternoon));
    expect(f.lookup).toHaveBeenCalledTimes(1);
    expect(f.send).not.toHaveBeenCalled();
  });
  it('does not check tasks without active access', async () => {
    f.grant.mockResolvedValue(false);
    await check();
    expect(f.lookup).not.toHaveBeenCalled();
    expect(f.send).not.toHaveBeenCalled();
  });
  it('does not send after completion, stale delivery, or when already claimed', async () => {
    await checkDueCare(morning, new Date('2026-12-04T15:00:00Z'));
    expect(f.user).not.toHaveBeenCalled();
    f.lookup.mockResolvedValueOnce({data: []});
    await check();
    expect(f.tokens).not.toHaveBeenCalled();
    f.txGet.mockResolvedValue({exists: true});
    await check();
    expect(f.send).not.toHaveBeenCalled();
  });
  it('fails closed on unavailable care data or uncertain delivery', async () => {
    f.lookup.mockResolvedValueOnce({response: new Response(null, {status: 503})});
    await expect(check()).rejects.toThrow();
    expect(f.send).not.toHaveBeenCalled();
    f.send.mockRejectedValueOnce(new Error('private provider error'));
    await expect(check()).rejects.toThrow('REMINDER_DELIVERY_UNCERTAIN');
    expect(f.update).toHaveBeenCalledWith({status: 'needs_review'});
  });
});
