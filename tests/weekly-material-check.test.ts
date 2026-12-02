import { describe, expect, it } from 'vitest';
import { checkTarget, missingFamilyMaterials, missingSchoolMaterials } from '../firebase-functions/src/weekly-material-check';

describe('pastor weekly material checks', () => {
  it('checks nine days ahead on Friday and yesterday on Monday in Seoul', () => {
    expect(checkTarget('2026-12-04T01:00:00Z')).toEqual({ kind: 'school', week: '2026-12-13' });
    expect(checkTarget('2026-12-06T16:00:00Z')).toEqual({ kind: 'family', week: '2026-12-06' });
    expect(checkTarget('2027-01-01T01:00:00Z')?.week).toBe('2027-01-10');
    expect(checkTarget('2026-12-05T01:00:00Z')).toBeNull();
  });
  it('combines posted and newly uploaded school materials once per tab', () => {
    expect(missingSchoolMaterials(new Set(['elementary_script', 'family_column']), ['공과_1.pdf', '공과_2.pdf'])).toEqual(['공과 가이드']);
  });
  it('silences a pending family PDF with a valid video and isolates unrelated weeks', () => {
    const file = { name: '2026-12-06.pdf', description: 'https://youtu.be/abcdefghijk' };
    expect(missingFamilyMaterials('2026-12-06', [file])).toEqual([]);
    expect(missingFamilyMaterials('2026-12-13', [file])).toEqual(['가정예배교안 PDF']);
    expect(missingFamilyMaterials('2026-12-06', [{...file, description: ''}])).toEqual(['가정예배교안 PDF 설명의 유튜브 링크']);
  });
});
