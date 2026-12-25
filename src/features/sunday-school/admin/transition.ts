import {
  NEXT_GENERATION_UNASSIGNED_TOPIC_ID,
  NEXT_GENERATION_TOPIC_OPTIONS,
  inferNextGenerationTopicId,
  supportsNextGenerationTopic,
} from '../../../lib/nextGenerationTopics';
import type { NextGenerationTopicOption } from '../../../lib/nextGenerationTopics';
import { ARCHIVED_TAB_IDS, PREPARATION_TAB_IDS, SCHOOL_DEPARTMENT_SLUG, SCHOOL_TAB_ORDER } from '../home/libraryTabs';
import { CLASS_TAB_IDS, GUIDE_TAB_IDS } from '../home/weeklyMaterials';
import { releaseDay } from '../releaseDay';

// Pure helpers for the "전환 준비" admin section (plan §5-3). The Firestore
// reads/writes live in api.ts; nothing here touches the network.

/** Fields of a post that the preservation check needs. */
export interface InventoryPost {
  title?: string;
  content?: string;
  subCategory?: string;
  nextGenerationTabSlug?: string;
  nextGenerationDepartmentSlug?: string;
  nextGenerationTopicId?: string;
}

const YOUNG_ADULT_TAB_IDS = ['pilgrim_lecture', 'podcast_review', 'retreat_materials'];
const CLASS_TABS: Array<string | undefined> = [...Object.values(CLASS_TAB_IDS), ...Object.values(GUIDE_TAB_IDS)].filter(Boolean);

export function isSchoolNotice(tab: string) {
  return tab === 'parent_guide' || tab === 'school_events';
}

/** 2025–26 elementary tabs plus the archived ones, in display order. */
export const INVENTORY_TAB_IDS = [
  'elementary_weekly',
  'elementary_script',
  'elementary_workbook',
  'elementary_guide',
  'family_column',
  'family_worship',
  'summer_bible_school',
  ...PREPARATION_TAB_IDS,
] as const;

export const postTabId = (post: InventoryPost) => post.nextGenerationTabSlug || post.subCategory || '';

/**
 * Bulk publishing is limited to Sunday-school material: posts whose tab is one of the
 * school library tabs. Other private next-generation posts (e.g. 청년부 drafts) stay private.
 */
export function isSchoolTransitionPost(post: { tabSlug?: string; isArchived?: boolean } & InventoryPost): boolean {
  if (post.isArchived || !isElementaryPost(post)) return false;
  const slug = post.tabSlug || postTabId(post);
  return (SCHOOL_TAB_ORDER as readonly string[]).includes(slug);
}

export function isElementaryPost(post: InventoryPost): boolean {
  if (post.nextGenerationDepartmentSlug) return post.nextGenerationDepartmentSlug === SCHOOL_DEPARTMENT_SLUG;
  return !YOUNG_ADULT_TAB_IDS.includes(postTabId(post));
}

/** Keep archived, scheduled and legacy material out of the 2027 release. */
export function preparationHold(post: { tabSlug: string; weekKey: string; scheduled: boolean }, today: string): string | null {
  if (post.scheduled) return '예약 글은 예약 화면에서 관리하세요.';
  if (!post.weekKey && isSchoolNotice(post.tabSlug)) return null;
  const date = new Date(post.weekKey + 'T00:00:00Z');
  if (date.getUTCDay() !== 0 || date.toISOString().slice(0, 10) !== post.weekKey) return '주일 날짜를 확인하세요.';
  if (post.weekKey < '2027-01-03') return '개편 이전 자료입니다.';
  const opens = releaseDay(post.weekKey, post.tabSlug);
  if (opens > today) return opens === post.weekKey ? '해당 주일부터 공개할 수 있습니다.' : '한 주 전 주일(' + opens + ')부터 공개할 수 있습니다.';
  return null;
}

export interface InventoryRow {
  id: string;
  published: number;
  private: number;
  archived: boolean;
}

export interface PreservationInventory {
  tabs: InventoryRow[];
  topics: Array<{ id: string; published: number; private: number }>;
  total: { published: number; private: number };
}

export function buildPreservationInventory(
  published: InventoryPost[],
  unpublished: InventoryPost[],
  topics: NextGenerationTopicOption[] = NEXT_GENERATION_TOPIC_OPTIONS,
): PreservationInventory {
  const tabCounts = new Map<string, { published: number; private: number }>();
  const topicCounts = new Map<string, { published: number; private: number }>();
  const total = { published: 0, private: 0 };

  const bump = (map: Map<string, { published: number; private: number }>, key: string, field: 'published' | 'private') => {
    const entry = map.get(key) ?? { published: 0, private: 0 };
    entry[field] += 1;
    map.set(key, entry);
  };

  const visit = (posts: InventoryPost[], field: 'published' | 'private') => {
    for (const post of posts) {
      if (!isElementaryPost(post)) continue;
      const tabId = postTabId(post) || 'unassigned';
      total[field] += 1;
      bump(tabCounts, tabId, field);
      if (supportsNextGenerationTopic(tabId) || CLASS_TABS.includes(tabId)) {
        // Keep stored topic ids even if the CMS catalog is incomplete or hidden.
        bump(topicCounts, post.nextGenerationTopicId || inferNextGenerationTopicId(post, topics), field);
      }
    }
  };
  visit(published, 'published');
  visit(unpublished, 'private');

  const knownIds: string[] = [...INVENTORY_TAB_IDS];
  const extraIds = [...tabCounts.keys()].filter((id) => !knownIds.includes(id)).sort();
  const tabRows: InventoryRow[] = [...knownIds, ...extraIds].map((id) => ({
    id,
    published: tabCounts.get(id)?.published ?? 0,
    private: tabCounts.get(id)?.private ?? 0,
    archived: (ARCHIVED_TAB_IDS as readonly string[]).includes(id),
  }));

  const topicIds = [
    ...topics.filter((topic) => topic.isVisible !== false && (!topic.departmentSlug || topic.departmentSlug === SCHOOL_DEPARTMENT_SLUG)).map((topic) => topic.id),
    NEXT_GENERATION_UNASSIGNED_TOPIC_ID,
  ];
  const topicRows = [...new Set([...topicIds, ...topicCounts.keys()])].map((id) => ({
    id,
    published: topicCounts.get(id)?.published ?? 0,
    private: topicCounts.get(id)?.private ?? 0,
  }));

  return { tabs: tabRows, topics: topicRows, total };
}

/** Keeps every row that has posts and all known tabs; used to hide empty unknown rows. */
export const hasPosts = (row: { published: number; private: number }) => row.published + row.private > 0;
