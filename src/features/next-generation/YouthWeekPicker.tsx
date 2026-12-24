import { addDays, format, isSameDay, isSameWeek, min, startOfWeek } from 'date-fns';
import { ko } from 'date-fns/locale';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { parseTodayWordDate } from '../../lib/todayWordDate';

interface Props {
  selectedDate: Date;
  onSelect: (date: Date) => void;
  today?: Date;
}

export default function YouthWeekPicker({ selectedDate, onSelect, today = new Date() }: Props) {
  const sunday = startOfWeek(selectedDate, { weekStartsOn: 0 });
  const current = isSameWeek(selectedDate, today, { weekStartsOn: 0 });
  const arrow = 'flex size-11 items-center justify-center rounded-lg text-emerald-800 hover:bg-emerald-50 disabled:text-slate-300';

  return (
    <div className="mb-5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2">
        <h2 className="text-lg font-black text-emerald-950 sm:text-xl">맥체인 묵상 가이드</h2>
        <button type="button" className="min-h-11 px-2 text-sm font-bold text-emerald-800 disabled:text-slate-500"
          disabled={isSameDay(selectedDate, today)} onClick={() => onSelect(today)}>오늘</button>
      </div>
      <div className="mb-2 flex items-center justify-between rounded-xl bg-emerald-50">
        <button type="button" aria-label="지난주" className={arrow} onClick={() => onSelect(addDays(selectedDate, -7))}>
          <ChevronLeft size={19} />
        </button>
        <input type="date" aria-label="맥체인 읽기 날짜" className="h-11 min-w-0 max-w-full bg-transparent text-center text-sm font-bold text-emerald-950"
          value={format(selectedDate, 'yyyy-MM-dd')} max={format(today, 'yyyy-MM-dd')}
          onChange={event => {
            const date = parseTodayWordDate(event.target.value);
            if (date && date <= today && !isSameDay(date, selectedDate)) onSelect(date);
          }} />
        <button type="button" aria-label="다음 주" className={arrow} disabled={current || sunday > today}
          onClick={() => onSelect(min([addDays(selectedDate, 7), today]))}>
          <ChevronRight size={19} />
        </button>
      </div>
      <div role="group" aria-label="일요일부터 토요일까지 말씀 선택" className="grid grid-cols-7 gap-1">
        {Array.from({ length: 7 }, (_, index) => {
          const day = addDays(sunday, index);
          const selected = isSameDay(day, selectedDate);
          return (
            <button key={format(day, 'yyyy-MM-dd')} type="button" aria-label={format(day, 'M월 d일 EEEE', { locale: ko })}
              aria-pressed={selected} aria-current={isSameDay(day, today) ? 'date' : undefined} disabled={day > today}
              onClick={() => { if (!selected) onSelect(day); }}
              className="grid min-h-14 place-content-center rounded-xl text-sm font-bold text-emerald-900 hover:bg-emerald-50 aria-pressed:bg-emerald-700 aria-pressed:text-white disabled:text-slate-400">
              <span className="text-xs">{format(day, 'E', { locale: ko })}</span>
              <span>{format(day, 'd')}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
