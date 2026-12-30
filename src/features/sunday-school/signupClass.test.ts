import { describe, expect, it } from 'vitest';
import { getGroupIdToApply, getRequestedSchoolClass } from './signupClass';
import { isHomeroom } from '../../lib/schoolHomerooms';

describe('signupClass', () => {
  it('accepts only the six homerooms', () => {
    expect(isHomeroom('seum1')).toBe(true);
    expect(isHomeroom('seum')).toBe(false);
    expect(isHomeroom('elementary')).toBe(false);
    expect(isHomeroom(undefined)).toBe(false);
  });

  it('reads the requested class from the student profile', () => {
    expect(getRequestedSchoolClass({ roleProfiles: { student: { requestedGroupId: 'didim2' } } })).toBe('didim2');
    expect(getRequestedSchoolClass({ roleProfiles: { student: { requestedGroupId: 'bogus' } } })).toBeNull();
    expect(getRequestedSchoolClass({ roleProfiles: {} })).toBeNull();
    expect(getRequestedSchoolClass(null)).toBeNull();
  });

  it('applies the request only when no class is assigned yet', () => {
    const profiles = { student: { requestedGroupId: 'seum1' } };
    expect(getGroupIdToApply({ roleProfiles: profiles })).toBe('seum1');
    expect(getGroupIdToApply({ roleProfiles: profiles, groupId: 'didim2' })).toBeNull();
    expect(getGroupIdToApply({ roleProfiles: {} })).toBeNull();
  });
});
