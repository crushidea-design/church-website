import React, { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../../../lib/auth';
import SundaySchoolPrivatePostsSection from './SundaySchoolPrivatePostsSection';
import {
  fetchPostsForInventory,
  setSundaySchool2027Flag,
} from '../api';
import type { SundaySchoolCatalog } from '../api';
import { useSundaySchool2027Flag } from '../flags';
import { useSchoolDay } from '../home/useSchoolDay';
import { useNextGenerationCms } from '../../../lib/nextGenerationCms';
import { getNextGenerationTopicLabel } from '../../../lib/nextGenerationTopics';
import { buildPreservationInventory, hasPosts } from './transition';
import type { PreservationInventory } from './transition';
import { cardClass, dangerButtonClass, primaryButtonClass, subtleButtonClass } from './ui';

const CHECKLIST = [
  '1. 백업: Firestore 내보내기를 먼저 해 둡니다.',
  '2. 보존 점검: 아래 "점검하기"로 탭별·주제별 게시물 수를 확인합니다.',
  '3. 주차와 자료를 대조한 뒤 승인한 글만 선택해 공개합니다.',
  '4. 주일학교 화면을 켭니다.',
  '5. 모바일에서 메뉴, 주일학교 홈, 이용 안내를 확인합니다.',
  '6. 되돌릴 때는 화면을 끄고 아래 공개 기록에서 해당 글을 다시 비공개로 바꿉니다.',
];

function errorMessage(error: unknown, fallback: string) {
  const code = (error as { code?: string } | null)?.code;
  if (code === 'permission-denied') return '권한이 없습니다. 사이트 관리자 계정으로 로그인했는지 확인해 주세요.';
  return fallback;
}

export default function SundaySchoolTransitionSection({ catalog }: { catalog: SundaySchoolCatalog }) {
  const flag = useSundaySchool2027Flag();
  const { today } = useSchoolDay();
  const { tabs, topics } = useNextGenerationCms();

  const { user, role } = useAuth();
  const [inventory, setInventory] = useState<PreservationInventory | null>(null);
  const [inventoryNote, setInventoryNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<'inventory' | 'publish' | 'flag' | null>(null);
  const [result, setResult] = useState<string | null>(null);

  const tabName = (id: string) => tabs.find((tab) => (tab.slug || tab.id) === id)?.name ?? id;

  const handleInventory = async () => {
    setBusy('inventory');
    setInventory(null);
    setResult(null);
    setInventoryNote(null);
    try {
      const fetched = await fetchPostsForInventory();
      setInventory(buildPreservationInventory(fetched.published, fetched.unpublished, topics));
      if (fetched.truncated) setInventoryNote('게시물이 많아 일부만 집계되었을 수 있습니다. (조회 한도 도달)');
    } catch (error) {
      console.error('Failed to build preservation inventory', error);
      setResult(errorMessage(error, '보존 점검에 실패했습니다. 잠시 후 다시 시도해 주세요.'));
    } finally {
      setBusy(null);
    }
  };

  const handleFlag = async (enabled: boolean) => {
    if (enabled && today < '2027-01-03' &&
      !window.confirm('오늘은 한국시간 ' + today + '입니다. 개강 예정일인 2027년 1월 3일 전에 성도용 화면을 공개하기로 승인받으셨나요?')) return;
    const message = enabled
      ? '주일학교 화면을 켭니다. 성도에게 보이는 메뉴가 "주일학교"로 바뀌고, /next/elementary 주소는 새 주일학교 화면으로 이동합니다. 진행할까요?'
      : '주일학교 화면을 끕니다. 메뉴와 화면이 기존 유초등부로 돌아갑니다. 공개한 자료는 계속 공개됩니다. 진행할까요?';
    if (!window.confirm(message)) return;
    setBusy('flag');
    setResult(null);
    try {
      await setSundaySchool2027Flag(enabled);
      setResult(enabled ? '주일학교 화면을 켰습니다.' : '주일학교 화면을 껐습니다.');
    } catch (error) {
      console.error('Failed to update sunday school flag', error);
      setResult(errorMessage(error, '화면 전환에 실패했습니다. 잠시 후 다시 시도해 주세요.'));
    } finally {
      setBusy(null);
    }
  };

  const countLabel = (row: { published: number; private: number }) => (
    <>
      <td className="p-1.5 text-right">{row.published}</td>
      <td className="p-1.5 text-right">{row.private}</td>
    </>
  );

  return (
    <div className={cardClass}>
      <h3 className="text-lg font-bold text-wood-900">전환 준비</h3>
      <p className="mt-1 text-xs font-bold text-wood-500">
        개강에 맞춰 주일학교 화면으로 바꾸는 단계입니다. 화면을 끄면 언제든 기존 화면으로 돌아갑니다.
      </p>

      <h4 className="mt-4 text-sm font-bold text-wood-800">상태</h4>
      <ul className="mt-2 grid gap-2 md:grid-cols-3">
        <li className="flex items-center justify-between rounded-lg border border-wood-200 px-3 py-2 text-sm">
          <span className="font-bold text-wood-800">주일학교 화면</span>
          {flag.loading ? (
            <span className="text-xs text-wood-500">확인 중...</span>
          ) : flag.enabled ? (
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">켜짐</span>
          ) : (
            <span className="rounded-full bg-wood-100 px-2 py-0.5 text-xs font-bold text-wood-700">꺼짐</span>
          )}
        </li>
        <li className="flex items-center justify-between rounded-lg border border-wood-200 px-3 py-2 text-sm">
          <span className="font-bold text-wood-800">진도표</span>
          <span className="text-xs font-bold text-wood-700">{catalog.loading ? '확인 중...' : catalog.fallback.curriculum ? '기본값 사용 중' : `${catalog.curriculum.length}행`}</span>
        </li>
        <li className="flex items-center justify-between rounded-lg border border-wood-200 px-3 py-2 text-sm">
          <span className="font-bold text-wood-800">학사 일정</span>
          <span className="text-xs font-bold text-wood-700">{catalog.loading ? '확인 중...' : catalog.fallback.terms ? '기본값 사용 중' : `${catalog.terms.length}개`}</span>
        </li>
      </ul>

      <h4 className="mt-5 text-sm font-bold text-wood-800">보존 점검</h4>
      <p className="mt-1 text-xs font-bold text-wood-500">
        아무것도 옮기거나 지우지 않습니다. 지난 자료 탭(공과, 여름성경학교)은 메뉴에서만 빠지고 게시물은 그대로입니다.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button type="button" className={subtleButtonClass} disabled={busy !== null} onClick={() => void handleInventory()}>
          {busy === 'inventory' ? <Loader2 size={12} className="inline animate-spin" /> : null} 점검하기
        </button>
        {inventoryNote && <span className="text-xs font-bold text-amber-700">{inventoryNote}</span>}
      </div>
      {inventory && (
        <div className="mt-3 grid gap-4 lg:grid-cols-2">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[300px] text-left text-sm">
              <thead>
                <tr className="text-xs text-wood-500">
                  <th className="p-1.5">탭 (유초등부)</th>
                  <th className="p-1.5 text-right">공개</th>
                  <th className="p-1.5 text-right">비공개</th>
                </tr>
              </thead>
              <tbody>
                {inventory.tabs.map((row) => (
                  <tr key={row.id} className={`border-t border-wood-100 ${hasPosts(row) ? '' : 'text-wood-400'}`}>
                    <td className="p-1.5 font-bold">
                      {tabName(row.id)}
                      {row.archived && <span className="ml-1 rounded-full bg-wood-100 px-1.5 py-0.5 text-[10px] text-wood-600">지난 자료</span>}
                    </td>
                    {countLabel(row)}
                  </tr>
                ))}
                <tr className="border-t border-wood-300 font-bold">
                  <td className="p-1.5">합계</td>
                  {countLabel(inventory.total)}
                </tr>
              </tbody>
            </table>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[300px] text-left text-sm">
              <thead>
                <tr className="text-xs text-wood-500">
                  <th className="p-1.5">주제 (강의원고·반별 자료·공과·가이드·칼럼)</th>
                  <th className="p-1.5 text-right">공개</th>
                  <th className="p-1.5 text-right">비공개</th>
                </tr>
              </thead>
              <tbody>
                {inventory.topics.map((row) => (
                  <tr key={row.id} className={`border-t border-wood-100 ${hasPosts(row) ? '' : 'text-wood-400'}`}>
                    <td className="p-1.5 font-bold">{row.id === 'unassigned' || topics.some(topic => topic.id === row.id)
                      ? getNextGenerationTopicLabel(row.id, topics) : row.id}</td>
                    {countLabel(row)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <h4 className="mt-5 text-sm font-bold text-wood-800">전환 실행</h4>
      <ul className="mt-2 list-inside list-disc space-y-0.5 text-xs font-bold text-wood-600">
        {CHECKLIST.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      {role === 'admin' && user && (
        <SundaySchoolPrivatePostsSection
          key={user.uid}
          uid={user.uid}
          disabled={busy !== null}
          onBusyChange={(value) => setBusy(value ? 'publish' : null)}
          onUpdate={() => { setInventory(null); setInventoryNote(null); setResult(null); }}
        />
      )}
      <h4 className="mt-5 text-sm font-bold text-wood-800">성도용 화면 전환</h4>
      {!flag.enabled && today < '2027-01-03' && <p className="mt-2 text-sm font-bold text-amber-900">
        2027년 1월 3일 개강 예정입니다. 지금 켜면 바로 성도에게 공개됩니다.
      </p>}
      {!flag.enabled && !catalog.loading && catalog.usingFallback && <p className="mt-2 text-sm font-bold text-amber-900">
        기본값을 사용하는 항목이 있습니다. 화면을 켜기 전에 학사 일정·진도표·반의 저장 상태를 확인하세요.
      </p>}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={primaryButtonClass}
          disabled={role !== 'admin' || busy !== null || flag.loading || flag.enabled}
          onClick={() => void handleFlag(true)}
        >
          주일학교 화면 켜기
        </button>
        <button
          type="button"
          className={dangerButtonClass}
          disabled={role !== 'admin' || busy !== null || flag.loading || !flag.enabled}
          onClick={() => void handleFlag(false)}
        >
          주일학교 화면 끄기
        </button>
      </div>
      <p className="mt-2 text-xs font-bold text-wood-500">
        화면을 꺼도 공개한 글은 자료실에 남습니다. 공개 기록에서 글별로 비공개 전환 여부를 확인하세요.
      </p>
      {result && <p role="status" className="mt-2 text-xs font-bold text-wood-800">{result}</p>}
    </div>
  );
}
