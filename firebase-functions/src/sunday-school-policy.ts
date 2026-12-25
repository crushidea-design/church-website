import type { Firestore, Transaction } from 'firebase-admin/firestore';
import { SCHOOL_TERMS_COLLECTION, SCHOOL_CURRICULUM_COLLECTION, type SchoolTerm, type CurriculumEntry } from '../../src/features/sunday-school/types.ts';
import { releaseDay } from '../../src/features/sunday-school/releaseDay.ts';
import { NEXT_GENERATION_UNASSIGNED_TOPIC_ID } from '../../src/lib/nextGenerationTopics.ts';

export const FIRST_SCHOOL_WEEK = '2027-01-03';
export const LEGACY_TABS = ['elementary_script', 'elementary_workbook', 'elementary_guide', 'family_column'] as const;
const common = ['elementary_script', 'family_column'] as const;
// Seed uses the separately scheduled storybook player, not the Drive PDF pipeline.
const lessons = [...common, 'workbook_jaram', 'workbook_seum', 'workbook_didim',
  'guide_jaram', 'guide_seum', 'guide_didim'] as const;
export type Tab = typeof LEGACY_TABS[number] | typeof lessons[number];
export class MaterialHold extends Error {}
export type SchoolPlan = {
  tabs: readonly Tab[];
  topicId: string;
  label: string;
  // Used when the date folder has no title or introduction of its own.
  title: string;
  content: string;
};

export const koreaDay = (now = new Date()) => now.toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });

// Both the Drive publisher and the pastor's readiness checks use this same list.
// Retreats are manual event posts. Only the Sunday row determines lesson material.
export function planForSunday(date: string, terms: SchoolTerm[], entry?: CurriculumEntry): SchoolPlan {
  const inRange = terms.filter(term => term.startDate <= date && date <= term.endDate);
  if (inRange.length !== 1) throw new MaterialHold('CHECK_FAILED');
  const [term] = inRange;
  const topicId = NEXT_GENERATION_UNASSIGNED_TOPIC_ID;
  if (term.kind === 'vacation') return { tabs: ['family_column'], topicId, label: '방학',
    title: '방학에도 예배를 잇는 가정', content: '방학 동안 가정에서 함께 읽는 자료입니다.' };
  if (term.kind !== 'term' || !entry || entry.date !== date || entry.sundayKey !== date || entry.termId !== term.id)
    throw new MaterialHold('CHECK_FAILED');
  // A leading "개강 주일:" would only repeat the label in front of the title.
  const title = (entry.title ?? '').replace(/^(?:개강|종강)(?: 주일)?\s*:\s*/, '').trim();
  const [from, to] = entry.questions ?? [];
  const catechism = from ? '하이델베르크 요리문답 제' + (to && to !== from ? from + '~' + to : from) + '문' : '';
  switch (entry.kind) {
    case 'holiday': case 'retreat': return { tabs: [], topicId, label: '', title, content: '' };
    case 'opening':
      // Only the January 2027 opening includes all three class lessons.
      return { tabs: date === '2027-01-03' ? lessons : common, topicId, label: '개강',
        title, content: '새 학기를 시작하는 주일입니다.' };
    case 'review': return { tabs: common, topicId, label: '복습', title,
      content: catechism ? catechism + '을 함께 복습합니다.' : '지금까지 배운 내용을 함께 복습합니다.' };
    case 'closing': return { tabs: common, topicId, label: '종강', title, content: '한 학기를 마무리하는 주일입니다.' };
    case 'class': case 'special': {
      const day = entry.lordsDay;
      if (!day || !Number.isInteger(day) || day < 1 || day > 52) throw new MaterialHold('UNKNOWN_TOPIC');
      return { tabs: entry.kind === 'class' ? lessons : common, topicId: 'heidelberg-ld-' + String(day).padStart(2, '0'), label: '하이델베르크 제' + day + '주일',
        title, content: (catechism || '하이델베르크 요리문답 제' + day + '주일') + '을 함께 배웁니다.' };
    }
    default: throw new MaterialHold('CHECK_FAILED');
  }
}

export async function readSchoolPlan(db: Firestore, date: string, tx?: Transaction) {
  const terms = db.collection(SCHOOL_TERMS_COLLECTION).select('kind', 'startDate', 'endDate');
  const entry = db.collection(SCHOOL_CURRICULUM_COLLECTION).doc(date);
  const [all, row] = await Promise.all([tx ? tx.get(terms) : terms.get(), tx ? tx.get(entry) : entry.get()]);
  return planForSunday(date, all.docs.map(d => ({ ...d.data(), id: d.id }) as SchoolTerm), row.data() as CurriculumEntry | undefined);
}

// Class guides open one Sunday ahead; everything else opens on its own Sunday.
export function schoolReleased(date: string, tab: Tab, enabled: boolean, now = new Date()) {
  return enabled && releaseDay(date, tab) <= koreaDay(now);
}

// The Sunday slot is reserved for manual publication after worship. The earliest
// automatic run is Monday, using an approval move dated Sunday or later.
export function familyEligible(week: string, today: string) {
  return week < FIRST_SCHOOL_WEEK ? week <= today : week < today;
}

export function familyApprovalFloor(week: string, modifiedTime: string) {
  if (week < FIRST_SCHOOL_WEEK) return modifiedTime;
  return new Date(Math.max(Date.parse(modifiedTime), Date.parse(week + 'T00:00:00+09:00') - 1)).toISOString();
}
