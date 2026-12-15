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
  role: '학부모', groupId: 'seum', approved: true, sunday: '2027-01-10', waiting: false,
}));
vi.mock('../../../lib/auth', () => ({ useAuth: () => ({ role: 'regular', loading: false }) }));
vi.mock('../../../lib/nextGenerationAuth', () => ({
  STUDENT_ACCESSIBLE_TAB_SLUGS: ['elementary_workbook'],
  useNextGenerationAuth: () => ({
    user: example.role ? { uid: 'test' } : null,
    member: example.role ? {
      department: example.role, role: example.approved ? 'member' : 'pending',
      groupId: example.role === '학생' ? example.groupId : undefined,
      groupIds: example.role === '교사' ? ['seum'] : [],
    } : null,
    hasAccess: example.approved, isMember: example.approved, isPastor: false, loading: false,
  }),
}));
vi.mock('../../../lib/nextGenerationCms', () => ({ useNextGenerationTopics: () => [] }));
vi.mock('../../../lib/attachments', () => ({ getPostAttachments: () => [] }));
vi.mock('../identity', () => ({ useSchoolIdentity: () => ({ identity: { motto: '예시 표어', verseRef: '골 2:6-7' } }) }));
vi.mock('../api', () => ({
  useSundaySchoolCatalog: () => ({
    terms: DEFAULT_SCHOOL_TERMS, classes: DEFAULT_SCHOOL_CLASSES, curriculum: DEFAULT_SCHOOL_CURRICULUM,
  }),
}));
vi.mock('./useSchoolDay', () => ({ useSchoolDay: () => ({ sunday: example.sunday, today: example.sunday }) }));
vi.mock('../journey/useJourneyChildren', () => ({
  useJourneyChildren: () => {
    const children = example.approved && ['학부모', '학생'].includes(example.role)
      ? [{ uid: 'test', name: '예시', classId: example.groupId, viewer: example.role === '학생' ? 'student' : 'parent' }]
      : [];
    return { children, empty: !children.length };
  },
}));
vi.mock('./useSchoolPosts', () => ({
  useSchoolPosts: () => ({
    posts: ['2027-01-03', '2027-01-10'].flatMap(week =>
      Object.keys(WEEKLY_TAB_NAMES)
        .filter(tab => !(example.waiting && tab === 'family_worship' && week === example.sunday))
        .map(tab => ({
          id: week + '-' + tab, nextGenerationTabSlug: tab, nextGenerationWeekKey: week,
          title: tab, isPublished: true, createdAt: new Date(week),
        }))),
    error: null, loading: false, retry: vi.fn(),
  }),
}));
vi.mock('../admin/WeekPreparation', () => ({ default: () => '교역자용 준비 화면' }));
vi.mock('../journey/JourneyChildCard', () => ({ default: () => '여정 기록' }));
vi.mock('../reading/ReadingPanel', () => ({ default: () => null }));
vi.mock('../../word-fruit/FamilyWorshipSharePanel', () => ({ default: () => '가정 이야기 작성 양식' }));
vi.mock('../../../pages/NextGenerationQA', () => ({ default: () => '질문 작성' }));

const tabs = Object.entries({ ...WEEKLY_TAB_NAMES, elementary_guide: '교사용 공과 가이드', school_events: '수련회' })
  .map(([id, name]) => ({ id, name, slug: id, description: '', icon: () => null, departmentSlug: 'elementary' }));

function renderHome(search = '') {
  return renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: ['/next/school' + search] },
    createElement(SchoolLibraryPage, { tabs })));
}

describe('2027 school home by viewer', () => {
  beforeEach(() => {
    Object.assign(example, { role: '학부모', groupId: 'seum', approved: true, sunday: '2027-01-10', waiting: false });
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
    expect(renderHome('?class=seed').split(link)).toHaveLength(2);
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

  it('does not substitute a previous Sunday when the new guide has not been published', () => {
    example.waiting = true;
    const html = renderHome('?highlight=journey');
    expect(html).toContain('으로 예배지를 준비하고 있어요.');
    expect(html).not.toContain('/next/post/2027-01-03-family_worship');
    expect(html).not.toContain('예배지 열기');
    expect(html).toContain('1월 11일부터');
  });

  it.each([['seum', 'didim'], ['didim', 'seum']])('keeps %s students in their assigned class despite a conflicting URL', (own, other) => {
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
    expect(html).not.toContain('교사용 공과 가이드');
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
    if (role === '학생') {
      expect(html).not.toContain('/next/post/2027-01-10-workbook_');
      expect(html).not.toContain('/next/post/2027-01-10-family_column');
    }
  });
});
