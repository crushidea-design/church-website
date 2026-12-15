import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import NextGenerationSchool from './NextGenerationSchool';

const access = vi.hoisted(() => ({ enabled: false, isPastor: false, loading: false }));
vi.mock('../features/sunday-school/flags', () => ({
  useSundaySchool2027Flag: () => ({ enabled: access.enabled, loading: false }),
}));
vi.mock('../lib/nextGenerationAuth', () => ({
  NextGenerationAuthProvider: ({ children }: React.PropsWithChildren) => children,
  useNextGenerationAuth: () => access,
}));
vi.mock('../lib/nextGenerationCms', () => ({
  NextGenerationCmsProvider: ({ children }: React.PropsWithChildren) => children,
  useNextGenerationCms: () => ({ tabs: [] }),
}));
vi.mock('./NextGeneration', () => ({ useNextGenerationHead: vi.fn(), useNextGenerationAppBadge: vi.fn() }));
vi.mock('../features/sunday-school/SchoolHeader', () => ({ default: () => null }));
vi.mock('../features/sunday-school/SchoolLibraryPage', () => ({ default: () => '학교 홈' }));
vi.mock('../features/sunday-school/SchoolIntroPage', () => ({ default: () => '학교 소개' }));
vi.mock('../features/sunday-school/class/SchoolClassPage', () => ({ default: () => '학교 출석' }));

function render(path: string, isPastor: boolean, enabled = false, loading = false) {
  Object.assign(access, { enabled, isPastor, loading });
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={['/next/school' + path + '?date=2027-01-03']}>
      <NextGenerationSchool />
    </MemoryRouter>,
  );
}

describe('school preview routes', () => {
  it.each(['', '/intro', '/class'])('does not render school content before access is confirmed (%s)', path => {
    expect(render(path, false)).not.toContain('school-theme');
    expect(render(path, true, false, true)).not.toContain('school-theme');
    expect(render(path, true)).toContain('교역자 전용 미리보기');
  });

  it('cannot enter the storybook player with a deep link before sign-in', () => {
    expect(render('/storybooks', false)).toBe('');
    expect(render('/storybooks', false, true)).toBe('');
  });

  it('shows the two date shortcuts only in the private preview', () => {
    const page = render('', true);
    expect(page).toContain('학교 홈');
    expect(page).toContain('href="/next/school?date=2027-01-03"');
    expect(page).toContain('href="/next/school?date=2027-01-10"');
    expect(render('', true, true)).not.toContain('날짜 미리보기');
    expect(render('', false, true)).not.toContain('교역자 전용 미리보기');
  });
});
