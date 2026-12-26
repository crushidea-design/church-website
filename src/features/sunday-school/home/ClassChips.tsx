import React from 'react';
import StorybooksLink from './StorybooksLink';
import type { SchoolClass } from '../types';
import { DEFAULT_CLASS_STYLE, classColor } from '../classColors';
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
  const chipClass = (active: boolean, id?: string) => {
    const color = (id ? classColor(id) : undefined) ?? DEFAULT_CLASS_STYLE;
    return `min-w-11 rounded-lg px-1.5 py-2.5 text-[13px] sm:px-4 sm:text-sm font-black transition min-h-[44px] ${active ? color.active : color.idle}`;
  };

  return (
    <section id="school-class-picker" tabIndex={-1} className="scroll-mt-44 bg-white pt-4 lg:scroll-mt-24" data-next-tour="school-classes">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {!ownClassOnly && (
          <div className="flex flex-wrap items-center justify-between gap-0.5 sm:justify-start sm:gap-2" role="group" aria-label="반 선택">
            <button type="button" onClick={() => onChange('all')} className={chipClass(value === 'all')} aria-pressed={value === 'all'}>
              전체
            </button>
            {visible.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onChange(item.id)}
                className={chipClass(value === item.id, item.id)}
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
