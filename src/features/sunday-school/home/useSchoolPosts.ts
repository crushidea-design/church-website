import { useEffect, useMemo, useState } from 'react';
import { collection, doc, getDocFromServer, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../../../lib/firebase';
import { fetchResourcePosts } from '../../../lib/nextGenerationPostQuery';
import { NEXT_GENERATION_PATH, getResourceDepartmentPath } from '../../../lib/nextGenerationResources';
import type { NextGenerationPost } from '../../next-generation/sharedConstants';
import { SCHOOL_DEPARTMENT_SLUG } from './libraryTabs';
import { loadPublicMaterials, peekPublicMaterials, usesPublicMaterials } from './publicMaterials';

/** Same query shape as fetchUnpublishedPreparationPosts (site admin only). */
async function fetchUnpublishedPosts(): Promise<NextGenerationPost[]> {
  const snapshot = await getDocs(
    query(
      collection(db, 'posts'),
      where('isPublished', '==', false),
      where('category', '==', 'next_generation'),
      orderBy('createdAt', 'desc'),
      limit(100),
    ),
  );
  return snapshot.docs.map((postDoc) => ({ ...postDoc.data(), id: postDoc.id }) as NextGenerationPost);
}

const isSchoolPost = (post: NextGenerationPost, tabIds: string[]) => {
  if (post.isArchived === true) return false;
  const departmentSlug =
    post.nextGenerationDepartmentSlug ||
    getResourceDepartmentPath(post.subCategory).replace(`${NEXT_GENERATION_PATH}/`, '');
  if (departmentSlug !== SCHOOL_DEPARTMENT_SLUG) return false;
  return tabIds.includes(post.nextGenerationTabSlug || post.subCategory || '');
};

// Show published lessons immediately, even when the admin's draft query
// is slow. Avoid an empty state until both lists are available.
export async function showSchoolPosts(
  ids: string[], rows: NextGenerationPost[], drafts: Promise<NextGenerationPost[]> | undefined,
  signal: AbortSignal, show: (posts: NextGenerationPost[]) => void,
) {
  if (signal.aborted) return;
  const posts = rows.filter(post => isSchoolPost(post, ids) && post.isPublished === true);
  if (posts.length || !drafts) show(posts);
  if (!drafts) return;
  const pending = await drafts;
  if (signal.aborted) return;
  const seen = new Set(rows.map(post => post.id));
  const extra = pending.filter(post => !seen.has(post.id) && isSchoolPost(post, ids));
  if (extra.length || !posts.length) show([...posts, ...extra]);
}

/**
 * Posts for the given tabs (published ones; plus unpublished ones for the site
 * admin only, since the rules would deny that query for everyone else).
 */
export function useSchoolPosts(tabIds: string[], includeUnpublished: boolean, userId: string | null, sunday: string, archive = false) {
  const idsKey = tabIds.join('|');
  const [attempt, setAttempt] = useState(0);
  const retry = () => setAttempt(value => value + 1);
  // Never carry over a previous viewer's results, even for one render.
  const request = useMemo(() => {
    const ids = idsKey ? idsKey.split('|') : [];
    const guest = !archive && usesPublicMaterials(ids, userId, includeUnpublished);
    const initial = guest && !attempt
      ? peekPublicMaterials(sunday)?.filter(post => isSchoolPost(post, ids))
      : undefined;
    return { ids, includeUnpublished, guest, initial, sunday, userId, attempt };
  }, [idsKey, includeUnpublished, userId, sunday, attempt, archive]);
  const [result, setResult] = useState<{
    request: typeof request;
    posts: NextGenerationPost[];
    error: string | null;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const { ids, includeUnpublished, guest, sunday } = request;
    const load = async () => {
      try {
        // Only the anonymous promise is shared across visits. The account's
        // request can be cancelled when its identity or assigned tabs change.
        const drafts = includeUnpublished ? fetchUnpublishedPosts().catch(err => {
          if (!signal.aborted) console.error('Error fetching unpublished posts:', err);
          return [];
        }) : undefined;
        const rows = await (guest ? loadPublicMaterials(sunday) : fetchResourcePosts(ids, signal, archive));
        await showSchoolPosts(ids, rows, drafts, signal, posts => setResult({ request, posts, error: null }));
      } catch (err) {
        if (signal.aborted) return;
        console.error('Error fetching next generation posts:', err);
        setResult({ request, posts: [], error: '자료를 불러오는 중 오류가 발생했습니다.' });
        try {
          handleFirestoreError(err, OperationType.GET, 'posts');
        } catch {
          // handleFirestoreError rethrows; the message above is enough for the UI.
        }
      }
    };
    void load();
    return () => controller.abort();
  }, [request, archive]);

  const current = result?.request === request ? result : null;
  const posts = current?.posts ?? request.initial;
  // A Sunday tab may be open before the scheduled publisher runs. Check
  // just its one document while waiting, then reload through the normal
  // role-filtered list once so the card and journey change together.
  const waitingForSheet = !archive && !!userId && request.ids.includes('family_worship') &&
    !!posts && !current?.error && !posts.some(post => post.isPublished && post.nextGenerationWeekKey === sunday &&
      (post.nextGenerationTabSlug || post.subCategory) === 'family_worship');
  useEffect(() => {
    if (!waitingForSheet) return;
    let cancelled = false;
    let checking = false;
    const delay = 10 * 60_000;
    let lastCheck = Date.now();
    const check = async () => {
      if (checking || document.hidden || Date.now() - lastCheck < delay) return;
      checking = true;
      lastCheck = Date.now();
      try {
        const post = (await getDocFromServer(doc(db, 'posts', 'family-worship-' + sunday))).data();
        if (!cancelled && post?.isPublished === true && !post.isArchived &&
            post.nextGenerationTabSlug === 'family_worship' && post.nextGenerationWeekKey === sunday) {
          setAttempt(value => value + 1);
        }
      } catch {
        // The unpublished document can be unreadable. Keep the last sheet.
      } finally {
        checking = false;
      }
    };
    const timer = window.setInterval(check, delay);
    document.addEventListener('visibilitychange', check);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [waitingForSheet, sunday, userId]);

  return { posts: posts ?? [], loading: !posts, error: current?.error ?? null, retry };
}
