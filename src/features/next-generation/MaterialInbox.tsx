import { useEffect, useRef, useState } from 'react';
import { Bell, Check, X } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useNextGenerationAuth } from '../../lib/nextGenerationAuth';

function useInboxLocation() {
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(search);
  return {
    open: params.get('inbox') === 'materials',
    show(value: boolean) {
      if (value) params.set('inbox', 'materials');
      else params.delete('inbox');
      navigate({ pathname, search: params.toString(), hash }, { state, replace: true, preventScrollReset: true });
    },
  };
}

export function MaterialBell() {
  const { materialInbox, unreadCount } = useNextGenerationAuth();
  const { open, show } = useInboxLocation();
  if (!materialInbox) return null;
  return (
    <button
      type="button" aria-haspopup="dialog" aria-expanded={open}
      aria-label={unreadCount ? '자료 알림함, 읽지 않은 알림 ' + unreadCount + '개' : '자료 알림함'}
      onClick={() => show(true)}
      className="relative flex size-10 shrink-0 items-center justify-center rounded-lg text-emerald-800 hover:bg-emerald-50 lg:size-11"
    >
      <Bell size={20} aria-hidden="true" />
      {unreadCount > 0 && (
        <span aria-hidden="true" className="absolute right-0 top-0 min-w-4 rounded-full bg-red-600 px-1 text-center text-[11px] font-bold leading-4 text-white">
          {unreadCount > 99 ? '99+' : unreadCount}
        </span>
      )}
    </button>
  );
}

const sentAt = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
});

export function MaterialInbox() {
  const { user, materialInbox } = useNextGenerationAuth();
  const { open, show } = useInboxLocation();
  if (!open || !user || !materialInbox) return null;
  return <InboxDialog key={user.uid} close={() => show(false)} />;
}

function InboxDialog({ close }: { close: () => void }) {
  const { notifications, unreadCount, markNotificationRead, inboxStatus } = useNextGenerationAuth();
  const dialog = useRef<HTMLDialogElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  async function markRead(id: string) {
    setFailed(false);
    try {
      await markNotificationRead(id);
    } catch {
      setFailed(true);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="material-inbox-title" onCancel={close}
      className="fixed inset-0 m-auto w-[min(28rem,94vw)] max-w-none overflow-hidden rounded-2xl bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/35">
      <div className="flex max-h-[82dvh] flex-col">
        <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 id="material-inbox-title" className="text-xl font-black text-emerald-950">자료 알림함</h2>
            <p aria-live="polite" className="mt-1 text-sm text-slate-600">
              {inboxStatus === 'ready' && (unreadCount ? '읽지 않은 알림 ' + unreadCount + '개' : '읽지 않은 알림이 없습니다')}
            </p>
          </div>
          <button type="button" onClick={close} aria-label="자료 알림함 닫기" className="grid size-11 place-items-center rounded-full hover:bg-slate-100">
            <X size={20} />
          </button>
        </div>
        {failed && <p role="alert" className="px-5 py-3 text-sm text-red-700">읽음 상태를 저장하지 못했습니다. 다시 눌러 주세요.</p>}
        {inboxStatus !== 'ready' || !notifications.length ? (
          <p role="status" className="p-6 text-center text-sm text-slate-600">
            {inboxStatus === 'error' ? '알림을 불러오지 못했습니다. 페이지를 새로고침해 주세요.'
              : inboxStatus === 'loading' ? '알림을 불러오는 중입니다.' : '가정예배지와 주일학교 자료 점검 알림이 여기에 쌓입니다.'}
          </p>
        ) : (
          <ul className="divide-y divide-slate-200 overflow-y-auto overscroll-contain">
            {notifications.map(item => (
              <li key={item.id} className={item.isRead ? 'px-5 py-4' : 'bg-emerald-50 px-5 py-4'}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-emerald-900">
                    {item.kind === 'family' ? '가정예배지' : '주일학교'} · {item.week || '날짜 미확인'}
                  </h3>
                  {item.createdAt && <span className="text-xs text-slate-500">{sentAt.format(item.createdAt.toDate())}</span>}
                </div>
                <p className="mt-2 break-keep text-[15px] leading-relaxed">{item.message}</p>
                <div className="mt-2 flex justify-end text-sm font-bold">
                  {item.isRead ? <span className="flex items-center gap-1 text-slate-500"><Check size={16} />읽음</span> : (
                    <button type="button" className="min-h-11 rounded-lg bg-emerald-800 px-4 text-white hover:bg-emerald-900"
                      onClick={() => void markRead(item.id)}>읽음으로 표시</button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </dialog>
  );
}
