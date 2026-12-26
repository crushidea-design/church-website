import { auth } from './firebase';
import type { NextGenerationPost } from '../features/next-generation/sharedConstants';

export async function fetchResourcePosts(resourceIds: string[]): Promise<NextGenerationPost[]> {
  const ids = new Set(resourceIds.filter(Boolean));
  if (!ids.size) return [];
  const params = new URLSearchParams();
  for (const id of ids) params.append('tab', id);
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch('/api/school/materials?' + params, {
    cache: 'no-store', headers: token ? { Authorization: 'Bearer ' + token } : {},
  });
  if (!res.ok) throw Error('Material list unavailable');
  const data = await res.json();
  if (!Array.isArray(data?.posts)) throw Error('Invalid material list');
  return (data.posts as NextGenerationPost[]).filter(p => ids.has(p.nextGenerationTabSlug || p.subCategory || ''));
}
