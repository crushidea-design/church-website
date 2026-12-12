import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { User } from 'firebase/auth';
import { useAuth } from '../lib/auth';
import {
  ArrowLeft, ArrowUpRight, Bell, ChevronDown, ChevronRight, Church, FolderOpen,
  LayoutPanelTop, Mail, NotebookPen, PencilLine, Users, Wrench,
} from 'lucide-react';
import AdminAutomationStatus from '../components/AdminAutomationStatus';
import AdminSyncSummary from '../components/AdminSyncSummary';
import { db } from '../lib/firebase';
import { collection, query, orderBy, limit, getDocs, getCountFromServer, setDoc, doc, serverTimestamp, where, updateDoc, startAfter } from 'firebase/firestore';
import { toast } from 'sonner';
import { generateSortOrder } from '../lib/sortUtils';

type MenuLink = {
  title: string;
  detail: string;
  icon: typeof Users;
  to: string;
  count?: string;
};

function MenuGroup({ title, id, links }: { title: string; id: string; links: MenuLink[] }) {
  return (
    <section id={id} aria-labelledby={id + '-title'} className="scroll-mt-24 rounded-xl border border-wood-200 bg-white">
      <h2 id={id + '-title'} className="border-b border-wood-200 px-5 py-4 text-lg font-bold text-wood-900 sm:px-6">{title}</h2>
      <ul className="divide-y divide-wood-200/70">
        {links.map(({ title, detail, icon: Icon, to, count }) => (
          <li key={to}>
            <Link to={to} className="group flex items-center gap-3 px-5 py-4 hover:bg-wood-50 focus-visible:outline-offset-[-2px] sm:px-6">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-forest-100 text-forest-700">
                <Icon size={19} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-bold text-wood-900 group-hover:text-forest-700">{title}</span>
                  {count && <span className="text-xs font-semibold text-forest-700">{count}</span>}
                </div>
                <p className="mt-1 text-sm leading-5 text-wood-600">{detail}</p>
              </div>
              <ChevronRight size={16} className="shrink-0 text-wood-500" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

const contentLinks: MenuLink[] = [
  { title: '홈페이지 콘텐츠', detail: '홈 화면, 소개, 게시물과 카테고리', icon: LayoutPanelTop, to: '/admin/site-cms' },
  { title: '다음세대 자료', detail: '주일학교·청년부 자료와 반별 안내', icon: FolderOpen, to: '/admin/next-generation' },
  { title: '교회 기본 정보', detail: '교회 소개 문구와 비전', icon: Church, to: '/admin/church-info' },
];

export default function AdminDashboard() {
  const { role, loading, user } = useAuth();
  const navigate = useNavigate();
  if (loading) return <p role="status" className="p-12 text-center text-wood-600">관리자 권한을 확인하고 있습니다.</p>;
  if (role !== 'admin' || !user) {
    return (
      <div className="mx-auto max-w-md px-6 py-24 text-center">
        <h1 className="text-2xl font-bold text-wood-900">관리자 권한이 필요합니다</h1>
        <Link to={user ? '/' : '/login'} className="mt-4 inline-flex min-h-11 items-center text-wood-700 underline">
          {user ? '홈으로 돌아가기' : '로그인하기'}
        </Link>
      </div>
    );
  }
  return <DashboardContent key={user.uid} user={user} onBack={() => navigate(-1)} />;
}

function DashboardContent({ user, onBack }: { user: User; onBack: () => void }) {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isMigrating, setIsMigrating] = useState(false);
  const [migrationDone, setMigrationDone] = useState(() => localStorage.getItem('migration_done') === 'true');
  const [memberCount, setMemberCount] = useState('');
  const [unreadCount, setUnreadCount] = useState('');

  useEffect(() => {
    let active = true;
    const contacts = collection(db, 'contacts');
    getCountFromServer(collection(db, 'users'))
      .then(result => { if (active) setMemberCount(`총 ${result.data().count.toLocaleString('ko-KR')}명`); })
      .catch(() => { if (active) setMemberCount('인원 조회 불가'); });
    // Older inquiries may omit "read". The inbox treats these as unread, too.
    Promise.all([getCountFromServer(contacts), getCountFromServer(query(contacts, where('read', '==', true)))])
      .then(([all, read]) => { if (active) setUnreadCount(`안 읽음 ${Math.max(0, all.data().count - read.data().count).toLocaleString('ko-KR')}건`); })
      .catch(() => { if (active) setUnreadCount('건수 조회 불가'); });
    return () => { active = false; };
  }, []);

  const migrateSortOrder = async () => {
    if (isMigrating || migrationDone) return;
    if (!window.confirm('정렬 순서 보정 작업을 실행할까요?')) return;

    setIsMigrating(true);
    try {
      const postsRef = collection(db, 'posts');
      let totalProcessed = 0;
      let totalUpdated = 0;
      let lastDoc: any = null;
      const BATCH_LIMIT = 500;

      while (totalProcessed < BATCH_LIMIT && totalUpdated < 100) {
        let q = query(postsRef, where('category', 'in', ['sermon', 'research']), orderBy('createdAt', 'asc'), limit(100));
        if (lastDoc) q = query(q, startAfter(lastDoc));

        const snapshot = await getDocs(q);
        if (snapshot.empty) break;

        lastDoc = snapshot.docs[snapshot.docs.length - 1];
        totalProcessed += snapshot.docs.length;

        for (const document of snapshot.docs) {
          const data = document.data();
          if (!data.sortOrder) {
            const sortOrder = generateSortOrder(data.title || '');
            await updateDoc(doc(db, 'posts', document.id), { sortOrder });
            totalUpdated++;
            if (totalUpdated >= 100) break;
          }
        }
        if (snapshot.docs.length < 100) break;
      }

      if (totalUpdated === 0 && totalProcessed < BATCH_LIMIT) {
        setMigrationDone(true);
        localStorage.setItem('migration_done', 'true');
        toast.success('정렬 순서가 이미 모두 적용되어 있습니다.');
      } else {
        toast.success(`정렬 순서 보정 완료: ${totalUpdated}건 업데이트`);
      }
    } catch (error) {
      console.error('Error migrating sort order:', error);
      toast.error('정렬 순서 보정 중 오류가 발생했습니다.');
    } finally {
      setIsMigrating(false);
    }
  };

  const refreshLatestSummary = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      const categories = ['sermon', 'research', 'community', 'journal'];
      const summary: Record<string, any> = {};

      await Promise.all(
        categories.map(async (cat) => {
          const q = query(collection(db, 'posts'), where('category', '==', cat), orderBy('createdAt', 'desc'), limit(1));
          const snap = await getDocs(q);
          if (!snap.empty) {
            const post = snap.docs[0];
            const data = post.data() as any;
            summary[cat] = {
              id: post.id,
              title: data.title,
              content: (data.content || '').substring(0, 500),
              category: cat,
              subCategory: data.subCategory || 'general',
              sermonCategoryId: data.sermonCategoryId || null,
              researchCategoryId: data.researchCategoryId || null,
              createdAt: data.createdAt?.toDate?.()?.toISOString() || new Date().toISOString(),
              authorName: data.authorName || '익명',
            };
          }
        })
      );

      await setDoc(
        doc(db, 'settings', 'latest_posts_summary'),
        {
          ...summary,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );

      localStorage.removeItem('home_latest_posts_cache');
      toast.success('최신 게시물 요약을 갱신했습니다.');
    } catch (error) {
      console.error('Error refreshing summary:', error);
      toast.error('요약 갱신 중 오류가 발생했습니다.');
    } finally {
      setIsRefreshing(false);
    }
  };


  const peopleLinks: MenuLink[] = [
    { title: '회원 관리', detail: '가입 회원의 등급과 권한 변경', icon: Users, to: '/admin/users', count: memberCount },
    { title: '문의함', detail: '문의 내용 확인과 답장', icon: Mail, to: '/admin/contacts', count: unreadCount },
    { title: '알림 발송', detail: '성도에게 보낼 푸시 알림 작성', icon: Bell, to: '/admin/notifications' },
  ];
  const toolButton = 'min-h-11 rounded-lg border border-wood-200 bg-white px-4 py-2 text-left text-sm font-semibold hover:bg-wood-50 disabled:opacity-60';

  return (
    <div className="min-h-screen bg-wood-100">
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 md:py-10 lg:px-8">
        <header className="mb-6">
          <div className="mb-3 flex items-center justify-between text-sm text-wood-600">
            <button type="button" onClick={onBack} className="inline-flex min-h-11 items-center gap-1.5 hover:underline">
              <ArrowLeft size={15} aria-hidden="true" /> 뒤로
            </button>
            <Link to="/" className="inline-flex min-h-11 items-center gap-1 hover:underline">홈페이지 보기 <ArrowUpRight size={15} aria-hidden="true" /></Link>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-wood-200 pt-5">
            <h1 className="font-serif text-3xl font-bold tracking-tight text-wood-950 sm:text-4xl">관리자 대시보드</h1>
            <Link to="/create-post?type=community" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-wood-900 px-4 text-sm font-bold text-white hover:bg-wood-800">
              <PencilLine size={16} aria-hidden="true" /> 커뮤니티 글쓰기
            </Link>
          </div>
          <nav aria-label="대시보드 바로가기" className="mt-4 flex flex-wrap gap-x-5 border-b border-wood-200 md:hidden">
            {[['admin-content', '자료 관리'], ['admin-people', '회원·소통'], ['admin-sync', '자동화']].map(([id, label]) => (
              <a key={id} href={`#${id}`} className="inline-flex min-h-11 items-center text-sm font-semibold text-forest-700 underline underline-offset-4">{label}</a>
            ))}
          </nav>
        </header>

        <AdminSyncSummary user={user} />
        <AdminAutomationStatus user={user} />
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <MenuGroup id="admin-content" title="자료 관리" links={contentLinks} />
          <MenuGroup id="admin-people" title="회원·소통" links={peopleLinks} />
        </div>

        <Link to="/raah" className="mt-4 flex items-center gap-4 rounded-xl border border-wood-200 bg-gold-50 px-5 py-4 text-wood-900 hover:bg-gold-100 sm:px-6">
          <NotebookPen size={21} className="shrink-0 text-gold-800" aria-hidden="true" />
          <span className="flex-1"><strong>RAAH 목양노트</strong><span className="ml-0 block text-sm text-wood-600 sm:ml-3 sm:inline">심방·출석·목양 일정</span></span>
          <ArrowUpRight size={18} aria-hidden="true" />
        </Link>

        <details className="group mt-5 border-y border-wood-200">
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 py-3 text-sm font-semibold text-wood-700 [&::-webkit-details-marker]:hidden">
            <Wrench size={15} aria-hidden="true" /> 유지보수 도구
            <ChevronDown size={15} className="ml-auto group-open:rotate-180" aria-hidden="true" />
          </summary>
          <div className="flex flex-wrap gap-2 pb-4">
            <button type="button" onClick={refreshLatestSummary} disabled={isRefreshing} className={toolButton}>{isRefreshing ? '갱신 중…' : '홈 최신 게시물 요약 갱신'}</button>
            <button type="button" onClick={migrateSortOrder} disabled={isMigrating || migrationDone} className={toolButton}>{migrationDone ? '게시물 정렬 보정 완료' : isMigrating ? '보정 중…' : '말씀 서재·연구실 정렬 보정'}</button>
            <button type="button" onClick={() => {
              localStorage.removeItem('firestore_quota_exceeded');
              toast.success('할당량 초과 표시를 초기화했습니다. 페이지를 새로고침해 주세요.');
            }} className={toolButton}>이 기기의 할당량 초과 표시 초기화</button>
          </div>
        </details>
      </div>
    </div>
  );
}
