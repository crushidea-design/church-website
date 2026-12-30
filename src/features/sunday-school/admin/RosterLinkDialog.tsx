import { useEffect, useRef, useState } from 'react';
import { auth } from '../../../lib/firebase';
import { GROUP_NAMES, isHomeroom, type HomeroomId } from '../../../lib/schoolHomerooms';
import type { AssignmentRow } from './classAssignments';

type Preview = {
  guardians: string[];
  name: string; room: HomeroomId; email: string; unassigned: boolean;
  attendance: number; weekly: number; journey: number; reading: number; confirmation: string;
};

const messages: Record<string, string> = {
  NO_STUDENT: '같은 이름으로 승인된 학생 계정이 없습니다. “회원 관리”에서 가입과 승인 상태를 확인해 주세요.',
  AMBIGUOUS: '같은 이름이 여러 명입니다. 계정을 구별할 수 있도록 “회원 관리”에서 이름을 먼저 확인해 주세요.',
  CLASS_MISMATCH: '학생 계정과 기존 명단의 반이 다릅니다. 본인과 반을 확인한 뒤 “학생 반 배정”에서 맞춰 주세요.',
  OVERLAP: '두 명단에 같은 날짜의 기록이나 같은 해의 성경 읽기 기록이 있습니다. 덮어쓰지 않고 중단했습니다. 담당 교역자에게 확인해 주세요.',
  ALREADY_LINKED: '이미 연결한 기록입니다. 창을 닫고 명단을 다시 확인해 주세요.',
  INVALID_ACCOUNT: '학생의 로그인 계정을 확인할 수 없습니다. “회원 관리”에서 계정을 확인해 주세요.',
  INVALID_GUARDIAN: '기존 보호자의 학부모 승인 상태를 확인해 주세요. 기록은 그대로 두었습니다.',
  GUARDIAN_CONFLICT: '기존 명단과 학생 계정의 보호자 정보가 다릅니다. “자녀 등록 정보와 부모 연결”에서 먼저 확인해 주세요.',
  INVALID_ROSTER: '교회에서 등록한 명단과 배정된 반을 확인해 주세요.',
  INVALID_HISTORY: '이전 기록의 날짜를 확인해야 합니다. 담당 교역자에게 알려 주세요.',
  TOO_MANY: '한 번에 옮길 수 있는 기록 수를 넘었습니다. 담당 교역자에게 알려 주세요.',
  CHANGED: '확인하는 동안 명단이나 기록이 바뀌었습니다. 다시 확인해 주세요.',
  FORBIDDEN: '주일학교 관리 권한이 필요합니다.',
  AUTH_REQUIRED: '로그인 상태를 확인해 주세요.',
};

async function requestLink(childId: string, confirmation?: string, signal?: AbortSignal) {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw Error('AUTH_REQUIRED');
  const res = await fetch('/api/school/roster-link', {
    method: 'POST', cache: 'no-store', signal,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ childId, action: confirmation ? 'connect' : 'preview', confirmation }),
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.code);
  if (confirmation ? data.connected !== true : !isHomeroom(data.room) || !Array.isArray(data.guardians) || !data.confirmation) throw Error('INVALID_RESPONSE');
  return data as Preview;
}

function describeError(error: unknown) {
  return (error instanceof Error && Object.hasOwn(messages, error.message) && messages[error.message]) ||
    '연결 상태를 확인할 수 없습니다. 명단을 새로 확인한 뒤 다시 시도해 주세요.';
}

export default function RosterLinkDialog({ row, close }: {
  row: AssignmentRow;
  close: (notice?: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    requestLink(row.uid, undefined, controller.signal).then(result => {
      if (!controller.signal.aborted) setPreview(result);
    }).catch(err => {
      if (!controller.signal.aborted) setError(describeError(err));
    });
    return () => controller.abort();
  }, [row.uid, attempt]);

  async function connect() {
    if (!preview || !confirmed || saving) return;
    setSaving(true);
    try {
      const result = await requestLink(row.uid, preview.confirmation);
      close(result.name + ' 학생 계정에 연결했습니다. 출석 ' + result.attendance + '건을 이어받았습니다.');
    } catch (err) {
      setConfirmed(false);
      setPreview(undefined);
      setError(describeError(err));
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="link-heading" onCancel={e => { e.preventDefault(); if (!saving) close(); }}
      className="m-auto max-h-[88dvh] w-[calc(100%-2rem)] max-w-md overflow-auto rounded-2xl bg-white p-5 text-sm text-emerald-950 shadow-lg backdrop:bg-slate-950/40">
      <h4 id="link-heading" className="text-lg font-black">학생 계정 연결</h4>
      {error ? <p role="alert" className="mt-4 leading-6 text-red-800">{row.name} · {error}</p>
        : !preview ? <p role="status" className="mt-4">{row.name} 학생의 계정과 기록을 확인하고 있습니다.</p>
          : <>
            <div className="mt-4 rounded-xl bg-emerald-50 p-4">
              <p className="font-bold">{preview.name} · {GROUP_NAMES[preview.room]}</p>
              <p className="mt-1 break-all">{preview.email}</p>
              <p className="mt-2 break-words font-bold">연결 후 보호자 · {preview.guardians.join(', ') || '없음'}</p>
              {preview.unassigned && <p className="mt-2">연결하면 학생 계정도 이 반에 배정됩니다.</p>}
            </div>
            <p className="mt-4 font-bold">이어받을 기록</p>
            <dl className="my-2 grid grid-cols-2 gap-2 text-slate-700">
              {Object.entries({ 출석: preview.attendance, '약속·암송': preview.weekly, '문답 여정': preview.journey, '성경 읽기': preview.reading })
                .map(([label, count]) => <div className="flex justify-between gap-1" key={label}><dt>{label}</dt><dd>{count}건</dd></div>)}
            </dl>
            <p className="my-4 leading-6 text-slate-600">연결 후에는 학생 계정 한 줄만 남습니다. 기존 보호자 연결은 유지되며, 이 화면에서 연결을 취소할 수 없습니다.</p>
            <label className="flex min-h-11 items-center gap-2 font-bold">
              <input type="checkbox" className="size-5 shrink-0 accent-emerald-800" checked={confirmed}
                disabled={saving} onChange={e => setConfirmed(e.target.checked)} />이름, 이메일, 반과 보호자를 확인했습니다.
            </label>
          </>}
      <div className="mt-5 flex justify-end gap-2">
        <button type="button" disabled={saving} onClick={() => close()} className="min-h-11 rounded-xl border border-slate-300 px-4 font-bold">닫기</button>
        {error ? <button type="button" className="min-h-11 rounded-xl bg-emerald-800 px-4 font-bold text-white"
          onClick={() => { setError(''); setAttempt(n => n + 1); }}>다시 확인</button>
          : <button type="button" onClick={connect} disabled={!confirmed || saving || !preview}
            className="min-h-11 rounded-xl bg-emerald-800 px-4 font-bold text-white disabled:bg-slate-200 disabled:text-slate-600">
            {saving ? '연결 중…' : '기록 이어받기'}
          </button>}
      </div>
    </dialog>
  );
}
