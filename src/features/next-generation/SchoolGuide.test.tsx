import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import NextGenerationTutorialModal from './NextGenerationTutorialModal';
import { useNextGenerationAuth } from '../../lib/nextGenerationAuth';

vi.mock('../../lib/nextGenerationAuth', () => ({ useNextGenerationAuth: vi.fn() }));

function guide(role: string, path = '/next/school') {
  vi.mocked(useNextGenerationAuth).mockReturnValue({
    member: role ? { department: role } : null,
    user: role ? {} : null,
    isMember: !!role && role !== '교역자',
    isPastor: role === '교역자',
  } as ReturnType<typeof useNextGenerationAuth>);
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <NextGenerationTutorialModal schoolMode onClose={() => {}} />
    </MemoryRouter>,
  );
}

describe('renewal usage guide', () => {
  it('explains the final submission and offers the login screen', () => {
    const page = guide('');
    expect(page).toContain('Google로 계속하기');
    expect(page).toContain('가입 신청하기');
    expect(page).toContain('가입 신청이 완료되었습니다!');
    expect(page).toContain('>로그인<');
    expect(page).not.toContain('반 관리');
  });
  it('links parents to current classroom, household, question and weekly screens', () => {
    const page = guide('학부모');
    for (const target of ['#school-week', '#school-library', '?class=seed#school-class-picker', '#school-journey', '#school-qa', '/next/demo']) {
      expect(page).toContain(target);
    }
    expect(page).toContain('유치부 구연동화');
    expect(page).not.toMatch(/공과 가이드|가입 미완료|말씀열매|\/elementary/);
  });
  it('uses assigned-class directions for students', () => {
    const page = guide('학생');
    expect(page).toContain('배정된 반');
    expect(page).not.toMatch(/교사 수업 준비|가정 이야기|구연동화|가입 미완료/);
  });
  it('separates classroom tools from admin-only instructions', () => {
    expect(guide('교사')).toContain('/next/school/class');
    expect(guide('교사')).not.toContain('가입 미완료');
    expect(guide('교역자')).toContain('가입 미완료');
    expect(guide('교역자')).toContain('“관리” → “반 편성”');
    expect(guide('교사')).not.toContain('“관리” → “반 편성”');
  });
  it('opens the current reading guide directly from the young adult page', () => {
    const page = guide('청년', '/next/young-adults');
    expect(page).toContain('맥체인 성경 읽기');
    expect(page).toContain('#young-resources');
    expect(page).not.toMatch(/\/elementary|오늘의 말씀|팟캐스트/);
  });
});
