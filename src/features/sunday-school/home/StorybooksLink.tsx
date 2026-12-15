import { BookOpen, ChevronRight } from 'lucide-react';

export default function StorybooksLink() {
  return (
    <a
      href="/next/school/storybooks"
      className="mt-4 inline-flex min-h-12 items-center gap-2 rounded-xl bg-emerald-700 px-4 py-3 text-base font-black text-white shadow-sm transition hover:bg-emerald-800 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-800"
    >
      <BookOpen size={20} aria-hidden="true" />
      유치부 구연동화
      <ChevronRight size={18} aria-hidden="true" />
    </a>
  );
}
