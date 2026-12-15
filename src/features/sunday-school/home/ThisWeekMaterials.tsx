import { Link, useLocation } from 'react-router-dom';
import { ArrowUpRight, BookOpen, CalendarDays, ChevronDown, ClipboardCheck, Loader2, Lock, NotebookPen, RefreshCw } from 'lucide-react';
import { NEXT_GENERATION_PATH } from '../../../lib/nextGenerationResources';
import type { NextGenerationPost } from '../../next-generation/sharedConstants';
import type { WeekLinks, WeeklyMaterialGroup } from './weeklyMaterials';
import type { upcomingSchoolEvents } from './weekHero';

export function UnpublishedBadge() {
  return <span className="rounded-lg bg-rose-100 px-2.5 py-1 text-xs font-black text-rose-800">비공개</span>;
}

const primary = 'inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3 text-sm font-bold text-white transition hover:bg-emerald-800 sm:px-4';
const secondary = 'inline-flex min-h-11 items-center gap-2 rounded-xl border border-emerald-200 bg-white px-3 text-sm font-bold text-emerald-800 hover:bg-emerald-50';

export default function ThisWeekMaterials({ groups, links, events, sundayKey, teacher, student, hasChildren, guest, guestMessage, loading, error, onRetry }: {
  groups: Array<WeeklyMaterialGroup<NextGenerationPost>>;
  links: WeekLinks;
  events: ReturnType<typeof upcomingSchoolEvents>;
  sundayKey: string;
  teacher: boolean;
  student: boolean;
  hasChildren: boolean;
  guest: boolean;
  guestMessage: string;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  const location = useLocation();
  const state = { nextGenerationBackPath: location.pathname + location.search };
  const highlight = (id: string, hash: string) => {
    const params = new URLSearchParams(location.search);
    params.set('highlight', id);
    params.delete('scrollTop');
    return { pathname: location.pathname, search: params.toString(), hash };
  };
  const [, month, day] = sundayKey.split('-').map(Number);
  const date = month + '월 ' + day + '일';
  const family = !guest && !student;
  const featured = family ? links.worship : student && !guest ? links.workbook : undefined;
  const rest = groups.map(group => ({
    ...group, posts: group.posts.filter(post => NEXT_GENERATION_PATH + '/post/' + encodeURIComponent(post.id) !== featured),
  })).filter(group => group.posts.length > 0);
  const params = new URLSearchParams(location.search);
  const classPath = NEXT_GENERATION_PATH + '/school/class' + (params.has('date') ? '?date=' + encodeURIComponent(params.get('date')!) : '');
  params.set('resource', 'school_events');
  params.delete('topic');

  const retry = (
    <button type="button" className={secondary} onClick={onRetry}>
      <RefreshCw size={16} aria-hidden="true" />다시 확인
    </button>
  );

  return (
    <section className="mx-auto max-w-7xl px-4 pt-5 pb-6 sm:px-6 lg:px-8" data-next-tour="school-week" aria-labelledby="school-week">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="school-week" className="text-xl font-black tracking-tight text-emerald-950 sm:text-2xl">이번 주 강의자료</h2>
        {teacher && <Link to={classPath} className={secondary}><ClipboardCheck size={18} aria-hidden="true" />출석과 약속</Link>}
      </div>
      {loading ? (
        <p role="status" className="flex items-center gap-2 py-5 text-sm text-emerald-800"><Loader2 size={18} className="animate-spin" />자료를 확인하고 있어요.</p>
      ) : error ? (
        <div role="alert" className="my-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-rose-50 p-4 text-rose-800">
          {error}{retry}
        </div>
      ) : (
        <>
          {rest.length > 0 && (
            <div className={`my-4 grid gap-3 sm:grid-cols-2 ${rest.length === 4 ? 'xl:grid-cols-4' : rest.length >= 3 ? 'xl:grid-cols-3' : ''}`}>
              {rest.map(group => (
                <div key={group.tabId} className="rounded-xl border border-emerald-100 bg-white px-4 py-3">
                  <h3 className="text-sm font-bold text-emerald-700">{group.name}</h3>
                  <ul>{group.posts.map(post => (
                    <li key={post.id}>
                      <Link to={NEXT_GENERATION_PATH + '/post/' + encodeURIComponent(post.id)} state={state}
                        className="flex min-h-11 flex-wrap items-center gap-2 py-1 font-bold text-emerald-950 hover:underline">
                        <span className="line-clamp-2">{post.title || group.name}</span>
                        {post.isPublished === false && <UnpublishedBadge />}
                        <ArrowUpRight size={16} aria-hidden="true" />
                      </Link>
                    </li>
                  ))}</ul>
                </div>
              ))}
            </div>
          )}
          {(family || featured) && (
            <div className="flex flex-wrap items-center gap-3 py-4">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-700"><BookOpen size={23} aria-hidden="true" /></span>
              <div className="min-w-28 flex-1">
                <h3 className="font-black text-emerald-950">{family ? '가정예배지' : '내 반 공과'}</h3>
                <p className="mt-0.5 text-[13px] font-medium text-slate-600 sm:text-sm">
                  {date} 주일 말씀{!featured && '으로 예배지를 준비하고 있어요.'}
                </p>
              </div>
              {featured ? <Link className={primary} state={state} to={featured}>
                {family ? '예배지 열기' : '공과 열기'} <ArrowUpRight size={16} aria-hidden="true" />
              </Link> : retry}
            </div>
          )}
          {hasChildren && <div className="mb-3 flex flex-wrap gap-2">
            <Link className={secondary} to={highlight('journey', '#school-journey')}>
              <NotebookPen size={17} aria-hidden="true" />{student ? '이번 주 약속과 실천' : '예배드린 날 기록하기'}
            </Link>
            {family && links.worship && <Link className={secondary} to={highlight('family-worship', '#family-worship-record')}>가정 이야기 남기기 (선택)</Link>}
          </div>}
          {!family && !featured && !rest.length && (
            <div className="flex flex-wrap items-center gap-3 py-4 text-sm text-slate-600">
              {date} 주일 자료를 준비하고 있어요.{retry}
            </div>
          )}
        </>
      )}
      {events.map(event => (
        <details key={event.id} className="group my-2 rounded-xl bg-sky-100 text-sky-700">
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-bold">
            <CalendarDays size={18} className="shrink-0" aria-hidden="true" />
            {event.date} · {event.title}
            <ChevronDown size={17} className="ml-auto shrink-0 group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="px-4 pb-4 text-sm text-sky-900">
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
