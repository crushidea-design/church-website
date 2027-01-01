import { materialClass } from '../../lib/schoolHomerooms';
import MaterialPlaceholder from '../next-generation/MaterialPlaceholder';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronDown, ChevronRight, LibraryBig, Lock, Paperclip, Plus } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { useNextGenerationAuth } from '../../lib/nextGenerationAuth';
import { hasDepartment } from '../../lib/nextGenerationRoles';
import {
  NEXT_GENERATION_PATH,
  getCreatedAtTime,
} from '../../lib/nextGenerationResources';
import {
  inferNextGenerationTopicId,
  supportsNextGenerationTopic,
} from '../../lib/nextGenerationTopics';
import { useNextGenerationTopics } from '../../lib/nextGenerationCms';
import { getPostAttachments } from '../../lib/attachments';
import { formatDate } from '../../lib/utils';
import type { NextGenerationPost, ResourceTabItem } from '../next-generation/sharedConstants';
import { useSundaySchoolCatalog } from './api';
import { useSchoolIdentity } from './identity';
import { getHeidelbergProgress, getSchoolWeekStatus } from './schedule';
import { findWeekMemoryEntry } from './memory';
import ThisWeekMemory from './home/ThisWeekMemory';
import CurriculumProgress from './home/CurriculumProgress';
import ClassChips from './home/ClassChips';
import SchoolWeekHero from './home/SchoolWeekHero';
import FamilyWorshipCard from './home/FamilyWorshipCard';
import ThisWeekMaterials, { UnpublishedBadge } from './home/ThisWeekMaterials';
import { useSchoolDay } from './home/useSchoolDay';
import { nextWeekKey } from './journey/journey';
import { useJourneyChildren } from './journey/useJourneyChildren';
import { canUseClassScreen, manageableClassIds, sundayKeyFromDateParam } from './classScreen';
import { canReadGuide, canReadGuideTab } from '../../lib/schoolGuideAccess';
import { lessonDate } from './releaseDay';
import { isSunday } from './uploadPolicy';
import SchoolParticipation from './home/SchoolParticipation';
import { buildWeekHeroModel, upcomingSchoolEvents, YEAR_END_BREAK } from './home/weekHero';
import {
  ARCHIVED_TAB_LINKS,
  isPastMaterial,
  GUIDE_RESOURCE,
  isGuide,
  isWorkbook,
  libraryNavigation,
  WORKBOOK_RESOURCE,
  schoolStudentTabIds,
  buildTopicChips,
  getSchoolTopics,
  selectSchoolLibraryTabs,
} from './home/libraryTabs';
import {
  CLASS_TAB_IDS,
  FIRST_RENEWED_WEEK,
  LEGACY_WORKBOOK,
  guideClass,
  GUEST_WEEKLY_TAB_IDS,
  getWeeklyTabIds,
  groupWeeklyMaterials,
  currentWeekLinks,
  preferredClass,
} from './home/weeklyMaterials';
import { useSchoolPosts } from './home/useSchoolPosts';

const WeekPreparation = lazy(() => import('./admin/WeekPreparation'));
const RESOURCE_PAGE_SIZE = 8;
const selectStyle = 'min-h-11 max-w-full rounded-lg border border-slate-200 bg-white px-2 sm:max-w-72';

function mostRecentLessons(posts: NextGenerationPost[], sunday: string, tabs: Set<string>) {
  let week: string | undefined;
  const published: NextGenerationPost[] = [];
  for (const post of posts) {
    const key = post.nextGenerationWeekKey;
    if (post.isPublished !== true || post.isArchived || !tabs.has(post.nextGenerationTabSlug || post.subCategory || '')) continue;
    if (!isSunday(key) || key >= sunday || (week && key < week)) continue;
    if (key !== week) {
      week = key;
      published.length = 0;
    }
    published.push(post);
  }
  return { week, published };
}

interface SchoolLibraryPageProps {
  /** Elementary tabs mapped by the page shell; hidden ones carry isVisible: false. */
  tabs: ResourceTabItem[];
  guestPostLimit?: number;
}

export default function SchoolLibraryPage({ tabs, guestPostLimit }: SchoolLibraryPageProps) {
  const { role, loading: authLoading } = useAuth();
  const { user: ngUser, member, isPastor, hasAccess, isMember } = useNextGenerationAuth();
  const { identity } = useSchoolIdentity();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const catalog = useSundaySchoolCatalog();
  const cmsTopics = useNextGenerationTopics();

  const isAdmin = !authLoading && role === 'admin';
  const isGuest = !hasAccess;
  const accessHint = !ngUser ? '로그인하면 회원용 자료를 볼 수 있어요.'
    : member?.role === 'pending' ? '가입 승인을 기다리고 있어요. 지금은 공개 자료만 볼 수 있어요.'
    : '회원 등록과 승인 상태를 확인해 주세요.';
  const viewer = useJourneyChildren();
  const teacher = canUseClassScreen({ isPastor, isMember, isTeacher: hasDepartment(member, '교사') });
  const isRestricted = !isPastor && !isAdmin && hasDepartment(member, '학생');
  const assignedClass = isRestricted && isMember ? materialClass(member?.groupId) : undefined;
  const studentTabs = isRestricted ? schoolStudentTabIds(assignedClass) : null;

  // ---- week hero ----
  const { today, sunday: defaultSundayKey } = useSchoolDay();
  const overrideKey = isPastor ? sundayKeyFromDateParam(searchParams.get('date')) : null;
  const sundayKey = overrideKey || defaultSundayKey;
  const heroModel = useMemo(() => {
    const status = getSchoolWeekStatus({ terms: catalog.terms, curriculum: catalog.curriculum, sundayKey });
    return buildWeekHeroModel(status, { terms: catalog.terms }, sundayKey);
  }, [catalog.terms, catalog.curriculum, sundayKey]);
  const progress = useMemo(
    () => getHeidelbergProgress(catalog.curriculum, sundayKey),
    [catalog.curriculum, sundayKey],
  );

  const memoryEntry = useMemo(
    () => findWeekMemoryEntry(catalog.curriculum, sundayKey),
    [catalog.curriculum, sundayKey],
  );

  // ---- class chips ----
  const classes = isRestricted ? catalog.classes.filter(item => item.id === assignedClass && item.isVisible) : catalog.classes;
  const visibleClasses = classes.filter(item => item.isVisible);
  const myClasses = [
    ...viewer.children.map(child => materialClass(child.classId)),
    ...manageableClassIds(false, teacher && isMember ? member?.groupIds : undefined),
  ];
  // Lessons stay hidden without a verified class. Say so, or adults assume nothing was uploaded.
  const missingClassHint = isPastor || isAdmin || isRestricted || !isMember || myClasses.some(Boolean) ? ''
    : teacher ? '담당 반이 배정되면 반별 공과와 가이드가 함께 보여요. 교역자에게 반 배정을 확인해 주세요.'
    : hasDepartment(member, '학부모') ? '자녀 등록과 반 배정이 끝나면 우리 아이 반 공과가 함께 보여요. 보이지 않으면 교역자에게 확인해 주세요.'
    : '';
  const classFilter = isRestricted ? (classes[0]?.id ?? 'all')
    : preferredClass(searchParams.get('class'), myClasses, visibleClasses.map(item => item.id));
  const setClassFilter = (next: string) => {
    const params = new URLSearchParams(searchParams);
    params.set('class', next);
    const resource = params.get('resource');
    if (resource && (resource === WORKBOOK_RESOURCE || isWorkbook(resource))) {
      params.set('resource', WORKBOOK_RESOURCE);
      params.delete('topic');
    } else if (resource && (resource === GUIDE_RESOURCE || isGuide(resource))) {
      params.set('resource', GUIDE_RESOURCE);
      params.delete('topic');
    }
    setSearchParams(params, { replace: true });
  };

  // ---- library tabs ----
  const schoolTabs = useMemo(() => selectSchoolLibraryTabs(tabs), [tabs]);
  const workbookIds = visibleClasses
    .filter(item => isPastor || isAdmin || (isMember && (isRestricted
      ? item.id === assignedClass : myClasses.includes(item.id))))
    .map(item => CLASS_TAB_IDS[item.id]);
  const roleTabs = schoolTabs.filter(tab => {
    if (studentTabs && !studentTabs.includes(tab.id)) return false;
    if (isWorkbook(tab.id)) return workbookIds.includes(tab.id);
    if (isGuide(tab.id)) return canReadGuideTab(tab.id, member, isPastor || isAdmin);
    return true;
  });
  const archive = searchParams.get('archive') === '1';
  const historicalTabs = [
    ...roleTabs.filter(tab => !isWorkbook(tab.id) && !guideClass(tab.id)),
    ...ARCHIVED_TAB_LINKS.filter(link => !studentTabs || studentTabs.includes(link.id)).map(link => ({
      ...link, slug: link.id, description: '', icon: LibraryBig, departmentSlug: 'elementary', isGuestOpen: false,
    } as ResourceTabItem)),
  ];
  const { visible: allowedTabs, workbooks, guides, activeTab, unavailable } = libraryNavigation(
    archive ? historicalTabs : roleTabs, searchParams.get('resource'), classFilter === 'all' ? undefined : CLASS_TAB_IDS[classFilter],
  );
  const workbookClasses = visibleClasses.filter(item => workbooks.some(tab => tab.id === CLASS_TAB_IDS[item.id]));
  const workbookClass = workbookClasses.find(item => CLASS_TAB_IDS[item.id] === activeTab?.id);
  const guestTabId = roleTabs.find(tab => tab.isGuestOpen)?.id;
  const isActiveLocked = unavailable || (isGuest && !!activeTab && activeTab.id !== guestTabId);

  // Both lists share the same role filter. Selecting a class never grants a workbook.
  const weeklyAllowed = getWeeklyTabIds('all').filter(id =>
    roleTabs.some(tab => tab.id === id) && (!isGuest || GUEST_WEEKLY_TAB_IDS.includes(id)));
  if (hasAccess) weeklyAllowed.push(LEGACY_WORKBOOK);
  const fetchTabIds = Array.from(new Set([
    ...libraryNavigation(roleTabs, null).visible.filter(tab => !isGuest || tab.id === guestTabId).map(tab => tab.id),
    ...weeklyAllowed,
  ])).sort();
  const { posts: loaded, loading, error, retry } = useSchoolPosts(fetchTabIds, isAdmin, ngUser?.uid ?? null, sundayKey);
  const history = useSchoolPosts(archive && activeTab && !isActiveLocked ? [activeTab.id] : [], false, ngUser?.uid ?? null, sundayKey, true);
  const libraryState = archive ? history : { loading, error, retry };

  // Also filter any previous view while a new membership or tab selection loads.
  const posts = useMemo(() => loaded.filter(post => canReadGuide(post, member, isPastor || isAdmin)),
    [loaded, member, isPastor, isAdmin]);

  const weeklyOptions = { classFilter, allowedTabIds: weeklyAllowed, postLimit: isGuest ? guestPostLimit : undefined };
  const weeklyGroups = groupWeeklyMaterials({ posts, sundayKey, ...weeklyOptions });
  const links = currentWeekLinks(weeklyGroups, classFilter);
  const showWorship = hasAccess && !isRestricted && weeklyAllowed.includes('family_worship');
  const currentSheet = weeklyGroups.find(group => group.tabId === 'family_worship')?.posts
    .find(post => post.isPublished === true && !post.isArchived);
  const previousSheet = showWorship
    ? mostRecentLessons(posts, sundayKey, new Set(['family_worship'])).published[0] : undefined;
  const sheet = currentSheet ?? previousSheet;
  // Keep records and home worship on the real week. Only the lesson list can
  // roll back, as one complete week, after applying this viewer's class filter.
  const hasLessons = weeklyGroups.some(group => group.tabId !== 'family_worship' && group.posts.length);
  const lessonTabs = weeklyGroups.map(group => group.tabId).filter(id => id !== 'family_worship');
  if (weeklyAllowed.includes(LEGACY_WORKBOOK) && !lessonTabs.includes(LEGACY_WORKBOOK)) lessonTabs.push(LEGACY_WORKBOOK);
  const recent = hasLessons ? null : mostRecentLessons(posts, sundayKey, new Set(lessonTabs));
  const materialGroups = recent?.week ? groupWeeklyMaterials({
    posts: recent.published, sundayKey: recent.week, ...weeklyOptions,
  }) : weeklyGroups;
  // A parent's children never grant access to another teaching assignment.
  const nextSunday = nextWeekKey(sundayKey);
  const taught = manageableClassIds(isPastor || isAdmin, member?.groupIds);
  const preparation = teacher && !isRestricted && nextSunday >= FIRST_RENEWED_WEEK &&
    (!heroModel.nextLessonDate || heroModel.nextLessonDate === nextSunday) ? groupWeeklyMaterials({
    posts: posts.filter(p => p.isPublished === true && !p.isArchived), sundayKey: nextSunday, classFilter,
    allowedTabIds: weeklyAllowed.filter(id => id === 'elementary_script' || id === 'family_column' ||
      taught.some(c => CLASS_TAB_IDS[c] === id || guideClass(id) === c)),
  }) : [];
  const events = upcomingSchoolEvents(catalog.curriculum, sundayKey, overrideKey ? sundayKey : today);
  const uploadSearch = new URLSearchParams();
  if (activeTab) uploadSearch.set('resource', activeTab.id);

  // ---- tab content ----
  const [accessNotice, setAccessNotice] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState('recent');
  const libraryOpen = archive || searchParams.has('resource') || searchParams.has('topic') || location.hash === '#school-library';
  const toggleLibrary = (past: boolean) => {
    const next = new URLSearchParams(searchParams);
    next.delete('topic');
    next.delete('archive');
    next.delete('resource');
    const close = libraryOpen && archive === past;
    if (!close && past) next.set('archive', '1');
    if (!close && !past) next.set('resource', roleTabs[0]?.id ?? '');
    setAccessNotice(null);
    navigate({ search: next.toString(), hash: close ? '' : '#school-library' }, { replace: true });
  };
  const [currentPage, setCurrentPage] = useState(1);
  const schoolTopics = useMemo(() => getSchoolTopics(cmsTopics), [cmsTopics]);
  const tabPosts = useMemo(
    () => {
      if (!libraryOpen || !activeTab || isActiveLocked) return [];
      const rows = archive ? [...new Map([...history.posts, ...posts].map(p => [p.id, p])).values()] : posts;
      return rows.filter(post => (post.nextGenerationTabSlug || post.subCategory) === activeTab.id &&
        isPastMaterial(post) === archive && canReadGuide(post, member, isPastor || isAdmin));
    },
    [posts, history.posts, activeTab, libraryOpen, isActiveLocked, archive, member, isPastor, isAdmin],
  );
  const usesTopicFolders = !!activeTab && (!!activeTab.useTopic || supportsNextGenerationTopic(activeTab.id));
  const topicChips = useMemo(
    () => (usesTopicFolders ? buildTopicChips(tabPosts, schoolTopics) : { current: [], past: [] }),
    [usesTopicFolders, tabPosts, schoolTopics],
  );
  const requestedTopic = searchParams.get('topic');
  const allChips = [...topicChips.current, ...topicChips.past];
  const activeTopicId = allChips.find(chip => chip.id === requestedTopic)?.id;
  if (activeTopicId) uploadSearch.set('topic', activeTopicId);
  const filteredPosts = useMemo(() => {
    const compare = (a: NextGenerationPost, b: NextGenerationPost) => {
      if (sortDir === 'recent') return getCreatedAtTime(b.createdAt) - getCreatedAtTime(a.createdAt);
      const cmp = (a.title || '').trim().localeCompare((b.title || '').trim(), 'ko', { numeric: true, sensitivity: 'base' });
      return sortDir === 'asc' ? cmp : -cmp;
    };
    const base =
      activeTopicId
        ? tabPosts.filter((post) => inferNextGenerationTopicId(post, schoolTopics) === activeTopicId)
        : tabPosts;
    return [...base].sort(compare);
  }, [tabPosts, activeTopicId, schoolTopics, sortDir]);

  useEffect(() => {
    setCurrentPage(1);
  }, [activeTab?.id, activeTopicId, sortDir, libraryOpen, archive]);

  // Scroll after the linked section has rendered, including repeated visits to the open form.
  useEffect(() => {
    if (!location.hash || loading) return;
    const target = document.getElementById(location.hash.slice(1));
    if (!target) return;
    target.focus({ preventScroll: true });
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth' });
  }, [location.hash, location.key, loading]);

  const listPath = `${location.pathname}${location.search}`;

  const selectTopic = (topicId: string) => {
    if (!activeTab) return;
    const next = new URLSearchParams(searchParams);
    next.set('resource', activeTab.id);
    if (topicId) next.set('topic', topicId);
    else next.delete('topic');
    setSearchParams(next, { replace: true });
  };

  const pageCount = Math.max(1, Math.ceil(filteredPosts.length / RESOURCE_PAGE_SIZE));
  const pagePosts = filteredPosts.slice((currentPage - 1) * RESOURCE_PAGE_SIZE, currentPage * RESOURCE_PAGE_SIZE);

  return (
    <div>
      <SchoolWeekHero model={heroModel} sundayKey={sundayKey} isOverride={!!overrideKey} identity={identity} />
      {showWorship && !loading && !error && (
        <FamilyWorshipCard key={sheet?.id ?? sundayKey} sheet={sheet} sunday={sundayKey}
          archive={previousSheet ? isPastMaterial(previousSheet) : sundayKey <= FIRST_RENEWED_WEEK} />
      )}
      {isAdmin && isPastor && sundayKey >= '2027-01-03' && (
        <Suspense fallback={null}>
          <WeekPreparation key={sundayKey} sunday={sundayKey} catalog={catalog} tabIds={schoolTabs.map(tab => tab.id)} />
        </Suspense>
      )}
      {isRestricted && !classes.length ? (
        <p className="school-frame pt-4 text-sm font-bold text-emerald-950">
          {isMember ? '배정된 반이 보이지 않으면 선생님께 반을 확인해 주세요.' : '가입 승인과 반 배정이 끝나면 우리 반 자료가 보여요.'}
        </p>
      ) : (
        <ClassChips
          classes={classes} value={classFilter} ownClassOnly={isRestricted} onChange={setClassFilter}
          canViewStorybooks={teacher || (isMember && hasDepartment(member, '학부모'))}
          previewDate={overrideKey}
        />
      )}
      {missingClassHint && !loading && (
        <p className="school-frame pt-3 text-sm font-semibold text-emerald-900">{missingClassHint}</p>
      )}
      <ThisWeekMaterials
        groups={materialGroups.filter(group => group.tabId !== 'family_worship')} events={events} sundayKey={sundayKey}
        recentSunday={recent?.week} noClass={sundayKey === YEAR_END_BREAK || heroModel.tone === 'holiday'}
        teacher={teacher} student={isRestricted} nextSunday={nextSunday} preparation={preparation}
        loading={loading} error={error} guest={isGuest} guestMessage={accessHint} onRetry={retry}
      />
      {(hasAccess || isAdmin) && (!isRestricted || classFilter !== 'all') && <ThisWeekMemory entry={memoryEntry} classFilter={classFilter} />}
      <SchoolParticipation canShareFamily={hasAccess && !isRestricted} sundayKey={sundayKey} todayKey={today} viewer={viewer} links={links} />
      <CurriculumProgress progress={progress} />

      <section id="school-library" aria-label="주일학교 자료실" tabIndex={-1} className="school-frame scroll-mt-44 py-7 lg:scroll-mt-24">
        <h2 data-next-tour={libraryOpen ? undefined : 'resource-tabs'} className="flex items-center justify-between gap-2 border-y border-slate-200">
          <button type="button" aria-expanded={libraryOpen && !archive} aria-controls="school-library-content" onClick={() => toggleLibrary(false)}
            className="flex flex-1 items-center gap-2 py-5 text-left text-emerald-950 hover:bg-slate-50">
            <LibraryBig size={21} className="shrink-0 text-emerald-700" aria-hidden="true" />
            <span className="text-lg font-bold">전체 자료실</span>
            <span className="hidden text-sm font-medium text-slate-500 sm:block">2027년부터</span>
            <ChevronDown size={18} className={libraryOpen && !archive ? 'rotate-180' : ''} aria-hidden="true" />
          </button>
          <button type="button" aria-expanded={archive} aria-controls="school-library-content" onClick={() => toggleLibrary(true)}
            className={`flex min-h-12 items-center gap-1 text-sm font-bold ${archive ? 'text-emerald-800' : 'text-slate-600'}`}>
            지난 자료실<span className="hidden sm:inline"> · 2026년까지</span>
            <ChevronDown size={16} className={archive ? 'rotate-180' : ''} aria-hidden="true" />
          </button>
        </h2>
        <div id="school-library-content" hidden={!libraryOpen}>
          {libraryOpen && <>
            {archive && <h3 className="mt-4 font-bold text-emerald-900">지난 자료실 · 2026년까지</h3>}
            {!activeTab ? (
              <p className="py-6 text-sm text-slate-600">열람 가능한 자료가 없습니다.</p>
            ) : (
              <>
                <div data-next-tour="resource-tabs" role="group" aria-label="자료 종류"
                  className={`grid ${allowedTabs.length === 2 ? 'grid-cols-2' : 'grid-cols-2 min-[390px]:grid-cols-3'} border-b border-slate-200 pt-3 sm:flex sm:flex-wrap sm:gap-x-7`}>
                  {allowedTabs.map(tab => {
                    const selected = !unavailable && tab.id === activeTab.id;
                    const locked = isGuest && tab.id !== guestTabId;
                    return (
                      <button type="button" key={tab.id} aria-pressed={selected}
                        onClick={() => {
                          if (locked) {
                            setAccessNotice(accessHint);
                            return;
                          }
                          setAccessNotice(null);
                          const next = new URLSearchParams(searchParams);
                          next.set('resource', isWorkbook(tab.id) ? WORKBOOK_RESOURCE : isGuide(tab.id) ? GUIDE_RESOURCE : tab.id);
                          next.delete('topic');
                          setSearchParams(next, { replace: true });
                        }}
                        title={locked ? accessHint : undefined}
                        className={`inline-flex min-h-11 items-center justify-center gap-1 border-b-2 py-2 text-[0.9375rem] font-bold tracking-tight sm:text-base ${selected
                          ? 'border-emerald-700 bg-emerald-50 text-emerald-800 sm:bg-transparent' : 'border-transparent text-slate-500 hover:text-emerald-800'}`}>
                        {locked && <Lock size={14} aria-hidden="true" />}
                        {isWorkbook(tab.id) ? '반별공과' : isGuide(tab.id) ? '공과 가이드' : tab.name}
                      </button>
                    );
                  })}
                </div>
                {isActiveLocked ? (
                  <p className="py-5 text-sm text-slate-600">
                    {unavailable ? '이 계정에서 열 수 없는 자료입니다. 위에서 다른 자료를 선택해 주세요.' : accessHint}
                  </p>
                ) : (
                  <>
                    {accessNotice && isGuest && <p role="status" className="pt-3 text-sm text-amber-800">{accessNotice}</p>}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3 text-sm font-semibold text-slate-600">
                      {isWorkbook(activeTab.id) && (workbooks.length > 1 ? (
                        <select aria-label="공과 반 선택" value={workbookClass?.id} className={selectStyle}
                          onChange={event => {
                            const item = workbookClasses.find(item => item.id === event.target.value);
                            if (item) setClassFilter(item.id);
                          }}>
                          {workbookClasses.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                        </select>
                      ) : <span className="text-emerald-800">{activeTab.name}</span>)}
                      {isGuide(activeTab.id) && (guides.length > 1 ? (
                        <select className={selectStyle} aria-label="공과 가이드 반 선택" value={activeTab.id}
                          onChange={event => {
                            const next = new URLSearchParams(searchParams);
                            const id = guideClass(event.target.value);
                            if (id) next.set('class', id);
                            next.set('resource', event.target.value);
                            next.delete('topic');
                            setSearchParams(next, { replace: true });
                          }}>
                          {guides.map(item => <option key={item.id} value={item.id}>
                            {item.id === 'elementary_guide' ? '공통 가이드' : item.name}
                          </option>)}
                        </select>
                      ) : <span className="text-emerald-800">{activeTab.name}</span>)}
                      {allChips.length > 0 && (
                        <select className={selectStyle} aria-label="주제 선택" value={activeTopicId ?? ''} onChange={event => selectTopic(event.target.value)}>
                          <option value="">전체 주제</option>
                          {allChips.map(chip => <option key={chip.id} value={chip.id}>{chip.name} ({chip.count})</option>)}
                        </select>
                      )}
                      {tabPosts.length > 1 && (
                        <select className={selectStyle} aria-label="자료 정렬" value={sortDir} onChange={event => setSortDir(event.target.value)}>
                          <option value="recent">최신순</option>
                          <option value="asc">이름 오름차순</option>
                          <option value="desc">이름 내림차순</option>
                        </select>
                      )}
                      {!libraryState.loading && !libraryState.error && filteredPosts.length > 0 && <span aria-live="polite">총 {filteredPosts.length}건</span>}
                      {!archive && (isAdmin || (!isGuide(activeTab.id) && isPastor && member?.role === 'member')) && !overrideKey && (
                        <Link to={`${NEXT_GENERATION_PATH}/create?${uploadSearch}`}
                          className="ml-auto inline-flex min-h-11 items-center gap-1 font-bold text-emerald-700 hover:underline">
                          <Plus size={16} aria-hidden="true" />자료 올리기
                        </Link>
                      )}
                    </div>
                    {libraryState.error ? (
                      <p role="alert" className="py-4 text-sm text-red-800">{libraryState.error} <button type="button" className="underline" onClick={libraryState.retry}>다시 확인</button></p>
                    ) : libraryState.loading ? (
                      <MaterialPlaceholder />
                    ) : !filteredPosts.length ? (
                      <p className="pb-5 text-sm text-slate-600">아직 등록된 자료가 없습니다.</p>
                    ) : (
                      <>
                        <ul className="divide-y divide-slate-100 border-y border-slate-100">
                          {pagePosts.map(post => {
                            const count = post.attachmentCount ?? getPostAttachments(post).length;
                            return (
                              <li key={post.id}>
                                <Link to={NEXT_GENERATION_PATH + '/post/' + encodeURIComponent(post.id)} state={{ nextGenerationBackPath: listPath }}
                                  className="flex items-center gap-3 py-3 text-emerald-950 hover:bg-emerald-50/50 sm:gap-6 sm:px-2">
                                  <span className="flex min-w-0 flex-1 flex-col-reverse gap-1 sm:flex-row sm:items-center sm:gap-6">
                                    <span className="shrink-0 text-sm tabular-nums text-slate-500">{lessonDate(post.nextGenerationWeekKey) || formatDate(post.createdAt)}</span>
                                    <span className="font-bold">{post.title || activeTab.name}</span>
                                  </span>
                                  {post.isPublished === false && <UnpublishedBadge />}
                                  {count > 0 && <span className="flex items-center gap-1 text-sm text-slate-500">
                                    <Paperclip size={15} aria-hidden="true" /><span className="sr-only">첨부파일 </span>{count}
                                  </span>}
                                  <ChevronRight size={17} className="shrink-0 text-emerald-700" aria-hidden="true" />
                                </Link>
                              </li>
                            );
                          })}
                        </ul>
                        {pageCount > 1 && (
                          <div className="mt-3 flex items-center justify-center gap-4 text-sm font-bold text-emerald-800">
                            <button type="button" disabled={currentPage <= 1} onClick={() => setCurrentPage(currentPage - 1)} className="min-h-11 px-2 disabled:text-slate-400">이전</button>
                            <span aria-live="polite">{currentPage} / {pageCount}</span>
                            <button type="button" disabled={currentPage >= pageCount} onClick={() => setCurrentPage(currentPage + 1)} className="min-h-11 px-2 disabled:text-slate-400">다음</button>
                          </div>
                        )}
                      </>
                    )}
                  </>
                )}
              </>
            )}
          </>}
        </div>
      </section>
    </div>
  );
}
