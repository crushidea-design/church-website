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
  it('publishes both December folders across all four tabs with Drive formatting and intact quotes', async () => {
    const io = makeIo();
    const weeks = [
      { ...folder, id: 'school_1213', name: '2026-12-13',
        description: '<b>[예배모범 7] &quot;물과 떡과 잔&quot;</b><br>이번주에는 예배에 포함되는 성례, 세례와 성찬에 대해서 배웁니다.' },
      { ...folder, id: 'school_1220', name: '2026-12-20',
        description: '<div>\u200b[예배모범 8] "주의 날을 거룩히"</div><div>이번주에는 예배모범 제 9장&nbsp;「주의 날을 거룩히 지키는 것에 관하여」을 통해 주일 성수에 대해서 배웁니다.</div>' },
    ];
    const namesByWeek = [
      ['강의원고_예배모범_7_물과떡과잔.pdf', '공과_웨스트민스터예배모범_7_물과떡과잔.pdf',
        '공과가이드_웨스트민스터예배모범_7_물과떡과잔.pdf', '2026 예배를 잇는 가정 39호.pdf'],
      ['강의원고_예배모범_8_주의날을거룩히.pdf', '공과_웨스트민스터예배모범_8_주의날을거룩히_최종본.pdf',
        '공과가이드_웨스트민스터예배모범_8_주의날을거룩히.pdf', '2026 예배를 잇는 가정 40호.pdf'],
    ];
    io.list.mockImplementation(async (id) => id === SCHOOL_FOLDER ? weeks :
      namesByWeek[weeks.findIndex((week) => week.id === id)].map((name, i) => ({ ...files[i], name, parents: [id] })));
    expect(await syncSchoolMaterials(io)).toMatchObject({ published: 8, held: 0, failed: 0 });
    const posts = io.publish.mock.calls.map(([c]) => c.week);
    expect(posts.slice(0, 4)).toEqual(Array(4).fill({ date: weeks[0].name, topicId: topic.id,
      title: '[예배모범 7] "물과 떡과 잔"', content: '이번주에는 예배에 포함되는 성례, 세례와 성찬에 대해서 배웁니다.' }));
    expect(posts.slice(4)).toEqual(Array(4).fill({ date: weeks[1].name, topicId: topic.id,
      title: '[예배모범 8] "주의 날을 거룩히"', content: '이번주에는 예배모범 제 9장 「주의 날을 거룩히 지키는 것에 관하여」을 통해 주일 성수에 대해서 배웁니다.' }));
  });
  it.each(['\r', '\r\n', '\u2028', '\u2029', '<br />', ' '])('reads the description separator %j', (separator) => {
    expect(parseWeek({ ...folder, description: '[예배모범 7] “성례”' + separator + '소개 글' }, catalog))
      .toMatchObject({ title: '[예배모범 7] “성례”', content: '소개 글' });
  });
  it.each([
    '[예배모범 7] 제목 소개',
    '[예배모범 7] "제목"<br>&nbsp;',
    '[예배모범 7] "제목"\n<script>본문</script>',
  ])('holds ambiguous or incomplete descriptions %j', (description) => {
      expect(() => parseWeek({ ...folder, description }, catalog)).toThrow('INVALID_WEEK_DESCRIPTION');
  });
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
