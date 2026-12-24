import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';

export interface HighlightEntry {
  id: string;
  icon: React.ReactNode;
  label: string;
  summary?: string;
  badge?: { text: string; tone: 'amber' | 'emerald' | 'sky' | 'rose' };
  tourTarget?: string;
  content: React.ReactNode;
}

interface Props {
  entries: HighlightEntry[];
  compact?: boolean;
  /** Tailwind classes for the band background. */
  themeBg?: string;
  /** Search-param key used to remember which entry is open. */
  paramKey?: string;
  defaultEntryId?: string;
  /** Tailwind class for the highlight ring color when a tile is active. */
  activeRing?: string;
}

const TONE_CLASS: Record<NonNullable<HighlightEntry['badge']>['tone'], string> = {
  amber: 'bg-amber-100 text-amber-800 border-amber-200',
  emerald: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  sky: 'bg-sky-100 text-sky-800 border-sky-200',
  rose: 'bg-rose-100 text-rose-800 border-rose-200',
};

/**
 * Slim row of entry tiles ("highlight band"). Tiles are collapsed by default;
 * clicking expands the entry's content inline below the band. State is tracked
 * via a URL parameter (default `highlight`) so back/forward navigation works.
 */
export default function NextGenerationHighlightBand({
  entries,
  compact = false,
  themeBg = 'bg-white',
  paramKey = 'highlight',
  defaultEntryId,
  activeRing = 'border-emerald-400 bg-emerald-50',
}: Props) {
  const [searchParams, setSearchParams] = useSearchParams();
  const focus = searchParams.get(paramKey) ?? defaultEntryId;
  const activeEntry = entries.find((entry) => entry.id === focus);

  const toggle = (id: string) => {
    const next = new URLSearchParams(searchParams);
    if (focus === id && defaultEntryId) next.set(paramKey, 'none');
    else if (focus === id) next.delete(paramKey);
    else next.set(paramKey, id);
    setSearchParams(next, { replace: true });
  };

  const cols = entries.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2';

  return (
    <section className={themeBg}>
      <div className={`mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 ${compact ? 'pt-2' : 'py-6'}`}>
        <div className={compact ? 'flex items-center gap-x-1 sm:gap-x-5' : `grid grid-cols-1 gap-3 ${cols}`}>
          {entries.map((entry) => {
            const isActive = focus === entry.id;
            if (compact) {
              return (
                <button key={entry.id} type="button" onClick={() => toggle(entry.id)} aria-expanded={isActive}
                  title={entry.summary}
                  className={`flex min-h-11 flex-auto items-center justify-center gap-1 rounded-lg px-1 text-[13px] font-bold sm:flex-none sm:gap-2 sm:px-2 sm:text-sm ${isActive
                    ? 'bg-emerald-50 text-emerald-800' : 'text-slate-600 hover:bg-slate-50'}`}>
                  <span className="hidden text-emerald-700 sm:block" aria-hidden="true">{entry.icon}</span>
                  {entry.label}
                  <ChevronDown size={15} aria-hidden="true" className={`shrink-0 text-slate-500 ${isActive ? 'rotate-180' : ''}`} />
                </button>
              );
            }
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => toggle(entry.id)}
                aria-expanded={isActive}
                className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-left shadow-sm transition hover:shadow ${
                  isActive ? activeRing : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-emerald-700 sm:h-10 sm:w-10">
                  {entry.icon}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-lg font-black text-emerald-950 sm:text-base">{entry.label}</div>
                  {entry.summary && (
                    <div className="mt-1 truncate text-sm font-medium text-slate-500 sm:text-[13px]">{entry.summary}</div>
                  )}
                </div>
                {entry.badge && (
                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-bold ${TONE_CLASS[entry.badge.tone]}`}
                  >
                    {entry.badge.text}
                  </span>
                )}
                <ChevronDown
                  size={16}
                  className={`shrink-0 text-slate-400 transition-transform ${isActive ? 'rotate-180' : ''}`}
                />
              </button>
            );
          })}
        </div>

        {activeEntry && (
          <div
            className="mt-4 scroll-mt-44 animate-in fade-in slide-in-from-top-1 duration-200 sm:scroll-mt-24"
            data-next-tour={activeEntry.tourTarget}
          >
            {activeEntry.content}
          </div>
        )}
      </div>
    </section>
  );
}
