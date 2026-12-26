import React, { useEffect, useMemo, useState } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { BookOpen, CheckCircle2, ImagePlus, Loader2, Trash2, Upload, X } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { db } from '../../lib/firebase';
import { getFamilyWorshipResourcePath } from '../../lib/nextGenerationResources';
import { hasDepartment } from '../../lib/nextGenerationRoles';
import { useNextGenerationAuth } from '../../lib/nextGenerationAuth';
import {
  FamilyWorshipLog,
  canDeleteFamilyWorshipLog,
  deleteFamilyWorshipLog,
  getFamilyWorshipFamilyLabel,
  loadFamilyPhoto,
  familyStoryVisibility,
  setFamilyWorshipLog,
  subscribeMyFamilyWorshipLogs,
  subscribeFamilyWorshipStats,
  subscribePublicFamilyWorshipLogs,
  uploadFamilyWorshipPhoto,
  validateFamilyWorshipPhoto,
} from './familyWorshipApi';

interface FamilyWorshipSharePanelProps {
  weekKey: string;
  className?: string;
  schoolMode?: boolean;
}

const formatCompletedAt = (value: any) => {
  if (typeof value?.toDate === 'function') {
    return value.toDate().toLocaleDateString('ko-KR', { month: 'short', day: 'numeric' });
  }
  return '';
};

function FamilyPhoto({ logId }: { logId: string }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    let localUrl = '';
    loadFamilyPhoto(logId, controller.signal).then(blob => {
      if (controller.signal.aborted) return;
      localUrl = URL.createObjectURL(blob);
      setUrl(localUrl);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => {
      controller.abort();
      if (localUrl) URL.revokeObjectURL(localUrl);
    };
  }, [logId]);
  if (failed) return <p className="p-4 text-sm">사진을 불러올 수 없습니다.</p>;
  return url ? <img src={url} alt="가정예배 인증샷" className="aspect-[4/3] w-full object-cover" /> : null;
}

export default function FamilyWorshipSharePanel(props: FamilyWorshipSharePanelProps) {
  const auth = useNextGenerationAuth();
  return <FamilyWorshipPanel key={JSON.stringify([auth.user?.uid, props.weekKey, auth.hasAccess, auth.isPastor, hasDepartment(auth.member, '교사')])} {...props} auth={auth} />;
}

function FamilyWorshipPanel({
  weekKey, schoolMode = false, className = 'mt-10 grid gap-6 lg:grid-cols-[0.9fr_1.1fr]', auth,
}: FamilyWorshipSharePanelProps & { auth: ReturnType<typeof useNextGenerationAuth> }) {
  const { user, member, hasAccess, isPastor } = auth;
  const location = useLocation();
  const [logs, setLogs] = useState<FamilyWorshipLog[]>([]);
  const [myLogs, setMyLogs] = useState<FamilyWorshipLog[]>([]);
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [visibilityChoice, setVisibilityChoice] = useState<boolean>();
  const [ownLogsState, setOwnLogsState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [linkedChildNames, setLinkedChildNames] = useState<string[]>([]);

  const childIds = member?.childIds ?? [];
  const proxyChildren = member?.proxyChildren ?? [];
  const childUids = useMemo(
    () => [...childIds, ...proxyChildren.map((child) => child.id)],
    [childIds.join('|'), proxyChildren.map((child) => child.id).join('|')],
  );
  const childNames = useMemo(
    () => [...(member?.childNames ?? []), ...linkedChildNames, ...proxyChildren.map((child) => child.name)].filter(Boolean),
    [member?.childNames?.join('|'), linkedChildNames.join('|'), proxyChildren.map((child) => child.name).join('|')],
  );
  const canReviewAllLogs = isPastor || (auth.isMember && hasDepartment(member, '교사'));
  const visibleLogs = useMemo(() => {
    const byId = new Map<string, FamilyWorshipLog>();
    [...logs, ...myLogs.filter((log) => log.weekKey === weekKey)].forEach((log) => byId.set(log.id, log));
    return Array.from(byId.values()).sort((a, b) => {
      const aMillis = typeof a.completedAt?.toMillis === 'function' ? a.completedAt.toMillis() : 0;
      const bMillis = typeof b.completedAt?.toMillis === 'function' ? b.completedAt.toMillis() : 0;
      return bMillis - aMillis;
    });
  }, [logs, myLogs, weekKey]);
  const myLog = myLogs.find((log) => log.weekKey === weekKey);
  const isPublic = familyStoryVisibility(myLog, visibilityChoice);
  const canSave = ownLogsState === 'ready' && !saving;

  useEffect(() => {
    if (!weekKey || !hasAccess) return;
    if (canReviewAllLogs) {
      return subscribeFamilyWorshipStats([weekKey], setLogs, () => {
        setLogs([]);
      });
    }

    return subscribePublicFamilyWorshipLogs(weekKey, setLogs, () => {
      setLogs([]);
    });
  }, [weekKey, canReviewAllLogs, hasAccess]);

  useEffect(() => {
    if (!user || !hasAccess) {
      setMyLogs([]);
      return;
    }

    return subscribeMyFamilyWorshipLogs(user.uid, (rows, fromCache) => {
      setMyLogs(rows);
      setOwnLogsState(fromCache ? 'loading' : 'ready');
    }, () => setOwnLogsState('error'));
  }, [user?.uid, hasAccess]);

  useEffect(() => {
    let cancelled = false;
    if (childIds.length === 0) {
      setLinkedChildNames([]);
      return () => {
        cancelled = true;
      };
    }

    Promise.all(
      childIds.map(async (childUid) => {
        const childSnap = await getDoc(doc(db, 'next_generation_members', childUid));
        const data = childSnap.data() as { displayName?: string } | undefined;
        return data?.displayName?.trim() || '';
      }),
    )
      .then((names) => {
        if (!cancelled) setLinkedChildNames(names.filter(Boolean));
      })
      .catch(() => {
        if (!cancelled) setLinkedChildNames([]);
      });

    return () => {
      cancelled = true;
    };
  }, [childIds.join('|')]);

  const handlePhotoChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const nextPhoto = event.target.files?.[0] || null;
    const validationError = validateFamilyWorshipPhoto(nextPhoto);
    if (validationError) {
      setError(validationError);
      setPhoto(null);
      event.target.value = '';
      return;
    }

    setError('');
    setPhoto(nextPhoto);
  };

  const handleSubmit = async () => {
    if (!user) {
      setError('로그인 후 가정예배 기록을 남길 수 있습니다.');
      return;
    }

    if (!canSave) return;
    setSaving(true);
    setError('');
    setMessage('');

    try {
      const uploadedPhoto = photo
        ? await uploadFamilyWorshipPhoto(weekKey, photo)
        : {};

      await setFamilyWorshipLog({
        weekKey,
        parentUid: user.uid,
        parentName: member?.displayName || user.displayName || '',
        childUids,
        childNames,
        note: note.trim(),
        // Merging a note or photo must preserve the stored visibility unless the user changes it.
        isPublic: myLog ? visibilityChoice : isPublic,
        ...uploadedPhoto,
      });

      setMessage('가정예배 기록을 저장했습니다.');
      setVisibilityChoice(undefined);
      setNote('');
      setPhoto(null);
    } catch (err: any) {
      setError(err?.message || '가정예배 기록을 저장하지 못했습니다.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (log: FamilyWorshipLog) => {
    if (!user || !canDeleteFamilyWorshipLog(log, user.uid, isPastor)) return;
    if (!window.confirm('가정예배 기록을 삭제하시겠습니까?')) return;

    setDeletingId(log.id);
    setError('');
    setMessage('');

    try {
      await deleteFamilyWorshipLog(log);
      setMessage('가정예배 기록을 삭제했습니다.');
    } catch (err: any) {
      setError(err?.message || '가정예배 기록을 삭제하지 못했습니다.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className={className}>
      <section className="rounded-xl border border-amber-100 bg-amber-50/60 p-5">
        <div className={`flex items-start justify-between gap-4 ${schoolMode ? 'flex-wrap' : ''}`}>
          <div>
            {!schoolMode && <p className="text-sm font-black text-amber-700">우리 가정 기록하기</p>}
            <h3 className="mt-1 text-2xl font-black tracking-normal text-emerald-950">
              {schoolMode ? '우리 가정 이야기 (선택)' : '이번 주 가정예배 드렸어요'}
            </h3>
            <p className="mt-2 text-sm leading-6 text-slate-600">{weekKey} 기준으로 저장됩니다.</p>
          </div>
          <Link
            to={getFamilyWorshipResourcePath(schoolMode ? location.search : undefined)}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-black text-emerald-700 shadow-sm transition hover:bg-emerald-50"
          >
            <BookOpen size={14} /> 가정예배 자료실
          </Link>
          {myLog && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white px-3 py-1.5 text-xs font-black text-emerald-700">
              <CheckCircle2 size={14} /> 기록됨
            </span>
          )}
        </div>

        {schoolMode && (
          <p className="mt-3 text-sm leading-6 text-slate-600">
            예배드린 날은 ‘이번 주 문답 여정’에서 체크해요. 함께 나누고 싶은 말씀이나 사진이 있으면 여기에 남겨 주세요.
          </p>
        )}
        {!hasAccess ? (
          <p className="mt-5 rounded-lg bg-white px-4 py-3 text-sm font-bold text-slate-600">
            승인된 다음세대 회원으로 로그인하면 가정 이야기를 남길 수 있습니다.
          </p>
        ) : (
          <div className="mt-5 space-y-4">
            <textarea
              aria-label={schoolMode ? '우리 가정 이야기' : '가정예배 기록'}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={600}
              rows={4}
              className="block w-full rounded-lg border border-amber-100 bg-white p-3 text-sm leading-6 text-slate-900 outline-none transition focus:border-emerald-500"
              placeholder="오늘 함께 나눈 말씀, 감사한 점, 기도제목을 짧게 남겨 주세요."
            />

            <div className="rounded-lg border border-dashed border-amber-200 bg-white p-4">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-bold text-white hover:bg-emerald-700">
                <ImagePlus size={16} />
                {schoolMode ? '예배 사진 선택' : '인증샷 선택'}
                <input type="file" accept=".jpg,.jpeg,.png,image/jpeg,image/png" className="sr-only" onChange={handlePhotoChange} />
              </label>
              <p className="mt-2 text-xs font-bold text-slate-500">선택 사항입니다. JPG/PNG, 최대 10MB</p>
              {photo && (
                <div className="mt-3 flex items-center justify-between gap-3 rounded-lg bg-amber-50 px-3 py-2 text-sm font-bold text-slate-700">
                  <span className="truncate">{photo.name}</span>
                  <button type="button" onClick={() => setPhoto(null)} className="rounded-full p-1 hover:bg-white">
                    <X size={14} />
                  </button>
                </div>
              )}
            </div>

            <label className="flex items-start gap-3 rounded-lg bg-white px-4 py-3 text-sm font-bold text-slate-700">
              <input
                type="checkbox"
                checked={ownLogsState === 'ready' && isPublic}
                disabled={!canSave}
                onChange={(event) => setVisibilityChoice(event.target.checked)}
                className="mt-1 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span>
                다른 가정에도 공개
                <span className="block text-xs font-medium text-slate-500">기본은 비공개입니다. 작성자와 교사, 관리자가 볼 수 있고, 선택하면 승인된 다음세대 회원도 볼 수 있습니다.</span>
              </span>
            </label>

            {ownLogsState !== 'ready' && (
              <p role="status" className="text-sm font-bold text-slate-600">
                {ownLogsState === 'error' ? '공개 설정을 불러오지 못했습니다. 화면을 다시 열어 주세요.' : '기존 공개 설정을 확인하고 있습니다.'}
              </p>
            )}
            {error && <p className="rounded-lg bg-red-50 px-4 py-3 text-sm font-bold text-red-700">{error}</p>}
            {message && <p className="rounded-lg bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-700">{message}</p>}

            <button
              type="button"
              onClick={handleSubmit}
              disabled={!canSave}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-amber-500 px-4 py-3 text-sm font-black text-white transition hover:bg-amber-600 disabled:bg-slate-300"
            >
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
              {saving ? '저장 중...' : schoolMode ? '가정 이야기 남기기' : '가정예배 기록 남기기'}
            </button>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-sky-100 bg-white p-5 shadow-sm">
        <p className="text-sm font-black text-sky-700">{canReviewAllLogs ? '교사/관리자 확인' : '이번 주 가정예배 나눔'}</p>
        <h3 className="mt-1 text-2xl font-black tracking-normal text-emerald-950">
          {canReviewAllLogs ? '이번 주 가정예배 기록' : '함께 드린 가정들'}
        </h3>
        {visibleLogs.length === 0 ? (
          <p className="mt-5 rounded-lg border border-dashed border-sky-100 bg-sky-50 px-4 py-8 text-center text-sm font-bold text-slate-500">
            아직 공개된 가정예배 나눔이 없습니다.
          </p>
        ) : (
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            {visibleLogs.map((log) => (
              <article key={log.id} className="overflow-hidden rounded-lg border border-sky-100 bg-sky-50/50">
                {hasAccess && log.photoPath && (
                  <FamilyPhoto key={log.photoPath} logId={log.id} />
                )}
                <div className="p-4">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-black text-emerald-950">{getFamilyWorshipFamilyLabel(log.parentName, log.childNames)}</p>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-500">
                        {log.isPublic ? '공개' : '비공개'} {formatCompletedAt(log.completedAt)}
                      </span>
                      {canDeleteFamilyWorshipLog(log, user?.uid, isPastor) && (
                        <button
                          type="button"
                          onClick={() => handleDelete(log)}
                          disabled={deletingId === log.id}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white text-slate-500 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                          title="가정예배 기록 삭제"
                        >
                          {deletingId === log.id ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                        </button>
                      )}
                    </div>
                  </div>
                  {log.note && <p className="mt-3 whitespace-pre-line text-sm leading-6 text-slate-700">{log.note}</p>}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
