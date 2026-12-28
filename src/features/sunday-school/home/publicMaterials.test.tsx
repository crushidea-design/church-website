import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearPublicMaterials, loadPublicMaterials, peekPublicMaterials, prepareDirectVisit, prepareSchoolLink } from './publicMaterials';
import { schoolDay } from './useSchoolDay';
import { showSchoolPosts, useSchoolPosts } from './useSchoolPosts';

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

describe('published school materials and admin drafts', () => {
  const draft = { ...script, id: 'draft', isPublished: false };
  it('shows published posts first, then appends only matching drafts without duplication', async () => {
    const show = vi.fn();
    const drafts = Promise.resolve([draft, { ...draft, id: script.id }, { ...draft, id: 'other', subCategory: 'other' }]);
    const done = showSchoolPosts(tabs, [script], drafts, new AbortController().signal, show);
    expect(show.mock.calls).toEqual([[[script]]]);
    await done;
    expect(show).toHaveBeenLastCalledWith([script, draft]);
  });

  it('never appends drafts from a previous view or shows them as published', async () => {
    const show = vi.fn();
    const controller = new AbortController();
    const done = showSchoolPosts(tabs, [script, draft], Promise.resolve([draft]), controller.signal, show);
    controller.abort();
    await done;
    expect(show.mock.calls).toEqual([[[script]]]);
  });

  it('waits for admin drafts before concluding that a list is empty', async () => {
    const show = vi.fn();
    const done = showSchoolPosts(tabs, [], Promise.resolve([draft]), new AbortController().signal, show);
    expect(show).not.toHaveBeenCalled();
    await done;
    expect(show).toHaveBeenCalledWith([draft]);
  });
});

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

  const link = { getBoundingClientRect: () => ({ top: 130, bottom: 180, height: 50 }) } as HTMLAnchorElement;
  it('starts only a direct guest request, after authentication and before the normal load', async () => {
    const path = '/next/school';
    const auth = { currentUser: null, authStateReady: vi.fn().mockResolvedValue(undefined) };
    vi.stubGlobal('location', { pathname: path });
    prepareDirectVisit('/next/school/class', auth);
    expect(auth.authStateReady).not.toHaveBeenCalled();
    prepareDirectVisit(path, { ...auth, currentUser: {} as import('firebase/auth').User });
    await Promise.resolve();
    expect(fetchList).not.toHaveBeenCalled();
    prepareDirectVisit(path, auth);
    expect(fetchList).not.toHaveBeenCalled();
    await Promise.resolve();
    expect(fetchList).toHaveBeenCalledOnce();
    await loadPublicMaterials(schoolDay().sunday);
    expect(fetchList).toHaveBeenCalledOnce();
  });

  it('skips the early load after leaving the school address', async () => {
    vi.stubGlobal('location', { pathname: '/next/school/intro' });
    prepareDirectVisit('/next/school/', { currentUser: null, authStateReady: async () => {} });
    await Promise.resolve();
    expect(fetchList).not.toHaveBeenCalled();
  });

  function showIntro(visible = true, saveData = false) {
    vi.stubGlobal('window', { innerHeight: 844 });
    vi.stubGlobal('document', { visibilityState: visible ? 'visible' : 'hidden' });
    vi.stubGlobal('navigator', { connection: { saveData } });
  }

  it('opens the public list from the intro without requesting it again on tap', async () => {
    showIntro();
    const code = vi.fn();
    prepareSchoolLink(link, true, code);
    await vi.advanceTimersByTimeAsync(700);
    expect(code).toHaveBeenCalledOnce();
    const week = schoolDay().sunday;
    expect(renderToStaticMarkup(<List week={week} />)).toBe('public');
    await loadPublicMaterials(week);
    expect(fetchList).toHaveBeenCalledOnce();
    expect(token).not.toHaveBeenCalled();
  });

  it('only prepares code for a signed-in viewer and cancels on early navigation', async () => {
    showIntro();
    const code = vi.fn();
    prepareSchoolLink(link, true, code)();
    prepareSchoolLink(link, false, code);
    await vi.advanceTimersByTimeAsync(700);
    expect(code).toHaveBeenCalledOnce();
    expect(fetchList).not.toHaveBeenCalled();
  });

  it('avoids speculative data for hidden pages, offscreen links and data saving', async () => {
    const code = vi.fn();
    showIntro(false);
    prepareSchoolLink(link, true, code);
    await vi.advanceTimersByTimeAsync(700);
    showIntro(true, true);
    prepareSchoolLink(link, true, code);
    await vi.advanceTimersByTimeAsync(700);
    showIntro();
    prepareSchoolLink({ getBoundingClientRect: () => ({ top: 900, bottom: 950, height: 50 }) } as HTMLAnchorElement, true, code);
    await vi.advanceTimersByTimeAsync(700);
    expect(code).not.toHaveBeenCalled();
    expect(fetchList).not.toHaveBeenCalled();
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
