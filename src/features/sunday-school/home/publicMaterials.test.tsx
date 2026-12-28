import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearPublicMaterials, loadPublicMaterials, peekPublicMaterials } from './publicMaterials';
import { useSchoolPosts } from './useSchoolPosts';

const token = vi.hoisted(() => vi.fn());
vi.mock('../../../lib/firebase', () => ({ auth: { currentUser: { getIdToken: token } } }));
vi.mock('../../../lib/nextGenerationAuth', () => ({ STUDENT_ACCESSIBLE_TAB_SLUGS: [] }));

const sunday = '2027-01-03';
const tabs = ['elementary_script', 'family_column'];
const script = { id: 'public', subCategory: tabs[0], nextGenerationDepartmentSlug: 'elementary', isPublished: true };
const fetchList = vi.fn();

function List({ uid = null, drafts = false, ids = tabs, week = sunday }: {
  uid?: string | null; drafts?: boolean; ids?: string[]; week?: string;
}) {
  const { loading, posts } = useSchoolPosts(ids, drafts, uid, week);
  return <>{loading ? 'pending' : posts.map(p => p.id).join(',')}</>;
}

describe('anonymous school list', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', fetchList.mockReset().mockImplementation(async () => Response.json({ posts: [script] })));
  });
  afterEach(() => {
    clearPublicMaterials();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('joins the early request and sends no credentials even if sign-in finishes', async () => {
    const first = loadPublicMaterials(sunday);
    expect(loadPublicMaterials(sunday)).toBe(first);
    expect(renderToStaticMarkup(<List />)).toBe('pending');
    await first;
    expect(fetchList).toHaveBeenCalledWith('/api/school/materials?tab=elementary_script&tab=family_column',
      { cache: 'no-store', credentials: 'omit', signal: expect.any(AbortSignal) });
    expect(token).not.toHaveBeenCalled();
    await loadPublicMaterials(sunday);
    expect(fetchList).toHaveBeenCalledOnce();
    expect(renderToStaticMarkup(<List />)).toBe('public');
  });

  it('does not seed another week, account, tab set, or admin, even on the first render', async () => {
    await loadPublicMaterials(sunday);
    expect(renderToStaticMarkup(<List uid="parent" />)).toBe('pending');
    expect(renderToStaticMarkup(<List drafts />)).toBe('pending');
    expect(renderToStaticMarkup(<List ids={[...tabs, 'guide_didim']} />)).toBe('pending');
    expect(renderToStaticMarkup(<List ids={[tabs[0]]} />)).toBe('pending');
    expect(renderToStaticMarkup(<List week="2027-01-10" />)).toBe('pending');
  });

  it('rejects drafts, archived items, guide aliases and unexpected tabs', async () => {
    fetchList.mockResolvedValueOnce(Response.json({ posts: [
      script, { ...script, isPublished: false }, { ...script, isArchived: true },
      { ...script, nextGenerationTabSlug: 'guide_jaram' },
      { ...script, nextGenerationTabSlug: tabs[0], subCategory: 'guide_seum' },
      { ...script, nextGenerationTabSlug: 'workbook_didim' },
    ] }));
    expect(await loadPublicMaterials(sunday)).toEqual([script]);
  });

  it('refreshes in the background, expires old lists and retries failed requests', async () => {
    await loadPublicMaterials(sunday);
    vi.advanceTimersByTime(15_000);
    const refresh = loadPublicMaterials(sunday);
    expect(renderToStaticMarkup(<List />)).toBe('public');
    await refresh;
    expect(fetchList).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(60_000);
    expect(renderToStaticMarkup(<List />)).toBe('pending');
    fetchList.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await expect(loadPublicMaterials(sunday)).rejects.toThrow();
    expect(peekPublicMaterials(sunday)).toBeUndefined();
    expect(await loadPublicMaterials(sunday)).toEqual([script]);
    expect(fetchList).toHaveBeenCalledTimes(4);
  });

  it('does not restore a cleared list when an earlier request finishes late', async () => {
    let release!: (res: Response) => void;
    fetchList.mockReturnValueOnce(new Promise<Response>(resolve => { release = resolve; }));
    const old = loadPublicMaterials(sunday);
    clearPublicMaterials();
    await loadPublicMaterials(sunday);
    release(Response.json({ posts: [] }));
    await old;
    expect(peekPublicMaterials(sunday)).toEqual([script]);
  });
});
