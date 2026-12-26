import type { SchoolWeekStatus } from '../schedule';
import type { CurriculumEntry, SchoolTerm } from '../types';

export interface WeekHeroModel {
  tone: 'lesson' | 'holiday' | 'vacation' | 'unscheduled' | 'off';
  title: string;
  subtitle: string;
  badges: string[];
  /** Informational only. Records and publication still use the actual Sunday. */
  nextLessonDate?: string;
  /** e.g. "토 1/9 개강 수련회" */
  eventLine?: string;
}

const KIND_LABELS: Partial<Record<CurriculumEntry['kind'], string>> = {
  opening: '개강',
  special: '특강',
  review: '복습',
  closing: '종강',
};

const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];
export const YEAR_END_BREAK = '2026-12-27';

const parseKey = (key: string) => {
  const [year, month, day] = key.split('-').map(Number);
  return { year, month, day };
};

export const formatQuestions = (questions: [number, number]) =>
  questions[0] === questions[1] ? `${questions[0]}문` : `${questions[0]}~${questions[1]}문`;

const formatEvent = (event: CurriculumEntry) => {
  const { year, month, day } = parseKey(event.date);
  const dow = DAY_NAMES[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return `${dow} ${month}/${day} ${event.note || event.title}`;
};

export function buildWeekHeroModel(
  status: SchoolWeekStatus,
  catalog: { terms: SchoolTerm[] },
  sundayKey: string,
): WeekHeroModel {
  switch (status.mode) {
    case 'lesson': {
      const { entry, term, events } = status;
      const badges: string[] = [term.name];
      if (entry.session) badges.push(`${entry.session}회`);
      if (entry.isCommunionSunday) badges.push('성찬 주일 · 2교시 단축');
      const kindLabel = KIND_LABELS[entry.kind];
      if (kindLabel) badges.push(kindLabel);

      const subtitle = entry.lordsDay
        ? `하이델베르크 제${entry.lordsDay}주일${entry.questions ? ` · ${formatQuestions(entry.questions)}` : ''}`
        : entry.note || '';
      return {
        tone: 'lesson',
        title: entry.title,
        subtitle,
        badges,
        eventLine: events.length > 0 ? events.map(formatEvent).join(' · ') : undefined,
      };
    }
    case 'holiday':
      return {
        tone: 'holiday',
        title: '이번 주일은 주일학교 수업이 없습니다',
        subtitle: `${status.entry.title}. 공예배는 부모님과 함께 드립니다.`,
        badges: [status.term.name],
      };
    case 'vacation':
      return {
        tone: 'vacation',
        title: `${status.term.name} ${status.weekIndex}주차 (${status.totalWeeks}주 중)`,
        subtitle: '공예배와 가정 신앙교육 집중 기간입니다.',
        badges: [],
      };
    case 'unscheduled':
      return {
        tone: 'unscheduled',
        title: status.term.name,
        subtitle: '이번 주 진도는 준비 중입니다.',
        badges: [],
      };
    case 'off': {
      const nextTerm = [...catalog.terms]
        .filter((term) => term.kind === 'term' && term.startDate > sundayKey)
        .sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
      if (nextTerm) {
        const yearEndBreak = sundayKey === '2026-12-20' || sundayKey === YEAR_END_BREAK;
        return {
          tone: 'off',
          nextLessonDate: nextTerm.startDate,
          title: `${nextTerm.name} 개강`,
          subtitle: yearEndBreak ? '12월 27일은 주일학교 수업이 없습니다.' : '새 주일학교가 곧 시작합니다.',
          badges: [],
        };
      }
      return { tone: 'off', title: '학사 일정 준비 중', subtitle: '', badges: [] };
    }
  }
}

/** Display by actual date, without moving a retreat away from its linked lesson. */
export function upcomingSchoolEvents(curriculum: CurriculumEntry[], sunday: string, today: string) {
  const end = new Date(sunday + 'T12:00:00Z');
  end.setUTCDate(end.getUTCDate() + 7);
  const nextSunday = end.toISOString().slice(0, 10);
  return curriculum
    .filter(item => item.date > sunday && item.date >= today && item.date < nextSunday)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map(item => ({
      id: item.id, title: item.note || item.title, detail: item.title,
      date: new Intl.DateTimeFormat('ko-KR', {
        timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'long',
      }).format(new Date(item.date + 'T12:00:00+09:00')),
    }));
}
