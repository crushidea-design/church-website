// Sunday school home for the 2027 renewal. Copy of the original
// ResourceLibraryPage, reworked: week hero, progress bar, class chips, this
// week's materials, then the tabbed library. The original stays untouched.
import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ArrowDown01, ArrowUp10, CalendarDays, ChevronDown, Download, FileText, Loader2, Lock, Plus } from 'lucide-react';
import { useAuth } from '../../lib/auth';
import { useNextGenerationAuth } from '../../lib/nextGenerationAuth';
import { hasDepartment } from '../../lib/nextGenerationRoles';
import {
  NEXT_GENERATION_PATH,
  getContentPreview,
  getResourceLabel,
} from '../../lib/nextGenerationResources';
import {
  getNextGenerationTopicLabel,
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
import ThisWeekMaterials, { UnpublishedBadge } from './home/ThisWeekMaterials';
import { useSchoolDay } from './home/useSchoolDay';
import { useJourneyChildren } from './journey/useJourneyChildren';
import { canUseClassScreen, manageableClassIds, sundayKeyFromDateParam } from './classScreen';
import SchoolParticipation from './home/SchoolParticipation';
import { buildWeekHeroModel, upcomingSchoolEvents } from './home/weekHero';
import {
  ARCHIVED_TAB_LINKS,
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
  GUEST_WEEKLY_TAB_IDS,
  getWeeklyTabIds,
  groupWeeklyMaterials,
  currentWeekLinks,
  preferredClass,
} from './home/weeklyMaterials';
import WeekPreparation from './admin/WeekPreparation';
import { useSchoolPosts } from './home/useSchoolPosts';

const RESOURCE_PAGE_SIZE = 12;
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
  const assignedClass = isRestricted && isMember ? member?.groupId : undefined;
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
    ...viewer.children.map(child => child.classId),
    ...manageableClassIds(false, teacher && isMember ? member?.groupIds : undefined),
  ];
  const classFilter = isRestricted ? (classes[0]?.id ?? 'all')
    : preferredClass(searchParams.get('class'), myClasses, visibleClasses.map(item => item.id));
  const setClassFilter = (next: string) => {
    const params = new URLSearchParams(searchParams);
    params.set('class', next);
    const resource = params.get('resource');
    if (resource && (resource === WORKBOOK_RESOURCE || isWorkbook(resource))) {
      params.set('resource', WORKBOOK_RESOURCE);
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
    if (tab.id === 'elementary_guide') return teacher || isAdmin || (isMember && hasDepartment(member, '학부모'));
    return true;
  });
  const { visible: allowedTabs, workbooks, activeTab, unavailable } = libraryNavigation(
    roleTabs, searchParams.get('resource'), classFilter === 'all' ? undefined : CLASS_TAB_IDS[classFilter],
  );
  const guestTabId = allowedTabs.find(tab => tab.isGuestOpen)?.id;
  const isActiveLocked = unavailable || (isGuest && !!activeTab && activeTab.id !== guestTabId);

  // Both lists share the same role filter. Selecting a class never grants a workbook.
  const weeklyAllowed = getWeeklyTabIds('all').filter(id =>
    roleTabs.some(tab => tab.id === id) && (!isGuest || GUEST_WEEKLY_TAB_IDS.includes(id))
    && (id !== CLASS_TAB_IDS.seed || classFilter === 'seed'));
  const fetchTabIds = Array.from(new Set([
    ...allowedTabs.filter(tab => !isGuest || tab.id === guestTabId).map(tab => tab.id),
    ...weeklyAllowed,
  ])).sort();
  const { posts, loading, error, retry } = useSchoolPosts(fetchTabIds, isAdmin, `${ngUser?.uid ?? ''}:${sundayKey}`);

  const weeklyGroups = groupWeeklyMaterials({
    posts, sundayKey, classFilter, allowedTabIds: weeklyAllowed,
    postLimit: isGuest ? guestPostLimit : undefined,
  });
  const links = currentWeekLinks(weeklyGroups, classFilter);
  const events = upcomingSchoolEvents(catalog.curriculum, sundayKey, overrideKey ? sundayKey : today);
  const uploadSearch = new URLSearchParams();
  if (activeTab) uploadSearch.set('resource', activeTab.id);

  // ---- tab content ----
  const [accessNotice, setAccessNotice] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('asc');
  const [currentPage, setCurrentPage] = useState(1);
  const schoolTopics = useMemo(() => getSchoolTopics(cmsTopics), [cmsTopics]);
  const tabPosts = useMemo(
    () => (activeTab ? posts.filter((post) => (post.nextGenerationTabSlug || post.subCategory) === activeTab.id) : []),
    [posts, activeTab],
  );
  const usesTopicFolders = !!activeTab && (!!activeTab.useTopic || supportsNextGenerationTopic(activeTab.id));
  const topicChips = useMemo(
    () => (usesTopicFolders ? buildTopicChips(tabPosts, schoolTopics) : { current: [], past: [] }),
    [usesTopicFolders, tabPosts, schoolTopics],
  );
  const requestedTopic = searchParams.get('topic');
  const allChips = [...topicChips.current, ...topicChips.past];
  const activeTopicId = usesTopicFolders
    ? allChips.find((chip) => chip.id === requestedTopic)?.id ?? allChips[0]?.id ?? null
    : null;
  if (usesTopicFolders && activeTopicId && activeTopicId === requestedTopic) uploadSearch.set('topic', activeTopicId);
  const filteredPosts = useMemo(() => {
    const byName = (a: NextGenerationPost, b: NextGenerationPost) => {
      const cmp = (a.title || '').trim().localeCompare((b.title || '').trim(), 'ko', { numeric: true, sensitivity: 'base' });
      return sortDir === 'asc' ? cmp : -cmp;
    };
    const base =
      usesTopicFolders && activeTopicId
        ? tabPosts.filter((post) => inferNextGenerationTopicId(post, schoolTopics) === activeTopicId)
        : tabPosts;
    return [...base].sort(byName);
  }, [tabPosts, usesTopicFolders, activeTopicId, schoolTopics, sortDir]);

  useEffect(() => {
    setCurrentPage(1);
  }, [activeTab?.id, activeTopicId, sortDir]);

  // Scroll after the linked section has rendered, including repeated visits to the open form.
  useEffect(() => {
    if (!location.hash) return;
    const target = document.getElementById(location.hash.slice(1));
    if (!target) return;
    target.focus({ preventScroll: true });
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reducedMotion ? 'instant' : 'smooth' });
  }, [location.hash, location.key, loading]);

  const listPath = `${location.pathname}${location.search}`;
  const pastLinks = studentTabs
    ? ARCHIVED_TAB_LINKS.filter(link => studentTabs.includes(link.id))
    : ARCHIVED_TAB_LINKS;

  const selectTopic = (topicId: string) => {
    if (!activeTab) return;
    const next = new URLSearchParams(searchParams);
    next.set('resource', activeTab.id);
    next.set('topic', topicId);
    setSearchParams(next, { replace: true });
  };

  const renderChip = (chip: { id: string; name: string; count: number }) => {
    const isActive = chip.id === activeTopicId;
    return (
      <button
        key={chip.id}
        type="button"
        onClick={() => selectTopic(chip.id)}
        className={`shrink-0 rounded-lg border px-4 py-2.5 text-left text-sm font-black transition ${
          isActive
            ? 'border-emerald-600 bg-emerald-600 text-white shadow-sm'
            : 'border-sky-100 bg-sky-50 text-emerald-950 hover:border-emerald-200 hover:bg-white'
        }`}
      >
        {chip.name}
        <span className={`ml-2 text-xs ${isActive ? 'text-emerald-50' : 'text-slate-500'}`}>{chip.count}</span>
      </button>
    );
  };

  const pageCount = Math.max(1, Math.ceil(filteredPosts.length / RESOURCE_PAGE_SIZE));
  const pagePosts = filteredPosts.slice((currentPage - 1) * RESOURCE_PAGE_SIZE, currentPage * RESOURCE_PAGE_SIZE);

  return (
    <div>
      <SchoolWeekHero model={heroModel} sundayKey={sundayKey} isOverride={!!overrideKey} identity={identity} />
      {isAdmin && isPastor && sundayKey >= '2027-01-03' && (
        <WeekPreparation key={sundayKey} sunday={sundayKey} catalog={catalog} tabIds={schoolTabs.map(tab => tab.id)} />
      )}
      {isRestricted && !classes.length ? (
        <p className="mx-auto max-w-7xl px-4 pt-4 text-sm font-bold text-emerald-950 sm:px-6 lg:px-8">
          {isMember ? '배정된 반이 보이지 않으면 선생님께 반을 확인해 주세요.' : '가입 승인과 반 배정이 끝나면 우리 반 자료가 보여요.'}
        </p>
      ) : (
        <ClassChips
          classes={classes} value={classFilter} ownClassOnly={isRestricted} onChange={setClassFilter}
          canViewStorybooks={teacher || (isMember && hasDepartment(member, '학부모'))}
          previewDate={overrideKey}
        />
      )}
      <ThisWeekMaterials
        groups={weeklyGroups} links={links} events={events} sundayKey={sundayKey}
        teacher={teacher} student={isRestricted} hasChildren={!viewer.empty}
        loading={loading} error={error} guest={isGuest} guestMessage={accessHint} onRetry={retry}
      />
      {(!isRestricted || classFilter !== 'all') && <ThisWeekMemory entry={memoryEntry} classFilter={classFilter} />}
      <SchoolParticipation canShareFamily={hasAccess && !isRestricted} sundayKey={sundayKey} todayKey={today} viewer={viewer} links={links} />
      <CurriculumProgress progress={progress} />

      <section id="school-library" aria-label="주일학교 자료실" tabIndex={-1} className="scroll-mt-44 bg-white py-10 lg:scroll-mt-24">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          {allowedTabs.length === 0 || !activeTab ? (
            <div className="rounded-lg border border-dashed border-sky-200 bg-sky-50 px-6 py-12 text-center">
              <Lock className="mx-auto mb-4 h-10 w-10 text-sky-500" />
              <h3 className="text-xl font-black text-emerald-950">열람 가능한 자료가 없습니다</h3>
            </div>
          ) : (
            <>
              <div className="relative mb-8">
                <h2 className="mb-4 text-xl font-black text-emerald-950">전체 자료실</h2>
                <div
                  className="flex gap-1.5 overflow-x-auto pb-2 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap sm:gap-2 sm:overflow-visible"
                  data-next-tour="resource-tabs"
                >
                  {allowedTabs.map((tab) => {
                    const isActive = !unavailable && tab.id === activeTab.id;
                    const isTabLocked = isGuest && tab.id !== guestTabId;
                    const Icon = tab.icon;
                    return (
                      <button
                        key={tab.id}
                        onClick={() => {
                          if (isTabLocked) {
                            setAccessNotice(accessHint);
                            return;
                          }
                          setAccessNotice(null);
                          const next = new URLSearchParams(searchParams);
                          next.set('resource', isWorkbook(tab.id) ? WORKBOOK_RESOURCE : tab.id);
                          next.delete('topic');
                          setSearchParams(next, { replace: true });
                        }}
                        aria-pressed={isActive}
                        title={isTabLocked ? accessHint : undefined}
                        className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-xl px-3.5 py-2.5 text-sm font-black transition sm:px-4 sm:py-3 ${
                          isActive
                            ? 'bg-emerald-600 text-white shadow-sm'
                            : isTabLocked
                            ? 'bg-gray-100 text-gray-400 hover:bg-gray-200'
                            : 'bg-sky-50 text-emerald-950 hover:bg-sky-100'
                        }`}
                      >
                        {isTabLocked ? <Lock size={16} /> : <Icon size={16} />}
                        {isWorkbook(tab.id) ? '반별공과' : tab.name}
                      </button>
                    );
                  })}
                </div>
                <div className="pointer-events-none absolute right-0 top-0 h-full w-6 bg-gradient-to-l from-white to-transparent sm:hidden" />
              </div>

              {accessNotice && isGuest && !isActiveLocked && (
                <div className="mb-6 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm font-bold text-amber-800">
                  {accessNotice}
                </div>
              )}

              {!isActiveLocked && isWorkbook(activeTab.id) && workbooks.length > 1 && (
                <div role="group" aria-label="공과 반 선택" className="mb-5 flex flex-wrap gap-2">
                  {visibleClasses.filter(item => workbooks.some(tab => tab.id === CLASS_TAB_IDS[item.id])).map(item => {
                    const selected = activeTab.id === CLASS_TAB_IDS[item.id];
                    return (
                      <button key={item.id} type="button" aria-pressed={selected} onClick={() => setClassFilter(item.id)}
                        className={`min-h-11 rounded-xl border px-4 text-sm font-bold ${selected
                          ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                          : 'border-slate-200 text-slate-600 hover:bg-emerald-50'}`}>
                        {item.name}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <h2 className="flex items-center gap-3 text-2xl font-black tracking-normal text-emerald-950">
                    <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-200 text-emerald-950">
                      <activeTab.icon size={22} />
                    </span>
                    {unavailable ? '자료 이용 안내' : activeTab.name}
                  </h2>
                  {!unavailable && activeTab.description && (
                    <p className="mt-3 text-base leading-7 text-slate-700">{activeTab.description}</p>
                  )}
                </div>
                {!isActiveLocked && (
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
                      className="inline-flex items-center gap-2 rounded-lg border border-sky-200 bg-white px-4 py-3 text-sm font-bold text-emerald-950 transition hover:bg-sky-50"
                    >
                      {sortDir === 'asc' ? <ArrowDown01 size={16} /> : <ArrowUp10 size={16} />}
                      {sortDir === 'asc' ? '이름 오름차순' : '이름 내림차순'}
                    </button>
                    {isAdmin && !overrideKey && (
                      <Link
                        to={`${NEXT_GENERATION_PATH}/create?${uploadSearch}`}
                        className="inline-flex items-center justify-center rounded-lg bg-coral-600 px-4 py-3 text-sm font-bold text-white transition hover:bg-coral-700"
                      >
                        <Plus size={18} className="mr-2" />
                        자료 올리기
                      </Link>
                    )}
                  </div>
                )}
              </div>

              {isActiveLocked ? (
                <div className="rounded-xl border border-sky-200 bg-sky-50 px-6 py-10 text-center">
                  <Lock className="mx-auto mb-3 h-8 w-8 text-sky-400" />
                  <p className="text-sm font-bold text-emerald-950">{unavailable ? '이 계정에서 열 수 없는 자료입니다. 위에서 다른 자료를 선택해 주세요.' : accessHint}</p>
                </div>
              ) : (
                <>
                  {usesTopicFolders && allChips.length > 0 && (
                    <div className="mb-6">
                      <h3 className="text-sm font-black text-emerald-950">주제</h3>
                      <div className="mt-3 flex gap-2 overflow-x-auto pb-2">{topicChips.current.map(renderChip)}</div>
                      {topicChips.past.length > 0 && (
                        <>
                          <h3 className="mt-3 text-sm font-black text-slate-500">지난 주제</h3>
                          <div className="mt-3 flex gap-2 overflow-x-auto pb-2">{topicChips.past.map(renderChip)}</div>
                        </>
                      )}
                    </div>
                  )}

                  {error && (
                    <div className="mb-6 rounded-lg border border-red-200 bg-red-50 p-4 text-center text-sm font-bold text-red-700">
                      {error}
                    </div>
                  )}

                  {loading ? (
                    <div className="flex min-h-64 items-center justify-center">
                      <Loader2 className="h-10 w-10 animate-spin text-emerald-700" />
                    </div>
                  ) : filteredPosts.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-sky-200 bg-sky-50 p-10 text-center">
                      <CalendarDays className="mx-auto mb-4 h-12 w-12 text-sky-500" />
                      <h3 className="text-xl font-black text-emerald-950">아직 등록된 자료가 없습니다</h3>
                      <p className="mt-3 text-slate-700">
                        {usesTopicFolders && activeTopicId
                          ? `${getNextGenerationTopicLabel(activeTopicId, schoolTopics)} 주제 자료가 준비되면 이곳에 올라옵니다.`
                          : '자료가 준비되면 이곳에 올라옵니다.'}
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">
                        {pagePosts.map((post) => {
                          const attachmentCount =
                            typeof post.attachmentCount === 'number' ? post.attachmentCount : getPostAttachments(post).length;
                          return (
                            <article
                              key={post.id}
                              className="rounded-lg border border-sky-100 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
                            >
                              <Link
                                to={`${NEXT_GENERATION_PATH}/post/${post.id}`}
                                state={{ nextGenerationBackPath: listPath }}
                                className="block"
                              >
                                <div className="mb-4 flex flex-wrap gap-2">
                                  <span className="inline-flex rounded-lg bg-amber-100 px-3 py-1.5 text-xs font-black text-emerald-950">
                                    {getResourceLabel(post.nextGenerationTabSlug || post.subCategory, allowedTabs as any)}
                                  </span>
                                  {usesTopicFolders && (
                                    <span className="inline-flex rounded-lg bg-sky-50 px-3 py-1.5 text-xs font-black text-emerald-950">
                                      {getNextGenerationTopicLabel(inferNextGenerationTopicId(post, schoolTopics), schoolTopics)}
                                    </span>
                                  )}
                                  {post.isPublished === false && <UnpublishedBadge />}
                                </div>
                                <h3 className="line-clamp-2 text-xl font-black leading-7 tracking-normal text-emerald-950">
                                  {post.title}
                                </h3>
                                <p className="mt-3 line-clamp-3 min-h-16 text-sm leading-6 text-slate-700">
                                  {getContentPreview(post.content)}
                                </p>
                                <div className="mt-5 flex items-center justify-between gap-3 border-t border-sky-50 pt-4 text-sm text-slate-600">
                                  <span>{formatDate(post.createdAt)}</span>
                                  {attachmentCount > 0 && (
                                    <span className="inline-flex items-center gap-1 font-bold text-coral-700">
                                      <Download size={16} />
                                      자료 {attachmentCount}
                                    </span>
                                  )}
                                </div>
                              </Link>
                            </article>
                          );
                        })}
                      </div>
                      {pageCount > 1 && (
                        <div className="mt-8 flex items-center justify-between gap-4">
                          <p className="text-sm font-bold text-slate-500">
                            전체 {filteredPosts.length}개 중 {(currentPage - 1) * RESOURCE_PAGE_SIZE + 1}–
                            {Math.min(currentPage * RESOURCE_PAGE_SIZE, filteredPosts.length)}번째
                          </p>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setCurrentPage((p) => p - 1)}
                              disabled={currentPage === 1}
                              className="flex h-9 w-9 items-center justify-center rounded-lg border border-sky-100 bg-white text-sm font-bold text-emerald-950 transition hover:bg-sky-50 disabled:cursor-not-allowed disabled:opacity-40"
                              aria-label="이전 페이지"
                            >
                              ‹
                            </button>
                            <span className="px-2 text-sm font-bold text-slate-600">
                              {currentPage} / {pageCount}
                            </span>
                            <button
                              type="button"
                              onClick={() => setCurrentPage((p) => p + 1)}
                              disabled={currentPage === pageCount}
                              className="flex h-9 w-9 items-center justify-center rounded-lg border border-sky-100 bg-white text-sm font-bold text-emerald-950 transition hover:bg-sky-50 disabled:cursor-not-allowed disabled:opacity-40"
                              aria-label="다음 페이지"
                            >
                              ›
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </>
              )}
            </>
          )}

          {pastLinks.length > 0 && (
            <details className="group mt-12 rounded-lg border border-slate-200 bg-slate-50">
              <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-4 text-sm font-black text-slate-700">
                지난 자료 (2025–26)
                <ChevronDown size={18} className="transition group-open:rotate-180" />
              </summary>
              <ul className="space-y-1 border-t border-slate-200 px-3 py-2">
                {pastLinks.map((link) => (
                  <li key={link.id}>
                    <Link
                      to={`${NEXT_GENERATION_PATH}/elementary?resource=${link.id}`}
                      className="flex min-h-[44px] items-center gap-2 rounded-lg px-2 text-sm font-bold text-emerald-800 hover:bg-emerald-50 hover:underline"
                    >
                      <FileText size={15} />
                      {link.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </section>
    </div>
  );
}
