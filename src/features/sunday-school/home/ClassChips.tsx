import React from 'react';
import StorybooksLink from './StorybooksLink';
import type { SchoolClass } from '../types';
import type { ClassFilter } from './weeklyMaterials';

export default function ClassChips({
  classes,
  value,
  onChange,
  ownClassOnly = false,
  canViewStorybooks,
  previewDate,
}: {
  classes: SchoolClass[];
  ownClassOnly?: boolean;
  canViewStorybooks: boolean;
  previewDate: string | null;
  value: ClassFilter;
  onChange: (next: ClassFilter) => void;
}) {
  const visible = classes.filter((item) => item.isVisible).sort((a, b) => a.order - b.order);
  const selected = visible.find((item) => item.id === value);
  return (
    <section id="school-class-picker" tabIndex={-1} className="scroll-mt-44 bg-white pt-4 lg:scroll-mt-24" data-next-tour="school-classes">
      <div className="school-frame">
        {!ownClassOnly && (
          <div className="flex flex-wrap items-center justify-between border-b border-slate-200 sm:justify-start sm:gap-2" role="group" aria-label="반 선택">
            <button type="button" onClick={() => onChange('all')} className="school-tab min-w-11" aria-pressed={value === 'all'}>
              전체
            </button>
            {visible.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onChange(item.id)}
                className="school-tab min-w-11"
                aria-pressed={value === item.id}
              >
                {item.name}
              </button>
            ))}
          </div>
        )}
        {selected && (
          <div className={`rounded-xl border border-emerald-100 bg-white px-4 py-3 sm:flex sm:flex-wrap sm:items-center sm:gap-x-5 sm:gap-y-2 ${ownClassOnly ? '' : 'mt-3'}`}>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-black text-emerald-950">{selected.name}</h2>
              <span className="text-sm font-bold text-slate-600">{selected.ageRule}</span>
              {selected.mode === 'parent' && (
                <span className="rounded-full bg-white px-3 py-1 text-xs font-black text-amber-800 ring-1 ring-amber-200">
                  부모와 함께하는 반
                </span>
              )}
            </div>
            <p className="mt-1 text-sm font-bold leading-6 text-emerald-950 sm:mt-0">
              {selected.verseText}
              <span className="ml-2 text-sm text-slate-600">({selected.verseRef})</span>
            </p>
            <p className="mt-1 text-sm font-bold text-slate-600 sm:mt-0">장소 · {selected.room}</p>
            {selected.id === 'seed' && canViewStorybooks && <StorybooksLink previewDate={previewDate} />}
          </div>
        )}
      </div>
    </section>
  );
}
