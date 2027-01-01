import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SchoolLibraryPage from '../SchoolLibraryPage';
import { DEFAULT_SCHOOL_CLASSES, DEFAULT_SCHOOL_CURRICULUM, DEFAULT_SCHOOL_TERMS } from '../seedData';
import { WEEKLY_TAB_NAMES } from './weeklyMaterials';

// Render the actual school page, its weekly shortcuts, class selector, library and
// highlight band. Replace data sources and child panels that subscribe to Firestore.
const example = vi.hoisted(() => ({
  role: '학부모', groupId: 'seum', sibling: '', commonTitle: '', approved: true, sunday: '2027-01-10', today: '', waiting: false,
  postsLoading: false, postsError: null as string | null,
  extra: [] as Array<{ id: string; nextGenerationTabSlug: string; nextGenerationWeekKey: string; isPublished: boolean; isArchived?: boolean }>,
}));
vi.mock('../../../lib/auth', () => ({ useAuth: () => ({ role: 'regular', loading: false }) }));
vi.mock('../../../lib/nextGenerationAuth', () => ({
  STUDENT_ACCESSIBLE_TAB_SLUGS: ['elementary_workbook'],
  useNextGenerationAuth: () => ({
    user: example.role ? { uid: 'test' } : null,
    member: example.role ? {
      department: example.role, role: example.approved ? 'member' : 'pending',
      groupId: example.role === '학생' ? example.groupId : undefined,
      groupIds: example.role === '교사' ? [example.groupId] : [],
    } : null,
    hasAccess: example.approved, isMember: example.approved && example.role !== '교역자', isPastor: example.role === '교역자', loading: false,
  }),
}));
vi.mock('../../../lib/nextGenerationCms', () => ({ useNextGenerationTopics: () => [] }));
vi.mock('../../../lib/attachments', () => ({ getPostAttachments: () => [] }));
vi.mock('../identity', () => ({ useSchoolIdentity: () => ({ identity: { motto: '예시 표어', verseRef: '골 2:6-7' } }) }));
vi.mock('../api', () => ({
  useSundaySchoolCatalog: () => ({
    terms: DEFAULT_SCHOOL_TERMS, classes: DEFAULT_SCHOOL_CLASSES,
    curriculum: DEFAULT_SCHOOL_CURRICULUM.map(entry => entry.date === '2027-01-10'
      ? { ...entry, memory: { jaram: '자람 암송 구절', seum: '세움 암송 구절', didim: '디딤 암송 구절' } } : entry),
  }),
}));
vi.mock('./useSchoolDay', () => ({ useSchoolDay: () => ({ sunday: example.sunday, today: example.today || example.sunday }) }));
vi.mock('../journey/useJourneyChildren', () => ({
  useJourneyChildren: () => {
    const children = example.approved && ['학부모', '학생'].includes(example.role)
      ? [example.groupId, example.sibling].filter(Boolean).map(classId => ({
        uid: classId, name: '예시', classId, viewer: example.role === '학생' ? 'student' : 'parent',
      }))
      : [];
    return { children, empty: !children.length };
  },
}));
vi.mock('./useSchoolPosts', () => ({
  useSchoolPosts: () => ({
    posts: [...example.extra, ...['2027-01-03', '2027-01-10'].flatMap(week =>
      [...Object.keys(WEEKLY_TAB_NAMES), 'seed_songs_stories']
        .filter(tab => !(example.waiting && tab === 'family_worship' && week === example.sunday))
        .map(tab => ({
          id: week + '-' + tab, nextGenerationTabSlug: tab, nextGenerationWeekKey: week,
          title: tab === 'family_worship' ? '주간 가정예배교안' : example.commonTitle || tab,
          content: tab === 'family_worship' ? '"여기까지 도우신 하나님" 삼상 7:3-14' : '',
          isPublished: true, createdAt: new Date(week),
        })))],
    error: example.postsError, loading: example.postsLoading, retry: vi.fn(),
  }),
}));
vi.mock('../admin/WeekPreparation', () => ({ default: () => '교역자용 준비 화면' }));
vi.mock('../journey/JourneyChildCard', () => ({ default: () => '여정 기록' }));
vi.mock('../reading/ReadingPanel', () => ({ default: () => null }));
vi.mock('../../word-fruit/FamilyWorshipSharePanel', () => ({ default: () => '가정 이야기 작성 양식' }));
vi.mock('../../../pages/NextGenerationQA', () => ({ default: () => '질문 작성' }));

const tabs = Object.entries({ ...WEEKLY_TAB_NAMES, seed_songs_stories: '씨앗반 찬송·동화', elementary_guide: '교사용 공과 가이드', parent_guide: '부모 안내', school_events: '수련회' })
  .map(([id, name]) => ({ id, name, slug: id, description: '', icon: () => null, departmentSlug: 'elementary' }));

function renderHome(search = '') {
  return renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/next/school' + search] },
    createElement(SchoolLibraryPage, { tabs })));
}

describe('2027 school home by viewer', () => {
  beforeEach(() => {
    example.extra = [];
    example.postsLoading = false;
    example.postsError = null;
    Object.assign(example, { role: '학부모', groupId: 'seum', sibling: '', commonTitle: '', approved: true, sunday: '2027-01-10', today: '', waiting: false });
  });

  it('waits for a confirmed material date, including a retry on a Sunday without class', () => {
    example.sunday = '2026-12-27';
    example.extra = [{ id: 'prev', nextGenerationTabSlug: 'elementary_script', nextGenerationWeekKey: '2026-12-20', isPublished: true }];
    const weekly = () => renderHome().split('id="school-week"')[1].split('</section>')[0];
    example.postsLoading = true;
    const pending = weekly();
    expect(pending).toContain('자료 확인 중');
    expect(pending).not.toMatch(/이번 주 강의자료|최근 강의자료|<time|\/next\/post\/prev/);

    example.postsLoading = false;
    example.postsError = '자료를 불러오는 중 오류가 발생했습니다.';
    const failed = weekly();
    expect(failed).toContain('다시 확인');
    expect(failed).not.toMatch(/이번 주 강의자료|최근 강의자료|<time|\/next\/post\/prev/);

    example.postsError = null;
    expect(weekly()).toContain('2026년 12월 20일');
    example.extra = [];
    expect(weekly()).not.toMatch(/이번 주 강의자료|최근 강의자료|<time/);
  });

  it.each(['교사', '학부모', '학생', ''])('keeps the last class and the January opening separate for %s', role => {
    Object.assign(example, { role, approved: !!role, sunday: '2026-12-27' });
    example.extra = [
      { id: 'prev', nextGenerationTabSlug: 'elementary_script', nextGenerationWeekKey: '2026-12-20', isPublished: true },
      { id: 'draft', nextGenerationTabSlug: 'family_column', nextGenerationWeekKey: '2026-12-20', isPublished: false },
      { id: 'older', nextGenerationTabSlug: 'family_column', nextGenerationWeekKey: '2026-12-13', isPublished: true },
      { id: 'old-sheet', nextGenerationTabSlug: 'family_worship', nextGenerationWeekKey: '2026-12-20', isPublished: true },
    ];
    const html = renderHome('?highlight=journey');
    expect(html).toContain('다음 수업');
    expect(html).toContain('2027년 1월 3일');
    expect(html).toContain('12월 27일은 주일학교 수업이 없습니다.');
    expect(html).toContain('최근 강의자료');
    expect(html).toContain('2026년 12월 20일');
    expect(html).toContain('/next/post/prev');
    expect(html).not.toMatch(/주일 자료를 준비|예배지를 준비|\/next\/post\/(draft|older)/);
    expect(html.includes('/next/post/old-sheet')).toBe(role === '학부모' || role === '교사');
    expect(html.includes('/next/post/2027-01-03-elementary_script')).toBe(role === '교사');
    expect(html.includes('/next/post/2027-01-03-guide_seum')).toBe(role === '교사');
    if (role === '학부모') expect(html).toContain('2026-12-27 주일부터 이어지는 한 주');
  });

  it('skips empty weeks, drafts and other classes, without mixing the current worship sheet into old lessons', () => {
    example.sunday = '2027-01-24';
    example.extra = [
      { id: 'wrong-class', nextGenerationTabSlug: 'workbook_jaram', nextGenerationWeekKey: '2027-01-17', isPublished: true },
      { id: 'archived', nextGenerationTabSlug: 'elementary_script', nextGenerationWeekKey: '2027-01-17', isPublished: true, isArchived: true },
      { id: 'draft', nextGenerationTabSlug: 'elementary_script', nextGenerationWeekKey: '2027-01-17', isPublished: false },
      { id: 'weekday', nextGenerationTabSlug: 'elementary_script', nextGenerationWeekKey: '2027-01-19', isPublished: true },
      { id: 'current', nextGenerationTabSlug: 'family_worship', nextGenerationWeekKey: example.sunday, isPublished: true },
    ];
    const html = renderHome('?highlight=journey');
    expect(html).toContain('2027년 1월 10일');
    expect(html).toContain('/next/post/2027-01-10-workbook_seum');
    expect(html).not.toMatch(/\/next\/post\/(wrong-class|archived|draft|weekday|2027-01-10-family_worship)/);
    expect(html).toContain('이번 주 가정예배지');
    expect(html).toContain('2027년 1월 24일');
    expect(html).toContain('이번 주 가정예배지 보기');
    expect(html).toContain('2027-01-24 주일부터 이어지는 한 주');
    expect(html).not.toContain('예배를 잇는 가정 읽기');
    example.extra.push({ id: 'new', nextGenerationTabSlug: 'elementary_script', nextGenerationWeekKey: example.sunday, isPublished: true });
    const updated = renderHome();
    expect(updated).toContain('이번 주 강의자료');
    expect(updated).toContain('/next/post/new');
    expect(updated).not.toMatch(/최근 강의자료|\/next\/post\/2027-01-10-/);
  });

  it.each([
    ['2027-01-10', '제1문', 1],
    ['2027-01-17', '제2문', 2],
    ['2027-01-24', '제3~5문', 5],
  ] as const)('shows question progress on %s', (date, label, last) => {
    example.sunday = date;
    const html = renderHome();
    expect(html).toContain('>' + label + '</strong> / 전체 129문');
    expect(html).toContain('aria-valuemax="129"');
    expect(html).toContain('aria-valuenow="' + last + '"');
    expect(html).toContain('aria-valuetext="' + label + ' / 전체 129문');
  });

  it('presents the shared lesson title once and keeps each resource reachable', () => {
    example.commonTitle = '물과 떡과 잔';
    const html = renderHome();
    expect(html.split(example.commonTitle)).toHaveLength(2);
    for (const tab of ['elementary_script', 'workbook_seum', 'family_column', 'family_worship']) {
      expect(html.split('/next/post/2027-01-10-' + tab)).toHaveLength(2);
    }
    expect(html).not.toContain('/next/post/2027-01-03-');
    expect(html).toContain('aria-expanded="false" aria-controls="school-library-content"');
    expect(html).not.toContain('이름 오름차순');
    expect(html.split('예배드린 날 기록하기')).toHaveLength(2);
  });

  it('opens the full list for bookmarks, newest first with a single topic selector', () => {
    for (const query of ['#school-library', '?resource=elementary_script', '?topic=unassigned']) {
      const library = renderHome(query).split('id="school-library"')[1];
      expect(library).toContain('aria-expanded="true" aria-controls="school-library-content"');
      expect(library).toContain('전체 주제');
      expect(library).not.toContain('지난 주제');
      const newest = library.indexOf('/next/post/2027-01-10-elementary_script');
      expect(newest).toBeGreaterThan(-1);
      expect(library.indexOf('/next/post/2027-01-03-elementary_script')).toBeGreaterThan(newest);
    }
  });

  it.each(['학부모', '교사', '교역자'])('groups this Sunday’s permitted lessons and preserves the worship link for %s', role => {
    example.role = role;
    const html = renderHome('?class=seum&resource=class_workbooks');
    const weekly = html.split('id="school-week"')[1].split('</section>')[0];
    expect(weekly).toContain('이번 주 강의자료');
    const worship = html.split('id="school-worship"')[1].split('</section>')[0];
    expect(html.indexOf('id="school-worship"')).toBeLessThan(html.indexOf('id="school-week"'));
    expect(worship).toContain('/next/post/2027-01-10-family_worship');
    expect(worship).toContain('여기까지 도우신 하나님');
    expect(worship).toContain('사무엘상 7장 3–14절');
    expect(worship).toContain('예배지 열기');
    expect(worship).toContain('다운로드');
    expect(worship).toContain('class=seum&amp;resource=family_worship#school-library');
    expect(weekly).not.toContain('family_worship');
    for (const tab of ['elementary_script', 'workbook_seum', 'family_column']) {
      expect(weekly).toContain('/next/post/2027-01-10-' + tab);
    }
    for (const guide of ['guide_seum', 'elementary_guide']) {
      expect(weekly.includes('/next/post/2027-01-10-' + guide)).toBe(role !== '학부모');
    }
    expect(weekly).not.toContain('/next/post/2027-01-03-');
    expect(weekly).not.toContain('workbook_didim');
    const library = html.split('id="school-library"')[1];
    const bar = library.split('data-next-tour="resource-tabs"')[1].split('</div>')[0];
    expect(bar).toContain('수업원고');
    expect(bar.match(/반별공과/g)).toHaveLength(1);
    expect(bar).not.toMatch(/부모 안내|씨앗반|자람반|세움반|디딤반/);
    expect(library).toContain('/next/post/2027-01-03-workbook_seum');
    expect(library).not.toContain('workbook_didim');
    expect(library.includes('공과 반 선택')).toBe(role === '교역자');
  });

  it.each(['학부모', '교사'])('filters both lists by verified classes for %s, including old links', role => {
    example.role = role;
    const html = renderHome('?class=all&resource=workbook_didim');
    expect(html).toContain('이 계정에서 열 수 없는 자료입니다');
    expect(html).toContain('/next/post/2027-01-10-workbook_seum');
    expect(html).not.toMatch(/post[^"]*workbook_(didim|jaram)/);
    example.groupId = '';
    const unassigned = renderHome('?class=didim&resource=class_workbooks');
    expect(unassigned).not.toContain('반별공과');
    expect(unassigned).not.toMatch(/post[^"]*workbook_/);
  });

  it.each(['교사', '학부모'])('explains why class lessons are missing for an unassigned %s', role => {
    example.role = role;
    expect(renderHome()).not.toContain('반 배정');
    example.groupId = '';
    expect(renderHome()).toContain('반 배정');
    example.approved = false;
    expect(renderHome()).not.toContain('반 배정');
  });

  it('offers only linked sibling classes and preserves valid legacy links', () => {
    example.sibling = 'jaram';
    for (const query of ['?class=jaram&resource=class_workbooks', '?resource=workbook_jaram']) {
      const library = renderHome(query).split('id="school-library"')[1];
      expect(library).toContain('공과 반 선택');
      expect(library).toContain('세움반');
      expect(library).not.toContain('디딤반');
      expect(library).toContain('/next/post/2027-01-10-workbook_jaram');
      expect(library).not.toContain('/next/post/2027-01-10-workbook_seum');
    }
  });

  it.each(['교사'])('shows only the assigned guide for %s and keeps the common archive', role => {
    example.role = role;
    const html = renderHome('?class=all&resource=class_guides');
    const library = html.split('id="school-library"')[1];
    expect(library).toContain('/next/post/2027-01-10-guide_seum');
    expect(library).toContain('공통 가이드');
    expect(html).not.toMatch(/post[^"]*guide_(didim|jaram)/);
    expect(renderHome('?resource=guide_didim')).toContain('이 계정에서 열 수 없는 자료입니다');
    expect(renderHome('?resource=elementary_guide')).toContain('/next/post/2027-01-03-elementary_guide');
    example.groupId = '';
    expect(renderHome('?resource=guide_seum')).not.toMatch(/post[^"]*guide_seum/);
  });

  it('keeps guides out of multi-class families and preserves the pastor view', () => {
    example.sibling = 'didim';
    const html = renderHome('?class=didim&resource=class_guides');
    expect(html).toContain('/next/post/2027-01-10-workbook_didim');
    expect(html).not.toContain('/next/post/2027-01-10-guide_didim');
    expect(html).not.toContain('/next/post/2027-01-10-guide_seum');
    example.role = '교역자';
    const all = renderHome('?class=all');
    for (const id of ['jaram', 'seum', 'didim']) expect(all).toContain('/next/post/2027-01-10-guide_' + id);
  });

  it('includes the old common workbook only with the old lesson and separates both libraries', () => {
    Object.assign(example, { role: '교사', sunday: '2026-12-27' });
    example.extra = ['elementary_script', 'elementary_workbook', 'family_column', 'elementary_guide'].map(tab => ({
      id: 'old-' + tab, nextGenerationTabSlug: tab, nextGenerationWeekKey: '2026-12-20', isPublished: true,
    }));
    const html = renderHome('?class=seum&resource=elementary_script');
    const weekly = html.split('id="school-week"')[1].split('</section>')[0];
    expect(weekly).toContain('/next/post/old-elementary_workbook');
    expect(weekly).toContain('>공과<');
    const library = (query: string) => renderHome(query).split('id="school-library"')[1];
    expect(library('?resource=elementary_script')).not.toContain('/next/post/old-');
    expect(library('?archive=1&resource=elementary_script')).toContain('/next/post/old-elementary_script');
    expect(library('?archive=1&resource=elementary_script')).not.toContain('/next/post/2027-');
    expect(library('?archive=1&resource=elementary_workbook')).toContain('/next/post/old-elementary_workbook');
    example.role = '학부모';
    expect(library('?archive=1&resource=elementary_guide')).not.toContain('/next/post/old-elementary_guide');
  });

  it('points teachers to four materials for the next Sunday without changing this week’s list', () => {
    Object.assign(example, { role: '교사', sunday: '2027-01-03' });
    const weekly = () => renderHome('?class=seum').split('id="school-week"')[1].split('</section>')[0];
    expect(weekly()).toContain('다음 주일');
    expect(weekly()).toContain('/next/post/2027-01-10-guide_seum');
    for (const tab of ['elementary_script', 'workbook_seum', 'guide_seum', 'family_column']) {
      expect(weekly()).toContain('/next/post/2027-01-10-' + tab);
    }
    expect(weekly()).not.toMatch(/2027-01-10-(?:(?:workbook|guide)_(?:jaram|didim)|elementary_guide|family_worship)/);
    expect(weekly()).toContain('/next/post/2027-01-03-guide_seum');
    for (const role of ['학부모', '학생']) {
      example.role = role;
      expect(weekly()).not.toContain('/next/post/2027-01-10-');
    }
  });

  it('reserves past, current and upcoming guides for teachers, including saved library links', () => {
    const guides = '?class=seum&resource=class_guides';
    Object.assign(example, { sunday: '2027-01-03', today: '2027-01-09' });
    expect(renderHome(guides)).not.toContain('/next/post/2027-01-03-guide_seum');
    expect(renderHome(guides)).not.toContain('/next/post/2027-01-10-guide_seum');
    for (const role of ['교사', '교역자']) {
      example.role = role;
      const library = renderHome(guides).split('id="school-library"')[1];
      expect(library).toContain('/next/post/2027-01-10-guide_seum');
      expect(library).toContain('2027.01.10 주일');
    }
    Object.assign(example, { role: '학부모', sunday: '2027-01-10', today: '2027-01-10' });
    for (const resource of ['class_guides', 'guide_seum', 'elementary_guide']) {
      expect(renderHome('?resource=' + resource)).not.toMatch(/공과 가이드|post[^"]*(guide_seum|elementary_guide)/);
    }
  });

  it.each(['parent_guide', 'seed_songs_stories'])('opens the first available tab for retired bookmark %s', resource => {
    const library = renderHome('?resource=' + resource).split('id="school-library"')[1];
    expect(library).toContain('수업원고');
    expect(library).not.toMatch(/자료 이용 안내|부모 안내|씨앗반 찬송/);
  });

  it('offers parents the current Sunday guide, journey, and optional family sharing', () => {
    example.sunday = '2027-01-03';
    const html = renderHome('?highlight=family-worship');
    expect(html).toContain('/next/post/2027-01-03-family_worship');
    expect(html).not.toContain('/next/post/2027-01-10-family_worship');
    expect(html).toContain('예배드린 날 기록하기');
    expect(html).toContain('가정 이야기 작성 양식');
    expect(html).toContain('반 선택');
    expect(html).not.toContain('출석과 약속');
    expect(html).not.toContain('/next/school/storybooks');
  });

  it.each(['학부모', '교사'])('shows the player only on the seed class card for %s', role => {
    example.role = role;
    const link = 'href="/next/school/storybooks"';
    const seed = renderHome('?class=seed');
    expect(seed.split(link)).toHaveLength(2);
    expect(seed).not.toMatch(/seed_songs_stories|씨앗반 찬송·동화/);
    expect(seed).toContain('/next/post/2027-01-10-elementary_script');
    for (const id of ['all', 'jaram', 'seum', 'didim']) {
      expect(renderHome('?class=' + id)).not.toContain(link);
    }
    example.approved = false;
    expect(renderHome('?class=seed')).not.toContain(link);
  });

  it('shows storybooks for a parent whose selected class defaults to seed', () => {
    example.groupId = 'seed';
    expect(renderHome()).toContain('href="/next/school/storybooks"');
    expect(renderHome('?class=all')).not.toContain('/next/school/storybooks');
  });

  it('keeps a holiday sheet visible above the class tabs and routes to the previous year’s archive', () => {
    example.sunday = '2026-12-27';
    const row = { nextGenerationTabSlug: 'family_worship', nextGenerationWeekKey: example.sunday, isPublished: true };
    example.extra = [{ ...row, id: 'unpublished', isPublished: false }, { ...row, id: 'removed', isArchived: true }];
    const card = () => renderHome().split('id="school-worship"')[1].split('</section>')[0];
    expect(card()).toContain('이번 주 예배지가 올라오면');
    expect(card()).not.toMatch(/다운로드|예배지 열기|\/next\/post\//);
    example.extra.push({ ...row, id: 'holiday' });
    expect(card()).toContain('/next/post/holiday');
    expect(card()).toContain('2026년 12월 27일');
    expect(card()).toContain('resource=family_worship&amp;archive=1#school-library');
    example.sunday = '2027-01-03';
    expect(card()).toContain('resource=family_worship&amp;archive=1#school-library');
    expect(card()).toContain('/next/post/2027-01-03-family_worship');
  });

  it('links the latest worship sheet with its own date without changing the current journey', () => {
    example.waiting = true;
    const html = renderHome('?highlight=journey');
    expect(html).not.toContain('이번 주 가정예배지 보기');
    expect(html).toContain('/next/post/2027-01-03-family_worship');
    expect(html).toContain('최근 가정예배지');
    expect(html).toContain('2027년 1월 3일');
    expect(html).toContain('예배지 열기');
    expect(html).toContain('1월 11일부터');
  });

  it.each([['jaram', 'seum'], ['seum', 'didim'], ['didim', 'seum']])('keeps %s students in their assigned class despite a conflicting URL', (own, other) => {
    example.role = '학생';
    example.groupId = own;
    const html = renderHome('?class=' + other + '&resource=workbook_' + other + '&highlight=family-worship');
    expect(html).toContain('/next/post/2027-01-10-workbook_' + own);
    expect(html).toContain(DEFAULT_SCHOOL_CLASSES.find(c => c.id === own)?.room);
    expect(html).toContain('이번 주 약속과 실천');
    expect(html).not.toContain('반 선택');
    expect(html).not.toContain('/next/school/storybooks');
    expect(html).not.toContain('/next/post/2027-01-10-workbook_' + other);
    expect(html).not.toContain('가정 이야기 작성 양식');
    expect(html).not.toContain('가정예배지');
    expect(html).not.toContain('id="school-worship"');
    expect(html).not.toContain('공과 가이드');
    expect(html).not.toContain('/next/post/2027-01-10-elementary_guide');
    expect(html).toContain('/next/post/2027-01-10-elementary_script');
    expect(html).not.toContain('/next/post/2027-01-10-family_column');
    expect(html).toContain('이 계정에서 열 수 없는 자료입니다');
    expect(html).not.toContain('출석과 약속');
  });

  it('does not choose a class from the URL if a student has no assigned class', () => {
    example.role = '학생';
    example.groupId = '';
    const html = renderHome('?class=seum&highlight=journey');
    expect(html).toContain('/next/post/2027-01-10-elementary_script');
    expect(html).not.toContain('/next/post/2027-01-10-workbook_');
    expect(html).not.toContain('공과 열기');
    expect(html).not.toContain('가정예배지 보기');
  });

  it('gives approved teachers access to attendance, without administrator tools', () => {
    example.role = '교사';
    const html = renderHome('?highlight=family-worship');
    expect(html).toContain('가정 이야기 작성 양식');
    expect(html).toContain('href="/next/school/class"');
    expect(html).toContain('출석과 약속');
    expect(html).not.toContain('/next/school/storybooks');
    expect(html).not.toContain('교역자용 준비 화면');
    expect(html).not.toContain('자료 올리기');
    expect(html).not.toContain('예배드린 날 기록하기');
  });

  it('shows memory verses only to approved members', () => {
    for (const role of ['학부모', '교사', '학생']) {
      Object.assign(example, { role, approved: true });
      expect(renderHome()).toContain('세움 암송 구절');
      expect(renderHome()).not.toContain('디딤 암송 구절');
    }
    for (const role of ['', '학부모', '교사', '학생']) {
      Object.assign(example, { role, approved: false });
      for (const query of ['', '?class=all', '?class=seum', '?class=seed']) {
        expect(renderHome(query)).not.toMatch(/이번 주 암송|암송 구절|암송 대신/);
      }
    }
  });

  it.each(['', '학부모', '교사', '학생'])('shows only public shortcuts to guests or unapproved %s accounts', role => {
    example.role = role;
    example.approved = false;
    const html = renderHome('?highlight=family-worship');
    expect(html).toContain('시간과 장소');
    expect(html).not.toContain('/next/school/storybooks');
    expect(html).toContain(role ? '가입 승인을 기다리고 있어요.' : '로그인하면 회원용 자료를 볼 수 있어요.');
    if (role) expect(html).not.toContain('로그인하면 회원용 자료를 볼 수 있어요.');
    expect(html).not.toContain('가정 이야기 작성 양식');
    expect(html).not.toContain('예배드린 날 기록하기');
    expect(html).not.toContain('출석과 약속');
    expect(html).not.toContain('/next/post/2027-01-10-family_worship');
    expect(html).not.toContain('예배지 열기');
    expect(html).not.toContain('id="school-worship"');
    expect(html).not.toContain('/next/post/2027-01-10-elementary_guide');
    expect(html).not.toContain('/next/post/2027-01-10-workbook_');
    if (role === '학생') {
      expect(html).not.toContain('/next/post/2027-01-10-workbook_');
      expect(html).not.toContain('/next/post/2027-01-10-family_column');
    }
  });
});
