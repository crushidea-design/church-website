import { auth } from './firebase';
import type { NextGenerationPost } from '../features/next-generation/sharedConstants';

async function requestPosts(ids: Set<string>, options: RequestInit, archive = false): Promise<NextGenerationPost[]> {
  if (!ids.size) return [];
  const params = new URLSearchParams();
  if (archive) params.set('scope', 'archive');
  for (const id of ids) params.append('tab', id);
  const res = await fetch('/api/school/materials?' + params, {
    cache: 'no-store', ...options,
  });
  if (!res.ok) throw Error('Material list unavailable');
  const data = await res.json();
  if (!Array.isArray(data?.posts)) throw Error('Invalid material list');
  return (data.posts as NextGenerationPost[]).filter(p => ids.has(p.nextGenerationTabSlug || p.subCategory || ''));
}

export async function fetchResourcePosts(resourceIds: string[], signal?: AbortSignal, archive = false): Promise<NextGenerationPost[]> {
  const ids = new Set(resourceIds.filter(Boolean));
  if (!ids.size) return [];
  const token = await auth.currentUser?.getIdToken();
  if (signal?.aborted) return [];
  return requestPosts(ids, { headers: token ? { Authorization: 'Bearer ' + token } : {}, signal }, archive);
}

// A sign-in can finish while the public request is in flight. Never attach
// a token or cookie to data that can be re-used by a guest.
export function fetchAnonymousPosts(ids: readonly string[], signal: AbortSignal) {
  return requestPosts(new Set(ids), { credentials: 'omit', signal });
}
