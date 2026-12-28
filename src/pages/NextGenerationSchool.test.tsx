import { renderToReadableStream } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import NextGenerationRoutes from './NextGenerationRoutes';

const catalog = vi.hoisted(() => vi.fn());
const access = vi.hoisted(() => ({ enabled: false, isPastor: false, loading: false }));
vi.mock('../features/sunday-school/flags', () => ({
  useSundaySchool2027Flag: () => ({ enabled: access.enabled, loading: false }),
}));
vi.mock('../lib/nextGenerationAuth', () => ({
  NextGenerationAuthProvider: ({ children }: React.PropsWithChildren) => children,
  useNextGenerationAuth: () => access,
}));
vi.mock('../lib/nextGenerationCms', () => ({
  NextGenerationCmsProvider: ({ children, listen, resourcesOnly }: React.PropsWithChildren<{ listen: boolean; resourcesOnly: boolean }>) => {
    catalog(listen, resourcesOnly);
    return children;
  },
  useNextGenerationCms: () => ({ tabs: [] }),
}));
vi.mock('../services/notificationService', () => ({}));
vi.mock('../services/appBadgeService', () => ({}));
vi.mock('../lib/firebase', () => ({}));
vi.mock('../features/sunday-school/SchoolHeader', () => ({ default: () => null }));
vi.mock('../features/sunday-school/SchoolLibraryPage', () => ({ default: () => '학교 홈' }));
vi.mock('../features/sunday-school/SchoolIntroPage', () => ({ default: () => '학교 소개' }));
vi.mock('../features/sunday-school/class/SchoolClassPage', () => ({ default: () => '학교 출석' }));

async function render(path: string, isPastor: boolean, enabled = false, loading = false) {
  Object.assign(access, { enabled, isPastor, loading });
  const stream = await renderToReadableStream(
    <MemoryRouter initialEntries={['/next/school' + path + '?date=2027-01-03']}>
      <NextGenerationRoutes />
    </MemoryRouter>,
  );
  await stream.allReady;
  return new Response(stream).text();
}

describe('school preview routes', () => {
  it.each(['', '/intro', '/class'])('does not render school content before access is confirmed (%s)', async path => {
    expect(await render(path, false)).not.toContain('school-theme');
    expect(await render(path, true, false, true)).not.toContain('school-theme');
    expect(await render(path, true)).toContain('교역자 전용 미리보기');
  });

  it('renders the released intro during member lookup, while protected sections wait', async () => {
    expect(await render('/intro', false, true, true)).toContain('학교 소개');
    for (const path of ['', '/class', '/storybooks']) {
      const page = await render(path, false, true, true);
      expect(page).toContain('화면 준비 중');
      expect(page).not.toMatch(/학교 소개|학교 홈|학교 출석|school-theme|구연동화/);
    }
  });

  it('skips library listeners on the public intro but keeps staff management available', async () => {
    await render('/intro', false, true);
    expect(catalog).toHaveBeenLastCalledWith(false, false);
    await render('/intro', true, true);
    expect(catalog).toHaveBeenLastCalledWith(true, false);
    await render('', false, true);
    expect(catalog).toHaveBeenLastCalledWith(true, true);
    await render('', true, true);
    expect(catalog).toHaveBeenLastCalledWith(true, false);
    await render('/class', false, true);
    expect(catalog).toHaveBeenLastCalledWith(true, false);
  });

  it('cannot enter the storybook player with a deep link before sign-in', async () => {
    expect(await render('/storybooks', false)).toBe('');
    expect(await render('/storybooks', false, true)).toBe('');
  });

  it('shows the two date shortcuts only in the private preview', async () => {
    const page = await render('', true);
    expect(page).toContain('학교 홈');
    expect(page).toContain('href="/next/school?date=2027-01-03"');
    expect(page).toContain('href="/next/school?date=2027-01-10"');
    expect(await render('', true, true)).not.toContain('날짜 미리보기');
    expect(await render('', false, true)).not.toContain('교역자 전용 미리보기');
  });
});
