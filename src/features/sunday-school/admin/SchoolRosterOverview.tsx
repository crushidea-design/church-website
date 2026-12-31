import { useState } from 'react';
import { Check, ChevronRight, Search, Settings2 } from 'lucide-react';
import { GROUP_NAMES } from '../../../lib/schoolHomerooms';
import { homeroomOverview, type RosterRow, type RosterFilter } from './classAssignments';

export default function SchoolRosterOverview({ roster, onEdit }: {
  roster: RosterRow[];
  onEdit: (filter: RosterFilter) => void;
}) {
  const [query, setQuery] = useState('');
  const [onlyUnlinked, setOnlyUnlinked] = useState(false);
  const assigned = roster.filter(row => row.kind !== 'teacher' && row.classes.length);
  const unlinked = assigned.filter(row => !row.guardians.length).length;
  const unassigned = roster.filter(row => !row.classes.length);
  const teachers = unassigned.filter(row => row.kind === 'teacher').length;
  const rooms = homeroomOverview(roster, query, onlyUnlinked);

  return (
    <section aria-label="반별 명단" className="space-y-4 text-sm text-emerald-950">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h3 className="text-xl font-black">반별 명단</h3>
        <button type="button" onClick={() => onEdit('all')}
          className="flex min-h-11 items-center gap-2 rounded-xl bg-emerald-800 px-4 font-bold text-white hover:bg-emerald-900">
          <Settings2 size={16} aria-hidden />배정 관리
        </button>
        <p className="flex w-full flex-wrap gap-x-3 gap-y-1 text-[13px] font-medium text-slate-600 sm:text-sm">
          <span>배정 학생 <strong className="text-emerald-950">{assigned.length}명</strong></span>
          <span>보호자 연결 <strong className="text-emerald-800">{assigned.length - unlinked}명</strong></span>
          <span>미연결 <strong className="text-amber-800">{unlinked}명</strong></span>
        </p>
      </header>
      <div className="flex gap-2">
        <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-300 px-3 text-slate-600 focus-within:ring-2 focus-within:ring-emerald-600">
          <Search size={16} aria-hidden className="shrink-0" />
          <input type="search" aria-label="반·담임·학생·보호자 검색" placeholder="반·담임·학생·보호자"
            value={query} onChange={e => setQuery(e.target.value)} className="min-w-0 flex-1 py-2 text-base outline-none placeholder:text-sm" />
        </label>
        <button type="button" aria-pressed={onlyUnlinked} aria-label="보호자 미연결만" onClick={() => setOnlyUnlinked(!onlyUnlinked)}
          className="flex min-h-11 shrink-0 items-center gap-1 rounded-xl border border-slate-300 px-3 font-bold text-slate-700 aria-pressed:border-amber-500 aria-pressed:bg-amber-50 aria-pressed:text-amber-900">
          {onlyUnlinked && <Check size={15} aria-hidden />}미연결만
        </button>
      </div>
      {rooms.length === 0 && <p role="status" className="py-6 text-center text-slate-600">
        {onlyUnlinked && !unlinked ? '보호자가 연결되지 않은 학생이 없습니다.' : '검색 결과가 없습니다.'}
      </p>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {rooms.map(({ id, teachers, students, total }) => (
          <article key={id} aria-label={GROUP_NAMES[id]} className="min-w-0 overflow-hidden rounded-2xl border border-emerald-900/15">
            <header className="bg-emerald-50 px-4 py-3">
              <h4>
                <button type="button" onClick={() => onEdit(id)} aria-label={GROUP_NAMES[id] + ' 배정 관리'}
                  className="-my-2 flex min-h-11 w-full items-center gap-2 text-left text-base font-black hover:text-emerald-700">
                  {GROUP_NAMES[id]}
                  <span className="text-xs font-semibold text-emerald-800">
                    {students.length < total && total + '명 중 '}{students.length}명
                  </span>
                  <ChevronRight size={16} aria-hidden className="ml-auto text-emerald-700" />
                </button>
              </h4>
              <p className="mt-1 flex gap-2">
                <span className="shrink-0 text-emerald-800">담임</span>
                <span className="break-keep font-bold [overflow-wrap:anywhere]">
                  {[...teachers].map(([name, count]) => count > 1 ? name + ' (계정 ' + count + '개)' : name).join(', ') || '미배정'}
                </span>
              </p>
            </header>
            {students.length === 0
              ? <p className="px-4 py-5 text-slate-500">배정된 학생이 없습니다.</p>
              : <div className="px-4 pb-1">
                <table aria-label={GROUP_NAMES[id] + ' 학생과 보호자'} className="w-full table-fixed text-left">
                  <thead className="text-xs text-slate-500">
                    <tr>
                      <th scope="col" className="w-2/5 py-2 font-medium">학생</th>
                      <th scope="col" className="py-2 font-medium">연결된 보호자</th>
                    </tr>
                  </thead>
                  <tbody className="break-keep [overflow-wrap:anywhere]">
                    {students.map(row => (
                      <tr key={row.kind + row.uid} className="border-t border-slate-100">
                        <th scope="row" className="py-2 pr-2 font-bold">{row.name}</th>
                        <td className="py-2 text-slate-700">{row.guardians.length ? row.guardians.join(', ')
                          : <span className="font-medium text-amber-800">미연결</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>}
          </article>
        ))}
      </div>
      {unassigned.length > 0 && <button type="button" onClick={() => onEdit('unassigned')}
        className="flex min-h-11 w-full flex-wrap items-center gap-x-2 rounded-xl bg-slate-50 px-3 py-2 text-left text-slate-700 hover:bg-slate-100">
        <strong>미배정</strong> 교사 계정 {teachers}개 · 학생 {unassigned.length - teachers}명
        <ChevronRight size={16} className="ml-auto" aria-hidden />
      </button>}
    </section>
  );
}
