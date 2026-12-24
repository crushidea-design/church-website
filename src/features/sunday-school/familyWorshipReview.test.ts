import { beforeEach, describe, expect, it, vi } from 'vitest';
import { existingMaterialMessage, existingWeeklyMaterials } from './familyWorshipReview';

const { getDocsFromServer, where } = vi.hoisted(() => ({
  getDocsFromServer: vi.fn(), where: vi.fn(),
}));
vi.mock('../../lib/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({ collection: vi.fn(), query: vi.fn(), where, getDocsFromServer }));

const week = '2027-01-10';
const tabs = ['elementary_script', 'family_column', 'family_worship',
  'workbook_jaram', 'workbook_seum', 'workbook_didim', 'guide_jaram', 'guide_seum', 'guide_didim'];
const post = (id: string, subCategory: string, options = {}) => ({
  id, data: () => ({ subCategory, isPublished: false, ...options }),
});

describe('weekly school upload conflicts', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    getDocsFromServer.mockResolvedValue({ docs: [] });
  });

  it.each(tabs)('checks the first 2027 Sunday for %s and skips the 2026 workflow', async tab => {
    getDocsFromServer.mockResolvedValue({ docs: [post('draft', tab)] });
    expect(await existingWeeklyMaterials('2026-12-27', [tab], true)).toEqual([]);
    expect(getDocsFromServer).not.toHaveBeenCalled();
    expect(await existingWeeklyMaterials('2027-01-03', [tab], true)).toMatchObject([{ id: 'draft', tab }]);
    expect(where).toHaveBeenCalledWith('category', '==', 'next_generation');
    expect(where).toHaveBeenCalledWith('nextGenerationWeekKey', '==', '2027-01-03');
    expect(where).not.toHaveBeenCalledWith('isPublished', '==', true);
  });

  it('skips repeatable notices, old guides, legacy workbooks and other departments', async () => {
    const others = ['seed_songs_stories', 'school_events', 'parent_guide', 'elementary_guide', 'elementary_workbook', 'pilgrim_lecture'];
    expect(await existingWeeklyMaterials(week, others, true)).toEqual([]);
    expect(getDocsFromServer).not.toHaveBeenCalled();
  });

  it('names only conflicting tabs and distinguishes public, private and archived materials in one query', async () => {
    getDocsFromServer.mockResolvedValueOnce({ docs: [
      post('a', 'old', { nextGenerationTabSlug: 'elementary_script', isPublished: true }),
      post('b', 'workbook_seum'),
      post('c', 'family_column', { isArchived: true }),
      post('d', 'workbook_didim'),
    ] });
    const matches = await existingWeeklyMaterials(week, ['elementary_script', 'workbook_jaram', 'workbook_seum', 'family_column'], true);
    expect(getDocsFromServer).toHaveBeenCalledOnce();
    expect(matches.map(m => m.id)).toEqual(['a', 'b', 'c']);
    const message = existingMaterialMessage(week, matches);
    expect(message).toContain('수업원고 (공개)');
    expect(message).toContain('세움반 공과 (비공개)');
    expect(message).toContain('예배를 잇는 가정 (보관)');
    expect(message).not.toContain('자람반');
    expect(message).not.toContain('디딤반');
  });

  it('queries only published materials for a non-admin', async () => {
    expect(await existingWeeklyMaterials(week, ['workbook_didim'], false)).toEqual([]);
    expect(where).toHaveBeenCalledWith('isPublished', '==', true);
  });

  it('rechecks after upload without counting its own draft or a different class', async () => {
    const own = post('own', 'workbook_jaram');
    getDocsFromServer.mockResolvedValueOnce({ docs: [own, post('other-class', 'workbook_seum')] })
      .mockResolvedValueOnce({ docs: [own, post('new', 'workbook_jaram')] });
    const check = () => existingWeeklyMaterials(week, ['workbook_jaram'], true, 'own');
    expect(existingMaterialMessage(week, await check())).toBe('');
    expect(await check()).toMatchObject([{ id: 'new', tab: 'workbook_jaram' }]);
  });

  it('never reports a server error as a missing resource', async () => {
    getDocsFromServer.mockRejectedValueOnce(new Error('offline'));
    await expect(existingWeeklyMaterials(week, ['family_worship'], true)).rejects.toThrow('offline');
  });
});
