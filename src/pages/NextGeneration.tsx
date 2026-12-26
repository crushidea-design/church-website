import NextPagePlaceholder from '../features/next-generation/NextPagePlaceholder';
import React, { useEffect, useMemo } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { FileText } from 'lucide-react';
import { useNextGenerationAuth } from '../lib/nextGenerationAuth';
import NextGenerationContact from './NextGenerationContact';
import NextGenerationQA from './NextGenerationQA';
const NextGenerationTodayWord = React.lazy(() => import('./NextGenerationTodayWord'));
import NextGenerationHighlightBand, { HighlightEntry } from '../components/NextGenerationHighlightBand';
import { Apple, BookOpen, HeartHandshake, HelpCircle } from 'lucide-react';
const WordFruitPanel = React.lazy(() => import('../features/word-fruit/WordFruitPanel'));
import FamilyWorshipSharePanel from '../features/word-fruit/FamilyWorshipSharePanel';
import {
  getCurrentSundayKey,
  NEXT_GENERATION_PATH,
} from '../lib/nextGenerationResources';
import { supportsNextGenerationTopic } from '../lib/nextGenerationTopics';
const EditPost = React.lazy(() => import('./EditPost'));
import {
  useNextGenerationCms,
} from '../lib/nextGenerationCms';
const NextGenerationCreatePost = React.lazy(() => import('../features/next-generation/NextGenerationCreatePost'));
import NextGenerationPostDetail from '../features/next-generation/NextGenerationPostDetail';
import ResourceLibraryPage from '../features/next-generation/ResourceLibraryPage';
import IntroPage from '../features/next-generation/IntroPage';
import NextGenerationHeader from '../features/next-generation/NextGenerationHeader';
import SchoolHeader from '../features/sunday-school/SchoolHeader';
import { ARCHIVED_TAB_IDS } from '../features/sunday-school/home/libraryTabs';
const NextGenerationMyPage = React.lazy(() => import('../features/next-generation/NextGenerationMyPage'));
const NextGenerationDemoPage = React.lazy(() => import('../features/next-generation/NextGenerationDemoPage'));
import {
  DepartmentCardItem,
  ResourceTabItem,
  elementaryImage,
  iconMap,
  isElementaryWeeklyResource,
  mergeTabsWithRequiredDefaults,
  sectionTabs,
  youngAdultResourceTabs,
} from '../features/next-generation/sharedConstants';

export default function NextGeneration({ enabled }: { enabled: boolean }) {

  const location = useLocation();
  const { isPastor } = useNextGenerationAuth();
  const { departments: cmsDepartments, tabs: cmsTabs, introSections } = useNextGenerationCms();

  useEffect(() => {
    const searchParams = new URLSearchParams(location.search);
    if (searchParams.get('scrollTop') !== '1') return;
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [location.pathname, location.search]);

  const mappedDepartments: DepartmentCardItem[] = useMemo(
    () =>
      (cmsDepartments.length > 0 ? cmsDepartments : (sectionTabs as any))
        .filter((department: any) => department.isVisible !== false)
        .sort((a: any, b: any) => (a.order || 0) - (b.order || 0))
        .map((department: any) => {
          const isSchoolCard = enabled && (department.slug || department.id) === 'elementary';
          return {
          id: department.slug || department.id,
          slug: department.slug || department.id,
          name: isSchoolCard ? '주일학교' : department.name,
          path: isSchoolCard ? `${NEXT_GENERATION_PATH}/school` : `${NEXT_GENERATION_PATH}/${department.slug || department.id}`,
          image: department.image || elementaryImage,
          copy: isSchoolCard
            ? '씨앗·자람·세움·디딤 네 반이 함께 배우는 주일학교 자료실입니다.'
            : department.description || department.copy || '',
          heroTitle: department.heroTitle,
          heroDescription: department.heroDescription,
          heroClassName: department.heroClassName,
          badgeClassName: department.badgeClassName,
          guestPostLimit: department.guestPostLimit,
          icon: iconMap.Sparkles,
          };
        }),
    [cmsDepartments, enabled]
  );
  const mappedTabs: ResourceTabItem[] = useMemo(
    () =>
      mergeTabsWithRequiredDefaults(cmsTabs as any)
        .filter((tab: any) => tab.isVisible !== false)
        .sort((a: any, b: any) => (a.order || 0) - (b.order || 0))
        .map((tab: any) => ({
          id: tab.slug || tab.id,
          slug: tab.slug || tab.id,
          name: tab.name,
          description: tab.description || '',
          icon: iconMap[tab.iconName] || tab.icon || FileText,
          departmentSlug: tab.departmentSlug || (youngAdultResourceTabs.some((item) => item.id === (tab.id || tab.slug)) ? 'young-adults' : 'elementary'),
          isGuestOpen: tab.isGuestOpen || tab.id === 'elementary_weekly' || tab.id === 'pilgrim_lecture',
          isWeeklyGroup: tab.isWeeklyGroup || tab.id === 'elementary_weekly',
          useWeekKey: tab.useWeekKey || isElementaryWeeklyResource(tab.id || tab.slug),
          useTopic: tab.useTopic || supportsNextGenerationTopic(tab.id || tab.slug),
        })),
    [cmsTabs]
  );
  const pathParts = location.pathname.split('/').filter(Boolean);
  const currentSundayKey = useMemo(() => getCurrentSundayKey(), []);
  const currentSection = pathParts[1];
  const postId = currentSection === 'post' ? pathParts[2] : null;
  const editId = currentSection === 'edit' ? pathParts[2] : null;
  const youthRenewal = currentSection === 'young-adults' && (enabled || isPastor);
  const currentDepartment = mappedDepartments.find((department) => department.slug === currentSection);
  // Memoize these so their array identity is stable across renders. They are
  // passed as props into ResourceLibraryPage, whose fetch effect depends on
  // weeklyResourceIds — an unstable array there caused an infinite render loop.
  const departmentTabs = useMemo(
    () => (currentDepartment ? mappedTabs.filter((tab) => tab.departmentSlug === currentDepartment.slug) : []),
    [mappedTabs, currentDepartment]
  );
  const weeklyResourceIds = useMemo(
    () =>
      departmentTabs
        .filter((tab) => tab.useWeekKey && !tab.isWeeklyGroup && tab.id !== 'family_worship')
        .map((tab) => tab.id),
    [departmentTabs]
  );

  let content: React.ReactNode = (
    <IntroPage sections={introSections} departments={mappedDepartments} schoolMode={enabled} />
  );

  const requestedResource = new URLSearchParams(location.search).get('resource') || '';
  const isArchivedResourceRequest = (ARCHIVED_TAB_IDS as readonly string[]).includes(requestedResource);

  if (enabled && currentSection === 'elementary' && !isArchivedResourceRequest) {
    // 주일학교 전환 후 옛 주소는 새 주소로 보낸다. 플래그를 끄면 그대로 유초등부가 열린다.
    // "지난 자료 (2025–26)" 링크(보관 탭)만은 옛 유초등부 자료실로 열어 준다.
    content = <Navigate replace to={`${NEXT_GENERATION_PATH}/school${location.search}`} />;
  } else if (postId) {
    content = <NextGenerationPostDetail id={postId} schoolEnabled={enabled} />;
  } else if (editId) {
    content = <EditPost postId={editId} nextGenerationMode />;
  } else if (currentSection === 'demo') {
    content = <NextGenerationDemoPage />;
  } else if (currentSection === 'me') {
    content = <NextGenerationMyPage schoolMode={enabled} />;
  } else if (currentSection === 'create') {
    content = <NextGenerationCreatePost />;
  } else if (currentDepartment) {
    const guestTabId = departmentTabs.find((tab) => tab.isGuestOpen)?.id;
    content = (
      <ResourceLibraryPage
        schoolMode={enabled}
        youthRenewal={youthRenewal}
        departmentSlug={currentDepartment.slug}
        departmentName={currentDepartment.name}
        image={currentDepartment.image}
        imageAlt={`${currentDepartment.name} 자료`}
        badgeClassName={currentDepartment.badgeClassName || 'bg-white text-coral-800'}
        heroClassName={currentDepartment.heroClassName || 'bg-white'}
        title={currentDepartment.heroTitle || `${currentDepartment.name} 자료실`}
        description={currentDepartment.heroDescription || `${currentDepartment.name} 자료를 확인합니다.`}
        tabs={departmentTabs}
        guestTabId={guestTabId}
        guestPostLimit={currentDepartment.guestPostLimit}
        weeklyResourceIds={weeklyResourceIds}
        midSection={(() => {
          if (currentDepartment.slug === 'young-adults') {
            const entries: HighlightEntry[] = [
              {
                id: 'qa',
                icon: <HelpCircle size={18} />,
                label: '질문 있습니다',
                summary: '신앙의 질문을 자유롭게 남겨 보세요',
                tourTarget: 'qa',
                content: <NextGenerationQA compact department="young-adults" />,
              },
              {
                id: 'today',
                icon: <BookOpen size={18} />,
                label: youthRenewal ? '맥체인 성경 읽기' : '오늘의 말씀',
                summary: youthRenewal ? '이번 주 본문과 묵상 가이드' : '맥체인 성경 읽기와 묵상 가이드',
                tourTarget: 'today-word',
                content: <NextGenerationTodayWord compact weekly={youthRenewal} />,
              },
            ];
            return (
              <NextGenerationHighlightBand
                themeBg={youthRenewal ? 'bg-white' : 'bg-gradient-to-b from-sky-50 to-white border-y border-sky-100'}
                activeRing="border-emerald-400 bg-emerald-50"
                compact={youthRenewal}
                defaultEntryId={youthRenewal && !requestedResource ? 'today' : undefined}
                entries={youthRenewal ? [entries[1], entries[0]] : entries}
              />
            );
          }
          if (currentDepartment.slug === 'elementary' && !enabled) {
            const entries: HighlightEntry[] = [
              {
                id: 'qa',
                icon: <HelpCircle size={18} />,
                label: '질문 있습니다',
                summary: '신앙의 질문을 자유롭게 남겨 보세요',
                tourTarget: 'qa',
                content: <NextGenerationQA compact department="elementary" />,
              },
              {
                id: 'word-fruit',
                icon: <Apple size={18} />,
                label: '이번 주 말씀 열매',
                summary: '작은 순종으로 열매가 익어가요',
                tourTarget: 'word-fruit',
                content: <WordFruitPanel />,
              },
              {
                id: 'family-worship',
                icon: <HeartHandshake size={18} />,
                label: '이번주 가정예배',
                summary: '가정예배 기록과 나눔을 남겨요',
                tourTarget: 'family-worship',
                content: <FamilyWorshipSharePanel weekKey={currentSundayKey} className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]" />,
              },
            ];
            return (
              <NextGenerationHighlightBand
                themeBg="bg-gradient-to-b from-amber-50 to-white border-y border-amber-100"
                activeRing="border-amber-400 bg-amber-50"
                entries={entries}
              />
            );
          }
          return undefined;
        })()}
      />
    );
  } else if (currentSection === 'contact') {
    content = (
      <div className="min-h-[60vh] bg-white">
        <NextGenerationContact />
      </div>
    );
  }

  return (
    <div className={`${enabled || youthRenewal ? 'school-theme ' : ''}min-h-screen bg-white font-sans text-slate-900`}>
      {youthRenewal && !enabled && <p className="bg-amber-100 p-2 text-center text-xs font-bold text-amber-900">교역자 전용 미리보기 · 청년부</p>}
      {enabled ? <SchoolHeader /> : <NextGenerationHeader />}
      <React.Suspense fallback={<NextPagePlaceholder bodyOnly />}>{content}</React.Suspense>
      <footer className="border-t border-emerald-100 bg-slate-50 py-7 text-emerald-950">
        <div className="school-frame flex flex-col gap-3 text-sm font-bold lg:flex-row lg:items-center lg:justify-between">
          <span>한우리교회 다음세대</span>
          <span className="font-medium text-slate-600">예배를 중심으로 가정과 동행하며 성경과 교리를 가르칩니다.</span>
        </div>
      </footer>
    </div>
  );
}
