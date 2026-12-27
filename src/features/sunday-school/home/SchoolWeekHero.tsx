import bibleLandscape from './assets/bible-landscape.webp';
import type { SchoolIdentity } from '../identity';
import type { WeekHeroModel } from './weekHero';

const formatDate = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric',
});

export default function SchoolWeekHero({ model, sundayKey, isOverride, identity }: {
  model: WeekHeroModel;
  sundayKey: string;
  isOverride: boolean;
  identity: SchoolIdentity;
}) {
  const opening = model.badges.includes('개강');
  const stockOpening = opening && model.title === '개강 주일: 표어 골 2:6-7, 새 주일학교 소개';
  const displayDate = model.nextLessonDate ?? sundayKey;
  const tag = model.nextLessonDate ? '다음 수업' : opening ? (model.subtitle || '개강 주일')
    : model.tone === 'holiday' ? '휴강' : model.tone === 'vacation' ? '방학' : '이번 주일';
  return (
    <section className="school-frame pt-4 sm:pt-6">
      <div className="overflow-hidden school-wash rounded-2xl text-center break-keep">
        <div className="relative z-10 mx-auto px-4 pt-5 sm:w-3/4 sm:px-6 sm:pt-6 lg:w-2/3">
          <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[0.9375rem] font-bold text-emerald-950 sm:text-sm">
            <span className="rounded-lg bg-amber-400 px-2.5 py-1 font-black text-amber-900">{tag}</span>
            <time dateTime={displayDate}>{formatDate.format(new Date(displayDate + 'T12:00:00+09:00'))}</time>
            {isOverride && <span className="text-xs text-emerald-800">날짜 미리보기</span>}
          </div>
          <h1 className="mt-3 text-[clamp(1.5rem,4.2vw,2.5rem)] leading-tight font-black tracking-tight text-balance [overflow-wrap:anywhere] text-emerald-950">
            {stockOpening ? '새 주일학교를 열어요' : model.title}
          </h1>
          {(opening || model.subtitle) && (
            <p className="mt-1.5 text-sm leading-relaxed font-bold text-balance text-emerald-700 sm:text-base">
              {opening ? <>{identity.motto} <span className="inline-block text-xs sm:ml-1 sm:text-sm">{identity.verseRef}</span></> : model.subtitle}
            </p>
          )}
          {((!opening && model.badges.length > 0) || model.eventLine) && (
            <div className="mt-2 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs font-medium text-emerald-800 sm:text-sm">
              {!opening && model.badges.length > 0 && <span>{model.badges.join(' · ')}</span>}
              {model.eventLine && <span>지난 일정 · {model.eventLine}</span>}
            </div>
          )}
        </div>
        <div className="aspect-[8/3] overflow-hidden sm:-mt-[8%] lg:-mt-[11%]">
          <img
            src={bibleLandscape}
            fetchPriority="high"
            alt=""
            width={1120}
            height={448}
            className="pointer-events-none -ml-[6%] block h-auto w-[112%] max-w-none"
          />
        </div>
      </div>
    </section>
  );
}
