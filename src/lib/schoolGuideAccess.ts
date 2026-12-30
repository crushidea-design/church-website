import { materialClass } from './schoolHomerooms.js';

// Shared by the library, saved links and siteApi. A child's class is never
// a teaching assignment. Both old and new tab fields must be safe.
export const guideClasses = {
  guide_jaram: 'jaram', guide_seum: 'seum', guide_didim: 'didim', elementary_guide: '',
} as const;

type Profile = {
  role?: string; department?: string; departments?: readonly string[];
  groupIds?: readonly string[]; isNextGenerationAdmin?: boolean;
};
export type GuidePost = { nextGenerationTabSlug?: string; subCategory?: string };

export function isGuideTab(tab?: string): tab is keyof typeof guideClasses {
  return !!tab && Object.hasOwn(guideClasses, tab);
}

export function canReadGuideTab(tab: string | undefined, profile?: Profile | null, manager = false) {
  if (!isGuideTab(tab) || manager) return true;
  if (profile?.role !== 'member') return false;
  if (profile.isNextGenerationAdmin === true) return true;
  const teacher = Array.isArray(profile.departments) && profile.departments.length
    ? profile.departments.includes('교사') : profile.department === '교사';
  const assigned = guideClasses[tab];
  return teacher && (!assigned || (Array.isArray(profile.groupIds) && profile.groupIds.some(id => materialClass(id) === assigned)));
}

export function canReadGuide(post: GuidePost, profile?: Profile | null, manager = false) {
  return canReadGuideTab(post.nextGenerationTabSlug, profile, manager)
    && canReadGuideTab(post.subCategory, profile, manager);
}

export function isGuidePost(post: GuidePost) {
  return isGuideTab(post.nextGenerationTabSlug) || isGuideTab(post.subCategory);
}
