import { materialClass } from '../../../lib/schoolHomerooms';
import { CLASS_TAB_IDS, FIRST_RENEWED_WEEK, guideClass, WEEKLY_TAB_NAMES } from './weeklyMaterials';
import { getCreatedAtTime } from '../../../lib/nextGenerationResources';
import { STUDENT_ACCESSIBLE_TAB_SLUGS } from '../../../lib/nextGenerationAuth';
import { HEIDELBERG_TOPIC_PREFIX } from '../admin/preparationCatalog';
import {
  NEXT_GENERATION_UNASSIGNED_TOPIC_ID,
  inferNextGenerationTopicId,
} from '../../../lib/nextGenerationTopics';
import type { NextGenerationTopicOption } from '../../../lib/nextGenerationTopics';

export const SCHOOL_DEPARTMENT_SLUG = 'elementary';

export const PREPARATION_TAB_IDS = [
  'workbook_jaram',
  'workbook_seum',
  'workbook_didim',
  'guide_jaram',
  'guide_seum',
  'guide_didim',
  'parent_guide',
  'school_events',
] as const;

/** 2025-26 tabs: not in the tab bar, listed under "지난 자료" instead. */
export const ARCHIVED_TAB_IDS = ['elementary_workbook', 'summer_bible_school'] as const;

/** Replaced by the weekly materials section and the standalone seed storybook player. */
export const REPLACED_TAB_IDS = ['elementary_weekly', 'seed_songs_stories'] as const;

export const SCHOOL_TAB_ORDER = [
  'elementary_script',
  'workbook_jaram',
  'workbook_seum',
  'workbook_didim',
  'guide_jaram',
  'guide_seum',
  'guide_didim',
  'elementary_guide',
  'family_column',
  'family_worship',
  'parent_guide',
  'school_events',
] as const;

/** Display names that differ from the CMS docs (school page only). */
export const SCHOOL_TAB_NAME_OVERRIDES: Record<string, string> = {
  elementary_script: WEEKLY_TAB_NAMES.elementary_script,
};

export const ARCHIVED_TAB_LINKS: Array<{ id: string; name: string }> = [
  { id: 'elementary_workbook', name: '공과 (2025–26)' },
  { id: 'summer_bible_school', name: '여름성경학교 (2025–26)' },
];

/** A January lesson prepared in December belongs in the new library. */
export function isPastMaterial(post: { nextGenerationWeekKey?: string; createdAt?: unknown; subCategory?: string; nextGenerationTabSlug?: string }) {
  if (ARCHIVED_TAB_LINKS.some(link => link.id === (post.nextGenerationTabSlug || post.subCategory))) return true;
  const key = post.nextGenerationWeekKey;
  if (key && /^\d{4}-\d{2}-\d{2}$/.test(key)) return key < FIRST_RENEWED_WEEK;
  const time = getCreatedAtTime(post.createdAt);
  return time > 0 && time < Date.parse(FIRST_RENEWED_WEEK + 'T00:00:00+09:00');
}

interface TabLike {
  id: string;
  slug?: string;
  name: string;
  departmentSlug?: string;
  isVisible?: boolean;
}

const inList = (list: readonly string[], id: string) => list.includes(id);

export function selectSchoolLibraryTabs<T extends TabLike>(tabs: T[]): T[] {
  const orderOf = (tab: T) => {
    const index = (SCHOOL_TAB_ORDER as readonly string[]).indexOf(tab.id);
    return index === -1 ? SCHOOL_TAB_ORDER.length : index;
  };
  return tabs
    .map((tab, position) => ({ tab, position }))
    .filter(({ tab }) => {
      if (tab.departmentSlug !== SCHOOL_DEPARTMENT_SLUG) return false;
      if (inList(ARCHIVED_TAB_IDS, tab.id) || inList(REPLACED_TAB_IDS, tab.id)) return false;
      return tab.isVisible !== false || inList(PREPARATION_TAB_IDS, tab.id);
    })
    // Stable: unknown tabs keep their incoming (CMS) order after the known ones.
    .sort((a, b) => orderOf(a.tab) - orderOf(b.tab) || a.position - b.position)
    .map(({ tab }) =>
      SCHOOL_TAB_NAME_OVERRIDES[tab.id] ? { ...tab, name: SCHOOL_TAB_NAME_OVERRIDES[tab.id] } : tab,
    );
}

// Only the approved groupId determines access. A requested class, an old
// assignment or a URL filter must not grant access to another class's workbook.
const commonStudentTabs: readonly string[] = [...STUDENT_ACCESSIBLE_TAB_SLUGS, 'elementary_script'];
const studentTabsByClass = {
  jaram: [...commonStudentTabs, CLASS_TAB_IDS.jaram],
  seum: [...commonStudentTabs, CLASS_TAB_IDS.seum],
  didim: [...commonStudentTabs, CLASS_TAB_IDS.didim],
};

export function schoolStudentTabIds(group?: string): readonly string[] {
  const groupId = materialClass(group);
  return groupId === 'jaram' || groupId === 'seum' || groupId === 'didim' ? studentTabsByClass[groupId] : commonStudentTabs;
}

// The public library groups existing CMS tabs. Uploads, topics and old links
// always use the actual tab id, never the synthetic navigation id.
export const GUIDE_RESOURCE = 'class_guides';
export const isGuide = (id: string) => id === 'elementary_guide' || !!guideClass(id);
export const WORKBOOK_RESOURCE = 'class_workbooks';
const workbookIds = [CLASS_TAB_IDS.jaram, CLASS_TAB_IDS.seum, CLASS_TAB_IDS.didim];
export const isWorkbook = (id: string) => workbookIds.includes(id);
const omittedResources = ['parent_guide', ...REPLACED_TAB_IDS];

export function libraryNavigation<T extends TabLike>(
  tabs: T[], requested: string | null, preferredWorkbook?: string,
) {
  const available = tabs.filter(tab => !omittedResources.includes(tab.id));
  const workbooks = available.filter(tab => isWorkbook(tab.id));
  const workbook = workbooks.find(tab => tab.id === requested)
    ?? workbooks.find(tab => tab.id === preferredWorkbook) ?? workbooks[0];
  const guides = available.filter(tab => isGuide(tab.id));
  const guide = guides.find(tab => tab.id === requested)
    ?? guides.find(tab => {
      const id = guideClass(tab.id);
      return id && CLASS_TAB_IDS[id] === (preferredWorkbook ?? workbook?.id);
    }) ?? guides[0];
  const visible = available.filter(tab => (!isWorkbook(tab.id) || tab === workbook) && (!isGuide(tab.id) || tab === guide));
  const target = requested === WORKBOOK_RESOURCE ? workbook : requested === GUIDE_RESOURCE ? guide
    : visible.find(tab => tab.id === requested);
  const unavailable = !!requested && !target && !omittedResources.includes(requested);
  return { visible, workbooks, guides, activeTab: target ?? visible[0], unavailable };
}

/** Topics usable for chips: department topics, including hidden Heidelberg ones. */
export function getSchoolTopics(topics: NextGenerationTopicOption[]): NextGenerationTopicOption[] {
  return topics
    .filter((topic) => !topic.departmentSlug || topic.departmentSlug === SCHOOL_DEPARTMENT_SLUG)
    .filter((topic) => topic.isVisible !== false || topic.id.startsWith(HEIDELBERG_TOPIC_PREFIX))
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

export interface TopicChip {
  id: string;
  name: string;
  count: number;
}

export interface TopicChipGroups {
  current: TopicChip[];
  past: TopicChip[];
}

/** Heidelberg topics with posts first, then older topics ("지난 주제"). */
export function buildTopicChips(
  posts: Array<Parameters<typeof inferNextGenerationTopicId>[0]>,
  schoolTopics: NextGenerationTopicOption[],
): TopicChipGroups {
  const counts = new Map<string, number>();
  for (const post of posts) {
    const id = inferNextGenerationTopicId(post, schoolTopics);
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  const current: TopicChip[] = [];
  const past: TopicChip[] = [];
  for (const topic of schoolTopics) {
    const count = counts.get(topic.id) || 0;
    if (count === 0) continue;
    const isHeidelberg = topic.id.startsWith(HEIDELBERG_TOPIC_PREFIX);
    // Hidden non-Heidelberg topics are not offered as chips.
    if (!isHeidelberg && topic.isVisible === false) continue;
    (isHeidelberg ? current : past).push({ id: topic.id, name: topic.name, count });
  }
  const unassigned = counts.get(NEXT_GENERATION_UNASSIGNED_TOPIC_ID) || 0;
  if (unassigned > 0) past.push({ id: NEXT_GENERATION_UNASSIGNED_TOPIC_ID, name: '기타', count: unassigned });
  return { current, past };
}
