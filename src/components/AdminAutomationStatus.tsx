import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { AutomationRun, AutomationStatus } from '../../firebase-functions/src/automation-status';

const jobs = [
  { key: 'familyWorship', label: '가정예배지', schedule: '05:15' },
  { key: 'schoolMaterials', label: '주일학교 자료', schedule: '05:25' },
  { key: 'missingAlert', label: '누락 알림', schedule: '10:00' },
] as const;

const actions: Record<string, string> = {
  APPROVAL_EVIDENCE_REQUIRED: '검수 완료 폴더에서 승인 여부를 확인하세요.',
  EXISTING_WEEK: '같은 주일에 이미 등록된 자료를 확인하세요.',
  UNPUBLISHED_CONFLICT: '같은 주일의 비공개 글을 먼저 확인하세요.',
  MULTIPLE_PDFS_FOR_WEEK: '같은 주일의 예배지 PDF를 하나로 정리하세요.',
  MULTIPLE_FILES_FOR_TAB: '같은 종류의 PDF가 여러 개 있는지 확인하세요.',
  UNKNOWN_TOPIC: '주일학교 진도표와 자료 주제를 확인하세요.',
  AMBIGUOUS_TOPIC: '이름이 같은 주제가 여러 개 있는지 확인하세요.',
  DUPLICATE_DATE_FOLDER: '날짜가 같은 폴더를 하나로 정리하세요.',
  INVALID_WEEK_DESCRIPTION: '날짜 폴더 설명의 주제와 제목을 확인하세요.',
  INVALID_HYMN_LINK: '예배지 설명에 적은 찬송 링크를 확인하세요.',
  MATERIAL_PUSH_NEEDS_REVIEW: '알림이 도착했는지 확인해 주세요. 중복 발송을 막기 위해 같은 알림은 자동으로 다시 보내지 않습니다.',
  MISSING_MATERIAL: '누락 알림에 나온 자료의 준비 상태를 확인하세요.',
  PUBLICATION_UNCONFIRMED: '자료가 실제로 공개됐는지 확인하세요.',
  INVALID_CLASS: '공과 파일에 적힌 반 이름을 확인하세요.',
  INVALID_PDF: '원본 PDF가 열리는지 확인하세요.',
  INVALID_PDF_METADATA: 'PDF 크기와 파일 정보를 확인하세요.',
  MISSING_WEEK: '예배지 파일명에 말씀을 선포한 주일 날짜를 넣어 주세요.',
  INVALID_SUNDAY: '파일명에 적힌 날짜가 주일인지 확인하세요.',
  PDF_WEEK_MISMATCH: '파일명과 예배지 안의 주일 날짜를 맞춰 주세요.',
  UNRECOGNIZED_PDF_HEADING: '예배지 첫 장의 제목과 본문 표기를 확인하세요.',
  OUTSIDE_APPROVED_FOLDER: '원본이 검수 완료 폴더 안에 있는지 확인하세요.',
  SOURCE_CHANGED: '게시 중 원본이 바뀌었습니다. 최종본을 확인하세요.',
  TOPIC_CHANGED: '게시 중 주제가 바뀌었습니다. 주제 설정을 확인하세요.',
  PDF_CHANGED: '게시 중 PDF가 바뀌었습니다. 최종본을 확인하세요.',
  PDF_SIZE_CHANGED: 'PDF 크기와 최종본을 확인하세요.',
};

const lastRun = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
});

function nextAction(run: AutomationRun, key: keyof AutomationStatus) {
  const alert = key === 'missingAlert';
  if (run.reason === 'NOT_RELEASED') return key === 'familyWorship'
    ? '주일에는 말씀 선포 후 직접 게시할 수 있습니다. 2027년 자동 게시는 월요일 오전 5시 15분부터 가능합니다.'
    : '공개 예정일과 주일학교 전환 설정을 확인하세요.';
  if (run.reason === 'APPROVAL_EVIDENCE_REQUIRED' && key === 'schoolMaterials') {
    return '검수자 계정으로 PDF를 해당 주일의 날짜 폴더에 다시 올리거나 옮겨 주세요.';
  }
  if (run.reason === 'CHECK_FAILED' && key === 'schoolMaterials') return '주일학교 학기와 진도표, 검수 폴더를 확인하세요.';
  if (run.reason && Object.hasOwn(actions, run.reason)) return actions[run.reason];
  if (run.status === 'error') return alert ? '점검 결과와 알림 수신 설정을 확인하세요.' : '원본 파일과 게시 내역을 확인하세요.';
  if (run.status === 'pending') {
    if (alert) return '알림에 나온 자료와 게시 여부를 확인하세요.';
    return run.held ? '보류된 원본과 기존 자료를 대조하세요.' : '공개 예정일에 게시 결과를 확인하세요.';
  }
  return null;
}

function totals(run: AutomationRun, alert: boolean) {
  const labels = alert
    ? [['success', '점검'], ['pending', '확인 필요'], ['sent', '발송'], ['failed', '실패']] as const
    : [['success', '게시'], ['held', '보류'], ['pending', '대기'], ['failed', '실패'], ['skipped', '건너뜀']] as const;
  return labels.filter(([key]) => run[key] > 0 || ((key === 'success' || key === 'sent') && run[key] === 0 && run.status !== 'skipped'))
    .map(([key, label]) => label + ' ' + run[key].toLocaleString('ko-KR') + '건').join(' · ');
}

// Each job runs daily in Korea. Allow for the scheduled job's runtime and retry window.
function missingRunSince(schedule: string, finishedAt: number, now: number) {
  const day = new Date(now + 9 * 60 * 60_000).toISOString().slice(0, 10);
  const today = Date.parse(day + 'T' + schedule + ':00+09:00');
  const expected = now < today + 20 * 60_000 ? today - 86_400_000 : today;
  return finishedAt < expected ? expected : null;
}

export function AutomationEntries({ results, now = Date.now() }: { results: AutomationStatus; now?: number }) {
  return (
    <ul className="grid divide-y divide-wood-200 border-t border-wood-200 md:grid-cols-3 md:divide-x md:divide-y-0">
      {jobs.map(({ key, label, schedule }) => {
        const run = results[key];
        const alert = key === 'missingAlert';
        const missing = run && missingRunSince(schedule, run.finishedAt, now);
        const badge = !run ? '기록 없음' : missing ? '최근 기록 확인 필요' : run.status === 'error' ? '실패'
          : run.status === 'pending' ? (run.reason === 'NOT_RELEASED' ? '공개 대기' : '확인 필요')
          : run.status === 'skipped' ? '대상 없음' : '실행 완료';
        const tone = run?.status === 'error' ? 'bg-red-50 text-red-800'
          : missing || (run?.status === 'pending' && run.reason !== 'NOT_RELEASED') ? 'bg-gold-100 text-gold-800'
          : run?.status === 'ok' ? 'bg-forest-100 text-forest-800' : 'bg-wood-100 text-wood-700';
        const action = run && nextAction(run, key);
        return (
          <li key={key} className="px-5 py-4 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <h3 className="font-bold text-wood-900">{label}</h3>
              <span className={'rounded-full px-2.5 py-1 text-xs font-semibold ' + tone}>{badge}</span>
            </div>
            {run ? (
              <>
                {missing && (
                  <p className="mt-2 text-sm font-semibold text-gold-800">
                    {lastRun.format(missing)} 이후 실행 기록이 없습니다. 새로고침 후 예약 작업과 실행 기록을 확인하세요.
                  </p>
                )}
                <p className="mt-1.5 text-xs text-wood-600">
                  {missing && '이전 기록 · '}
                  <time dateTime={new Date(run.finishedAt).toISOString()}>{lastRun.format(run.finishedAt)} 실행</time>
                  {run.weekKey && <span> · {run.weekKey} 주일</span>}
                </p>
                <p className="mt-2 text-sm font-medium text-wood-800">{totals(run, alert)}</p>
                {action && <p className="mt-1.5 text-sm text-wood-700">{action}</p>}
                {run.weekKey && run.weekKey >= '2027-01-03' && (
                  <a className="inline-flex min-h-11 items-center text-sm font-bold text-forest-700 underline underline-offset-4"
                    href={'/next/school?date=' + encodeURIComponent(run.weekKey)}>이 주일 자료 확인</a>
                )}
              </>
            ) : (
              <p className="mt-2 text-sm text-wood-600">매일 {schedule} 실행 예정 · 첫 기록을 기다립니다.</p>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export default function AdminAutomationStatus({ user }: { user: User }) {
  const [results, setResults] = useState<AutomationStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const loading = !results && !failed;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const token = await user.getIdToken();
        const response = await fetch('/api/admin/automation-status', {
          headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', signal: controller.signal,
        });
        if (!response.ok) throw new Error('Status unavailable');
        const data: AutomationStatus = await response.json();
        if (!jobs.every(({ key }) => data[key] === null || (
          ['ok', 'error', 'pending', 'skipped'].includes(data[key]?.status)
          && Number.isSafeInteger(data[key].finishedAt) && Number.isFinite(new Date(data[key].finishedAt).getTime())
        ))) {
          throw new Error('Invalid status');
        }
        if (!controller.signal.aborted) {
          setNow(Date.now());
          setResults(data);
        }
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [user, attempt]);

  return (
    <section aria-labelledby="material-status-title" className="mt-5 overflow-hidden rounded-xl border border-wood-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-x-4 px-5 py-2 sm:px-6">
        <h2 id="material-status-title" className="text-lg font-bold text-wood-900">자료 자동화 <span className="text-xs font-medium text-wood-600">한국시간</span></h2>
        <div className="flex flex-wrap items-center gap-x-4 text-sm font-semibold text-forest-700">
          <Link to="/admin/next-generation" className="inline-flex min-h-11 items-center underline underline-offset-4">다음세대 관리</Link>
          <button type="button" disabled={loading} className="inline-flex min-h-11 items-center gap-1.5 disabled:opacity-60"
            onClick={() => { setResults(null); setFailed(false); setAttempt(value => value + 1); }}>
            <RefreshCw size={14} aria-hidden="true" />{failed ? '다시 조회' : '새로고침'}
          </button>
        </div>
      </div>
      <div aria-live="polite">
        {results ? <AutomationEntries results={results} now={now} /> : (
          <p className="border-t border-wood-200 px-5 py-4 text-sm text-wood-700 sm:px-6">
            {failed ? '실행 기록을 불러오지 못했습니다. 잠시 후 다시 조회해 주세요.' : '최근 실행 기록을 확인하고 있습니다.'}
          </p>
        )}
      </div>
    </section>
  );
}
