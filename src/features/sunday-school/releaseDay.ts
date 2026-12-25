import { guideClass } from './home/weeklyMaterials';
import type { SchoolClassId } from './types';

/** Teachers prepare with the class guides, so they open one Sunday ahead. */
export const GUIDE_LEAD_DAYS = 7;

/**
 * First day (Korea, YYYY-MM-DD) a week's material may be public. The publisher,
 * upload form, editor and selective publish must all use this same rule.
 */
export function releaseDay(week: string, tab?: string): string {
  if (!guideClass(tab)) return week;
  const day = new Date(week + 'T12:00:00Z');
  if (Number.isNaN(day.getTime())) return week;
  day.setUTCDate(day.getUTCDate() - GUIDE_LEAD_DAYS);
  return day.toISOString().slice(0, 10);
}

/**
 * The early week is for those who teach the class. Parents of the class see its
 * guide from the Sunday itself, even though the post is already published.
 */
export function guideOpenFor(post: { nextGenerationTabSlug?: string; subCategory?: string; nextGenerationWeekKey?: string },
  today: string, taught: readonly SchoolClassId[]): boolean {
  const id = guideClass(post.nextGenerationTabSlug || post.subCategory);
  return !id || taught.includes(id) || !post.nextGenerationWeekKey || post.nextGenerationWeekKey <= today;
}

/** '2027.01.10 주일'. Guides go up a week early, so the upload date would name the wrong Sunday. */
export function lessonDate(week?: string): string {
  return week && /^\d{4}-\d{2}-\d{2}$/.test(week) ? week.replaceAll('-', '.') + ' 주일' : '';
}
