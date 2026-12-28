import type { SchoolClassId } from '../types';

export type ClassFilter = SchoolClassId | 'all';

export const CLASS_FILTER_IDS: SchoolClassId[] = ['seed', 'jaram', 'seum', 'didim'];
export const FIRST_RENEWED_WEEK = '2027-01-03';
export const LEGACY_WORKBOOK = 'elementary_workbook';

/** Tabs shown for every class. */
export const COMMON_WEEKLY_TAB_IDS = ['elementary_script', 'elementary_guide', 'family_column', 'family_worship'] as const;

export const CLASS_TAB_IDS = {
  seed: undefined,
  jaram: 'workbook_jaram',
  seum: 'workbook_seum',
  didim: 'workbook_didim',
} satisfies Record<SchoolClassId, string | undefined>;

export const GUIDE_TAB_IDS = {
  seed: undefined,
  jaram: 'guide_jaram',
  seum: 'guide_seum',
  didim: 'guide_didim',
} as const;

export function guideClass(tabId?: string) {
  return tabId ? CLASS_FILTER_IDS.find(id => GUIDE_TAB_IDS[id] === tabId) : undefined;
}

export const WEEKLY_TAB_NAMES: Record<string, string> = {
  elementary_script: '수업원고',
  elementary_guide: '공과 가이드',
  family_column: '예배를 잇는 가정',
  family_worship: '가정예배',
  workbook_jaram: '자람반 공과',
  workbook_seum: '세움반 공과',
  workbook_didim: '디딤반 공과',
  guide_jaram: '자람반 공과 가이드',
  guide_seum: '세움반 공과 가이드',
  guide_didim: '디딤반 공과 가이드',
};

export function parseClassFilter(value: string | null | undefined): ClassFilter {
  return CLASS_FILTER_IDS.includes(value as SchoolClassId) ? (value as SchoolClassId) : 'all';
}

/** Tab ids for the "이번 주 자료" section: place the class lesson right after the script. */
export function getWeeklyTabIds(classFilter: ClassFilter): string[] {
  const classes = classFilter === 'all' ? CLASS_FILTER_IDS : [classFilter];
  const classTabs = classes.flatMap(id => [CLASS_TAB_IDS[id], GUIDE_TAB_IDS[id]]).filter(id => id !== undefined);
  const [script, ...other] = COMMON_WEEKLY_TAB_IDS;
  return [script, ...classTabs, ...other];
}

interface WeeklyPostLike {
  subCategory?: string;
  nextGenerationTabSlug?: string;
  nextGenerationWeekKey?: string;
}

export interface WeeklyMaterialGroup<T> {
  tabId: string;
  name: string;
  posts: T[];
}

export function groupWeeklyMaterials<T extends WeeklyPostLike>({
  posts,
  sundayKey,
  classFilter,
  allowedTabIds,
  postLimit,
}: {
  posts: T[];
  sundayKey: string;
  classFilter: ClassFilter;
  /** Optional whitelist (student / guest restrictions). */
  allowedTabIds?: readonly string[];
  postLimit?: number;
}): Array<WeeklyMaterialGroup<T>> {
  const tabIds = getWeeklyTabIds(classFilter).filter((id) => !allowedTabIds || allowedTabIds.includes(id));
  if (sundayKey < FIRST_RENEWED_WEEK && allowedTabIds?.includes(LEGACY_WORKBOOK)) {
    tabIds.splice(1, 0, LEGACY_WORKBOOK);
  }
  let remaining = postLimit ?? Infinity;
  return tabIds.map(tabId => {
    const matches = posts.filter(post =>
      (post.nextGenerationTabSlug || post.subCategory) === tabId && post.nextGenerationWeekKey === sundayKey,
    ).slice(0, Math.max(0, remaining));
    remaining -= matches.length;
    return { tabId, name: tabId === LEGACY_WORKBOOK ? '공과' : WEEKLY_TAB_NAMES[tabId] || tabId, posts: matches };
  });
}

// Guests have no verified class assignment.
export const GUEST_WEEKLY_TAB_IDS: readonly string[] = ['elementary_script', 'family_column'];

export type WeekLinks = { worship?: string; column?: string; workbook?: string };

// Only link to records already filtered by viewer, class and Sunday. Choosing
// the first library tab for an unavailable resource sends a child to the wrong lesson.
export function currentWeekLinks<T extends { id: string; isPublished?: boolean }>(
  groups: WeeklyMaterialGroup<T>[], classFilter: ClassFilter,
): WeekLinks {
  const href = (tab?: string) => {
    if (!tab) return undefined;
    const post = groups.find(group => group.tabId === tab)?.posts.find(post => post.isPublished === true);
    return post ? '/next/post/' + encodeURIComponent(post.id) : undefined;
  };
  return {
    worship: href('family_worship'),
    column: href('family_column'),
    workbook: classFilter === 'all' ? undefined : href(CLASS_TAB_IDS[classFilter]),
  };
}

export function preferredClass(requested: string | null, assigned: (SchoolClassId | undefined)[], visible: string[]): ClassFilter {
  const chosen = parseClassFilter(requested);
  if (requested === 'all' || (chosen !== 'all' && visible.includes(chosen))) return chosen;
  const applicable = new Set(assigned.filter(id => id && visible.includes(id)));
  return applicable.size === 1 ? [...applicable][0] ?? 'all' : 'all';
}
