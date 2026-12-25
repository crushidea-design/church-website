import { isValidDateKey } from './admin/scheduleAdmin';
import { PREPARATION_TAB_IDS } from './home/libraryTabs';
import { releaseDay } from './releaseDay';

export function isSunday(value: string | null): value is string {
  return !!value && isValidDateKey(value) && new Date(value + 'T12:00:00Z').getUTCDay() === 0;
}

export function schoolUploadHold(input: {
  tab: string; elementary: boolean; hidden: boolean; enabled: boolean; week?: string; today: string;
}): string | null {
  const prepared = input.elementary && (PREPARATION_TAB_IDS as readonly string[]).includes(input.tab);
  if (input.hidden && !(input.enabled && prepared)) return '숨김 탭에는 비공개로만 등록할 수 있습니다.';
  if (!input.elementary) return null;
  if (prepared && !input.enabled) return '주일학교 전환 전에는 비공개로 준비합니다.';
  if (!input.week) return null;
  if (prepared && input.week < '2027-01-03') return '새 반 자료는 2027년 1월 3일 이후 주차로 지정해 주세요.';
  if (input.week < '2027-01-03') return null;
  const opens = releaseDay(input.week, input.tab);
  if (opens > input.today) return opens === input.week
    ? '미래 주차는 비공개로 저장합니다. 해당 주일에 검수한 뒤 공개해 주세요.'
    : '공과 가이드는 한 주 전 주일(' + opens + ')부터 공개할 수 있습니다. 지금은 비공개로 저장합니다.';
  if (input.tab !== 'family_worship' && !input.enabled) return '주일학교 전환 전에는 비공개로 준비합니다.';
  return null;
}
