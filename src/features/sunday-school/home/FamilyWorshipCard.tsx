import { useEffect, useRef, useState } from 'react';
import { BookOpen, ChevronRight, Download, HouseHeart } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { BIBLE_BOOK_SPOTS } from '../../../lib/bibleReadingLayout';
import { NEXT_GENERATION_PATH } from '../../../lib/nextGenerationResources';
import type { NextGenerationPost } from '../../next-generation/sharedConstants';

// The publisher writes the sermon title and reference as '"제목" 삼상 7:3-14'.
// Leave unfamiliar references intact, including passages spanning two chapters.
function worshipText(sheet: NextGenerationPost) {
  const parts = sheet.content?.trim().match(/^["“](.+)["”]\s+(.+)$/u);
  if (!parts) return { title: sheet.title, passage: '' };
  const [, title, reference] = parts;
  const verse = reference.match(/^([가-힣0-9]+)\s+(\d+):(\d+)(?:[-–~](\d+))?$/u);
  if (!verse) return { title, passage: reference };
  const [, book, chapter, start, end] = verse;
  const name = BIBLE_BOOK_SPOTS.find(item => item.abbr === book)?.name ?? book;
  return { title, passage: name + ' ' + chapter + '장 ' + start + (end ? '–' + end : '') + '절' };
}

export default function FamilyWorshipCard({ sheet, sunday, archive }: {
  sheet?: NextGenerationPost;
  sunday: string;
  archive: boolean;
}) {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  params.set('resource', 'family_worship');
  params.delete('topic');
  if (archive) params.set('archive', '1');
  else params.delete('archive');

  const [status, setStatus] = useState<'idle' | 'saving' | 'failed'>('idle');
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const week = sheet?.nextGenerationWeekKey ?? sunday;
  const [year, month, day] = week.split('-').map(Number);
  const text = sheet && worshipText(sheet);
  const download = async () => {
    if (!sheet || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setStatus('saving');
    try {
      const { downloadWorshipPdf } = await import('./worshipDownload');
      await downloadWorshipPdf(sheet.id, week, controller.signal);
      if (!controller.signal.aborted) setStatus('idle');
    } catch {
      if (!controller.signal.aborted) setStatus('failed');
    } finally {
      request.current = null;
    }
  };

  return (
    <section id="school-worship" tabIndex={-1} aria-labelledby="school-worship-title" className="school-frame scroll-mt-44 pt-4 lg:scroll-mt-24">
      <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 pb-4 pt-2 text-emerald-950 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          <h2 id="school-worship-title" className="flex min-h-11 items-center gap-2 font-extrabold tracking-tight">
            <HouseHeart aria-hidden="true" size={19} className="shrink-0 text-emerald-700" />
            {week === sunday ? '이번 주 가정예배지' : '최근 가정예배지'}
          </h2>
          <Link to={{ search: '?' + params.toString(), hash: '#school-library' }}
            className="inline-flex min-h-11 items-center text-sm font-semibold text-emerald-800 hover:underline">
            지난 예배지<ChevronRight aria-hidden="true" size={16} />
          </Link>
        </div>
        {sheet ? (
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="min-w-0">
              <h3 className="break-keep text-xl font-black leading-snug tracking-tight [overflow-wrap:anywhere]">{text?.title}</h3>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 text-sm font-medium text-slate-700">
                <time dateTime={week}>{year + '년 ' + month + '월 ' + day + '일'}</time>
                {text?.passage && <span className="[overflow-wrap:anywhere]">{text.passage}</span>}
              </p>
            </div>
            <div className="flex shrink-0 gap-2 text-sm font-bold">
              <Link to={NEXT_GENERATION_PATH + '/post/' + encodeURIComponent(sheet.id)}
                state={{ nextGenerationBackPath: location.pathname + location.search }}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-2 text-white hover:bg-emerald-800 md:flex-none md:px-5">
                <BookOpen size={17} aria-hidden="true" />예배지 열기
              </Link>
              {sheet.attachmentCount !== 0 && (
                <button type="button" onClick={download} disabled={status === 'saving'}
                  className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-white px-2 text-emerald-800 hover:bg-emerald-50 disabled:opacity-70 md:flex-none md:px-5">
                  <Download size={17} aria-hidden="true" />{status === 'saving' ? '저장 중…' : '다운로드'}
                </button>
              )}
            </div>
          </div>
        ) : <p className="text-sm text-slate-700">이번 주 예배지가 올라오면 여기에 표시됩니다.</p>}
        {status === 'failed' && (
          <p role="alert" className="mt-2 text-sm text-rose-800">PDF를 저장하지 못했어요. “예배지 열기”에서 첨부 자료를 확인해 주세요.</p>
        )}
      </div>
    </section>
  );
}
