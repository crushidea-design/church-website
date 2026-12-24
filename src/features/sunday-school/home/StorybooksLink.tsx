import { BookOpen, ChevronRight } from 'lucide-react';

export default function StorybooksLink({ previewDate }: { previewDate: string | null }) {
  return (
    <a
      href={previewDate ? '/next/school/storybooks?date=' + previewDate : '/next/school/storybooks'}
      className="mt-3 flex min-h-12 items-center justify-center sm:mt-0 sm:ml-auto gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-base font-black text-white shadow-sm transition hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-800"
    >
      <BookOpen size={20} aria-hidden="true" />
      유치부 구연동화
      <ChevronRight size={18} aria-hidden="true" />
    </a>
  );
}
