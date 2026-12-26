import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { SignupRows } from '../src/features/next-generation/IncompleteSignups';
import type { SignupReport } from '../src/features/next-generation/signupStatus';

vi.mock('../src/lib/nextGenerationAuth', () => ({ useNextGenerationAuth: vi.fn() }));

const base: SignupReport = {
  rows: [
    { uid: 'one', name: '작성자', email: 'a***@example.org', source: 'school', at: Date.UTC(2026, 11, 26, 7, 24), provider: 'Google' },
    { uid: 'two', name: '확인대상', email: 'b***@example.org', source: 'unknown', at: Date.UTC(2026, 11, 25), provider: '이메일' },
  ],
  truncated: false, unknownUnavailable: false,
};
const html = (report = base, search = '', submitted: string[] = []) => renderToStaticMarkup(
  <SignupRows report={report} search={search} members={submitted.map(uid => ({ uid }))} />,
);

describe('incomplete signup list', () => {
  it('separates unknown accounts and provides no approval or message buttons', () => {
    const text = html();
    expect(text).toContain('신청서 작성 중');
    expect(text).toContain('가입 경로 확인 필요');
    expect(text).toContain('4:24');
    expect(text).not.toContain('<button');
  });
  it('filters by search and immediately drops submitted applications', () => {
    expect(html(base, 'google')).not.toContain('확인대상');
    expect(html(base, '', ['one'])).not.toContain('작성자');
    expect(html(base, '', ['one', 'two'])).toContain('미완료로 확인된 계정이 없습니다.');
  });
  it('does not show a false zero when lookup failed or was truncated', () => {
    for (const flags of [{ unknownUnavailable: true }, { truncated: true }]) {
      expect(html({ ...base, rows: [], ...flags })).not.toContain('계정이 없습니다.');
    }
  });
});
