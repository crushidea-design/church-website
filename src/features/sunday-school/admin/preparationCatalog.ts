import type { NextGenerationIconName, NextGenerationResourceTab } from '../../../lib/nextGenerationCms';
import { HEIDELBERG_LORDS_DAYS } from '../heidelberg';

// Hidden 2027 resource tabs and Heidelberg topics. Pure builders: the
// Firestore write lives in api.ts (createMissingPreparationCatalog).

export interface PreparationTabDoc {
  slug: string;
  departmentSlug: string;
  name: string;
  description: string;
  iconName: NextGenerationIconName;
  isVisible: boolean;
  order: number;
  isGuestOpen: boolean;
  isWeeklyGroup: boolean;
  useWeekKey: boolean;
  useTopic: boolean;
}

export interface PreparationTopicDoc {
  slug: string;
  departmentSlug: string;
  name: string;
  keywords: string[];
  isVisible: boolean;
  order: number;
}

const DEPARTMENT_SLUG = 'elementary';

const TAB_SPECS: Array<{
  order: number;
  slug: string;
  name: string;
  description: string;
  iconName: NextGenerationIconName;
  useWeekKey: boolean;
  useTopic: boolean;
}> = [
  { order: 101, slug: 'workbook_jaram', name: '자람반 공과', description: '자람반(유치~초등) 주일 공과 자료입니다.', iconName: 'BookMarked', useWeekKey: true, useTopic: true },
  { order: 102, slug: 'workbook_seum', name: '세움반 공과', description: '세움반(중학생) 주일 공과 자료입니다.', iconName: 'BookMarked', useWeekKey: true, useTopic: true },
  { order: 103, slug: 'workbook_didim', name: '디딤반 공과', description: '디딤반(고등학생) 주일 공과 자료입니다.', iconName: 'BookMarked', useWeekKey: true, useTopic: true },
  { order: 105, slug: 'parent_guide', name: '부모 안내', description: '주일학교 개편 안내와 가정 신앙교육 길잡이입니다.', iconName: 'HeartHandshake', useWeekKey: false, useTopic: false },
  { order: 106, slug: 'school_events', name: '수련회·캠프', description: '개강 수련회와 여름방학캠프 안내 및 자료입니다.', iconName: 'CalendarDays', useWeekKey: false, useTopic: false },
  { order: 107, slug: 'guide_jaram', name: '자람반 공과 가이드', description: '자람반 공과 지도 자료입니다.', iconName: 'ClipboardList', useWeekKey: true, useTopic: true },
  { order: 108, slug: 'guide_seum', name: '세움반 공과 가이드', description: '세움반 공과 지도 자료입니다.', iconName: 'ClipboardList', useWeekKey: true, useTopic: true },
  { order: 109, slug: 'guide_didim', name: '디딤반 공과 가이드', description: '디딤반 공과 지도 자료입니다.', iconName: 'ClipboardList', useWeekKey: true, useTopic: true },
];

export const HEIDELBERG_TOPIC_PREFIX = 'heidelberg-ld-';

export const heidelbergTopicId = (lordsDay: number) =>
  `${HEIDELBERG_TOPIC_PREFIX}${String(lordsDay).padStart(2, '0')}`;

export function buildPreparationTabs(): PreparationTabDoc[] {
  return TAB_SPECS.map((spec) => ({
    ...spec,
    departmentSlug: DEPARTMENT_SLUG,
    isVisible: false,
    isGuestOpen: false,
    isWeeklyGroup: false,
  }));
}

// Deployments can already have a complete 2026 catalog. Do not require a
// Firestore migration before links to the first automated guides work.
export function withClassGuideTabs(tabs: NextGenerationResourceTab[]) {
  const guides = buildPreparationTabs().filter(tab => tab.slug.startsWith('guide_'));
  const missing = pickMissing(tabs.map(tab => tab.slug || tab.id), guides);
  return [...tabs, ...missing.map(tab => ({ ...tab, id: tab.slug }))];
}

export function buildHeidelbergTopics(): PreparationTopicDoc[] {
  return HEIDELBERG_LORDS_DAYS.map(({ lordsDay, questions }) => ({
    slug: heidelbergTopicId(lordsDay),
    departmentSlug: DEPARTMENT_SLUG,
    name: `하이델베르크 제${lordsDay}주일 (${questions[0] === questions[1] ? `${questions[0]}문` : `${questions[0]}~${questions[1]}문`})`,
    // No keywords: they would be shared by all 52 topics, so keyword inference
    // would file any untagged post mentioning 하이델베르크 under 제1주일.
    keywords: [],
    isVisible: false,
    order: 1000 + lordsDay,
  }));
}

/** Docs whose slug is not in existingIds. Existing documents are never returned. */
export function pickMissing<T extends { slug: string }>(existingIds: Iterable<string>, docs: T[]): T[] {
  const existing = new Set(existingIds);
  return docs.filter((item) => !existing.has(item.slug));
}
