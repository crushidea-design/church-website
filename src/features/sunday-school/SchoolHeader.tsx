// Shared header for the renewed intro, classes, materials and next-generation pages.
import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Bell, HelpCircle, LogIn, LogOut, Settings, X } from 'lucide-react';
import { useNextGenerationAuth } from '../../lib/nextGenerationAuth';
import { getSafeNextGenerationListPath, NEXT_GENERATION_PATH } from '../../lib/nextGenerationResources';
import './schoolTheme.css';
import {
  NEXT_GENERATION_NOTIFICATION_TOPIC,
  requestNotificationPermission,
} from '../../services/notificationService';
import {
  markNextGenerationTutorialSeen,
  shouldAutoOpenNextGenerationTutorial,
} from '../../lib/nextGenerationTutorial';
const NextGenerationLoginModal = React.lazy(() => import('../../pages/NextGenerationLoginModal'));
const NextGenerationAdmin = React.lazy(() => import('../../pages/NextGenerationAdmin'));
const NextGenerationTutorialModal = React.lazy(() => import('../next-generation/NextGenerationTutorialModal'));
import { hasDepartment } from '../../lib/nextGenerationRoles';
import { SchoolBrand } from '../next-generation/NextPagePlaceholder';
import { canUseClassScreen } from './classScreen';
import { getRejectedNoticeVersion } from '../next-generation/sharedConstants';

const SCHOOL_PATH = `${NEXT_GENERATION_PATH}/school`;

export default function SchoolHeader() {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    user, member, loading: authLoading, isPastor, isMember, isPending, isRejected,
    hasAccess, needsSignUp, notifications, unreadCount, markNotificationRead, signOut,
  } = useNextGenerationAuth();

  const [showLoginModal, setShowLoginModal] = useState(false);
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [notificationPermission, setNotificationPermission] = useState<'default' | 'granted' | 'denied' | 'unsupported'>('default');
  const [enablingNotifications, setEnablingNotifications] = useState(false);

  // 종 버튼: 최초 1회 권한 요청, 이후에는 알림함 토글
  // 토픽 구독은 정식 회원(hasAccess)일 때만, 반려/대기는 토큰만 등록
  const handleBellClick = async () => {
    if (!user) return;

    if (notificationPermission === 'default') {
      setEnablingNotifications(true);
      try {
        const token = await requestNotificationPermission(
          user.uid,
          hasAccess ? { topic: NEXT_GENERATION_NOTIFICATION_TOPIC } : undefined
        );
        const currentPermission =
          typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported';
        setNotificationPermission(currentPermission as 'default' | 'granted' | 'denied' | 'unsupported');
        if (!token && currentPermission === 'denied') {
          window.alert('브라우저 설정에서 알림 권한을 허용해 주세요.');
        }
      } finally {
        setEnablingNotifications(false);
      }
      return;
    }

    setShowNotifications(v => !v);
    notifications.filter(n => !n.isRead).forEach(n => markNotificationRead(n.id));
  };

  const sourcePath = location.pathname.startsWith(`${NEXT_GENERATION_PATH}/post/`)
    ? getSafeNextGenerationListPath(location.state?.nextGenerationBackPath)
    : null;
  const activePath = (sourcePath?.split('?')[0] || location.pathname).replace(/\/$/, '');

  const navItems = [
    { name: '다음세대 소개', shortName: '소개', path: `${SCHOOL_PATH}/intro` },
    { name: '주일학교', path: SCHOOL_PATH },
    { name: '청년부', path: `${NEXT_GENERATION_PATH}/young-adults` },
    { name: '문의하기', shortName: '문의', path: `${NEXT_GENERATION_PATH}/contact` },
  ];
  // 반 화면은 교역자와 교사에게만 보인다. 한 목록이라 데스크톱·모바일 메뉴가 함께 바뀐다.
  if (!authLoading && canUseClassScreen({ isPastor, isMember, isTeacher: hasDepartment(member, '교사') })) {
    navItems.splice(2, 0, { name: '반 관리', path: `${SCHOOL_PATH}/class` });
  }

  const openTutorial = () => setShowTutorial(true);
  const closeTutorial = () => {
    try {
      markNextGenerationTutorialSeen(typeof window !== 'undefined' ? window.localStorage : null);
    } catch (error) {
      console.warn('Unable to persist next-generation tutorial state:', error);
    }
    setShowTutorial(false);
  };

  // Ask existing accounts without a next-generation profile to complete registration.
  useEffect(() => {
    if (needsSignUp) setShowLoginModal(true);
  }, [needsSignUp]);

  useEffect(() => {
    const openLogin = () => setShowLoginModal(true);
    window.addEventListener('next-generation-open-login', openLogin);
    return () => window.removeEventListener('next-generation-open-login', openLogin);
  }, []);

  useEffect(() => {
    if (location.pathname === `${NEXT_GENERATION_PATH}/demo`) {
      setShowTutorial(false);
      return;
    }

    if (authLoading || needsSignUp || isRejected || showLoginModal) {
      setShowTutorial(false);
      return;
    }

    try {
      if (shouldAutoOpenNextGenerationTutorial(typeof window !== 'undefined' ? window.localStorage : null)) {
        setShowTutorial(true);
      }
    } catch (error) {
      console.warn('Unable to read next-generation tutorial state:', error);
    }
  }, [authLoading, isRejected, location.pathname, needsSignUp, showLoginModal]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotificationPermission('unsupported');
      return;
    }

    setNotificationPermission(Notification.permission);
  }, [user]);

  useEffect(() => {
    if (!isRejected || !user) {
      return;
    }

    const rejectedVersion = getRejectedNoticeVersion(member);
    const storageKey = `next_generation_rejected_notice_seen_${user.uid}`;

    try {
      const alreadySeenVersion = localStorage.getItem(storageKey);
      if (alreadySeenVersion === rejectedVersion) {
        return;
      }

      localStorage.setItem(storageKey, rejectedVersion);
      setShowLoginModal(true);
    } catch (error) {
      console.warn('Unable to persist rejected notice state:', error);
      setShowLoginModal(true);
    }
  }, [isRejected, member, user]);

  return (
    <>
      <header className="school-theme sticky top-0 z-40 border-b border-emerald-100 bg-white/95 backdrop-blur-md">
        <div className="school-frame flex flex-col gap-1 pt-2 sm:gap-3 sm:py-3 lg:flex-row lg:items-center lg:justify-between lg:py-3">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <Link to={SCHOOL_PATH} className="flex min-w-0 items-center gap-2 sm:gap-2.5" data-next-tour="app-home">
              <SchoolBrand />
            </Link>

            {/* Auth controls (mobile: inline with logo) */}
            <div className="flex shrink-0 items-center sm:gap-1 lg:hidden">
              <button
                type="button"
                onClick={openTutorial}
                aria-label="이용 안내"
                className="inline-flex size-11 items-center justify-center rounded-lg text-emerald-800 hover:bg-emerald-50 sm:hidden"
              >
                <HelpCircle size={20} aria-hidden="true" />
              </button>
              {!authLoading && !user && (
                <button
                  onClick={() => setShowLoginModal(true)}
                  data-next-tour="profile-entry"
                  className="flex items-center gap-1.5 rounded-lg min-h-11 bg-emerald-700 px-3 py-1.5 text-sm font-bold text-white hover:bg-emerald-800 transition"
                >
                  <LogIn size={15} /> 로그인
                </button>
              )}
              {!authLoading && isPastor && (
                <>
                  <button
                    data-school-leave aria-label="다음세대 관리" onClick={() => setShowAdminModal(true)}
                    className="flex size-11 items-center justify-center rounded-lg text-emerald-800 transition hover:bg-emerald-50"
                  >
                    <Settings size={20} />
                  </button>
                  <button
                    data-school-leave aria-label="로그아웃" onClick={() => signOut()}
                    className="flex size-11 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-100"
                  >
                    <LogOut size={19} />
                  </button>
                </>
              )}
              {!authLoading && user && !isPastor && (
                <>
                  <button
                    data-school-leave onClick={() => navigate(`${NEXT_GENERATION_PATH}/me`)}
                    data-next-tour="profile-entry"
                    className="relative flex size-11 items-center justify-center gap-1.5 rounded-lg text-xs font-black text-emerald-900 transition hover:bg-emerald-50 sm:w-auto sm:px-3"
                  >
                    <span className="max-sm:sr-only">{member?.department || '내 역할'}</span>
                    <span className="sr-only">내 정보</span>
                    <Bell size={19} />
                    {unreadCount > 0 && (
                      <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold text-white">
                        {unreadCount}
                      </span>
                    )}
                  </button>
                  <button
                    data-school-leave aria-label="로그아웃" onClick={() => signOut()}
                    className="flex size-11 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-100"
                  >
                    <LogOut size={19} />
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="flex min-w-0 items-center gap-3" data-next-tour="guide-actions">
            <nav className="flex min-w-0 flex-1 items-center sm:gap-2 lg:flex-initial" aria-label="다음세대">
              <button
                type="button"
                onClick={openTutorial}
                aria-label="이용 안내"
                className="order-last inline-flex max-sm:hidden min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold text-slate-600 transition hover:bg-emerald-50 sm:px-3"
              >
                <HelpCircle size={18} aria-hidden="true" />
                <span className="hidden sm:inline">이용 안내</span>
              </button>
              {navItems.map((item) => {
                const isActive = activePath === item.path ||
                  (item.path === SCHOOL_PATH && activePath === `${NEXT_GENERATION_PATH}/elementary`);

                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    aria-current={isActive ? 'page' : undefined}
                    className={`inline-flex min-h-11 min-w-11 flex-1 items-center justify-center whitespace-nowrap border-b-2 text-[13px] font-bold transition sm:flex-initial sm:px-2 sm:text-sm ${
                      isActive
                        ? 'border-emerald-700 text-emerald-800'
                        : 'border-transparent text-slate-600 hover:text-emerald-800'
                    }`}
                  >
                    {item.shortName ? (
                      <><span className="sm:hidden">{item.shortName}</span><span className="hidden sm:inline">{item.name}</span></>
                    ) : item.name}
                  </Link>
                );
              })}
            </nav>

            {/* Auth controls (desktop) */}
            <div className="flex max-lg:hidden items-center gap-2 flex-shrink-0">
              {!authLoading && !user && (
                <button
                  onClick={() => setShowLoginModal(true)}
                  data-next-tour="profile-entry"
                  className="flex items-center gap-1.5 rounded-lg min-h-11 bg-emerald-700 px-3 py-2 text-sm font-bold text-white hover:bg-emerald-800 transition"
                >
                  <LogIn size={15} /> 로그인
                </button>
              )}
              {!authLoading && isPastor && (
                <>
                  <button
                    data-school-leave aria-label="다음세대 관리" onClick={() => setShowAdminModal(true)}
                    className="flex min-h-11 items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-800 transition hover:bg-emerald-100"
                  >
                    <Settings size={14} /> 관리
                  </button>
                  <button
                    data-school-leave aria-label="로그아웃" onClick={() => signOut()}
                    className="flex size-11 items-center justify-center rounded-lg bg-gray-100 text-gray-600 transition hover:bg-gray-200"
                  >
                    <LogOut size={17} />
                  </button>
                </>
              )}
              {!authLoading && user && !isPastor && (
                <>
                  <button
                    data-school-leave onClick={() => navigate(`${NEXT_GENERATION_PATH}/me`)}
                    data-next-tour="profile-entry"
                    className="relative flex h-11 items-center gap-1.5 rounded-lg bg-emerald-50 px-3 text-sm font-black text-emerald-900 hover:bg-emerald-100 transition"
                  >
                    <span>{member?.department || '내 역할'}</span>
                    <Bell size={15} />
                    {unreadCount > 0 && (
                      <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold text-white">
                        {unreadCount}
                      </span>
                    )}
                  </button>
                  {member && (
                    <span className="text-xs font-bold text-gray-600 max-w-[72px] truncate">
                      {member.displayName}
                      {isPending && <span className="ml-1 text-amber-500">(대기)</span>}
                    </span>
                  )}
                  <button
                    data-school-leave aria-label="로그아웃" onClick={() => signOut()}
                    className="flex size-11 items-center justify-center rounded-lg bg-gray-100 text-gray-600 transition hover:bg-gray-200"
                  >
                    <LogOut size={17} />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Shared notification dropdown — rendered outside breakpoint blocks so it works on mobile too */}
      {showNotifications && user && !isPastor && (
        <div
          className="fixed inset-0 z-30"
          onClick={() => setShowNotifications(false)}
        >
          <div
            className="absolute right-4 top-20 z-40 w-72 rounded-xl border border-gray-200 bg-white shadow-xl sm:right-6 lg:right-8"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-gray-100 px-4 py-3">
              <p className="text-sm font-bold text-gray-900">알림</p>
              <button aria-label="알림 닫기" onClick={() => setShowNotifications(false)} className="text-gray-400 hover:text-gray-600">
                <X size={16} />
              </button>
            </div>
            {notifications.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-gray-400">알림이 없습니다.</p>
            ) : (
              <ul className="max-h-72 overflow-y-auto divide-y divide-gray-50">
                {notifications.map(n => (
                  <li
                    key={n.id}
                    onClick={() => markNotificationRead(n.id)}
                    className={`cursor-pointer px-4 py-3 text-sm transition hover:bg-gray-50 ${!n.isRead ? 'bg-amber-50' : ''}`}
                  >
                    <p className={`font-medium ${
                      n.type === 'approved' ? 'text-emerald-700'
                      : n.type === 'answered' ? 'text-amber-600'
                      : n.type === 'announcement' ? 'text-blue-700'
                      : 'text-red-600'
                    }`}>
                      {n.type === 'approved' && '✓ 가입 승인됨'}
                      {n.type === 'rejected' && '✗ 가입 반려됨'}
                      {n.type === 'answered' && '💬 질문 답변 도착'}
                      {n.type === 'announcement' && '📢 공지'}
                    </p>
                    <p className="text-xs text-gray-500 mt-0.5">{n.message}</p>
                    {n.rejectionReason && (
                      <p className="text-xs text-red-500 mt-0.5">사유: {n.rejectionReason}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <React.Suspense fallback={<div role="status" aria-label="창 준비 중" className="fixed inset-x-0 top-0 z-50 h-1 bg-emerald-600 motion-safe:animate-pulse" />}>
        {showTutorial && <NextGenerationTutorialModal onClose={closeTutorial} schoolMode />}
        {showLoginModal && (
          <NextGenerationLoginModal
            onClose={() => setShowLoginModal(false)}
            initialView={isRejected ? 'rejected' : isPending ? 'pending' : needsSignUp ? 'complete_google' : 'login'}
          />
        )}
        {showAdminModal && <NextGenerationAdmin schoolMode onClose={() => setShowAdminModal(false)} />}
      </React.Suspense>
    </>
  );
}
