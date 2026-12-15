import { HeartHandshake, HelpCircle, Route } from 'lucide-react';
import NextGenerationQA from '../../../pages/NextGenerationQA';
import NextGenerationHighlightBand, { type HighlightEntry } from '../../../components/NextGenerationHighlightBand';
import FamilyWorshipSharePanel from '../../word-fruit/FamilyWorshipSharePanel';
import JourneyPanel from '../journey/JourneyPanel';
import type { JourneyViewer } from '../journey/useJourneyChildren';
import ReadingPanel from '../reading/ReadingPanel';
import type { WeekLinks } from './weeklyMaterials';

export default function SchoolParticipation({ sundayKey, todayKey, viewer, links, canShareFamily }: {
  sundayKey: string;
  todayKey: string;
  viewer: JourneyViewer;
  links: WeekLinks;
  canShareFamily: boolean;
}) {
  const entries: HighlightEntry[] = [
    {
      id: 'journey', icon: <Route size={18} />, label: '이번 주 문답 여정',
      summary: '예배드린 날과 약속을 기록해요', tourTarget: 'journey',
      content: <div id="school-journey" tabIndex={-1} className="scroll-mt-44 lg:scroll-mt-24">
        <JourneyPanel sundayKey={sundayKey} todayKey={todayKey} viewer={viewer} links={links} />
      </div>,
    },
    {
      id: 'qa', icon: <HelpCircle size={18} />, label: '질문 있습니다',
      summary: '궁금한 내용을 물어보세요', tourTarget: 'qa',
      content: <NextGenerationQA compact department="elementary" />,
    },
  ];
  // A bookmarked highlight must not mount the family form or its members-only
  // resource link for students, visitors or accounts awaiting approval.
  if (canShareFamily) {
    entries.push({
      id: 'family-worship', icon: <HeartHandshake size={18} />, label: '가정 이야기 (선택)',
      summary: '우리 가족의 이야기를 나눠요', tourTarget: 'family-worship',
      content: <section id="family-worship-record" aria-label="우리 가정 이야기 (선택)" tabIndex={-1} className="scroll-mt-44 lg:scroll-mt-24">
        <FamilyWorshipSharePanel key={sundayKey} schoolMode weekKey={sundayKey} className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]" />
      </section>,
    });
  }
  return <>
    <NextGenerationHighlightBand themeBg="border-y border-emerald-100 bg-white" activeRing="border-emerald-700 bg-emerald-50" entries={entries} />
    <ReadingPanel viewer={viewer} todayKey={todayKey} />
  </>;
}
