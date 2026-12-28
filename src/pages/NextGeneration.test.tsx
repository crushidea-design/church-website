import { renderToReadableStream } from 'react-dom/server';
import { MemoryRouter, parsePath } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import NextGenerationRoutes from './NextGenerationRoutes';

const flag = vi.hoisted(() => ({ enabled: true, loading: false }));
const viewer = vi.hoisted(() => ({ isPastor: false, isMember: false, member: { department: '' }, loading: false }));
vi.mock('../features/sunday-school/flags', () => ({ useSundaySchool2027Flag: () => flag }));
vi.mock('../lib/nextGenerationAuth', () => ({
  NextGenerationAuthProvider: ({ children }: React.PropsWithChildren) => children,
  useNextGenerationAuth: () => viewer,
  STUDENT_ACCESSIBLE_TAB_SLUGS: [],
}));
vi.mock('../lib/nextGenerationCms', () => ({
  NextGenerationCmsProvider: ({ children }: React.PropsWithChildren) => children,
  useNextGenerationCms: () => ({ departments: [], tabs: [] }),
}));
vi.mock('../services/appBadgeService', () => ({}));
vi.mock('../services/notificationService', () => ({}));
vi.mock('../lib/firebase', () => ({}));
vi.mock('../features/next-generation/IntroPage', () => ({ default: () => '기존 소개' }));
vi.mock('../features/next-generation/NextGenerationHeader', () => ({ default: () => '기존 메뉴' }));
vi.mock('../features/next-generation/ResourceLibraryPage', () => ({
  default: ({ departmentSlug }: { departmentSlug: string }) => departmentSlug,
}));
vi.mock('../features/next-generation/NextGenerationPostDetail', () => ({ default: () => '게시물' }));
vi.mock('./NextGenerationLoginModal', () => ({ default: () => null }));
vi.mock('./NextGenerationAdmin', () => ({ default: () => null }));
vi.mock('./NextGenerationContact', () => ({ default: () => '문의하기' }));
vi.mock('react-router-dom', async importOriginal => ({
  ...await importOriginal<typeof import('react-router-dom')>(),
  Navigate: ({ to, replace }: import('react-router-dom').NavigateProps) =>
    <span data-replace={replace}>{typeof to === 'string' ? to : [to.pathname, to.search, to.hash].join('')}</span>,
}));

async function render(path: string, enabled = true, loading = false, source?: string) {
  Object.assign(flag, { enabled, loading });
  const entry = { ...parsePath(path), state: { nextGenerationBackPath: source } };
  const stream = await renderToReadableStream(<MemoryRouter initialEntries={[entry]}><NextGenerationRoutes /></MemoryRouter>);
  await stream.allReady;
  return new Response(stream).text();
}

describe('next-generation navigation', () => {
  beforeEach(() => {
    Object.assign(viewer, { isPastor: false, isMember: false, member: { department: '' } });
  });

  it.each(['/next', '/next/'])('opens the same intro as the school tab at %s without mounting the old header', async path => {
    const redirect = await render(path);
    expect(redirect).toContain('<span data-replace="true">/next/school/intro</span>');
    expect(redirect).toContain('한우리 주일학교');
    expect(redirect).not.toContain('기존 메뉴');
    expect(await render(path + '?scrollTop=1#school-classes')).toContain('/next/school/intro?scrollTop=1#school-classes');
  });

  it('waits for the flag, then keeps the existing intro when the rollout is off', async () => {
    const pending = await render('/next', false, true);
    expect(pending).not.toMatch(/기존 메뉴|기존 소개|school\/intro|불러오는 중입니다/);
    expect(pending).toContain('화면 준비 중');
    expect(await render('/next', false)).toContain('기존 소개');
  });

  it('waits before showing a header when opening a post directly', async () => {
    expect(await render('/next/post/example', false, true)).not.toContain('기존 메뉴');
    expect(await render('/next/post/example', false)).toContain('기존 메뉴');
  });

  it.each([
    ['교역자', true], ['교사', true], ['학부모', false], ['학생', false], ['', false],
  ] as const)('shows the correct school menu for %s on a post', async (role, canManage) => {
    viewer.isPastor = role === '교역자';
    viewer.isMember = !!role && !viewer.isPastor;
    viewer.member.department = role;
    const post = await render('/next/post/example');
    expect(post).toContain('sunday-school-logo.svg');
    expect(post).not.toContain('기존 메뉴');
    expect(post.includes('반 관리')).toBe(canManage);
  });

  it.each(['/next/school', '/next/young-adults'])('highlights the originating tab %s on a post', async source => {
    const page = await render('/next/post/example', true, false, source + '?topic=all');
    const active = page.match(/<a [^>]*aria-current="page"[^>]*>/g);
    expect(active).toHaveLength(1);
    expect(active?.[0]).toContain('href="' + source + '"');
  });

  it('keeps deep links to other pages and archived resources', async () => {
    expect(await render('/next/contact')).toContain('문의하기');
    expect(await render('/next/young-adults')).toContain('young-adults');
    expect(await render('/next/post/example')).toContain('게시물');
    expect(await render('/next/elementary?resource=elementary_workbook')).toContain('elementary');
  });
});
