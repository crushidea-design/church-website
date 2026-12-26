import { useMemo, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import type { NextGenerationMember } from '../../../lib/nextGenerationAuth';
import type { VirtualChildProfile } from '../../next-generation/virtualChildren';
import { FamilyLinks } from '../../word-fruit/WordFruitSettings';
import { SCHOOL_CLASS_IDS, SCHOOL_CLASS_NAMES } from '../classScreen';
import type { SchoolClassId } from '../types';
import { classRoster, matchesClass, type AssignmentRow, type RosterFilter } from './classAssignments';
import { saveAssignment } from './saveAssignment';

const filters: RosterFilter[] = ['all', ...SCHOOL_CLASS_IDS, 'unassigned'];
const filterLabel = (id: RosterFilter) => id === 'all' ? '전체' : id === 'unassigned' ? '미배정' : SCHOOL_CLASS_NAMES[id];

export default function SchoolClassAssignments({ members, childrenList }: {
  members: NextGenerationMember[];
  childrenList: VirtualChildProfile[];
}) {
  const roster = useMemo(() => classRoster(members, childrenList), [members, childrenList]);
  const [filter, setFilter] = useState<RosterFilter>('all');
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  const [showLinks, setShowLinks] = useState(false);
  const visible = roster.filter(row => matchesClass(row, filter) && row.name.includes(query.trim()));
  const teachers = visible.filter(row => row.kind === 'teacher');
  const students = visible.filter(row => row.kind !== 'teacher');

  async function assign(row: AssignmentRow, id: SchoolClassId | '') {
    if (saving) return;
    const remove = row.kind === 'teacher' && id && row.classes.includes(id);
    setSaving(true);
    setNotice(undefined);
    try {
      await saveAssignment(row, id);
      const result = !id ? '반 배정 해제' : SCHOOL_CLASS_NAMES[id] + (remove ? ' 담당 해제' : ' 배정');
      setNotice({ text: row.name + ' · ' + result + ' 완료' });
    } catch {
      setNotice({ text: '저장하지 못했습니다. 연결 상태와 현재 배정을 확인한 후 다시 선택해 주세요.', error: true });
    } finally {
      setSaving(false);
    }
  }

  const label = (row: AssignmentRow) => (
    <div className="min-w-0">
      <p className="break-all font-bold text-emerald-950">{row.name}</p>
      <p className="break-all text-xs text-slate-500">{row.detail}</p>
    </div>
  );

  return (
    <section aria-label="주일학교 반 편성" className="space-y-5 text-sm">
      <header>
        <h3 className="text-lg font-black text-emerald-950">반 편성</h3>
        <p className="mt-1 text-slate-600">반을 눌러 명단을 확인하세요. 교사는 여러 반에, 학생은 한 반에 배정할 수 있어요.</p>
      </header>
      <div className="grid grid-cols-3 gap-1.5 sm:gap-2 lg:grid-cols-6" role="group" aria-label="반별 명단 보기">
        {filters.map(id => {
          const subset = roster.filter(row => matchesClass(row, id));
          const count = subset.filter(row => row.kind === 'teacher').length;
          return (
            <button key={id} type="button" aria-pressed={filter === id}
              onClick={() => { setFilter(id); setQuery(''); }}
              className={`rounded-xl border px-1 py-2.5 text-center sm:px-2 sm:py-3 transition-colors ${filter === id
                ? 'border-emerald-800 bg-emerald-800 text-white'
                : id === 'unassigned' && subset.length ? 'border-amber-200 bg-amber-50 text-amber-900'
                  : 'border-slate-200 bg-white text-emerald-950 hover:bg-emerald-50'}`}>
              <span className="block font-black">{filterLabel(id)}</span>
              <span className="mt-1 flex flex-wrap justify-center gap-x-1 text-[11px] sm:text-xs">
                <span>교사 {count}</span><span className="hidden sm:inline">·</span><span>학생 {subset.length - count}</span>
              </span>
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex min-h-11 w-full min-w-0 items-center gap-2 rounded-xl border border-slate-300 sm:w-auto sm:flex-1 px-3 text-slate-600 focus-within:ring-2 focus-within:ring-emerald-600">
          <Search size={16} />
          <input type="search" aria-label="교사·학생 이름 검색" placeholder="교사·학생 이름 검색"
            value={query} onChange={e => setQuery(e.target.value)} className="min-w-0 flex-1 py-2 text-base outline-none" />
        </label>
        <span className="text-xs font-bold text-slate-600">선택하면 바로 저장됩니다</span>
      </div>
      {(saving || notice) && <p role={notice?.error ? 'alert' : 'status'}
        className={`sticky top-0 z-10 rounded-lg p-3 font-bold shadow-sm ${notice?.error ? 'bg-red-50 text-red-800' : 'bg-emerald-50 text-emerald-900'}`}>
        {saving ? '저장 중…' : notice?.text}
      </p>}
      <div>
        <h4 className="mb-2 font-black text-emerald-950">교사 담당 반 · {teachers.length}명</h4>
        <p className="mb-2 text-xs text-slate-600">선택된 반을 다시 누르면 해당 반 담당에서 해제됩니다.</p>
        {!teachers.length && <p className="py-2 text-slate-500">표시할 교사가 없습니다.</p>}
        <div className="divide-y divide-slate-100">
          {teachers.map(row => (
            <div key={row.uid} className="grid items-center gap-2 py-3 sm:grid-cols-[1fr_2fr]">
              {label(row)}
              <div role="group" aria-label={row.name + ' 담당 반'} className="grid grid-cols-2 gap-1.5 min-[375px]:grid-cols-4">
                {SCHOOL_CLASS_IDS.map(id => (
                  <button type="button" key={id} disabled={saving} aria-pressed={row.classes.includes(id)}
                    onClick={() => assign(row, id)}
                    className="flex min-h-11 items-center justify-center gap-1 rounded-lg border border-slate-200 font-bold text-slate-600 aria-pressed:border-emerald-600 aria-pressed:bg-emerald-50 aria-pressed:text-emerald-900 disabled:opacity-60">
                    {row.classes.includes(id) && <Check size={15} aria-hidden />}{SCHOOL_CLASS_NAMES[id]}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div>
        <h4 className="mb-2 font-black text-emerald-950">학생 반 배정 · {students.length}명</h4>
        {!students.length && <p className="py-2 text-slate-500">표시할 학생이 없습니다.</p>}
        <div className="divide-y divide-slate-100">
          {students.map(row => (
            <div key={row.kind + row.uid} className="flex items-center justify-between gap-3 py-2">
              {label(row)}
              <select aria-label={row.name + ' 학생 반'} disabled={saving} value={row.classes[0] ?? ''}
                onChange={e => assign(row, e.target.value as SchoolClassId | '')}
                className="min-h-11 shrink-0 rounded-lg border border-slate-300 bg-white px-3 text-base font-bold text-emerald-950 disabled:opacity-60">
                <option value="">미배정</option>
                {SCHOOL_CLASS_IDS.map(id => <option key={id} value={id}>{SCHOOL_CLASS_NAMES[id]}</option>)}
              </select>
            </div>
          ))}
        </div>
      </div>
      <p className="text-xs leading-5 text-slate-600">명단에 없는 분은 “회원 관리”에서 승인과 역할을 확인하세요. 학생 계정이 없는 자녀는 학부모가 “우리 아이”에 등록하면 표시됩니다. 예전 반에만 속한 사람은 “미배정”에 표시됩니다.</p>
      <div className="border-t border-slate-200">
        <button type="button" aria-expanded={showLinks} onClick={() => setShowLinks(!showLinks)}
          className="flex min-h-12 w-full items-center justify-between font-bold text-emerald-900">
          자녀 등록 정보와 부모 연결 <ChevronDown size={16} className={showLinks ? 'rotate-180' : ''} />
        </button>
        {showLinks && <FamilyLinks />}
      </div>
    </section>
  );
}
