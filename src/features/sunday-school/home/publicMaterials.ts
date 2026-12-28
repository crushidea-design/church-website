import { fetchAnonymousPosts } from '../../../lib/nextGenerationPostQuery';
import { isGuidePost } from '../../../lib/schoolGuideAccess';
import type { NextGenerationPost } from '../../next-generation/sharedConstants';
import { GUEST_WEEKLY_TAB_IDS } from './weeklyMaterials';

// Only a guest's two public tabs, in this document's memory. Never persist
// material responses, and never put a signed-in request in this slot.
const FRESH_MS = 15_000;
const MAX_AGE_MS = 60_000;
type Snapshot = { sunday: string; posts: NextGenerationPost[]; received: number };
let snapshot: Snapshot | undefined;
let pending: { sunday: string; promise: Promise<NextGenerationPost[]> } | undefined;

export function clearPublicMaterials() {
  snapshot = undefined;
  pending = undefined;
}

export function usesPublicMaterials(ids: string[], userId: string | null, includeDrafts: boolean) {
  return userId === null && !includeDrafts && ids.length === GUEST_WEEKLY_TAB_IDS.length
    && GUEST_WEEKLY_TAB_IDS.every(id => ids.includes(id));
}

export function peekPublicMaterials(sunday: string, maxAge = MAX_AGE_MS) {
  if (!snapshot || snapshot.sunday !== sunday) return;
  const age = Date.now() - snapshot.received;
  if (age >= 0 && age < maxAge) return snapshot.posts;
}

export function loadPublicMaterials(sunday: string) {
  const fresh = peekPublicMaterials(sunday, FRESH_MS);
  if (fresh) return Promise.resolve(fresh);
  if (pending?.sunday === sunday) return pending.promise;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  const promise = fetchAnonymousPosts(GUEST_WEEKLY_TAB_IDS, controller.signal)
    .then(rows => {
      const posts = rows.filter(post => post.isPublished === true && !post.isArchived && !isGuidePost(post));
      if (pending?.promise === promise) snapshot = { sunday, posts, received: Date.now() };
      return posts;
    })
    .catch(error => {
      if (pending?.promise === promise) snapshot = undefined;
      throw error;
    })
    .finally(() => {
      clearTimeout(timer);
      if (pending?.promise === promise) pending = undefined;
    });
  pending = { sunday, promise };
  return promise;
}
