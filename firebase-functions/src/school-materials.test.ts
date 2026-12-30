import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { canPreview, preparationBatch, preparationWeek } from './school-preparation';
const mock = vi.hoisted(() => ({
  rows: new Map<string, Record<string, unknown>>(), download: vi.fn(), save: vi.fn(), metadata: vi.fn(),
}));
vi.mock('../../netlify/functions/_shared/firebase-admin.mjs', () => ({
  initializeFirebaseAdmin: () => true, isVerifiedOwner: () => false,
  jsonResponse: (data: unknown, status: number) => Response.json(data, { status }),
  verifyRequestUser: (req: Request) => Promise.resolve({ uid: req.headers.get('authorization')?.slice(7) }),
  getAppDb: () => ({ collection: (name: string) => ({
    doc: (id: string) => ({ get: async () => ({ data: () => mock.rows.get(name + '/' + id) }) }),
    where() { return this; }, select() { return this; }, orderBy() { return this; }, limit() { return this; },
    get: async () => ({ docs: [...mock.rows].filter(([key]) => key.startsWith('posts/'))
      .map(([key, value]) => ({ id: key.slice(6), data: () => value })) }),
  }) }),
}));
vi.mock('firebase-admin/storage', () => ({
  getStorage: () => ({ bucket: () => ({ file: () => ({
    getMetadata: mock.metadata, download: mock.download, save: mock.save,
  }) }) }),
}));
import handler, { filePath } from './school-materials';

const run = (path: string, uid = '', upload = false) => handler(new Request('https://example.com/api/school/' + path, {
  headers: uid ? { Authorization: 'Bearer ' + uid, 'Content-Type': 'application/pdf' } : {},
  ...(upload ? { method: 'POST', body: '%PDF-1' } : {}),
}));
const file = 'guide-file?post=guide&index=0';
afterEach(() => vi.useRealTimers());
const list = 'materials?tab=guide_jaram&tab=workbook_jaram&tab=elementary_guide';

beforeEach(() => {
  vi.resetAllMocks();
  mock.rows.clear();
  for (const [id, profile] of Object.entries({
    parent: { department: '학부모', groupIds: ['jaram'] }, teacher: { department: '교사', groupIds: ['jaram'] },
    other: { department: '교사', groupIds: ['seum'] }, pending: { department: '교사', role: 'pending', groupIds: ['jaram'] },
    staff: { isNextGenerationAdmin: true }, student: { department: '학생' },
  })) mock.rows.set('next_generation_members/' + id, { role: 'member', ...profile });
  for (const [id, tab] of Object.entries({ guide: 'guide_jaram', common: 'elementary_guide', lesson: 'workbook_jaram' })) {
    mock.rows.set('posts/' + id, { category: 'next_generation', subCategory: tab, isPublished: true });
  }
  mock.rows.set('next_generation_post_files/guide', { postId: 'guide',
    pdfBase64: 'material-attachments:[{"storagePath":"pdfs/guide.pdf"}]' });
  mock.metadata.mockResolvedValue([{ contentType: 'application/pdf', size: 4,
    generation: 1, metadata: { schoolGuide: 'guide_jaram', schoolGuidePost: 'guide' } }]);
  mock.download.mockResolvedValue([Buffer.from('%PDF')]);
});

it('opens only the next Sunday in Seoul', () => {
  expect(preparationWeek(new Date('2026-12-26T14:59:59Z'))).toBeNull();
  expect(preparationWeek(new Date('2026-12-26T15:00:00Z'))).toBe('2027-01-03');
  expect(preparationWeek(new Date('2027-01-02T15:00:00Z'))).toBe('2027-01-10');
});

it('checks the active teacher, exact week, assignment and private object on every preview request', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-28T12:00:00Z'));
  const week = '2027-01-03';
  const list = 'preparation?week=' + week;
  const pdf = list + '&tab=workbook_jaram';
  const set = vi.fn(async (row: object) => mock.rows.set('_sunday_school_previews/' + week, row));
  const db = { collection: () => ({ doc: () => ({
    set, get: async () => ({ data: () => mock.rows.get('_sunday_school_previews/' + week) }),
  }) }) } as Parameters<typeof preparationBatch>[0];
  const batch = preparationBatch(db, 'bucket');
  mock.rows.set('settings/next_generation_flags', { sunday_school_2027: true });
  const ids = ['elementary_script', 'workbook_jaram', 'workbook_seum', 'workbook_didim', 'family_column'] as const;
  for (const tab of ids) await batch.stage(week, tab, Buffer.from('%PDF'));
  await batch.commit();
  const repeat = preparationBatch(db, 'bucket');
  for (const tab of ids) await repeat.stage(week, tab, Buffer.from('%PDF'));
  await repeat.commit();
  expect(mock.save).toHaveBeenCalledTimes(5);
  const options = mock.save.mock.calls[1][1];
  expect(options.metadata.cacheControl).toContain('no-store');
  expect(options.metadata.metadata.schoolGuide).toBe('preparation');
  expect(options.metadata.metadata).not.toHaveProperty('firebaseStorageDownloadTokens');
  mock.metadata.mockResolvedValue([{ ...options.metadata, generation: 1, size: 4 }]);
  for (const uid of ['', 'parent', 'student', 'pending']) {
    for (const path of [list, pdf, list + '&tab=elementary_script'])
      expect((await run(path, uid)).status).toBe(uid ? 403 : 401);
  }
  expect((await run(pdf, 'other')).status).toBe(403);
  expect((await run(list + '&tab=guide_jaram', 'teacher')).status).toBe(403);
  expect(mock.metadata).not.toHaveBeenCalled();
  expect(await (await run(list, 'teacher')).json()).toEqual({ week, tabs: ['elementary_script','workbook_jaram','family_column'] });
  expect(await (await run(list, 'staff')).json()).toEqual({ week, tabs: ids });
  expect(await (await run(pdf, 'teacher')).text()).toBe('%PDF');
  mock.rows.get('next_generation_members/teacher')!.groupIds = ['seum'];
  expect((await run(pdf, 'teacher')).status).toBe(403);
  expect((await run(list + '&tab=workbook_seum', 'staff')).status).toBe(403);
  expect(mock.download).toHaveBeenCalledTimes(1);
  await preparationBatch(db, 'bucket').commit();
  expect((await run(pdf, 'staff')).status).toBe(404);
  vi.setSystemTime(new Date('2027-01-02T15:00:00Z'));
  expect((await run(list, 'staff')).status).toBe(403);
});

it.each(['', 'parent', 'pending', 'student', 'other'])('filters the list and refuses answer files for %s', async uid => {
  const { posts } = await (await run(list, uid)).json();
  expect(posts.map((p: { id: string }) => p.id)).toEqual(uid === 'other' ? ['common', 'lesson'] : ['lesson']);
  expect((await run(file, uid)).status).toBe(uid ? 403 : 401);
  expect(mock.metadata).not.toHaveBeenCalled();
  expect(mock.download).not.toHaveBeenCalled();
});

it('checks the active assignment, publication, object label and post binding on each read', async () => {
  const response = await run(file, 'teacher');
  expect(await response.text()).toBe('%PDF');
  expect(response.headers.get('cache-control')).toContain('no-store');
  mock.metadata.mockResolvedValueOnce([{ metadata: { schoolGuide: 'guide_seum' } }]);
  expect((await run(file, 'teacher')).status).toBe(403);
  mock.metadata.mockResolvedValueOnce([{ metadata: { schoolGuide: 'guide_jaram', schoolGuidePost: 'x' } }]);
  expect((await run(file, 'teacher')).status).toBe(403);
  mock.rows.get('posts/guide')!.isPublished = false;
  expect((await run(file, 'teacher')).status).toBe(403);
  expect((await run(file, 'staff')).status).toBe(200);
  mock.rows.get('posts/guide')!.isPublished = true;
  mock.rows.get('next_generation_members/teacher')!.role = 'rejected';
  expect((await run(file, 'teacher')).status).toBe(403);
  expect(filePath({pdfUrl:'https://example.com/other.pdf'},0)).toBeUndefined();
  expect(filePath({ attachments: [{ storagePath: 'other/file' }] },0)).toBeUndefined();
});

it('only a manager can create new private files, without public download tokens', async () => {
  const upload = 'guide-upload?tab=guide_jaram';
  expect((await run(upload, 'teacher', true)).status).toBe(403);
  expect((await run(upload, 'staff', true)).status).toBe(200);
  expect(mock.save).toHaveBeenCalledTimes(1);
  const settings = mock.save.mock.calls[0][1].metadata;
  expect(settings.metadata.schoolGuide).toBe('guide_jaram');
  expect(settings.metadata.firebaseStorageDownloadTokens).toBeUndefined();
});

it.each(['seum', 'didim'])('shares next-week %s preparation with both assigned teachers only', level => {
  for (const room of [level + '1', level + '2']) {
    const member = { role: 'member', departments: ['청년', '교사'], groupIds: [room] };
    expect(canPreview('workbook_' + level, member, false)).toBe(true);
    expect(canPreview('workbook_' + (level === 'seum' ? 'didim' : 'seum'), member, false)).toBe(false);
    expect(canPreview('workbook_' + level, { ...member, departments: ['학부모'] }, false)).toBe(false);
  }
});
