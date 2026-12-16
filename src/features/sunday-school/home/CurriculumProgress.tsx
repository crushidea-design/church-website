import { ChevronRight } from 'lucide-react';
import { HEIDELBERG_PART_LABELS } from '../heidelberg';
import type { HeidelbergProgress } from '../schedule';
import { formatQuestions } from './weekHero';

export default function CurriculumProgress({ progress }: { progress: HeidelbergProgress | null }) {
  if (!progress) return null;
  const label = `제${formatQuestions(progress.questions)}`;
  const total = `전체 ${progress.total}문`;
  return (
    <section className="mx-auto max-w-7xl px-3 pt-6 sm:px-6 lg:px-8">
      <div className="rounded-2xl border border-emerald-100 bg-emerald-50/40 p-4 sm:px-6 sm:py-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="text-sm font-bold text-emerald-950">2년 과정 · 하이델베르크 요리문답</h2>
          <p className="whitespace-nowrap text-sm font-medium text-slate-600 tabular-nums">
            <strong className="text-base font-black text-emerald-800">{label}</strong> / {total}
          </p>
        </div>
        <div
          className="mt-3 h-2 overflow-hidden rounded-full bg-emerald-100"
          role="progressbar"
          aria-label="하이델베르크 요리문답 진도"
          aria-valuemin={0}
          aria-valuemax={progress.total}
          aria-valuenow={progress.questions[1]}
          aria-valuetext={`${label} / ${total} (${progress.partLabel})`}
        >
          <div className="h-full rounded-full bg-emerald-700" style={{ width: `${progress.percent}%` }} />
        </div>
        <ol className="mt-3 flex items-center gap-2 text-xs font-medium text-slate-600 sm:gap-3">
          {Object.entries(HEIDELBERG_PART_LABELS).map(([part, name], index) => (
            <li key={part} className="flex items-center gap-2 sm:gap-3">
              {index > 0 && <ChevronRight aria-hidden="true" className="size-3 text-slate-400" />}
              {part === progress.part ? (
                <span aria-current="step" className="flex items-center gap-1.5 font-black text-emerald-900">
                  <span className="size-2 rounded-full bg-amber-400" />{name}
                </span>
              ) : name}
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
