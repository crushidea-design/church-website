import { collection, getDocsFromServer, query, where } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import { normalizeHymnUrl } from '../../../firebase-functions/src/hymn-url';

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

export async function familyWorshipExists(weekKey: string, admin: boolean, exceptId?: string) {
  const matches = await readWeekPosts(weekKey, admin);
  return matches.some(post => post.id !== exceptId && post.tab === 'family_worship');
}
