import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowUpRight, Loader2, Lock } from 'lucide-react';
import { FAMILY_WORSHIP_RESOURCE_ID, NEXT_GENERATION_PATH } from '../../../lib/nextGenerationResources';
import type { NextGenerationPost } from '../../next-generation/sharedConstants';
import type { WeeklyMaterialGroup } from './weeklyMaterials';

export function UnpublishedBadge() {
  return (
    <span className="inline-flex rounded-lg bg-rose-100 px-2.5 py-1 text-xs font-black text-rose-800">비공개</span>
  );
}

export default function ThisWeekMaterials({
  groups,
  loading,
  guestNotice,
  canRecordWorship,
}: {
  groups: Array<WeeklyMaterialGroup<NextGenerationPost>>;
  loading: boolean;
  guestNotice?: string | null;
  canRecordWorship: boolean;
}) {
  const location = useLocation();
  const listPath = `${location.pathname}${location.search}`;
  const recordSearch = new URLSearchParams(location.search);
  recordSearch.set('highlight', 'family-worship');
  recordSearch.delete('scrollTop');
  const total = groups.reduce((sum, group) => sum + group.posts.length, 0);

  return (
    <section className="bg-white py-8" data-next-tour="school-week">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <h2 className="text-2xl font-black tracking-normal text-emerald-950">이번 주 자료</h2>
        {loading ? (
          <div className="flex min-h-32 items-center justify-center">
            <Loader2 className="h-8 w-8 animate-spin text-emerald-700" />
          </div>
        ) : total === 0 ? (
          <p className="mt-4 rounded-lg border border-dashed border-sky-200 bg-sky-50 p-6 text-center text-sm font-bold text-slate-600">
            이번 주 자료가 준비되면 이곳에 올라옵니다.
          </p>
        ) : (
          <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {groups
              .filter((group) => group.posts.length > 0)
              .map((group) => (
                <div key={group.tabId} className="border border-[#DADFDD] bg-white p-4">
                  <h3 className="text-sm font-black text-emerald-800">{group.name}</h3>
                  <ul className="mt-3 space-y-2">
                    {group.posts.map((post) => (
                      <li key={post.id}>
                        <Link
                          to={`${NEXT_GENERATION_PATH}/post/${post.id}`}
                          state={{ nextGenerationBackPath: listPath }}
                          className="flex flex-wrap items-center gap-2 text-base font-black leading-7 text-emerald-950 hover:text-emerald-700"
                        >
                          <span className="line-clamp-2">{post.title}</span>
                          {post.isPublished === false && <UnpublishedBadge />}
                          {group.tabId === FAMILY_WORSHIP_RESOURCE_ID && (
                            <span className="inline-flex min-h-[44px] shrink-0 items-center gap-1 text-sm font-bold text-emerald-700 underline underline-offset-4">
                              예배지 열기 <ArrowUpRight size={15} aria-hidden="true" />
                            </span>
                          )}
                        </Link>
                      </li>
                    ))}
                  </ul>
                  {group.tabId === FAMILY_WORSHIP_RESOURCE_ID && canRecordWorship && (
                    <Link
                      to={{ pathname: location.pathname, search: recordSearch.toString(), hash: '#family-worship-record' }}
                      className="mt-2 inline-flex min-h-[44px] items-center rounded-lg border border-emerald-200 px-3 text-sm font-bold text-emerald-800 hover:bg-emerald-50"
                    >
                      가정 이야기 남기기 (선택)
                    </Link>
                  )}
                </div>
              ))}
          </div>
        )}
        {guestNotice && (
          <p className="mt-4 flex items-center gap-2 text-sm font-bold text-slate-500">
            <Lock size={14} /> {guestNotice}
          </p>
        )}
      </div>
    </section>
  );
}
