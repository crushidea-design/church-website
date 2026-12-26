import { describe, expect, it, vi } from 'vitest';
import { familyApproved } from '../firebase-functions/src/family-worship-approval';
import { REVIEW_FOLDER } from '../firebase-functions/src/family-worship-guide';
import { MCCHEYNE_AUTHOR_EMAIL } from '../netlify/functions/_shared/mccheyne-site-state.mjs';

const approver = 'people/42';
const file = {
  id: 'family-guide-01',
  parents: [REVIEW_FOLDER],
  createdTime: '2027-01-02T15:00:00Z',
  modifiedTime: '2027-01-03T14:00:00Z',
  lastModifyingUser: { emailAddress: MCCHEYNE_AUTHOR_EMAIL },
};
const target = { driveItem: { name: 'items/' + file.id } };
const actor = { user: { knownUser: { personName: approver } } };
const other = { user: { knownUser: { personName: 'people/other' } } };
const upload = { detail: { create: { upload: {} } } };
const edit = { detail: { edit: {} } };
const share = { detail: { permissionChange: { addedPermissions: [{ role: 'VIEWER' }] } } };
const move = {
  timestamp: '2027-01-03T12:00:00Z',
  detail: { move: { addedParents: [{ driveItem: { name: 'items/' + REVIEW_FOLDER } }] } },
};
const page = (...actions: unknown[]) => ({ activities: [{ targets: [target], actors: [actor], actions }] });
const approved = (actions: unknown[], source = file) =>
  familyApproved(async () => page(...actions), source, '2027-01-03', approver);

describe('가정예배지 검수자 확인', () => {
  it('accepts a direct upload and a later description edit by the reviewer', async () => {
    expect(await approved([upload, edit])).toBe(true);
    expect(await approved([upload, move, edit])).toBe(true);
    expect(await approved([{ ...move, timestamp: '2027-01-03T15:00:00Z' }])).toBe(true);
  });
  it('ignores the access record that Drive groups with an upload into a shared folder', async () => {
    expect(await approved([upload, share])).toBe(true);
    expect(await approved([share, upload, edit])).toBe(true);
    // Access alone proves nothing, and someone else's change still needs a review.
    expect(await approved([share])).toBe(false);
    expect(await approved([upload, { ...share, actor: other }])).toBe(false);
    for (const detail of [{ delete: {} }, { restore: {} }, { comment: {} }, {}])
      expect(await approved([upload, { detail }])).toBe(false);
  });
  it('does not accept a copy, unverified upload, other editor or wrong target', async () => {
    for (const actions of [[], [edit], [{ detail: { create: { copy: {} } } }], [{ ...upload, actor: other }],
      [upload, { ...edit, actor: other }], [upload, { ...edit, actor: null }], [upload, { ...move, actor: other }],
      [{ ...upload, target: { driveItem: { name: 'items/other' } } }], [upload, { ...move, detail: { move: {} } }]])
      expect(await approved(actions)).toBe(false);
    expect(await approved([upload], { ...file, lastModifyingUser: { emailAddress: 'other@example.com' } })).toBe(false);
    expect(await approved([upload], { ...file, parents: ['other'] })).toBe(false);
  });
  it('keeps the Sunday boundary for direct uploads and moves', async () => {
    const early = { ...file, createdTime: '2027-01-02T14:59:59Z' };
    expect(await approved([upload], early)).toBe(false);
    expect(await approved([upload, { ...move, timestamp: '2027-01-02T14:59:59Z' }], early)).toBe(false);
    expect(await approved([upload, move], early)).toBe(true);
  });
  it('explains a refusal with a fixed code and no account details', async () => {
    const reasons: string[] = [];
    const check = (actions: unknown[], source: typeof file = file) =>
      familyApproved(async () => page(...actions), source, '2027-01-03', approver, code => reasons.push(code));
    await check([upload], { ...file, lastModifyingUser: {} as typeof file.lastModifyingUser });
    await check([upload], { ...file, lastModifyingUser: { emailAddress: 'other@example.com' } });
    await check([edit]);
    await check([upload], { ...file, createdTime: '2027-01-02T14:59:59Z' });
    await check([upload, { ...edit, actor: other }]);
    expect(reasons).toEqual(['LAST_EDITOR_HIDDEN', 'LAST_EDITOR_MISMATCH', 'UPLOAD_EVIDENCE_MISSING',
      'UPLOADED_BEFORE_SUNDAY', 'ACTIVITY_ACTOR_OR_TARGET_UNVERIFIED']);
    expect(await check([upload, edit])).toBe(true);
    expect(reasons).toHaveLength(5);
  });
  it('checks all pages and rejects incomplete or ambiguous evidence', async () => {
    const next = { ...page(upload), nextPageToken: 'more' };
    const request = vi.fn().mockResolvedValueOnce(next).mockResolvedValueOnce(page({ ...edit, actor: other }));
    expect(await familyApproved(request, file, '2026-12-13', approver)).toBe(false);
    expect(request).toHaveBeenCalledTimes(2);
    expect(await familyApproved(async () => next, file, '2026-12-13', approver)).toBe(false);
    expect(await familyApproved(async () => ({ activities: [{ actors: [actor, other], targets: [target], actions: [upload] }] }),
      file, '2026-12-13', approver)).toBe(false);
  });
});
