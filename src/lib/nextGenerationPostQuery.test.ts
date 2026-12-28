import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { fetchList } = vi.hoisted(() => ({ fetchList: vi.fn() }));
vi.mock('./firebase', () => ({ auth: { currentUser: null } }));
import { fetchResourcePosts } from './nextGenerationPostQuery';

const posts = [
  { id: 'moved-in', subCategory: 'old', nextGenerationTabSlug: 'current' },
  { id: 'canonical-only', nextGenerationTabSlug: 'current' },
  { id: 'legacy', subCategory: 'current' },
  { id: 'empty-canonical', subCategory: 'current', nextGenerationTabSlug: '' },
  { id: 'moved-out', subCategory: 'current', nextGenerationTabSlug: 'other' },
  { id: 'unclassified' },
];

describe('resource post queries', () => {
  beforeEach(() => {
    fetchList.mockReset().mockImplementation(async () => Response.json({ posts }));
    vi.stubGlobal('fetch', fetchList);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('keeps moved and canonical-only posts and excludes posts moved elsewhere', async () => {
    const result = await fetchResourcePosts(['current', 'current', '']);
    expect(result.map((post) => post.id)).toEqual(['moved-in', 'canonical-only', 'legacy', 'empty-canonical']);
    expect(fetchList).toHaveBeenCalledOnce();
  });

  it('requests only selected tabs, without caching results or trusting a client role', async () => {
    await fetchResourcePosts(['current', 'current', '']);
    expect(fetchList).toHaveBeenCalledWith('/api/school/materials?tab=current', { cache: 'no-store', headers: {} });
  });

  it('does not read posts for an empty weekly group', async () => {
    expect(await fetchResourcePosts([''])).toEqual([]);
    expect(fetchList).not.toHaveBeenCalled();
  });

  it('does not start a superseded request after the token resolves', async () => {
    const controller = new AbortController();
    const result = fetchResourcePosts(['current'], controller.signal);
    controller.abort();
    expect(await result).toEqual([]);
    expect(fetchList).not.toHaveBeenCalled();
  });

  it('cancels a running request when the class selection is replaced', async () => {
    const controller = new AbortController();
    await fetchResourcePosts(['current'], controller.signal);
    expect(fetchList.mock.calls[0][1].signal).toBe(controller.signal);
  });

  it('supports weekly groups spanning more than 30 tabs without duplicate results', async () => {
    const ids = ['current', 'other', ...Array.from({ length: 31 }, (_, index) => `tab_${index}`)];
    expect((await fetchResourcePosts(ids)).map((post) => post.id)).toEqual(posts.slice(0, 5).map((post) => post.id));
    expect(fetchList).toHaveBeenCalledOnce();
  });

  it('propagates read failures to the screen', async () => {
    fetchList.mockRejectedValue(new Error('offline'));
    await expect(fetchResourcePosts(['current'])).rejects.toThrow('offline');
  });
});
