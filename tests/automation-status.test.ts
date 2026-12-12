import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { recordAutomationStatus, type AutomationStatus } from '../firebase-functions/src/automation-status';
import { AutomationEntries } from '../src/components/AdminAutomationStatus';

const sdk = vi.hoisted(() => ({ getAppDb: vi.fn() }));
vi.mock('../netlify/functions/_shared/firebase-admin.mjs', () => sdk);

describe('material automation reporting', () => {
  it('stores only counters, an allowed reason and a valid Sunday, replacing stale fields', async () => {
    const set = vi.fn();
    const doc = vi.fn(() => ({ set }));
    const collection = vi.fn(() => ({ doc }));
    sdk.getAppDb.mockReturnValue({ collection });
    const result = {
      status: 'pending' as const, reason: 'UNPUBLISHED_CONFLICT', success: 0, skipped: 3, held: 1, failed: 0,
      weekKey: '2027-01-03', email: 'private', source: 'private', token: 'private', finishedAt: 'private',
    };
    await recordAutomationStatus('familyWorship', result);
    expect(collection).toHaveBeenCalledWith('_material_automation_status');
    expect(doc).toHaveBeenCalledWith('familyWorship');
    expect(set).toHaveBeenCalledWith({
      status: 'pending', reason: 'UNPUBLISHED_CONFLICT', success: 0, skipped: 3, held: 1, failed: 0,
      weekKey: '2027-01-03', finishedAt: expect.any(Number),
    });
    await recordAutomationStatus('schoolMaterials', {
      status: 'error', reason: 'private', failed: 2, success: -1, held: 1.5, pending: NaN, weekKey: '2027-01-04',
    });
    expect(set).toHaveBeenLastCalledWith({ status: 'error', failed: 2, finishedAt: expect.any(Number) });
  });

  it('never fails an underlying job or logs the storage error, even during initialization', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const set = vi.fn().mockRejectedValue(new Error('private'));
      sdk.getAppDb.mockReturnValueOnce({ collection: () => ({ doc: () => ({ set }) }) })
        .mockImplementationOnce(() => { throw Error('private'); });
      for (const kind of ['missingAlert', 'familyWorship'] as const) {
        await expect(recordAutomationStatus(kind, { status: 'ok', success: 1 })).resolves.toBeUndefined();
      }
      expect(set).toHaveBeenCalledOnce();
      expect(warn).toHaveBeenCalledTimes(2);
      expect(JSON.stringify(warn.mock.calls)).not.toContain('private');
    } finally {
      warn.mockRestore();
    }
  });
});

describe('administrator automation cards', () => {
  const finishedAt = Date.parse('2027-01-02T20:15:00Z');
  const render = (results: AutomationStatus) => renderToStaticMarkup(createElement(AutomationEntries, { results }));

  it('distinguishes waiting for release, held posts, and checks without a new notification', () => {
    const html = render({
      familyWorship: { status: 'pending', pending: 1, reason: 'NOT_RELEASED', weekKey: '2027-01-03', finishedAt },
      schoolMaterials: { status: 'pending', held: 2, reason: 'UNPUBLISHED_CONFLICT', finishedAt },
      missingAlert: { status: 'pending', success: 1, pending: 1, sent: 0, reason: 'MISSING_MATERIAL', finishedAt },
    });
    expect(html).toContain('05:15 실행');
    expect(html).toContain('2027-01-03 주일');
    expect(html).toContain('/next/school?date=2027-01-03');
    expect(html).toContain('공개 대기');
    expect(html).toContain('월요일 오전 5시 15분');
    expect(html).toContain('보류 2건');
    expect(html).toContain('비공개 글');
    expect(html).toContain('점검 1건 · 확인 필요 1건 · 발송 0건');
  });

  it('does not present missing, failed, or skipped runs as a successful publication', () => {
    const html = render({
      familyWorship: null,
      schoolMaterials: { status: 'error', failed: 1, reason: 'private', finishedAt },
      missingAlert: { status: 'skipped', success: 0, sent: 0, finishedAt },
    });
    expect(html).toContain('기록 없음');
    expect(html).toContain('실패 1건');
    expect(html).toContain('대상 없음');
    expect(html).not.toContain('실행 완료');
    expect(html).not.toContain('private');
  });
});
