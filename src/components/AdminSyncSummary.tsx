import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';

type SyncSummary = {
  mode: 'off' | 'dry_run' | 'publish';
  stopped: boolean;
  busy: boolean;
  lastRun?: { code?: string; mode?: 'publish' | 'dry_run'; success: number; held: number; failed: number; pending: number; finishedAt?: number } | null;
};

const metrics = [
  ['success', '등록 완료'], ['held', '보류'], ['failed', '실패'], ['pending', '남은 문서'],
] as const;

const runTime = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit',
});

export default function AdminSyncSummary({ user }: { user: User }) {
  const [summary, setSummary] = useState<SyncSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function readStatus() {
      try {
        const token = await user.getIdToken();
        const response = await fetch('/api/mccheyne/sync?view=summary', {
          headers: { Authorization: `Bearer ${token}` }, cache: 'no-store', signal: controller.signal,
        });
        if (!response.ok) throw new Error('Status unavailable');
        const data: SyncSummary = await response.json();
        if (!['off', 'dry_run', 'publish'].includes(data.mode)) throw new Error('Unknown status');
        if (!controller.signal.aborted) setSummary(data);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void readStatus();
    return () => controller.abort();
  }, [user, attempt]);

  const run = summary?.lastRun;
  const isTrial = run?.mode === 'dry_run';
  const runError = run?.code && !['COMPLETE', 'MORE_PENDING', 'STOPPED', 'BUSY'].includes(run.code);
  const mode = summary?.stopped ? '관리자가 중지함' : summary?.busy ? '실행 중'
    : summary?.mode === 'publish' ? '자동 등록 설정' : summary?.mode === 'dry_run' ? '시험 모드' : '자동 등록 꺼짐';

  return (
    <section id="admin-sync" aria-labelledby="admin-sync-title" className="scroll-mt-24 rounded-xl bg-forest-800 p-5 text-white sm:p-7">
      <div className="grid items-center gap-5 lg:grid-cols-[1fr_1.25fr] lg:gap-8">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h2 id="admin-sync-title" className="text-xl font-bold tracking-tight">맥체인 자동 게시</h2>
            {summary && <span className="rounded-full border border-white/30 px-2.5 py-1 text-xs text-forest-100">{mode}</span>}
          </div>
          <Link to="/admin/mccheyne-sync" className="mt-1 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-white underline decoration-white/40 underline-offset-4 hover:decoration-white">
            검수 문서와 실행 내역 <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>
        <div aria-live="polite" className="border-t border-white/20 pt-4 lg:border-t-0 lg:border-l lg:pl-8 lg:pt-0">
          {run ? (
            <>
              <p className="text-xs text-forest-100">{isTrial ? '최근 시험 결과 · 게시하지 않음' : '최근 실행 결과'}{run.finishedAt ? ` · ${runTime.format(run.finishedAt)} (한국시간)` : ''}</p>
              {runError && <p className="mt-2 text-sm font-semibold text-gold-300">최근 실행 중 오류가 발생했습니다. 실행 내역을 확인해 주세요.</p>}
              <dl className="mt-3 grid grid-cols-4 gap-2">
                {metrics.map(([key, label]) => (
                  <div key={key}>
                    <dt className="text-xs text-forest-100">{key === 'success' && isTrial ? '시험 통과' : label}</dt>
                    <dd className={`mt-1 text-2xl font-semibold tabular-nums ${(key === 'held' || key === 'failed') && run[key] > 0 ? 'text-gold-300' : ''}`}>{run[key] ?? '—'}</dd>
                  </div>
                ))}
              </dl>
            </>
          ) : failed ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              최근 실행 결과를 불러오지 못했습니다.
              <button type="button" onClick={() => { setFailed(false); setAttempt(value => value + 1); }} className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-white/40 px-3">
                <RefreshCw size={14} aria-hidden="true" /> 다시 조회
              </button>
            </div>
          ) : <p className="text-sm text-forest-100">{summary ? '아직 기록된 실행 결과가 없습니다.' : '최근 실행 결과를 확인하고 있습니다.'}</p>}
        </div>
      </div>
    </section>
  );
}
