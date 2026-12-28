import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowUpRight, RefreshCw } from 'lucide-react';
import { useNextGenerationAuth } from '../../../lib/nextGenerationAuth';
import type { NextGenerationPost } from '../../next-generation/sharedConstants';
import type { WeeklyMaterialGroup } from './weeklyMaterials';

type Groups = WeeklyMaterialGroup<NextGenerationPost>[];
const item = 'flex min-h-12 items-center justify-between gap-1 rounded-xl border border-emerald-100 bg-white px-3 py-2 text-left text-sm font-bold text-emerald-900 hover:bg-emerald-50';

export default function NextPreparation({ week, groups }: { week: string; groups: Groups }) {
  const { user } = useNextGenerationAuth();
  if (!user || !groups.length) return null;
  // Never reuse another account, week or assignment's preparation list.
  return <Preparation key={[user.uid, week, ...groups.map(g => g.tabId)].join(':')} user={user} week={week} groups={groups} />;
}

function Preparation({ week, groups, user }: {
  week: string; groups: Groups; user: NonNullable<ReturnType<typeof useNextGenerationAuth>['user']>;
}) {
  const location = useLocation();
  const [tabs, setTabs] = useState<string[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [opening, setOpening] = useState('');
  const [fileError, setFileError] = useState('');
  const url = '/api/school/preparation?week=' + encodeURIComponent(week);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      try {
        const token = await user.getIdToken();
        const res = await fetch(url, { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', signal });
        if (!res.ok) throw Error();
        const data = await res.json();
        if (data.week !== week || !Array.isArray(data.tabs)) throw Error();
        if (!signal.aborted) setTabs(data.tabs);
      } catch {
        if (!signal.aborted) setFailed(true);
      }
    })();
    return () => controller.abort();
  }, [url, user, week, attempt]);

  async function openPdf(tab: string, name: string) {
    // Open during the tap so Safari does not block the asynchronous PDF.
    const page = window.open('about:blank', '_blank');
    if (page) {
      page.opener = null;
      page.document.body.textContent = '자료를 열고 있습니다.';
    }
    setOpening(tab);
    setFileError('');
    try {
      const token = await user.getIdToken();
      const res = await fetch(url + '&tab=' + encodeURIComponent(tab), {
        headers: { Authorization: 'Bearer ' + token }, cache: 'no-store',
      });
      if (!res.ok || res.headers.get('content-type') !== 'application/pdf') throw Error();
      const href = URL.createObjectURL(await res.blob());
      window.setTimeout(() => URL.revokeObjectURL(href), 300000);
      if (page) page.location.replace(href);
      else {
        const a = document.createElement('a');
        a.href = href;
        a.download = week + '-' + name + '.pdf';
        a.click();
      }
    } catch {
      page?.close();
      setFileError('자료를 열지 못했어요. 다시 시도해 주세요. 계속되면 담당 반을 확인해 주세요.');
    } finally {
      setOpening('');
    }
  }

  const visible = groups.filter(group => group.posts.length || tabs.includes(group.tabId));
  if (!visible.length && !failed) return null;
  const [, month, day] = week.split('-').map(Number);
  return (
    <div className="mt-4 rounded-2xl bg-emerald-50/70 p-3 sm:p-4">
      <h3 className="mb-2 text-[0.9375rem] font-bold text-emerald-900">
        다음 주일 <time dateTime={week}>{month}월 {day}일</time> 준비
      </h3>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {visible.map(({ tabId, name, posts }) => posts.length ? posts.map(post => (
          <Link key={post.id} className={item} state={{ nextGenerationBackPath: location.pathname + location.search }}
            to={'/next/post/' + encodeURIComponent(post.id)}>
            {posts.length > 1 ? name + ' · ' + post.title : name}<ArrowUpRight className="shrink-0" size={15} aria-hidden="true" />
          </Link>
        )) : (
          <button key={tabId} type="button" className={item} disabled={!!opening} onClick={() => void openPdf(tabId, name)}>
            {opening === tabId ? '열고 있어요…' : name}<ArrowUpRight className="shrink-0" size={15} aria-hidden="true" />
          </button>
        ))}
      </div>
      {failed && <p className="text-sm text-slate-600" role="alert">준비 자료를 모두 확인하지 못했어요.
        <button type="button" className="inline-flex min-h-11 items-center gap-1 px-2 font-bold" onClick={() => {
          setFailed(false);
          setAttempt(v => v + 1);
        }}><RefreshCw size={15} aria-hidden="true" />다시 확인</button>
      </p>}
      {fileError && <p role="alert" className="mt-2 text-sm text-rose-800">{fileError}</p>}
    </div>
  );
}
