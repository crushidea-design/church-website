import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { runTransaction, getDocs, setDoc, startAfter } = vi.hoisted(() => ({
  runTransaction: vi.fn(), getDocs: vi.fn(), setDoc: vi.fn(), startAfter: vi.fn(),
}));
vi.mock('../../lib/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, name: string) => name,
  doc: (_db: unknown, collectionName: string, id: string) => collectionName + '/' + id,
  where: vi.fn(), orderBy: vi.fn(), limit: vi.fn(), query: vi.fn(), getDocs, getDocsFromServer: getDocs, startAfter,
  onSnapshot: vi.fn(), deleteDoc: vi.fn(), deleteField: vi.fn(),
  Timestamp: class {
    static fromMillis(value: number) {
      return { value, isEqual: (other: { value: number }) => other.value === value };
    }
  },
  serverTimestamp: () => 'SERVER', writeBatch: vi.fn(), runTransaction, setDoc,
}));

import { fetchUnpublishedPreparationPosts, publishPreparationPosts, setSundaySchool2027Flag, undoPreparationPublication } from './api';

const initial = {
  youtubeUrl: 'https://youtu.be/abcdefghijk',
  title: '1월 말씀', category: 'next_generation', subCategory: 'family_worship', nextGenerationDepartmentSlug: 'elementary',
  nextGenerationWeekKey: '2027-01-03', updatedAt: 22, createdAt: 11, isPublished: false,
};
const draft = {
  id: 'a', title: initial.title, tabSlug: 'family_worship', weekKey: '2027-01-03', topicId: '',
  nextGenerationDepartmentSlug: 'elementary', scheduled: false, createdDate: '', isArchived: false, revision: '[11,22,null]',
};

describe('transition writes', () => {
  const update = vi.fn();
  let source: Record<string, unknown>;
  let pdfUrl: string | undefined;
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-03T05:00:00Z'));
    source = { ...initial };
    pdfUrl = 'https://storage.example.test/guide.pdf';
    getDocs.mockResolvedValue({ docs: [] });
    update.mockImplementation((_ref, changes) => { source = { ...source, ...changes }; });
    runTransaction.mockImplementation((_db, fn) => fn({ get: async (ref: string) => ({ data: () => ref.startsWith('posts/') ? source : { pdfUrl } }), update }));
  });
  afterEach(() => { vi.useRealTimers(); });

  it('pages older preparation posts without skipping the next record', async () => {
    const last = { id: 'a', data: () => initial };
    getDocs.mockResolvedValueOnce({ docs: Array(100).fill(last) }).mockResolvedValueOnce({ docs: [] });
    const page = await fetchUnpublishedPreparationPosts();
    expect(page.posts[0]).toEqual(draft);
    expect((await fetchUnpublishedPreparationPosts(page.cursor)).cursor).toBeUndefined();
    expect(startAfter).toHaveBeenCalledWith(last);
  });

  it('records only the successful posts and can undo their publication', async () => {
    const record = vi.fn();
    runTransaction.mockRejectedValueOnce(new Error('denied'));
    const result = await publishPreparationPosts([{ ...draft, id: 'b' }, draft], record);
    expect(result.failed).toEqual(['b']);
    expect(result.published).toHaveLength(1);
    expect(record).toHaveBeenCalledExactlyOnceWith(result.published[0]);
    expect(update).toHaveBeenCalledWith('posts/a', { isPublished: true, updatedAt: expect.anything() });
    await undoPreparationPublication(result.published[0]);
    expect(update).toHaveBeenLastCalledWith('posts/a', { isPublished: false, updatedAt: 'SERVER' });
    await expect(undoPreparationPublication(result.published[0])).rejects.toThrow();
  });

  it.each([
    { isPublished: true }, { isArchived: true }, { scheduledAt: 1 }, { category: 'community' },
    { title: '수정' }, { updatedAt: 44 }, { nextGenerationDepartmentSlug: 'young-adults' },
    { nextGenerationWeekKey: '2027-01-10' }, { subCategory: 'workbook_jaram' },
  ])('rejects conflicting changes after review %j', async (change) => {
    source = { ...source, ...change };
    expect(await publishPreparationPosts([draft])).toEqual({ published: [], failed: ['a'] });
    expect(update).not.toHaveBeenCalled();
  });

  it.each([{}, { isPublished: true }, { isArchived: true }])('holds another family post for this Sunday %j', async changes => {
    getDocs.mockResolvedValueOnce({ docs: [{ id: 'other', data: () => ({ ...initial, ...changes }) }] });
    expect((await publishPreparationPosts([draft])).failed).toEqual(['a']);
    expect(update).not.toHaveBeenCalled();
  });

  it('ignores itself and other tabs for the duplicate check', async () => {
    getDocs.mockResolvedValueOnce({ docs: [
      { id: 'a', data: () => initial },
      { id: 'other', data: () => ({ ...initial, nextGenerationTabSlug: 'family_column' }) },
    ] });
    expect((await publishPreparationPosts([draft])).failed).toEqual([]);
    expect(update).toHaveBeenCalledOnce();
  });

  it('requires both an attached PDF and a valid hymn video before publishing', async () => {
    pdfUrl = undefined;
    expect((await publishPreparationPosts([draft])).failed).toEqual(['a']);
    pdfUrl = 'https://storage.example.test/guide.pdf';
    source.youtubeUrl = 'https://example.org/youtu.be/abcdefghijk';
    expect((await publishPreparationPosts([draft])).failed).toEqual(['a']);
    expect(update).not.toHaveBeenCalled();
  });

  it('refuses to undo a subsequently edited post', async () => {
    const result = await publishPreparationPosts([draft]);
    source = { ...source, updatedAt: { isEqual: () => false } };
    await expect(undoPreparationPublication(result.published[0])).rejects.toThrow();
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('writes the flag with merge so other settings stay', async () => {
    await setSundaySchool2027Flag(true);
    expect(setDoc).toHaveBeenCalledWith('settings/next_generation_flags', { sunday_school_2027: true }, { merge: true });
  });
});
