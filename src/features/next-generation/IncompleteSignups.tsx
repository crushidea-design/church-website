import React, { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { ChevronDown, RefreshCw, UserRoundSearch } from 'lucide-react';
import { useNextGenerationAuth, type NextGenerationMember } from '../../lib/nextGenerationAuth';
import { loadSignupReport, type SignupReport } from './signupStatus';

const time = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit',
});

type Props = { members: Pick<NextGenerationMember, 'uid'>[]; search: string };

export function SignupRows({ report, members, search }: Props & { report: SignupReport }) {
  // A submitted application takes precedence even if it arrived after the last refresh.
  const submitted = new Set(members.map(m => m.uid));
  const rows = report.rows.filter(r => !submitted.has(r.uid));
  const query = search.trim().toLowerCase();
  const filtered = rows.filter(r => !query || [r.name, r.email, r.provider].some(s => s.toLowerCase().includes(query)));

  return (
    <>
      {report.unknownUnavailable && <p role="alert" className="mt-2 text-sm text-amber-900">
        가입 경로를 알 수 없는 계정은 조회하지 못했습니다. 잠시 후 새로고침해 주세요.
      </p>}
      {report.truncated && <p className="mt-2 text-xs text-amber-900">조회 범위를 넘어 최근 기록 100건씩만 확인했습니다.</p>}
      {!rows.length && !report.unknownUnavailable && !report.truncated && (
        <p className="mt-1 text-sm text-gray-600">미완료로 확인된 계정이 없습니다.</p>
      )}
      {!!rows.length && !filtered.length && <p className="mt-2 text-sm text-gray-600">검색과 일치하는 미완료 계정이 없습니다.</p>}
      {(['school', 'unknown'] as const).map(source => {
        const group = filtered.filter(row => row.source === source);
        if (!group.length) return null;
        const unknown = source === 'unknown';
        return (
          <div key={source} className="mt-3 border-t border-emerald-900/10 pt-3">
            <h4 className="text-sm font-bold text-gray-900">
              {unknown ? '가입 경로 확인 필요' : '신청서 작성 중'} ({group.length})
            </h4>
            <p className="mt-1 text-xs leading-5 text-gray-600">
              {unknown ? '로그인 계정만 있습니다. 주일학교에 가입하려던 분인지 먼저 확인해 주세요.' :
                '주일학교 가입을 시작했지만 아직 신청서가 접수되지 않았습니다.'}
            </p>
            <ul className="mt-2 divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white">
              {group.map(row => (
                <li key={row.uid} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2.5">
                  <div className="min-w-0 break-words">
                    <span className="text-sm font-semibold text-gray-900">{row.name || '이름 미등록'}</span>
                    <span className="ml-2 text-xs text-gray-500">{row.provider}</span>
                    <p className="break-all text-xs text-gray-600">{row.email}</p>
                  </div>
                  <span className="text-xs text-gray-500">{unknown ? '계정 생성' : '가입 시작'} · {time.format(row.at)}</span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {!!filtered.length && (
        <details className="mt-3 text-sm">
          <summary className="flex min-h-10 cursor-pointer items-center gap-1 font-semibold text-emerald-800">
            가입을 마치는 방법 <ChevronDown size={15} aria-hidden />
          </summary>
          <p className="pb-1 leading-6 text-gray-700">
            같은 계정으로 주일학교에 로그인한 뒤 ‘추가 정보 입력’에서 이름, 역할, 소속 교회를 입력하고
            ‘가입 신청하기’를 눌러 주세요. 신청서가 접수되면 ‘승인 대기’에 표시됩니다.
          </p>
        </details>
      )}
    </>
  );
}

function SignupPanel({ user, members, search }: Props & { user: User }) {
  const [report, setReport] = useState<SignupReport | null>(null);
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    let active = true;
    setReport(null);
    setFailed(false);
    loadSignupReport(user, controller.signal)
      .then(data => { if (active) setReport(data); })
      .catch(() => { if (active) setFailed(true); })
      .finally(() => clearTimeout(timeout));
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, [user, refresh]);
  const loading = !report && !failed;
  return (
    <section aria-label="가입 미완료" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50/50 px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-emerald-900">
          <UserRoundSearch size={17} aria-hidden /> 가입 미완료
          <span className="text-xs font-normal text-gray-600">최근 30일</span>
        </h3>
        <button type="button" disabled={loading} onClick={() => setRefresh(n => n + 1)}
          className="flex min-h-10 items-center gap-1.5 text-xs font-semibold text-emerald-800 disabled:opacity-60">
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} aria-hidden />
          {loading ? '확인 중…' : '새로고침'}
        </button>
      </div>
      {failed && <p role="alert" className="text-sm text-amber-900">가입 상태를 확인하지 못했습니다. 새로고침해 주세요.</p>}
      {report && <SignupRows report={report} members={members} search={search} />}
    </section>
  );
}

export default function IncompleteSignups(props: Props) {
  const { user, isPastor } = useNextGenerationAuth();
  return user && isPastor ? <SignupPanel key={user.uid} user={user} {...props} /> : null;
}
