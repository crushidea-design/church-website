import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MaterialBell, MaterialInbox } from '../src/features/next-generation/MaterialInbox';
import { materialPush } from '../firebase-functions/src/material-inbox';
import { buildNotificationMessage } from '../netlify/functions/_shared/firebase-admin.mts';
import { handleNextGenerationBadgePayload, setNextGenerationBadgeCount } from '../src/services/appBadgeService';

const viewer = vi.hoisted(() => ({
  materialInbox: false, user: { uid: 'recipient' }, unreadCount: 1, inboxStatus: 'ready',
  markNotificationRead: vi.fn(),
  notifications: [{ id: 'hold', kind: 'family', week: '2026-12-27', isRead: false, message: '찬송 링크 확인' }],
}));
vi.mock('../src/lib/nextGenerationAuth', () => ({ useNextGenerationAuth: () => viewer }));

const target = { kind: 'family' as const, week: '2026-12-27' };
const push = (count: number) => buildNotificationMessage(materialPush(target, ['찬송 링크 확인'], count));
const render = (path: string) => renderToStaticMarkup(
  <MemoryRouter initialEntries={[path]}><MaterialBell /><MaterialInbox /></MemoryRouter>,
);

describe('material alert inbox and home screen badge', () => {
  afterEach(() => { vi.unstubAllGlobals(); viewer.materialInbox = false; });

  it('opens the inbox from a push without reading other notices or showing it to another viewer', () => {
    const path = new URL(push(1).data.url);
    expect(render(path.pathname + path.search)).toBe('');
    viewer.materialInbox = true;
    expect(render('/next/school')).toContain('자료 알림함, 읽지 않은 알림 1개');
    expect(render('/next/school')).not.toContain('찬송 링크 확인');
    const html = render(path.pathname + path.search);
    expect(html).toContain('가정예배지 · 2026-12-27');
    expect(html).toContain('찬송 링크 확인');
    expect(html).toContain('읽음으로 표시');
    expect(viewer.markNotificationRead).not.toHaveBeenCalled();
  });

  it('keeps the school week and uses the actual unread count on repeated foreground messages', async () => {
    const message = buildNotificationMessage(materialPush({ kind: 'school', week: '2027-01-10' }, ['공과'], 2));
    expect(message.data).toMatchObject({ appScope: 'next', badgeCount: '2' });
    expect(message.data.url).toBe('https://builttogether.church/next/school?date=2027-01-10&inbox=materials');
    const setAppBadge = vi.fn(), clearAppBadge = vi.fn();
    vi.stubGlobal('navigator', { setAppBadge, clearAppBadge });
    vi.stubGlobal('BroadcastChannel', undefined);
    vi.stubGlobal('localStorage', { setItem: vi.fn() });
    await handleNextGenerationBadgePayload(message);
    await handleNextGenerationBadgePayload(message);
    await setNextGenerationBadgeCount(1);
    await setNextGenerationBadgeCount(0);
    expect(setAppBadge.mock.calls).toEqual([[2], [2], [1]]);
    expect(clearAppBadge).toHaveBeenCalledOnce();
  });

  it('sets the badge on a background notification without displaying a second banner', async () => {
    const setAppBadge = vi.fn(), showNotification = vi.fn();
    const onBackgroundMessage = vi.fn();
    runInNewContext(readFileSync('public/firebase-messaging-sw.js', 'utf8'), {
      importScripts: vi.fn(), console: { log: vi.fn(), warn: vi.fn() }, Response,
      firebase: { initializeApp: vi.fn(), messaging: () => ({ onBackgroundMessage }) },
      clients: { matchAll: async () => [] }, caches: { open: async () => ({ put: vi.fn() }) },
      self: { navigator: { setAppBadge }, registration: { showNotification }, addEventListener: vi.fn() },
    });
    const receive = onBackgroundMessage.mock.calls[0][0];
    await receive(push(1));
    await receive(push(2));
    expect(setAppBadge.mock.calls).toEqual([[1], [2]]);
    expect(showNotification).not.toHaveBeenCalled();
  });
});
