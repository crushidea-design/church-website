import StorybooksLink from './StorybooksLink';
import { Sprout } from 'lucide-react';
import type { SchoolIdentity } from '../identity';
import type { WeekHeroModel } from './weekHero';

const formatDate = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric',
});

export default function SchoolWeekHero({ model, sundayKey, isOverride, identity, showStorybooks }: {
  model: WeekHeroModel;
  sundayKey: string;
  isOverride: boolean;
  identity: SchoolIdentity;
  showStorybooks: boolean;
}) {
  const opening = model.badges.includes('개강');
  const stockOpening = opening && model.title === '개강 주일: 표어 골 2:6-7, 새 주일학교 소개';
  const tag = opening ? (model.subtitle || '개강 주일')
    : model.tone === 'holiday' ? '휴강' : model.tone === 'vacation' ? '방학' : '이번 주일';
  return (
    <section className="mx-auto max-w-7xl px-3 pt-4 sm:px-6 sm:pt-6 lg:px-8">
      <div className="relative isolate overflow-hidden rounded-2xl bg-emerald-50">
        <div className="school-landscape" aria-hidden="true">
          <span className="school-sun" />
          <Sprout className="school-sprout" strokeWidth={2.4} />
        </div>
        <div className="relative z-10 max-w-[79%] py-5 pl-4 sm:max-w-[69%] sm:py-8 sm:pl-8 lg:py-10">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-bold text-emerald-950 sm:text-sm">
            <span className="rounded-lg bg-amber-400 px-2.5 py-1 font-black text-amber-900">{tag}</span>
            <time dateTime={sundayKey}>{formatDate.format(new Date(sundayKey + 'T12:00:00+09:00'))}</time>
            {isOverride && <span className="text-xs text-emerald-800">날짜 미리보기</span>}
          </div>
          <h1 className="mt-3 text-[clamp(1.35rem,4vw,2.6rem)] leading-tight font-black tracking-tight text-emerald-950">
            {stockOpening ? '새 주일학교를 열어요' : model.title}
          </h1>
          {(opening || model.subtitle) && (
            <p className="mt-2 text-sm leading-relaxed font-bold text-emerald-700 sm:text-lg">
              {opening ? <>{identity.motto} <span className="inline-block text-xs sm:ml-1 sm:text-sm">{identity.verseRef}</span></> : model.subtitle}
            </p>
          )}
          {!opening && model.badges.length > 0 && (
            <p className="mt-3 text-xs font-bold text-emerald-800 sm:text-sm">{model.badges.join(' · ')}</p>
          )}
          {model.eventLine && <p className="mt-2 text-sm font-bold text-emerald-800">지난 일정 · {model.eventLine}</p>}
          {showStorybooks && <StorybooksLink />}
        </div>
      </div>
    </section>
  );
}
