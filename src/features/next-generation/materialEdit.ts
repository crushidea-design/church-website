import { supportsNextGenerationTopic } from '../../lib/nextGenerationTopics';
import { CLASS_TAB_IDS, GUIDE_TAB_IDS } from '../sunday-school/home/weeklyMaterials';
import { releaseDay } from '../sunday-school/releaseDay';
import { isSunday } from '../sunday-school/uploadPolicy';
import { isElementaryWeeklyResource } from './sharedConstants';

type CatalogTab = {
  id: string; slug?: string; departmentSlug?: string;
  useWeekKey?: boolean; useTopic?: boolean; isVisible?: boolean;
};

const CLASS_MATERIAL_TABS = [CLASS_TAB_IDS, GUIDE_TAB_IDS]
  .flatMap(tabs => Object.values(tabs)).filter(id => id !== undefined);

export type MaterialSource = {
  nextGenerationTabSlug?: string; subCategory?: string; nextGenerationDepartmentSlug?: string;
  nextGenerationWeekKey?: string; nextGenerationTopicId?: string; isPublished?: boolean;
  isArchived?: boolean; updatedAt?: unknown;
};

export function materialFields(post: MaterialSource, tabs: CatalogTab[]) {
  const tab = post.nextGenerationTabSlug || post.subCategory || '';
  const config = tabs.find(item => (item.slug || item.id) === tab);
  const classMaterial = (CLASS_MATERIAL_TABS as string[]).includes(tab);
  const standard = isElementaryWeeklyResource(tab) || classMaterial;
  const department = post.nextGenerationDepartmentSlug || config?.departmentSlug || (standard ? 'elementary' : '');
  const school = department === 'elementary';
  return {
    tab, department, school, hidden: config?.isVisible === false,
    family: school && tab === 'family_worship',
    classMaterial: school && classMaterial,
    weekly: !!config?.useWeekKey || (school && standard),
    topic: !!config?.useTopic || (school && (classMaterial || supportsNextGenerationTopic(tab))),
  };
}

export type MaterialFields = ReturnType<typeof materialFields>;

export function materialWeekError(fields: MaterialFields, source: MaterialSource, week: string, today: string) {
  if (!fields.weekly || !fields.school) return null;
  // A legacy post with no date can still be edited without inventing a Sunday.
  if (!week && !source.nextGenerationWeekKey && !fields.classMaterial) return null;
  if (!isSunday(week)) return '해당 주일에 일요일 날짜를 입력해 주세요.';
  if (fields.classMaterial && week < '2027-01-03') return '새 반 자료는 2027년 1월 3일부터 등록할 수 있습니다.';
  if (source.isPublished === true && week !== source.nextGenerationWeekKey && week >= '2027-01-03' && releaseDay(week, fields.tab) > today) {
    return '공개 중인 자료를 미래 주일로 옮길 수 없습니다. 비공개로 전환한 뒤 수정해 주세요.';
  }
  return null;
}

// Firestore updates are partial. Never clear a stored week or hidden topic just
// because the current catalog omits its tab, or this editor cannot display it.
export function materialMetadataPatch(
  fields: MaterialFields, source: MaterialSource, week: string, chosenTopic: string | null,
) {
  return {
    ...(fields.weekly && week && week !== source.nextGenerationWeekKey ? { nextGenerationWeekKey: week } : {}),
    ...(fields.topic && chosenTopic && chosenTopic !== source.nextGenerationTopicId
      ? { nextGenerationTopicId: chosenTopic } : {}),
  };
}
