import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  fetchUnpublishedPreparationPosts, publishPreparationPosts, undoPreparationPublication,
  type PreparationPostSummary, type PublicationReceipt,
} from '../api';
import { useNextGenerationCms } from '../../../lib/nextGenerationCms';
import { getNextGenerationTopicLabel } from '../../../lib/nextGenerationTopics';
import { useSchoolDay } from '../home/useSchoolDay';
import { isSchoolTransitionPost, preparationHold } from './transition';
import { dangerButtonClass, inputClass, primaryButtonClass, subtleButtonClass } from './ui';

type DraftPage = Awaited<ReturnType<typeof fetchUnpublishedPreparationPosts>>;

function readReceipts(key: string): PublicationReceipt[] {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) || '[]');
    return Array.isArray(saved) ? saved.filter((item) =>
      item && typeof item.id === 'string' && typeof item.title === 'string' &&
      typeof item.weekKey === 'string' && typeof item.tabSlug === 'string' &&
      Number.isSafeInteger(item.publishedAt)) : [];
  } catch {
    return [];
  }
}

export default function SundaySchoolPrivatePostsSection({ uid, disabled, onBusyChange, onUpdate }: {
  uid: string;
  disabled: boolean;
  onBusyChange: (busy: boolean) => void;
  onUpdate: () => void;
}) {
  const { tabs, topics } = useNextGenerationCms();
  const storageKey = 'school-publication:' + uid;
  const [receipts, setReceipts] = useState(() => readReceipts(storageKey));
  const [storageError, setStorageError] = useState(false);
  const [page, setPage] = useState<DraftPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [result, setResult] = useState('');
  const [week, setWeek] = useState('');
  const [tab, setTab] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [failures, setFailures] = useState(() => new Map<string, string>());
  const { today } = useSchoolDay();
  const busy = loading || disabled;

  useEffect(() => {
    let active = true;
    fetchUnpublishedPreparationPosts().then((data) => {
      if (active) setPage(data);
    }).catch(() => {
      if (active) setError('비공개 자료를 불러오지 못했습니다.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  const load = async (append = false) => {
    setLoading(true);
    setError('');
    try {
      const next = await fetchUnpublishedPreparationPosts(append ? page?.cursor : undefined);
      const earlier = append && page ? page.posts : [];
      setPage({ ...next, posts: [...new Map([...earlier, ...next.posts].map(p => [p.id, p])).values()] });
      if (!append) { setSelected([]); setWeek(''); setTab(''); setFailures(new Map()); }
    } catch {
      setError('목록을 갱신하지 못했습니다. 새로고침을 눌러 주세요.');
    } finally {
      setLoading(false);
    }
  };

  // Keep only published summaries in this admin's tab. Never persist draft contents.
  const remember = (updated: PublicationReceipt[]) => {
    setReceipts(updated);
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(updated));
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  };

  const posts = page?.posts ?? [];
  const school = posts.filter(isSchoolTransitionPost);
  const others = posts.filter(p => !isSchoolTransitionPost(p));
  const weeks = [...new Set(school.map(p => p.weekKey || 'none'))].sort().reverse();
  const tabIds = [...new Set(school.map(p => p.tabSlug))];
  const shown = school.filter(p => (!week || week === (p.weekKey || 'none')) && (!tab || tab === p.tabSlug));
  const chosen = shown.filter(p => selected.includes(p.id) && !preparationHold(p, today));
  const tabName = (slug: string) => tabs.find(t => (t.slug || t.id) === slug)?.name ?? slug;
  const describePost = (p: PreparationPostSummary | PublicationReceipt) =>
    [p.weekKey || '주차 없음', tabName(p.tabSlug), p.title || '(제목 없음)'].join(' · ');

  const publish = async () => {
    if (busy || error || !chosen.length) return;
    const summary = chosen.map(describePost).join('\n');
    const family = chosen.filter(p => p.tabSlug === 'family_worship');
    if (family.length && !window.confirm(family.map(describePost).join('\n') +
      '\n\n해당 주일의 말씀 선포와 예배지 PDF, 찬송 링크 검수를 마치셨나요?')) return;
    if (!window.confirm(summary + '\n\n승인한 ' + chosen.length + '건을 공개할까요? 주일학교 화면이 꺼져 있어도 바로 열람할 수 있습니다.')) return;
    onBusyChange(true);
    setResult('선택한 자료의 공개 상태를 확인하고 있습니다.');
    let history = receipts;
    try {
      const { published, failed, failures } = await publishPreparationPosts(chosen, (receipt) => {
        history = [receipt, ...history.filter(item => item.id !== receipt.id)];
        remember(history);
      });
      const done = new Set(published.map(item => item.id));
      setPage(current => current && { ...current, posts: current.posts.filter(p => !done.has(p.id)) });
      setFailures(failures);
      setSelected(failed);
      if (failed.length === 0 && chosen.length === shown.length) {
        setWeek('');
        setTab('');
      }
      setResult(failed.length
        ? published.length + '건 공개 · ' + failed.length + '건 보류. 각 글의 보류 사유를 확인해 주세요.'
        : published.length + '건을 공개했습니다.');
      if (published.length) onUpdate();
    } finally {
      onBusyChange(false);
    }
  };

  const undo = async (receipt: PublicationReceipt) => {
    if (busy || !window.confirm(describePost(receipt) + '\n이 글 한 건을 다시 비공개로 바꿀까요?')) return;
    onBusyChange(true);
    setResult('');
    try {
      await undoPreparationPublication(receipt);
      remember(receipts.filter(item => item.id !== receipt.id));
      onUpdate();
      setResult('선택한 글 1건을 비공개로 되돌렸습니다.');
      await load();
    } catch {
      setResult('되돌리지 못했습니다. 공개 후 글이 바뀌었거나 권한이 없습니다. 게시물을 직접 확인해 주세요.');
    } finally {
      onBusyChange(false);
    }
  };

  return (
    <section className="mt-4 rounded-xl border border-wood-200 p-3 sm:p-4" aria-label="준비 자료 선택 공개">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-base font-bold text-wood-900">비공개 준비 자료 {page && (page.cursor ? '현재까지 ' : '') + school.length + '건'}</h4>
        <button type="button" className={subtleButtonClass} disabled={busy} onClick={() => void load()}>새로고침</button>
      </div>
      <p className="mt-1 text-xs leading-5 text-wood-600">승인된 글을 직접 선택하세요. 주차나 종류를 바꾸면 선택이 해제됩니다. 날짜는 한국시간 기준입니다.</p>
      <div className="my-3 grid gap-2 text-sm sm:grid-cols-2">
        <label>주일
          <select className={inputClass} value={week} disabled={busy} onChange={e => { setWeek(e.target.value); setSelected([]); }}>
            <option value="">모든 주차</option>
            {weeks.map(key => <option key={key} value={key}>{key === 'none' ? '주차 없음' : key}</option>)}
          </select>
        </label>
        <label>자료 종류
          <select className={inputClass} value={tab} disabled={busy} onChange={e => { setTab(e.target.value); setSelected([]); }}>
            <option value="">모든 종류</option>
            {tabIds.map(id => <option key={id} value={id}>{tabName(id)}</option>)}
          </select>
        </label>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!loading && !shown.length && !error && <p className="py-2 text-sm text-wood-600">
        {page?.cursor ? '불러온 목록에 해당 자료가 없습니다. 이전 자료도 확인해 주세요.' : '해당하는 비공개 주일학교 자료가 없습니다.'}
      </p>}
      {shown.map(post => {
        const hold = preparationHold(post, today);
        return (
          <div key={post.id} className="flex items-center gap-2 border-t border-wood-100 py-2 text-sm">
            <label className="flex min-h-11 min-w-0 flex-1 items-center gap-3 break-words">
              <input type="checkbox" className="h-5 w-5 shrink-0 accent-emerald-700" checked={selected.includes(post.id)}
                disabled={busy || !!error || !!hold} onChange={e => setSelected(e.target.checked
                  ? [...selected, post.id] : selected.filter(id => id !== post.id))} />
              <span className="min-w-0">
                <span className="block text-xs text-wood-600">{post.weekKey || '주차 없음'} · {tabName(post.tabSlug)}
                  {post.createdDate && ' · 작성 ' + post.createdDate}
                  {post.topicId && ' · ' + getNextGenerationTopicLabel(post.topicId, topics)}
                </span>
                <strong>{post.title || '(제목 없음)'}</strong>
                {hold && <span className="block text-xs text-amber-900">{hold}</span>}
                {failures.has(post.id) && <span className="block text-xs font-bold text-red-700">공개 보류 · {failures.get(post.id)}</span>}
              </span>
            </label>
            <Link to={'/next/post/' + post.id} className="shrink-0 py-3 text-xs underline" target="_blank" rel="noopener noreferrer" aria-label={post.title + ' 새 탭에서 검토'}>글 보기</Link>
          </div>
        );
      })}
      {others.length > 0 && <details className="my-2 text-sm">
        <summary className="cursor-pointer">다른 부서·지난 자료 등 공개 제외 {others.length}건</summary>
        {others.map(p => <Link key={p.id} target="_blank" rel="noopener noreferrer" className="block py-2 underline" to={'/next/post/' + p.id}>{describePost(p)}</Link>)}
      </details>}
      {loading && <p role="status" className="text-sm">불러오는 중입니다.</p>}
      {page?.cursor && <button type="button" className={subtleButtonClass} disabled={busy} onClick={() => void load(true)}>이전 자료 더 보기</button>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={primaryButtonClass + ' min-h-11'} disabled={busy || !!error || !chosen.length}
          onClick={() => void publish()}>선택한 {chosen.length}건 확인 후 공개</button>
        {selected.length > 0 && <button type="button" disabled={busy} className={subtleButtonClass} onClick={() => setSelected([])}>선택 해제</button>}
      </div>
      <p role="status" className="mt-2 text-sm font-bold text-wood-900">{result}</p>
      {receipts.length > 0 && (
        <div className="mt-4 border-t border-wood-200 pt-3">
          <h5 className="text-sm font-bold">이 탭에서 공개한 자료</h5>
          <p className="mt-1 text-xs text-wood-600">{storageError ? '새로고침하면 기록이 사라집니다.' : '탭을 닫으면 기록이 사라집니다.'} 공개 후 수정된 글은 여기서 되돌릴 수 없습니다.</p>
          <p className="mt-1 text-xs text-amber-900">글을 비공개로 돌려도 이미 공유한 PDF 주소는 열릴 수 있습니다. 파일 접근을 차단하려면 별도 조치가 필요합니다.</p>
          {receipts.map(item => (
            <div key={item.id} className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm">
              <div className="min-w-0 break-words">
                <p className="text-xs text-wood-600">{new Date(item.publishedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })} 공개</p>
                <Link to={'/next/post/' + item.id} target="_blank" rel="noopener noreferrer" className="underline">{describePost(item)}</Link>
              </div>
              <button type="button" disabled={busy} className={dangerButtonClass} onClick={() => void undo(item)}>비공개로 되돌리기</button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
