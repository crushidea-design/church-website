import MaterialPlaceholder from '../../next-generation/MaterialPlaceholder';
import NextPreparation from './NextPreparation';
import { Link, useLocation } from 'react-router-dom';
import { BookOpenText, CalendarDays, ChevronDown, ClipboardCheck, ClipboardList, HeartHandshake, HouseHeart, NotebookPen, Lock, RefreshCw } from 'lucide-react';
import { NEXT_GENERATION_PATH } from '../../../lib/nextGenerationResources';
import type { NextGenerationPost } from '../../next-generation/sharedConstants';
import { guideClass, type WeekLinks, type WeeklyMaterialGroup } from './weeklyMaterials';
import type { upcomingSchoolEvents } from './weekHero';

export function UnpublishedBadge() {
  return <span className="rounded-lg bg-rose-100 px-2.5 py-1 text-xs font-bold text-rose-800">비공개</span>;
}

const secondary = 'inline-flex min-h-11 items-center gap-1.5 text-[0.9375rem] sm:text-sm font-bold text-emerald-700 underline-offset-4 hover:underline';
const workbook = { Icon: NotebookPen, color: 'bg-emerald-100 text-emerald-800' };
const materials: Record<string, typeof workbook> = {
  elementary_script: { Icon: BookOpenText, color: 'bg-emerald-100 text-emerald-800' },
  elementary_guide: { Icon: ClipboardList, color: 'bg-emerald-100 text-emerald-800' },
  family_column: { Icon: HeartHandshake, color: 'bg-amber-100 text-amber-900' },
  family_worship: { Icon: HouseHeart, color: 'bg-amber-100 text-amber-900' },
};

export default function ThisWeekMaterials({ groups, links, events, sundayKey, recentSunday, noClass, nextSunday, preparation, lastWorship, teacher, student, guest, guestMessage, loading, error, onRetry }: {
  groups: Array<WeeklyMaterialGroup<NextGenerationPost>>;
  links: WeekLinks;
  events: ReturnType<typeof upcomingSchoolEvents>;
  sundayKey: string;
  recentSunday?: string;
  noClass: boolean;
  nextSunday: string;
  preparation: Array<WeeklyMaterialGroup<NextGenerationPost>>;
  lastWorship?: NextGenerationPost;
  teacher: boolean;
  student: boolean;
  guest: boolean;
  guestMessage: string;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  const location = useLocation();
  const state = { nextGenerationBackPath: location.pathname + location.search };
  const [, month, day] = sundayKey.split('-').map(Number);
  const date = month + '월 ' + day + '일';
  const ready = !loading && !error;
  const showRecent = ready && !!recentSunday;
  const materialDate = showRecent
    ? new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric' })
      .format(new Date(recentSunday + 'T12:00:00+09:00'))
    : date;
  const family = !guest && !student;
  const items = groups.flatMap(group => group.posts.map(post => ({
    post, tabId: group.tabId, name: group.tabId === 'family_worship' ? '가정예배지' : group.name,
    title: post.title?.trim() ?? '', multiple: group.posts.length > 1,
  })));
  // Only promote a title shared by the lesson materials. The worship sheet
  // follows Sunday's sermon and can have a different title.
  const lessons = items.filter(item => item.tabId !== 'family_worship');
  const firstTitle = lessons[0]?.title;
  const sharedTitle = firstTitle && !lessons[0].multiple &&
    (lessons.length === 1 || lessons.slice(1).some(item => item.title === firstTitle))
    ? firstTitle : '';
  const params = new URLSearchParams(location.search);
  const classPath = NEXT_GENERATION_PATH + '/school/class' + (params.has('date') ? '?date=' + encodeURIComponent(params.get('date')!) : '');
  params.set('resource', 'school_events');
  params.delete('topic');

  const retry = (
    <button type="button" className={secondary} onClick={onRetry}>
      <RefreshCw size={15} aria-hidden="true" />다시 확인
    </button>
  );
  const notice = noClass ? '' : showRecent ? '이번 주 수업 자료가 올라오면 여기에 표시됩니다.'
    : family && !links.worship ? `${date} 주일 말씀으로 예배지를 준비하고 있어요.`
    : !items.length ? `${date} 주일 자료를 준비하고 있어요.` : '';

  return (
    <section className="school-frame pt-5" data-next-tour="school-week" aria-labelledby="school-week">
      <div className="flex items-center justify-between gap-2">
        <h2 id="school-week" tabIndex={-1} className="scroll-mt-44 lg:scroll-mt-24 flex flex-wrap items-center gap-x-2 text-[0.9375rem] sm:text-sm font-bold text-emerald-700">
          <span className="h-3.5 w-1 rounded-full bg-amber-400" aria-hidden="true" />
          {ready && (showRecent || !noClass) ? (
            <>
              {showRecent ? '최근 강의자료' : '이번 주 강의자료'}
              <time dateTime={showRecent ? recentSunday : sundayKey} className="whitespace-nowrap text-sm font-medium text-slate-500">{materialDate}</time>
            </>
          ) : '강의자료'}
        </h2>
        {teacher && <Link to={classPath} className={`${secondary} shrink-0`}><ClipboardCheck size={17} aria-hidden="true" />출석과 약속</Link>}
      </div>
      {loading ? (
        <MaterialPlaceholder weekly />
      ) : error ? (
        <div role="alert" className="my-4 flex flex-wrap items-center gap-3 text-rose-800">
          {error}{retry}
        </div>
      ) : (
        <>
          {sharedTitle && <h3 className="mt-1 text-xl font-black leading-snug tracking-tight text-emerald-950 sm:text-2xl">{sharedTitle}</h3>}
          {items.length > 0 && (
            <ul className="mt-4 grid grid-cols-2 gap-px sm:flex sm:flex-wrap overflow-hidden rounded-2xl border border-[#dce9e1] bg-[#e7efe9] shadow-[0_3px_10px_rgba(16,78,55,0.04)]">
              {items.map(({ post, name, title, tabId, multiple }) => {
                const worship = tabId === 'family_worship';
                const { Icon, color } = materials[guideClass(tabId) ? 'elementary_guide' : tabId] ?? workbook;
                const showTitle = title && (multiple || (title !== sharedTitle && (!worship || !post.isPublished)));
                return (
                  <li key={post.id} className={`min-w-0 basis-full bg-white sm:flex-1 ${items.length % 2 === 1 ? 'first:col-span-2' : ''} ${items.length > 5 ? 'sm:basis-1/4 lg:basis-0' : ''}`}>
                    <Link state={state} to={NEXT_GENERATION_PATH + '/post/' + encodeURIComponent(post.id)}
                      className="group flex h-full min-h-14 flex-wrap items-center gap-1.5 px-1.5 py-2.5 min-[360px]:gap-2 min-[360px]:px-2 min-[390px]:px-3 sm:flex-nowrap text-emerald-950 transition-colors hover:bg-emerald-50/50 focus-visible:-outline-offset-4! sm:flex-col sm:justify-center sm:gap-2 sm:px-2 sm:py-4 sm:text-center">
                      <span className={`grid size-8 shrink-0 place-items-center rounded-full motion-safe:transition-transform motion-safe:group-hover:-translate-y-0.5 sm:size-11 ${color}`}>
                        <Icon size={22} strokeWidth={1.8} aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1 sm:flex-initial">
                        <span className="break-keep text-[0.9375rem] font-bold leading-snug tracking-tight min-[390px]:text-base sm:text-[0.9375rem]">{name}</span>
                        {showTitle && <span className="mt-1 block text-sm text-slate-600">{title}</span>}
                      </span>
                      {post.isPublished === false && <UnpublishedBadge />}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          {showRecent && links.worship && (
            <Link to={links.worship} state={state} className={secondary}>
              <HouseHeart size={17} aria-hidden="true" />{date} 가정예배지
            </Link>
          )}
          {notice && (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 text-sm text-slate-600">
              {notice}{retry}
            </div>
          )}
          {family && !links.worship && lastWorship && (
            <Link to={NEXT_GENERATION_PATH + '/post/' + encodeURIComponent(lastWorship.id)} state={state}
              className={`${secondary} mt-2 w-full rounded-xl bg-amber-50 px-3 py-2 text-emerald-900`}>
              <HouseHeart size={18} aria-hidden="true" />최근 가정예배지
              <time className="ml-auto font-medium" dateTime={lastWorship.nextGenerationWeekKey}>
                {new Intl.DateTimeFormat('ko-KR', { dateStyle: 'long', timeZone: 'Asia/Seoul' })
                  .format(new Date(lastWorship.nextGenerationWeekKey + 'T12:00:00+09:00'))}
              </time>
            </Link>
          )}
          {teacher && <NextPreparation week={nextSunday} groups={preparation} />}
        </>
      )}
      {events.map(event => (
        <details key={event.id} className="group mt-2 text-emerald-800">
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 py-2 text-sm font-bold">
            <CalendarDays size={18} className="shrink-0" aria-hidden="true" />
            {event.date} · {event.title}
            <ChevronDown size={17} className="ml-auto shrink-0 group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="pb-4 pl-6 text-sm text-emerald-900">
            <p>{event.detail}</p>
            {!student && !guest && <Link className="mt-1 inline-flex min-h-11 items-center font-bold underline underline-offset-4" to={{ search: '?' + params.toString(), hash: '#school-library' }}>수련회·캠프 안내 보기</Link>}
          </div>
        </details>
      ))}
      {guest && <div className="mt-4 flex flex-wrap items-center gap-3 text-sm font-semibold text-slate-600">
        <Lock size={16} aria-hidden="true" />{guestMessage}
        <Link className={secondary} to="/next/school/intro#school-schedule">시간과 장소</Link>
      </div>}
    </section>
  );
}
