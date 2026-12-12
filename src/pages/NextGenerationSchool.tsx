// Preview-gated shell for the 2027 Sunday school pages (/next/school/*).
// Copy of the NextGeneration.tsx structure; the original keeps serving the
// public site until the sunday_school_2027 flag is switched on.
import React, { useEffect, useMemo } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { FileText, HeartHandshake, HelpCircle, Loader2, Route } from 'lucide-react';
import { NextGenerationAuthProvider, useNextGenerationAuth } from '../lib/nextGenerationAuth';
import { NextGenerationCmsProvider, useNextGenerationCms } from '../lib/nextGenerationCms';
import { getActiveSundayKey, NEXT_GENERATION_PATH } from '../lib/nextGenerationResources';
import { supportsNextGenerationTopic } from '../lib/nextGenerationTopics';
import NextGenerationQA from './NextGenerationQA';
import NextGenerationHighlightBand, { HighlightEntry } from '../components/NextGenerationHighlightBand';
import FamilyWorshipSharePanel from '../features/word-fruit/FamilyWorshipSharePanel';
import {
  ResourceTabItem,
  iconMap,
  isElementaryWeeklyResource,
  mergeTabsWithRequiredDefaults,
  youngAdultResourceTabs,
} from '../features/next-generation/sharedConstants';
import { useNextGenerationAppBadge, useNextGenerationHead } from './NextGeneration';
import SchoolHeader from '../features/sunday-school/SchoolHeader';
import SchoolLibraryPage from '../features/sunday-school/SchoolLibraryPage';
import SchoolIntroPage from '../features/sunday-school/SchoolIntroPage';
import SchoolClassPage from '../features/sunday-school/class/SchoolClassPage';
import JourneyPanel from '../features/sunday-school/journey/JourneyPanel';
import ReadingPanel from '../features/sunday-school/reading/ReadingPanel';
import { sundayKeyFromDateParam } from '../features/sunday-school/classScreen';
import { SCHOOL_REDIRECT_PATH, decideSchoolAccess } from '../features/sunday-school/access';
import '../features/sunday-school/schoolTheme.css';
import { useSundaySchool2027Flag } from '../features/sunday-school/flags';

const SCHOOL_PATH = `${NEXT_GENERATION_PATH}/school`;

function PreviewBanner() {
  return (
    <div className="bg-amber-100 px-4 py-1.5 text-center text-xs font-black text-amber-900">
      개편 미리보기 — 다음세대 교역자에게만 보입니다. 성도 화면은 아직 기존 유초등부입니다.
    </div>
  );
}

function SchoolInner({ flagEnabled }: { flagEnabled: boolean }) {
  useNextGenerationHead();
  useNextGenerationAppBadge();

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
      mergeTabsWithRequiredDefaults(cmsTabs as any)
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

  // 문답 여정과 가정예배는 말씀을 선포한 주일부터 다음 토요일까지 같은 주차를 쓴다. 교역자는 ?date= 로 다른 주를 볼 수 있다.
  const sundayKey = useMemo(
    () => (isPastor ? sundayKeyFromDateParam(new URLSearchParams(location.search).get('date')) : null) || getActiveSundayKey(),
    [isPastor, location.search],
  );
  const section = location.pathname.split('/').filter(Boolean)[2];

  const midSection = (() => {
    const entries: HighlightEntry[] = [
      {
        id: 'journey',
        icon: <Route size={18} />,
        label: '이번 주 문답 여정',
        summary: '아이별로 예배드린 날과 실천을 확인해요',
        tourTarget: 'journey',
        content: <JourneyPanel sundayKey={sundayKey} />,
      },
      {
        id: 'qa',
        icon: <HelpCircle size={18} />,
        label: '질문 있습니다',
        summary: '신앙의 질문을 자유롭게 남겨 보세요',
        tourTarget: 'qa',
        content: <NextGenerationQA compact department="elementary" />,
      },
      {
        id: 'family-worship',
        icon: <HeartHandshake size={18} />,
        label: '가정 이야기 (선택)',
        summary: '예배 때 나눈 이야기나 사진을 남겨요',
        tourTarget: 'family-worship',
        content: (
          <section id="family-worship-record" aria-label="우리 가정 이야기 (선택)" tabIndex={-1} className="scroll-mt-44 lg:scroll-mt-24">
            <FamilyWorshipSharePanel schoolMode weekKey={sundayKey} className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]" />
          </section>
        ),
      },
    ];
    return (
      <>
        <NextGenerationHighlightBand
          themeBg="bg-gradient-to-b from-amber-50 to-white border-y border-amber-100"
          activeRing="border-amber-400 bg-amber-50"
          entries={entries}
        />
        {/* 올해 성경 읽기: 세움·디딤 학생/부모에게만 보인다. */}
        <ReadingPanel />
      </>
    );
  })();

  let content: React.ReactNode;
  if (section === undefined) {
    content = <SchoolLibraryPage tabs={mappedTabs.filter((tab) => tab.departmentSlug === 'elementary')} midSection={midSection} />;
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
      {content}
      <footer className="border-t border-emerald-100 bg-emerald-700 py-8 text-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 text-sm font-bold sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
          <span>한우리교회 다음세대</span>
          <span className="text-emerald-100">예배를 중심으로 가정과 동행하며 성경과 교리를 가르칩니다.</span>
        </div>
      </footer>
    </div>
  );
}

function SchoolGate() {
  const { enabled, loading: flagLoading } = useSundaySchool2027Flag();
  const { loading: authLoading, isPastor } = useNextGenerationAuth();
  const decision = decideSchoolAccess({ flagEnabled: enabled, flagLoading, authLoading, isPastor });

  if (decision === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-white">
        <Loader2 className="h-10 w-10 animate-spin text-emerald-700" />
      </div>
    );
  }
  if (decision === 'redirect') return <Navigate to={SCHOOL_REDIRECT_PATH} replace />;
  return (
    <NextGenerationCmsProvider>
      <SchoolInner flagEnabled={enabled} />
    </NextGenerationCmsProvider>
  );
}

export default function NextGenerationSchool() {
  return (
    <NextGenerationAuthProvider>
      <SchoolGate />
    </NextGenerationAuthProvider>
  );
}
