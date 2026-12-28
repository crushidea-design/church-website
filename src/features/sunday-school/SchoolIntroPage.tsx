// Intro page for the 2027 Sunday school. Replaces the old pillar/gallery
// intro; copy lives in intro/content.ts. Reuses the original lightbox pattern.
import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronDown, ChevronLeft, ChevronRight, Clock, Leaf, MapPin, Sprout, TreeDeciduous, Trees, X } from 'lucide-react';
import { useIntroCatalog } from './api';
import { SCHOOL_NAME, useSchoolIdentity } from './identity';
import {
  INTRO_CURRICULUM,
  INTRO_HERO,
  INTRO_LOOKBACK,
  INTRO_MOTTO,
  INTRO_PRINCIPLES,
  INTRO_SCHEDULE,
  INTRO_TERMS,
} from './intro/content';
import { Link, useLocation } from 'react-router-dom';
import type { IntroGalleryImage } from './intro/content';
import SchoolIntroIllustration from './intro/SchoolIntroIllustration';
import { useNextGenerationAuth } from '../../lib/nextGenerationAuth';
import { prepareSchoolLink } from './home/publicMaterials';

const CLASS_ICONS: Record<string, React.ComponentType<{ size?: number; className?: string }>> = {
  seed: Sprout,
  jaram: Leaf,
  seum: TreeDeciduous,
  didim: Trees,
};

const formatTermDate = (key: string) => {
  const [, month, day] = key.split('-').map(Number);
  return `${month}/${day}`;
};

export default function SchoolIntroPage() {
  const { hash, key } = useLocation();
  const { user, loading } = useNextGenerationAuth();
  const libraryLink = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (loading || hash || !libraryLink.current) return;
    return prepareSchoolLink(libraryLink.current, !user, () => {
      void import('./SchoolLibraryPage').catch(() => {});
    });
  }, [user, loading, hash]);
  const catalog = useIntroCatalog();
  const { identity } = useSchoolIdentity();
  const classes = catalog.classes.filter((item) => item.isVisible).sort((a, b) => a.order - b.order);
  const [lightbox, setLightbox] = useState<IntroGalleryImage[] | null>(null);
  const [index, setIndex] = useState(0);

  // The preview gate can mount this page after the browser's initial fragment scroll.
  useEffect(() => {
    if (hash !== '#school-classes' && hash !== '#school-schedule') return;
    const heading = document.getElementById(hash.slice(1));
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView();
  }, [hash, key]);

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLightbox(null);
      if (event.key === 'ArrowLeft') setIndex((i) => (i - 1 + lightbox.length) % lightbox.length);
      if (event.key === 'ArrowRight') setIndex((i) => (i + 1) % lightbox.length);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [lightbox]);

  const sectionTitle = 'text-xl font-black tracking-tight text-emerald-950 sm:text-2xl';
  const shortcutClass = 'inline-flex min-h-11 items-center justify-center gap-1.5 text-sm min-[360px]:text-[0.9375rem] sm:text-sm font-bold text-emerald-800 hover:underline underline-offset-4';

  return (
    <main className="school-frame pb-12">
      <section className="grid items-center gap-6 border-b border-slate-200 py-7 md:grid-cols-[1.12fr_1fr] md:gap-10 md:py-10">
        <div>
          <p className="mb-2 text-xs font-bold tracking-[0.13em] text-emerald-700 uppercase">{SCHOOL_NAME.en}</p>
          <h1 className="text-3xl leading-tight font-black tracking-tight text-emerald-950 sm:text-[2.6rem]">{SCHOOL_NAME.ko}</h1>
          <p className="mt-4 text-base font-bold leading-relaxed text-emerald-800 sm:text-lg">
            “{identity.motto}” <span className="inline-block text-sm font-medium text-slate-600">({identity.verseRef})</span>
          </p>
          <p className="mt-2 text-base leading-7 text-slate-700">{INTRO_HERO.lead}</p>
          <nav aria-label="주일학교 방문 안내" className="mt-4 grid grid-cols-2 items-center gap-1 sm:mt-5 sm:flex sm:flex-wrap sm:gap-x-5">
            <Link ref={libraryLink} to="/next/school" className="col-span-2 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 text-base sm:text-sm font-bold text-white hover:bg-emerald-800 sm:w-auto">
              주일학교 자료 보기 <ArrowRight size={16} aria-hidden="true" />
            </Link>
            <a href="#school-classes" className={shortcutClass}><MapPin size={16} aria-hidden="true" /> 우리 아이 반·장소</a>
            <a href="#school-schedule" className={shortcutClass}><Clock size={16} aria-hidden="true" /> 주일 시간표</a>
          </nav>
        </div>
        <SchoolIntroIllustration />
      </section>

      <div className="grid gap-9 py-8 lg:grid-cols-[1.12fr_1fr] lg:gap-10 lg:py-10">
        <section className="min-w-0">
          <h2 id="school-classes" tabIndex={-1} className={`${sectionTitle} scroll-mt-44 lg:scroll-mt-24`}>반 소개</h2>
          <div className="mt-4 divide-y divide-slate-100 border-t border-slate-200">
            {classes.map(item => {
              const Icon = CLASS_ICONS[item.id] ?? Sprout;
              return (
                <details key={item.id} className="group">
                  <summary className="flex min-h-20 cursor-pointer list-none items-center gap-3 py-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-emerald-50 text-emerald-700"><Icon size={21} /></span>
                    <span className="flex-1">
                      <span className="block font-black text-emerald-950">{item.name}</span>
                      <span className="block text-sm leading-5 text-slate-600">{item.ageRule}{item.mode === 'parent' && ' · 부모와 함께'}</span>
                    </span>
                    <span className="max-w-[37%] text-right text-sm font-bold text-emerald-800">{item.room}</span>
                    <ChevronDown aria-hidden="true" size={16} className="shrink-0 text-slate-500 group-open:rotate-180" />
                  </summary>
                  <p className="pb-4 pl-[3.25rem] text-sm leading-6 text-slate-700">{item.verseText} ({item.verseRef})</p>
                </details>
              );
            })}
          </div>
        </section>
        <section className="min-w-0">
          <h2 id="school-schedule" tabIndex={-1} className={`${sectionTitle} scroll-mt-44 lg:scroll-mt-24`}>주일 시간표</h2>
          <ol className="mt-4 divide-y divide-slate-100 border-t border-slate-200">
            {INTRO_SCHEDULE.map(row => (
              <li key={row.time} className="flex min-h-12 items-baseline gap-4 py-3">
                <time className="w-14 shrink-0 font-bold text-emerald-700 tabular-nums">{row.time}</time>
                <span className="font-bold text-emerald-950">{row.title}
                  {row.detail && <span className="block text-sm font-medium text-slate-600 sm:ml-3 sm:inline">{row.detail}</span>}
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>
      <section aria-label="교육 안내" className="border-b border-slate-200">
        <details className="group border-t border-slate-200">
          <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-3 py-4 text-lg font-bold text-emerald-950">
            학기제<ChevronDown aria-hidden="true" size={19} className="shrink-0 text-emerald-700 group-open:rotate-180" />
          </summary>
          <div className="pb-7">
            <p className="mt-3 text-lg font-black text-emerald-700">{INTRO_TERMS.summary}</p>
            <p className="mt-3 leading-8 text-slate-700">{INTRO_TERMS.body}</p>
            <ul className="mt-6 grid gap-2 sm:grid-cols-2">
              {catalog.terms.map((term) => (
                <li
                  key={term.id}
                  className={`flex items-center justify-between rounded-lg px-4 py-3 text-sm font-black ${
                    term.kind === 'vacation' ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-900'
                  }`}
                >
                  <span>{term.name}</span>
                  <span className="font-bold opacity-80">
                    {formatTermDate(term.startDate)} ~ {formatTermDate(term.endDate)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </details>
        <details className="group border-t border-slate-200">
          <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-3 py-4 text-lg font-bold text-emerald-950">
            교재<ChevronDown aria-hidden="true" size={19} className="shrink-0 text-emerald-700 group-open:rotate-180" />
          </summary>
          <div className="pb-7">
            <p className="mt-3 text-xl font-black text-emerald-950">
              {INTRO_CURRICULUM.title} <span className="text-base text-slate-600">'{INTRO_CURRICULUM.subtitle}'</span>
            </p>
            <p className="mt-2 font-bold leading-7 text-slate-700">{INTRO_CURRICULUM.firstQuestion}</p>
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              {INTRO_CURRICULUM.years.map((year) => (
                <div key={year.label} className="rounded-xl bg-white p-5 border border-slate-200">
                  <h3 className="text-lg font-black text-emerald-950">{year.label}</h3>
                  <p className="mt-1 text-sm font-black text-emerald-700">{year.range}</p>
                  <p className="mt-2 leading-7 text-slate-700">{year.topics}</p>
                </div>
              ))}
            </div>
          </div>
        </details>
        <details className="group border-t border-slate-200">
          <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-3 py-4 text-lg font-bold text-emerald-950">
            네 가지 원칙<ChevronDown aria-hidden="true" size={19} className="shrink-0 text-emerald-700 group-open:rotate-180" />
          </summary>
          <div className="pb-7">
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              {INTRO_PRINCIPLES.map((item, i) => (
                <div key={item.title} className="rounded-xl border border-slate-200 bg-white p-5">
                  <p className="text-sm font-black text-emerald-700">원칙 {i + 1}</p>
                  <h3 className="mt-1 text-xl font-black text-emerald-950">{item.title}</h3>
                  <p className="mt-2 leading-7 text-slate-700">{item.body}</p>
                  {(() => {
                    const group = INTRO_LOOKBACK.find((g) => g.key === item.gallery);
                    if (!group) return null;
                    return (
                      <div className="mt-4">
                        <p className="text-xs font-black text-slate-500">실제 자료 · {group.title}</p>
                        <div className="mt-2 grid grid-cols-3 gap-2">
                          {group.gallery.slice(0, 3).map((image, idx) => (
                            <button
                              key={image.src}
                              type="button"
                              onClick={() => {
                                setLightbox(group.gallery);
                                setIndex(idx);
                              }}
                              className="overflow-hidden rounded-lg border border-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
                              aria-label={`${image.alt} 크게 보기`}
                            >
                              <img src={image.src} alt={image.alt} loading="lazy" className="aspect-[4/3] w-full object-cover" />
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              ))}
            </div>
          </div>
        </details>
        <details className="group border-t border-slate-200">
          <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-3 py-4 text-lg font-bold text-emerald-950">
            {INTRO_MOTTO.heading}<ChevronDown aria-hidden="true" size={19} className="shrink-0 text-emerald-700 group-open:rotate-180" />
          </summary>
          <div className="pb-7">
            <p className="mt-4 text-lg font-bold leading-8 text-emerald-950">{INTRO_MOTTO.verse}</p>
            <div className="mt-8 rounded-2xl bg-white p-5 border border-slate-200 sm:p-8">
              <p className="text-center text-xl font-black text-emerald-900">{INTRO_MOTTO.command}</p>
              <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
                {INTRO_MOTTO.steps.map((step, i) => (
                  <div key={step.classId} className="relative rounded-xl bg-emerald-50 p-4 text-center">
                    <p className="text-xs font-black text-emerald-700">{i + 1}</p>
                    <p className="mt-1 text-lg font-black text-emerald-950">{step.name}</p>
                    <p className="mt-1 text-sm font-bold text-slate-600">{step.phrase}</p>
                  </div>
                ))}
              </div>
              <p className="mt-4 text-center text-xl font-black text-emerald-700">{INTRO_MOTTO.result}</p>
            </div>
            <div className="mt-6 space-y-2 leading-7 text-slate-700">
              {INTRO_MOTTO.explanation.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          </div>
        </details>
        <details className="group border-t border-slate-200">
          <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-3 py-4 text-lg font-bold text-emerald-950">
            지난 교육 돌아보기 (2025–26 유초등부)<ChevronDown aria-hidden="true" size={19} className="shrink-0 text-emerald-700 group-open:rotate-180" />
          </summary>
          <div className="pb-7">
            <div className="mt-6 grid gap-6 md:grid-cols-3">
              {INTRO_LOOKBACK.map((group) => (
                <div key={group.title}>
                  <button
                    type="button"
                    onClick={() => {
                      setLightbox(group.gallery);
                      setIndex(0);
                    }}
                    className="block w-full overflow-hidden rounded-lg border border-slate-200 shadow-sm"
                    aria-label={`${group.title} 사진 보기`}
                  >
                    <img src={group.gallery[0].src} alt={group.gallery[0].alt} loading="lazy" className="h-48 w-full object-cover" />
                  </button>
                  <h3 className="mt-3 font-black text-emerald-950">{group.title}</h3>
                  <p className="mt-1 text-sm leading-6 text-slate-600">{group.caption}</p>
                </div>
              ))}
            </div>
          </div>
        </details>
      </section>

      {lightbox && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 px-4 py-8" onClick={() => setLightbox(null)}>
          <div className="relative flex w-full max-w-4xl flex-col items-center" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setLightbox(null)}
              className="absolute -top-10 right-0 flex h-9 w-9 items-center justify-center rounded-lg bg-white/10 text-white transition hover:bg-white/25"
              aria-label="닫기"
            >
              <X size={20} />
            </button>
            <div className="relative flex h-[70vh] w-full items-center justify-center">
              <img
                key={lightbox[index].src}
                src={lightbox[index].src}
                alt={lightbox[index].alt}
                className="h-full w-full rounded-lg object-contain shadow-2xl"
              />
              {lightbox.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => setIndex((i) => (i - 1 + lightbox.length) % lightbox.length)}
                    className="absolute left-0 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg bg-black/40 text-white transition hover:bg-black/60"
                    aria-label="이전 사진"
                  >
                    <ChevronLeft size={24} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIndex((i) => (i + 1) % lightbox.length)}
                    className="absolute right-0 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg bg-black/40 text-white transition hover:bg-black/60"
                    aria-label="다음 사진"
                  >
                    <ChevronRight size={24} />
                  </button>
                </>
              )}
            </div>
            <p className="mt-3 text-sm font-bold text-white/80">
              {index + 1} / {lightbox.length}
            </p>
          </div>
        </div>
      )}
    </main>
  );
}
