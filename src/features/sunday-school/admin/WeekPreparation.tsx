import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { planForSunday } from '../../../../firebase-functions/src/sunday-school-policy';
import { readWeekPosts, type SundaySchoolCatalog } from '../api';
import { WEEKLY_TAB_NAMES } from '../home/weeklyMaterials';

type WeekPosts = Awaited<ReturnType<typeof readWeekPosts>>;

// Query this Sunday explicitly. The library's latest 300 posts and 100 drafts
// cannot reliably distinguish a missing resource from an older prepared one.
export default function WeekPreparation({ sunday, catalog, tabIds }: {
  sunday: string; catalog: SundaySchoolCatalog; tabIds: string[];
}) {
  const [posts, setPosts] = useState<WeekPosts | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    readWeekPosts(sunday, true).then(result => {
      if (current) setPosts(result);
    }).catch(() => {
      if (current) setError(true);
    });
    return () => { current = false; };
  }, [sunday, attempt]);

  if (catalog.loading) return null;
  let plan;
  try {
    if (!catalog.fallback.terms && !catalog.fallback.curriculum) {
      plan = planForSunday(sunday, catalog.terms, catalog.curriculum.find(entry => entry.date === sunday));
    }
  } catch {
    // Missing or conflicting schedules should not imply that no work remains.
  }
  const rows = ['family_worship', ...(plan?.tabs ?? [])].map(tab => {
    const found = posts?.filter(post => post.tab === tab) ?? [];
    const post = found[0];
    const label = found.length > 1 ? '중복 확인' : post?.archived ? '보관 중'
      : post ? (post.published ? '공개' : '비공개') : tabIds.includes(tab) ? '등록하기' : '탭 확인';
    const path = found.length > 1 || post?.archived || (!post && !tabIds.includes(tab)) ? '/admin/next-generation'
      : post ? '/next/post/' + encodeURIComponent(post.id)
      : '/next/create?' + new URLSearchParams({ resource: tab, week: sunday });
    return { tab, label, path };
  });
  const published = rows.filter(row => row.label === '공개').length;
  return (
    <aside className="mx-auto mt-4 max-w-7xl px-4 sm:px-6 lg:px-8" aria-label="관리자 자료 준비">
      <details className="rounded-xl border border-sky-200 bg-sky-50 px-4">
        <summary className="cursor-pointer py-3 text-sm font-bold text-sky-900">
          {sunday} 자료 준비 · {error ? '조회 실패' : !posts ? '확인 중' : !plan ? '학사 일정 확인' : '공개 ' + published + ' / ' + rows.length + '건'}
        </summary>
        {!plan && <p className="mb-2 text-sm text-amber-900">학기와 진도표를 확인해 주세요. 가정예배지만 따로 표시합니다.</p>}
        {posts && <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
          {rows.map(row => <li key={row.tab}>
            <Link to={row.path} className="flex min-h-11 items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 text-sm font-bold text-emerald-950">
              {WEEKLY_TAB_NAMES[row.tab]}
              <span className={row.label === '공개' ? 'text-emerald-700' : 'text-sky-700 underline underline-offset-4'}>{row.label}</span>
            </Link>
          </li>)}
        </ul>}
        <div className="flex flex-wrap items-center justify-between gap-x-4 py-2 text-xs text-sky-900">
          <p>홈페이지에 등록된 글 기준입니다. 자동 게시를 기다리는 파일은 중복 등록하지 마세요.</p>
          <button type="button" className="min-h-11 font-bold underline" disabled={!posts && !error}
            onClick={() => { setPosts(null); setError(false); setAttempt(n => n + 1); }}>다시 조회</button>
        </div>
      </details>
    </aside>
  );
}
