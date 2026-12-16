import { describe, expect, it, vi } from 'vitest';

vi.mock('../../lib/firebase', () => ({ db: {} }));

import { SCHOOL_NAME, DEFAULT_SCHOOL_IDENTITY, normalizeSchoolIdentity } from './identity';

describe('normalizeSchoolIdentity', () => {
  it('uses the defaults when nothing is stored', () => {
    expect(normalizeSchoolIdentity(undefined)).toEqual(DEFAULT_SCHOOL_IDENTITY);
    expect(normalizeSchoolIdentity(null)).toEqual(DEFAULT_SCHOOL_IDENTITY);
  });

  it('keeps the school name fixed while retaining custom text from older settings', () => {
    const result = normalizeSchoolIdentity({
      name: '그안에 주일학교', nameEn: 'In Him Sunday School', period: '2027–2028',
      motto: '  말씀 안에서  ', verseRef: ' 골 2:6-7 ', description: '  함께 자랍니다. ',
    });
    expect(SCHOOL_NAME).toEqual({ ko: '한우리 주일학교', en: 'Hanwoori Sunday School' });
    expect(result).toEqual({ motto: '말씀 안에서', verseRef: '골 2:6-7', description: '함께 자랍니다.' });
  });

  it('ignores blank and non-string values', () => {
    const result = normalizeSchoolIdentity({ motto: '   ', verseRef: 3, extra: 'x' });
    expect(result).toEqual(DEFAULT_SCHOOL_IDENTITY);
  });
});
