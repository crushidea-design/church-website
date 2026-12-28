import React from 'react';
import { ArrowRight, Clock, MapPin } from 'lucide-react';
import { Link } from 'react-router-dom';
import { INTRO_HERO } from './content';
import { DEFAULT_SCHOOL_IDENTITY, SCHOOL_NAME, type SchoolIdentity } from './identityDefaults';
import SchoolIntroIllustration from './SchoolIntroIllustration';

// Render the same public section in next.html and in the live page.
// No Firebase initialization, account state or member data at build time.
export default function SchoolIntroHero({ art, identity = DEFAULT_SCHOOL_IDENTITY, libraryLink }: {
  art?: string;
  identity?: SchoolIdentity;
  libraryLink?: React.Ref<HTMLAnchorElement>;
}) {
  const shortcutClass = 'inline-flex min-h-11 items-center justify-center gap-1.5 text-sm min-[360px]:text-[0.9375rem] sm:text-sm font-bold text-emerald-800 hover:underline underline-offset-4';

  const buttonClass = 'col-span-2 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 text-base sm:text-sm font-bold text-white hover:bg-emerald-800 sm:w-auto';
  const buttonLabel = <>주일학교 자료 보기 <ArrowRight size={16} aria-hidden="true" /></>;
  return (
    <section className="grid items-center gap-6 border-b border-slate-200 py-7 md:grid-cols-[1.12fr_1fr] md:gap-10 md:py-10">
      <div>
        <p className="mb-2 text-xs font-bold tracking-[0.13em] text-emerald-700 uppercase">{SCHOOL_NAME.en}</p>
        <h1 className="text-3xl leading-tight font-black tracking-tight text-emerald-950 sm:text-[2.6rem]">{SCHOOL_NAME.ko}</h1>
        <p className="mt-4 text-base font-bold leading-relaxed text-emerald-800 sm:text-lg">
          “{identity.motto}” <span className="inline-block text-sm font-medium text-slate-600">({identity.verseRef})</span>
        </p>
        <p className="mt-2 text-base leading-7 text-slate-700">{INTRO_HERO.lead}</p>
        <nav aria-label="주일학교 방문 안내" className="mt-4 grid grid-cols-2 items-center gap-1 sm:mt-5 sm:flex sm:flex-wrap sm:gap-x-5">
          {libraryLink
            ? <Link ref={libraryLink} to="/next/school" className={buttonClass}>{buttonLabel}</Link>
            : <a href="/next/school" className={buttonClass}>{buttonLabel}</a>}
          <a href="#school-classes" className={shortcutClass}><MapPin size={16} aria-hidden="true" /> 우리 아이 반·장소</a>
          <a href="#school-schedule" className={shortcutClass}><Clock size={16} aria-hidden="true" /> 주일 시간표</a>
        </nav>
      </div>
      <SchoolIntroIllustration src={art} />
    </section>
  );
}
