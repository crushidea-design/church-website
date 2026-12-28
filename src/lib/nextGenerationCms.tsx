import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import { NEXT_GENERATION_TOPIC_OPTIONS, NextGenerationTopicOption } from './nextGenerationTopics';

export type NextGenerationIconName =
  | 'CalendarDays'
  | 'FileText'
  | 'BookMarked'
  | 'ClipboardList'
  | 'HeartHandshake'
  | 'Sparkles'
  | 'Users';

export interface NextGenerationDepartment {
  id: string;
  slug: string;
  name: string;
  description: string;
  image: string;
  heroTitle: string;
  heroDescription: string;
  heroClassName: string;
  badgeClassName: string;
  guestPostLimit?: number;
  isVisible: boolean;
  order: number;
}

export interface NextGenerationResourceTab {
  id: string;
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

export interface NextGenerationTopic extends NextGenerationTopicOption {
  id: string;
  slug: string;
  /** Empty means the topic is shared by every department. */
  departmentSlug: string;
  name: string;
  keywords: string[];
  isVisible: boolean;
  order: number;
}

export type NextGenerationIntroSectionType = 'text' | 'highlights' | 'gallery';

export const PROTECTED_NEXT_GEN_DEPARTMENT_SLUGS = ['elementary', 'young-adults'] as const;

export const PROTECTED_NEXT_GEN_TAB_SLUGS = [
  'elementary_weekly',
  'elementary_script',
  'elementary_workbook',
  'elementary_guide',
  'family_column',
  'pilgrim_lecture',
] as const;

export const NEXT_GEN_HERO_CLASS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'bg-white', label: '기본 (흰색)' },
  { value: 'bg-amber-50', label: '엠버 50' },
  { value: 'bg-sky-50', label: '스카이 50' },
  { value: 'bg-emerald-50', label: '에메랄드 50' },
  { value: 'bg-rose-50', label: '로즈 50' },
  { value: 'bg-stone-50', label: '스톤 50' },
];

export const NEXT_GEN_BADGE_CLASS_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'bg-white text-coral-800', label: '흰색 배지 / 코랄 글자' },
  { value: 'bg-sky-100 text-emerald-950', label: '스카이 배지 / 에메랄드 글자' },
  { value: 'bg-amber-100 text-emerald-950', label: '엠버 배지 / 에메랄드 글자' },
  { value: 'bg-emerald-100 text-emerald-900', label: '에메랄드 배지 / 진녹색 글자' },
  { value: 'bg-rose-100 text-rose-900', label: '로즈 배지 / 진로즈 글자' },
];

export interface NextGenerationIntroSection {
  id: string;
  departmentSlug: string;
  title: string;
  sectionType: NextGenerationIntroSectionType;
  paragraphs: string[];
  highlights: string[];
  gallery: Array<{ src: string; alt: string }>;
  isVisible: boolean;
  order: number;
}

export const DEFAULT_NEXT_GENERATION_DEPARTMENTS: NextGenerationDepartment[] = [
  {
    id: 'elementary',
    slug: 'elementary',
    name: '유초등부',
    description: '말씀을 듣고, 질문하고, 삶으로 이어 가는 어린이 공동체입니다.',
    image: '/next-generation-2026.png',
    heroTitle: '예배가 한 주의 삶으로 이어지도록',
    heroDescription: '이번 주 강의원고, 공과, 공과가이드, 부모 칼럼을 한곳에서 확인합니다.',
    heroClassName: 'bg-amber-50',
    badgeClassName: 'bg-white text-coral-800',
    isVisible: true,
    order: 1,
  },
  {
    id: 'young-adults',
    slug: 'young-adults',
    name: '청년부',
    description: '복음 안에서 부르심을 찾고 함께 자라 가는 청년 공동체입니다.',
    image: '/young-adults-pilgrims-progress.png',
    heroTitle: '복음 안에서 함께 걸어갑니다',
    heroDescription: '천로역정 특강과 수련회 자료를 한곳에서 확인합니다.',
    heroClassName: 'bg-white',
    badgeClassName: 'bg-sky-100 text-emerald-950',
    guestPostLimit: 4,
    isVisible: true,
    order: 2,
  },
];

export const DEFAULT_NEXT_GENERATION_TABS: NextGenerationResourceTab[] = [
  {
    id: 'elementary_weekly',
    slug: 'elementary_weekly',
    departmentSlug: 'elementary',
    name: '이번주 강의자료',
    description: '해당 주일에 필요한 강의원고, 공과, 공과 가이드, 가정 자료를 모아 보여줍니다.',
    iconName: 'CalendarDays',
    isVisible: true,
    order: 1,
    isGuestOpen: true,
    isWeeklyGroup: true,
    useWeekKey: false,
    useTopic: false,
  },
  {
    id: 'elementary_script',
    slug: 'elementary_script',
    departmentSlug: 'elementary',
    name: '강의원고',
    description: '',
    iconName: 'FileText',
    isVisible: true,
    order: 2,
    isGuestOpen: false,
    isWeeklyGroup: false,
    useWeekKey: true,
    useTopic: true,
  },
  {
    id: 'elementary_workbook',
    slug: 'elementary_workbook',
    departmentSlug: 'elementary',
    name: '공과',
    description: '',
    iconName: 'BookMarked',
    isVisible: true,
    order: 3,
    isGuestOpen: false,
    isWeeklyGroup: false,
    useWeekKey: true,
    useTopic: true,
  },
  {
    id: 'elementary_guide',
    slug: 'elementary_guide',
    departmentSlug: 'elementary',
    name: '공과 가이드',
    description: '',
    iconName: 'ClipboardList',
    isVisible: true,
    order: 4,
    isGuestOpen: false,
    isWeeklyGroup: false,
    useWeekKey: true,
    useTopic: true,
  },
  {
    id: 'family_column',
    slug: 'family_column',
    departmentSlug: 'elementary',
    name: '예배를 잇는 가정',
    description: '',
    iconName: 'HeartHandshake',
    isVisible: true,
    order: 5,
    isGuestOpen: false,
    isWeeklyGroup: false,
    useWeekKey: true,
    useTopic: true,
  },
  {
    id: 'family_worship',
    slug: 'family_worship',
    departmentSlug: 'elementary',
    name: '가정예배',
    description: '매주 가정에서 함께 드리는 가정예배 교안과 시편찬송 영상을 모았습니다.',
    iconName: 'HeartHandshake',
    isVisible: true,
    order: 6,
    isGuestOpen: false,
    isWeeklyGroup: false,
    useWeekKey: true,
    useTopic: true,
  },
  {
    id: 'summer_bible_school',
    slug: 'summer_bible_school',
    departmentSlug: 'elementary',
    name: '여름성경학교',
    description: '여름성경학교 준비와 진행 자료를 함께 모읍니다.',
    iconName: 'Sparkles',
    isVisible: true,
    order: 7,
    isGuestOpen: false,
    isWeeklyGroup: false,
    useWeekKey: false,
    useTopic: false,
  },
  {
    id: 'pilgrim_lecture',
    slug: 'pilgrim_lecture',
    departmentSlug: 'young-adults',
    name: '천로역정 특강',
    description: '천로역정 특강 자료와 나눔 질문을 확인합니다.',
    iconName: 'BookMarked',
    isVisible: true,
    order: 1,
    isGuestOpen: true,
    isWeeklyGroup: false,
    useWeekKey: false,
    useTopic: false,
  },
  {
    id: 'podcast_review',
    slug: 'podcast_review',
    departmentSlug: 'young-adults',
    name: '복습 팟캐스트',
    description: '주일 천로역정 특강의 내용을 팟캐스트를 통해 복습합니다.',
    iconName: 'FileText',
    isVisible: true,
    order: 2,
    isGuestOpen: false,
    isWeeklyGroup: false,
    useWeekKey: false,
    useTopic: false,
  },
  {
    id: 'retreat_materials',
    slug: 'retreat_materials',
    departmentSlug: 'young-adults',
    name: '수련회 자료',
    description: '청년부 수련회 준비와 모임 자료를 모읍니다.',
    iconName: 'ClipboardList',
    isVisible: true,
    order: 3,
    isGuestOpen: false,
    isWeeklyGroup: false,
    useWeekKey: false,
    useTopic: false,
  },
];

export const DEFAULT_NEXT_GENERATION_TOPICS: NextGenerationTopic[] = NEXT_GENERATION_TOPIC_OPTIONS.map(
  (topic, index) => ({
    id: topic.id,
    slug: topic.id,
    departmentSlug: topic.departmentSlug || '',
    name: topic.name,
    keywords: topic.keywords,
    isVisible: topic.isVisible !== false,
    order: topic.order ?? index + 1,
  })
);

export const normalizeNextGenerationTopicDoc = (id: string, data: any): NextGenerationTopic => ({
  id,
  slug: data?.slug || id,
  departmentSlug: data?.departmentSlug || '',
  name: data?.name || id,
  keywords: Array.isArray(data?.keywords) ? data.keywords.filter((keyword: unknown) => typeof keyword === 'string') : [],
  isVisible: data?.isVisible !== false,
  order: typeof data?.order === 'number' ? data.order : 0,
});

export const DEFAULT_NEXT_GENERATION_INTRO_SECTIONS: NextGenerationIntroSection[] = [
  {
    id: 'elementary_intro_1',
    departmentSlug: 'elementary',
    title: '예배 중심 교육',
    sectionType: 'text',
    paragraphs: [
      '다음세대 교육의 중심은 전세대가 함께 드리는 언약 공동체의 예배입니다.',
      '주일 예배를 준비하며 말씀을 듣고 삶으로 이어가도록 돕습니다.',
    ],
    highlights: [],
    gallery: [],
    isVisible: true,
    order: 1,
  },
  {
    id: 'elementary_intro_2',
    departmentSlug: 'elementary',
    title: '가정과 동행',
    sectionType: 'highlights',
    paragraphs: [
      '교회와 가정이 분리되지 않고 한 흐름 안에서 자녀의 신앙을 세워갑니다.',
    ],
    highlights: [
      '주일 말씀을 가정에서 다시 나눌 수 있는 주간 자료 제공',
      '부모와 자녀가 함께 기도하고 실천할 수 있는 질문 제시',
    ],
    gallery: [],
    isVisible: true,
    order: 2,
  },
  {
    id: 'young_adults_intro_1',
    departmentSlug: 'young-adults',
    title: '말씀과 공동체',
    sectionType: 'text',
    paragraphs: [
      '청년부는 말씀 앞에서 질문하고 함께 분별하며 복음 안에서 성장합니다.',
      '특강, 복습, 수련회 자료를 통해 한 주의 신앙 여정을 이어갑니다.',
    ],
    highlights: [],
    gallery: [],
    isVisible: true,
    order: 1,
  },
];

export const seedNextGenerationCmsIfEmpty = async () => {
  const existing = await getDocs(query(collection(db, 'next_generation_departments'), limit(1)));
  if (!existing.empty) return false;

  const batch = writeBatch(db);
  const now = serverTimestamp();

  DEFAULT_NEXT_GENERATION_DEPARTMENTS.forEach((department) => {
    batch.set(doc(db, 'next_generation_departments', department.slug), {
      ...department,
      updatedAt: now,
      createdAt: now,
    });
  });

  DEFAULT_NEXT_GENERATION_TABS.forEach((tab) => {
    batch.set(doc(db, 'next_generation_resource_tabs', tab.slug), {
      ...tab,
      updatedAt: now,
      createdAt: now,
    });
  });

  DEFAULT_NEXT_GENERATION_INTRO_SECTIONS.forEach((section) => {
    batch.set(doc(db, 'next_generation_intro_sections', section.id), {
      ...section,
      updatedAt: now,
      createdAt: now,
    });
  });

  DEFAULT_NEXT_GENERATION_TOPICS.forEach((topic) => {
    batch.set(doc(db, 'next_generation_topics', topic.slug), {
      ...topic,
      updatedAt: now,
      createdAt: now,
    });
  });

  await batch.commit();
  return true;
};

export const getMissingDefaultNextGenerationTabs = (existingTabs: Pick<NextGenerationResourceTab, 'slug'>[]) => {
  const existingSlugs = new Set(existingTabs.map((tab) => tab.slug));
  return DEFAULT_NEXT_GENERATION_TABS.filter((tab) => !existingSlugs.has(tab.slug));
};

export const syncMissingDefaultNextGenerationTabs = async () => {
  const snapshot = await getDocs(collection(db, 'next_generation_resource_tabs'));
  const existingTabs = snapshot.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as NextGenerationResourceTab));
  const missingTabs = getMissingDefaultNextGenerationTabs(existingTabs);

  if (missingTabs.length === 0) return 0;

  const batch = writeBatch(db);
  const now = serverTimestamp();
  missingTabs.forEach((tab) => {
    batch.set(doc(db, 'next_generation_resource_tabs', tab.slug), {
      ...tab,
      updatedAt: now,
      createdAt: now,
    });
  });

  await batch.commit();
  return missingTabs.length;
};

/**
 * Topics are seeded once with the rest of the CMS, so sites created before the
 * topic catalog existed need the defaults backfilled separately.
 */
export const getMissingDefaultNextGenerationTopics = (existingTopics: Pick<NextGenerationTopic, 'slug'>[]) => {
  const existingSlugs = new Set(existingTopics.map((topic) => topic.slug));
  return DEFAULT_NEXT_GENERATION_TOPICS.filter((topic) => !existingSlugs.has(topic.slug));
};

export const syncMissingDefaultNextGenerationTopics = async () => {
  const migrationRef = doc(db, 'settings', 'next_generation_topic_catalog_v1');
  const migrationSnapshot = await getDoc(migrationRef);
  if (migrationSnapshot.exists()) return 0;

  const snapshot = await getDocs(collection(db, 'next_generation_topics'));
  const existingTopics = snapshot.docs.map((d) => normalizeNextGenerationTopicDoc(d.id, d.data()));
  const missingTopics = getMissingDefaultNextGenerationTopics(existingTopics);

  const batch = writeBatch(db);
  const now = serverTimestamp();
  missingTopics.forEach((topic) => {
    batch.set(doc(db, 'next_generation_topics', topic.slug), {
      ...topic,
      updatedAt: now,
      createdAt: now,
    });
  });
  batch.set(migrationRef, {
    version: 1,
    completedAt: now,
  });

  await batch.commit();
  return missingTopics.length;
};

interface NextGenerationCmsContextType {
  loading: boolean;
  tabsLoading: boolean;
  topicsLoading: boolean;
  departments: NextGenerationDepartment[];
  tabs: NextGenerationResourceTab[];
  introSections: NextGenerationIntroSection[];
  topics: NextGenerationTopic[];
  /** False when the context falls back to defaults outside the provider. */
  isProvided: boolean;
}

const NextGenerationCmsContext = createContext<NextGenerationCmsContextType>({
  loading: true,
  tabsLoading: true,
  topicsLoading: true,
  departments: DEFAULT_NEXT_GENERATION_DEPARTMENTS,
  tabs: DEFAULT_NEXT_GENERATION_TABS,
  introSections: DEFAULT_NEXT_GENERATION_INTRO_SECTIONS,
  topics: DEFAULT_NEXT_GENERATION_TOPICS,
  isProvided: false,
});

export const isServerConfirmedCatalogSnapshot = (snapshot: { metadata: { fromCache: boolean } }) =>
  !snapshot.metadata.fromCache;

export function NextGenerationCmsProvider({ children, listen = true, resourcesOnly = false }: {
  children: React.ReactNode; listen?: boolean; resourcesOnly?: boolean;
}) {
  const [loading, setLoading] = useState(true);
  const [tabsLoading, setTabsLoading] = useState(true);
  const [topicsLoading, setTopicsLoading] = useState(true);
  const [departments, setDepartments] = useState<NextGenerationDepartment[]>(DEFAULT_NEXT_GENERATION_DEPARTMENTS);
  const [tabs, setTabs] = useState<NextGenerationResourceTab[]>(DEFAULT_NEXT_GENERATION_TABS);
  const [introSections, setIntroSections] = useState<NextGenerationIntroSection[]>(DEFAULT_NEXT_GENERATION_INTRO_SECTIONS);
  const [topics, setTopics] = useState<NextGenerationTopic[]>(DEFAULT_NEXT_GENERATION_TOPICS);

  // The school library uses tabs and topics. Keep those subscriptions alive
  // when moving between the library and a page that needs the full catalog.
  useEffect(() => {
    if (!listen || resourcesOnly) return;
    const unsubs = [
      onSnapshot(
        query(collection(db, 'next_generation_departments'), orderBy('order', 'asc')),
        (snapshot) => {
          if (!snapshot.empty) {
            setDepartments(snapshot.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as NextGenerationDepartment)));
          }
          setLoading(false);
        },
        () => setLoading(false)
      ),
      onSnapshot(query(collection(db, 'next_generation_intro_sections'), orderBy('order', 'asc')), (snapshot) => {
        if (!snapshot.empty) {
          setIntroSections(snapshot.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as NextGenerationIntroSection)));
        }
      }),
    ];
    return () => unsubs.forEach((unsubscribe) => unsubscribe());
  }, [listen, resourcesOnly]);

  useEffect(() => {
    if (!listen) return;
    const unsubs = [
      onSnapshot(
        query(collection(db, 'next_generation_resource_tabs'), orderBy('order', 'asc')),
        (snapshot) => {
          if (!snapshot.empty) {
            setTabs(snapshot.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as NextGenerationResourceTab)));
          }
          setTabsLoading(false);
        },
        () => setTabsLoading(false)
      ),
      onSnapshot(
        query(collection(db, 'next_generation_topics'), orderBy('order', 'asc')),
        { includeMetadataChanges: true },
        (snapshot) => {
          setTopics(snapshot.docs.map((d) => normalizeNextGenerationTopicDoc(d.id, d.data())));
          if (isServerConfirmedCatalogSnapshot(snapshot)) {
            setTopicsLoading(false);
          }
        },
        () => undefined
      ),
    ];

    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [listen]);

  const value = useMemo(
    () => ({ loading, tabsLoading, topicsLoading, departments, tabs, introSections, topics, isProvided: true }),
    [loading, tabsLoading, topicsLoading, departments, tabs, introSections, topics]
  );

  return <NextGenerationCmsContext.Provider value={value}>{children}</NextGenerationCmsContext.Provider>;
}

export const useNextGenerationCms = () => useContext(NextGenerationCmsContext);

/**
 * Topic catalog for pages that may live outside NextGenerationCmsProvider
 * (e.g. the shared post editor). Inside the provider it reuses the existing
 * subscription; outside it opens its own.
 */
export const useNextGenerationTopicCatalog = () => {
  const { topics, tabs, isProvided, tabsLoading, topicsLoading } = useContext(NextGenerationCmsContext);
  const [standaloneTopics, setStandaloneTopics] = useState<NextGenerationTopic[]>(DEFAULT_NEXT_GENERATION_TOPICS);
  const [standaloneTabs, setStandaloneTabs] = useState<NextGenerationResourceTab[]>(DEFAULT_NEXT_GENERATION_TABS);
  const [standaloneTopicsLoading, setStandaloneTopicsLoading] = useState(true);
  const [standaloneTabsLoading, setStandaloneTabsLoading] = useState(true);

  useEffect(() => {
    if (isProvided) return;

    const unsubscribeTopics = onSnapshot(
      query(collection(db, 'next_generation_topics'), orderBy('order', 'asc')),
      { includeMetadataChanges: true },
      (snapshot) => {
        setStandaloneTopics(snapshot.docs.map((d) => normalizeNextGenerationTopicDoc(d.id, d.data())));
        if (isServerConfirmedCatalogSnapshot(snapshot)) {
          setStandaloneTopicsLoading(false);
        }
      },
      () => undefined
    );
    const unsubscribeTabs = onSnapshot(
      query(collection(db, 'next_generation_resource_tabs'), orderBy('order', 'asc')),
      (snapshot) => {
        if (!snapshot.empty) {
          setStandaloneTabs(snapshot.docs.map((d) => ({ id: d.id, ...(d.data() as any) } as NextGenerationResourceTab)));
        }
        setStandaloneTabsLoading(false);
      },
      () => setStandaloneTabsLoading(false)
    );

    return () => {
      unsubscribeTopics();
      unsubscribeTabs();
    };
  }, [isProvided]);

  return isProvided
    ? { topics, tabs, loading: topicsLoading || tabsLoading }
    : {
        topics: standaloneTopics,
        tabs: standaloneTabs,
        loading: standaloneTopicsLoading || standaloneTabsLoading,
      };
};

export const useNextGenerationTopics = (): NextGenerationTopic[] =>
  useNextGenerationTopicCatalog().topics;

export const normalizeCmsSlug = (value: string) =>
  value
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

export const upsertNextGenerationDepartment = async (
  slug: string,
  payload: Omit<NextGenerationDepartment, 'id' | 'slug'>
) => {
  await setDoc(
    doc(db, 'next_generation_departments', slug),
    {
      ...payload,
      slug,
      updatedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
    },
    { merge: true }
  );
};

export const upsertNextGenerationTab = async (
  slug: string,
  payload: Omit<NextGenerationResourceTab, 'id' | 'slug'>
) => {
  await setDoc(
    doc(db, 'next_generation_resource_tabs', slug),
    {
      ...payload,
      slug,
      updatedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
    },
    { merge: true }
  );
};

export const upsertNextGenerationTopic = async (
  slug: string,
  payload: Omit<NextGenerationTopic, 'id' | 'slug'>
) => {
  await setDoc(
    doc(db, 'next_generation_topics', slug),
    {
      ...payload,
      slug,
      updatedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
    },
    { merge: true }
  );
};

export const upsertNextGenerationIntroSection = async (
  id: string,
  payload: Omit<NextGenerationIntroSection, 'id'>
) => {
  await setDoc(
    doc(db, 'next_generation_intro_sections', id),
    {
      ...payload,
      updatedAt: serverTimestamp(),
      createdAt: serverTimestamp(),
    },
    { merge: true }
  );
};
