import { describe, expect, it, vi } from 'vitest';
import {
  FOLDER,
  PDF,
  SCHOOL_FOLDER,
  parseWeek,
  syncSchoolMaterials,
  sunday,
  tabFromName,
  type Candidate,
  type DriveItem,
} from '../firebase-functions/src/sunday-school-materials';
import { schoolDrive } from '../firebase-functions/src/sunday-school-publisher';

const folder: DriveItem = {
  id: 'date_folder_123',
  name: '2026-12-06',
  description: '[예배모범 6] "온 교회가 노래합니다"\n이번 주는 시편찬송을 공부합니다.',
  parents: [SCHOOL_FOLDER],
  trashed: false,
  mimeType: FOLDER,
};
const topic = { id: 'westminster-directory', name: '예배모범', departmentSlug: 'elementary' };
const names = [
  '강의원고_예배모범_6.pdf',
  '공과_예배모범_6.pdf',
  '공과 가이드_예배모범_6.pdf',
  '2026 예배를 잇는 가정 38호.pdf',
];
const files = names.map(
  (name, i): DriveItem => ({ id: 'school_material_' + i, name, parents: [folder.id], mimeType: PDF, trashed: false }),
);
const catalog = [topic];
const makeIo = () => ({
  list: vi.fn(async (id: string): Promise<DriveItem[]> => (id === SCHOOL_FOLDER ? [folder] : files)),
  topics: vi.fn(async () => catalog),
  publish: vi.fn<(c: Candidate) => Promise<'published'>>().mockResolvedValue('published'),
  diagnostic: vi.fn(),
});

describe('주일학교 자료 자동 게시', () => {
  it('preserves title quotation marks and intro while sharing the exact CMS topic across all four tabs', async () => {
    const io = makeIo();
    expect(await syncSchoolMaterials(io)).toMatchObject({ published: 4, held: 0 });
    expect(io.publish.mock.calls.map(([c]) => c.tab)).toEqual([
      'elementary_script',
      'elementary_workbook',
      'elementary_guide',
      'family_column',
    ]);
    for (const [c] of io.publish.mock.calls)
      expect(c.week).toEqual({
        date: folder.name,
        topicId: topic.id,
        title: '[예배모범 6] "온 교회가 노래합니다"',
        content: '이번 주는 시편찬송을 공부합니다.',
      });
  });
  it('rechecks an unknown topic on the next run and publishes a partial week ahead of Sunday', async () => {
    const io = makeIo();
    io.topics.mockResolvedValueOnce([]);
    io.list.mockImplementation(async (id) => (id === SCHOOL_FOLDER ? [folder] : files.slice(0, 1)));
    expect((await syncSchoolMaterials(io)).held).toBe(1);
    expect(io.publish).not.toHaveBeenCalled();
    expect((await syncSchoolMaterials(io)).published).toBe(1);
  });
  it('requires an unambiguous active topic available to this department', () => {
    for (const options of [
      [{ ...topic, isVisible: false }],
      [{ ...topic, departmentSlug: 'other' }],
      [topic, { ...topic, id: 'duplicate' }],
    ])
      expect(() => parseWeek(folder, options)).toThrow(/TOPIC/);
    expect(() => parseWeek({ ...folder, description: '[예배모법 6] 제목\n예배모범' }, catalog)).toThrow(
      'UNKNOWN_TOPIC',
    );
  });
  it('isolates duplicates and non-PDF/shortcut items without blocking other tabs', async () => {
    const io = makeIo();
    io.list.mockImplementation(async (id) =>
      id === SCHOOL_FOLDER
        ? [folder]
        : [
            ...files,
            { ...files[0], id: 'duplicate_123' },
            { ...files[3], mimeType: 'application/vnd.google-apps.shortcut' },
          ],
    );
    expect(await syncSchoolMaterials(io)).toMatchObject({ published: 3, held: 1 });
    expect(io.diagnostic).toHaveBeenCalledWith(folder.name, 'MULTIPLE_FILES_FOR_TAB', 'elementary_script');
  });
  it('holds duplicate date folders and rejects non-Sundays and unrelated filenames', async () => {
    const io = makeIo();
    io.list.mockResolvedValue([folder, { ...folder, id: 'second_folder_1' }]);
    expect((await syncSchoolMaterials(io)).held).toBe(1);
    expect(io.publish).not.toHaveBeenCalled();
    expect(sunday('2026-02-30')).toBe(false);
    expect(sunday('2026-12-07')).toBe(false);
    expect(tabFromName('검토용.pdf')).toBeUndefined();
    expect(tabFromName('공과가이드_자료.pdf'.normalize('NFD'))).toBe('elementary_guide');
  });
  it('checks a PDF’s direct parent again before processing changed sources', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(folder)
      .mockResolvedValueOnce({ files: [{ ...files[0], parents: ['different_folder'] }] });
    await expect(
      schoolDrive(request).current({
        folder,
        file: files[0],
        tab: 'elementary_script',
        week: parseWeek(folder, catalog),
      }),
    ).rejects.toThrow('SOURCE_CHANGED');
  });
});
