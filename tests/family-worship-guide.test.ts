import { describe, expect, it } from 'vitest';
import { currentGuideForWeek, hymnLink, parseGuideHeading, sundayFromName } from '../firebase-functions/src/family-worship-guide';

function pageWithTitle(title: string, header = '한우리 가정예배지_2026년 11월 다섯째주') {
  const item = (str: string, x: number, y: number) => ({ str, transform: [12, 0, 0, 12, x, y], width: 80 });
  const items = [
    item(header, 335, 563),
    item('한우리 가정예배지', 130, 541),
    item(title, 120, 510),
    item('읽을 본문: 누가복음 24장', 445, 510),
    item('눅 24:50-53', 140, 480),
  ];
  return (week: string) => parseGuideHeading(items, [0, 0, 842, 595], week);
}

describe('가정예배 게시 형식', () => {
  it.each(['승천하신 예수님', '"승천하신 예수님"', '“승천하신 예수님”'])(
    'prints exactly one pair of straight quotes around %s',
    (title) => {
      expect(pageWithTitle(title)('2026-11-29')).toEqual({
        title: '11월 29일 주간 가정예배교안',
        content: '"승천하신 예수님" 눅 24:50-53',
      });
    },
  );
  it('holds a printed week that disagrees with the filename', () => {
    expect(() => pageWithTitle('제목')('2026-11-22')).toThrow('PDF_WEEK_MISMATCH');
  });
  it('reads Sunday from existing naming conventions', () => {
    expect(sundayFromName('[가정예배지] 2026년 11월 29일 - 제목.pdf')).toBe('2026-11-29');
    expect(sundayFromName('home-worship-2026-12-06.pdf')).toBe('2026-12-06');
    expect(() => sundayFromName('2026년 12월 7일.pdf')).toThrow('INVALID_SUNDAY');
    expect(() => sundayFromName('교안.pdf')).toThrow('MISSING_WEEK');
  });
  it('rechecks the approved guide after upload and rejects a duplicate or replacement for the same Sunday', () => {
    const week = '2027-01-03';
    const original = { id: 'original', name: week + '.pdf' };
    const other = { id: 'other', name: '2027년 1월 3일 - 두 번째.pdf' };
    const unrelated = [{ id: 'later', name: '2027-01-10.pdf' }, { id: 'invalid', name: '교안.pdf' }];
    expect(currentGuideForWeek([...unrelated, original], week, original.id)).toBe(original);
    expect(() => currentGuideForWeek([original, other], week, original.id)).toThrow('MULTIPLE_PDFS_FOR_WEEK');
    expect(() => currentGuideForWeek([other], week, original.id)).toThrow('SOURCE_CHANGED');
    expect(() => currentGuideForWeek(unrelated, week, original.id)).toThrow('SOURCE_CHANGED');
  });
  it('accepts one YouTube video in the Drive description', () => {
    const link = 'https://www.youtube.com/watch?v=abcdefghijk';
    expect(hymnLink('https://youtu.be/abcdefghijk?si=example')).toBe(link);
    expect(hymnLink(link)).toBe(link);
    expect(hymnLink('<div><a href="' + link + '">' + link + '</a><br></div>')).toBe(link);
    expect(() => hymnLink('<a href="https://youtu.be/12345678901">' + link + '</a>')).toThrow('INVALID_HYMN_LINK');
    expect(() => hymnLink(link + '<br>' + link)).toThrow('INVALID_HYMN_LINK');
    for (const value of ['', 'https://example.org/?v=abcdefghijk', link + '\n' + link])
      expect(() => hymnLink(value)).toThrow('INVALID_HYMN_LINK');
  });
});
