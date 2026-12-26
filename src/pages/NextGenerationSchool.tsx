// The public intro can render once the rollout is confirmed. Keep all other pages behind the full access check.
import React, { lazy, Suspense, useEffect, useMemo } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { FileText } from 'lucide-react';
import { useNextGenerationAuth } from '../lib/nextGenerationAuth';
import { useNextGenerationCms } from '../lib/nextGenerationCms';
import { NEXT_GENERATION_PATH } from '../lib/nextGenerationResources';
import { supportsNextGenerationTopic } from '../lib/nextGenerationTopics';
import {
  ResourceTabItem,
  iconMap,
  isElementaryWeeklyResource,
  mergeTabsWithRequiredDefaults,
  youngAdultResourceTabs,
} from '../features/next-generation/sharedConstants';
import NextPagePlaceholder from '../features/next-generation/NextPagePlaceholder';
import { hasDepartment } from '../lib/nextGenerationRoles';
import SchoolHeader from '../features/sunday-school/SchoolHeader';
import { withClassGuideTabs } from '../features/sunday-school/admin/preparationCatalog';
const SchoolLibraryPage = lazy(() => import('../features/sunday-school/SchoolLibraryPage'));
import SchoolIntroPage from '../features/sunday-school/SchoolIntroPage';
const SchoolClassPage = lazy(() => import('../features/sunday-school/class/SchoolClassPage'));
import { SCHOOL_REDIRECT_PATH, decideSchoolAccess } from '../features/sunday-school/access';
import '../features/sunday-school/schoolTheme.css';

const SchoolStorybooks = lazy(() => import('../features/sunday-school/SchoolStorybooks'));

const SCHOOL_PATH = `${NEXT_GENERATION_PATH}/school`;

function PreviewBanner() {
  const { pathname, search } = useLocation();
  const date = new URLSearchParams(search).get('date');
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-4 bg-amber-100 px-3 py-1 text-center text-xs font-bold text-amber-900">
      <span>교역자 전용 미리보기 · 성도에게는 기존 유초등부가 보입니다.</span>
      {pathname === SCHOOL_PATH && (
        <nav aria-label="주일학교 날짜 미리보기" className="flex gap-1">
          {[
            { value: '', label: '이번 주' },
            { value: '2027-01-03', label: '1월 3일 개강' },
            { value: '2027-01-10', label: '1월 10일' },
          ].map(({ value, label }) => (
            <Link key={label} to={value ? SCHOOL_PATH + '?date=' + value : SCHOOL_PATH}
              aria-current={(date || '') === value ? 'page' : undefined}
              className="inline-flex min-h-11 items-center rounded-lg px-3 hover:underline aria-[current=page]:bg-white">
              {label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}

function SchoolInner({ flagEnabled }: { flagEnabled: boolean }) {
  const location = useLocation();
  const { isPastor } = useNextGenerationAuth();
  const { tabs: cmsTabs } = useNextGenerationCms();

  useEffect(() => {
    const searchParams = new URLSearchParams(location.search);
    if (searchParams.get('scrollTop') !== '1') return;
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [location.pathname, location.search]);

  // Hidden preparation tabs are kept (isVisible: false); the library page decides what to show.
  const mappedTabs: ResourceTabItem[] = useMemo(
    () =>
      withClassGuideTabs(mergeTabsWithRequiredDefaults(cmsTabs))
        .sort((a: any, b: any) => (a.order || 0) - (b.order || 0))
        .map((tab: any) => ({
          id: tab.slug || tab.id,
          slug: tab.slug || tab.id,
          name: tab.name,
          description: tab.description || '',
          icon: iconMap[tab.iconName] || tab.icon || FileText,
          departmentSlug:
            tab.departmentSlug ||
            (youngAdultResourceTabs.some((item) => item.id === (tab.id || tab.slug)) ? 'young-adults' : 'elementary'),
          isGuestOpen: tab.isGuestOpen || tab.id === 'pilgrim_lecture',
          isVisible: tab.isVisible !== false,
          isWeeklyGroup: tab.isWeeklyGroup || tab.id === 'elementary_weekly',
          useWeekKey: tab.useWeekKey || isElementaryWeeklyResource(tab.id || tab.slug),
          useTopic: tab.useTopic || supportsNextGenerationTopic(tab.id || tab.slug),
        })),
    [cmsTabs]
  );

  const section = location.pathname.split('/').filter(Boolean)[2];
  let content: React.ReactNode;
  if (section === undefined) {
    content = <SchoolLibraryPage tabs={mappedTabs.filter((tab) => tab.departmentSlug === 'elementary')} />;
  } else if (section === 'intro') {
    content = <SchoolIntroPage />;
  } else if (section === 'class') {
    content = <SchoolClassPage />;
  } else {
    content = <Navigate to={SCHOOL_PATH} replace />;
  }

  return (
    <div className="school-theme min-h-screen font-sans text-slate-900">
      {!flagEnabled && isPastor && <PreviewBanner />}
      <SchoolHeader />
      <Suspense fallback={<NextPagePlaceholder bodyOnly />}>{content}</Suspense>
      <footer className="border-t border-emerald-100 bg-slate-50 py-7 text-emerald-950">
        <div className="school-frame flex flex-col gap-3 text-sm font-bold lg:flex-row lg:items-center lg:justify-between">
          <span>한우리교회 다음세대</span>
          <span className="font-medium text-slate-600">예배를 중심으로 가정과 동행하며 성경과 교리를 가르칩니다.</span>
        </div>
      </footer>
    </div>
  );
}

export default function NextGenerationSchool({ enabled }: { enabled: boolean }) {
  const { pathname } = useLocation();
  const { loading: authLoading, isPastor, isMember, member, user } = useNextGenerationAuth();
  const decision = decideSchoolAccess({ flagEnabled: enabled, flagLoading: false, authLoading, isPastor });

  const publicIntro = enabled && pathname.replace(/\/$/, '') === SCHOOL_PATH + '/intro';
  if (decision === 'loading' && !publicIntro) return <NextPagePlaceholder />;
  if (pathname === SCHOOL_PATH + '/storybooks') {
    const allowed = isPastor || (isMember && (hasDepartment(member, '교사') || hasDepartment(member, '학부모')));
    if (!user || !allowed) return <Navigate to={enabled ? SCHOOL_PATH : SCHOOL_REDIRECT_PATH} replace />;
    return <Suspense fallback={<p>구연동화를 준비하고 있어요.</p>}><SchoolStorybooks key={user.uid + String(isPastor)} pastor={isPastor} /></Suspense>;
  }
  if (decision === 'redirect') return <Navigate to={SCHOOL_REDIRECT_PATH} replace />;
  return <SchoolInner flagEnabled={enabled} />;
}
