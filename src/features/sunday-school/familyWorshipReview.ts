import { collection, getDocsFromServer, query, where } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { normalizeHymnUrl } from '../../../firebase-functions/src/hymn-url';
import { getWeeklyTabIds, WEEKLY_TAB_NAMES } from './home/weeklyMaterials';

const weeklyMaterials = new Set(getWeeklyTabIds('all').filter(id => id !== 'elementary_guide'));

/** One school resource per Sunday and tab. Notices and the old guide are not weekly slots. */
export function isWeeklySchoolTab(tab: string) {
  return weeklyMaterials.has(tab);
}

export function familyWorshipReady(pdfUrl: unknown, youtubeUrl: unknown): boolean {
  return typeof pdfUrl === 'string' && /^https:\/\/[^/\s]+\//.test(pdfUrl) &&
    typeof youtubeUrl === 'string' && !!normalizeHymnUrl(youtubeUrl);
}

// Check both the old and current tab fields. Only admins can check other authors' drafts.
export async function readWeekPosts(weekKey: string, admin: boolean) {
  const matches = await getDocsFromServer(query(collection(db, 'posts'),
    where('category', '==', 'next_generation'), where('nextGenerationWeekKey', '==', weekKey),
    ...(admin ? [] : [where('isPublished', '==', true)])));
  return matches.docs.map(snapshot => {
    const data = snapshot.data();
    return {
      id: snapshot.id,
      tab: String(data.nextGenerationTabSlug || data.subCategory || ''),
      published: data.isPublished === true, archived: data.isArchived === true,
    };
  });
}

/** Check the whole selection in one server read, including older posts outside the current page. */
export async function existingWeeklyMaterials(weekKey: string, tabs: string[], admin: boolean, exceptId?: string) {
  if (weekKey < '2027-01-03') return [];
  const targets = new Set(tabs.filter(isWeeklySchoolTab));
  if (!targets.size) return [];
  const matches = await readWeekPosts(weekKey, admin);
  return matches.filter(post => post.id !== exceptId && targets.has(post.tab));
}

export function existingMaterialMessage(weekKey: string, matches: Awaited<ReturnType<typeof readWeekPosts>>) {
  if (!matches.length) return '';
  const items = matches.map(post => {
    const status = post.archived ? '보관' : post.published ? '공개' : '비공개';
    return WEEKLY_TAB_NAMES[post.tab] + ' (' + status + ')';
  });
  return weekKey + '에 이미 등록된 자료가 있습니다. ' + items.join(', ') + '. 기존 글을 확인해 주세요.';
}
