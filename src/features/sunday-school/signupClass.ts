// Class a student picks at sign-up. It is only a request: the pastor
// confirms it on approval, which copies it into the member's `groupId`.
import type { NextGenerationMember } from '../../lib/nextGenerationAuth';
import { isHomeroom, type HomeroomId } from '../../lib/schoolHomerooms';

/** The class a pending student asked for, or null. */
export function getRequestedSchoolClass(
  member: Pick<NextGenerationMember, 'roleProfiles'> | null | undefined,
): HomeroomId | null {
  const requested = member?.roleProfiles?.student?.requestedGroupId;
  return isHomeroom(requested) ? requested : null;
}

/**
 * The `groupId` to set when approving this member, or null to leave it alone.
 * Never overwrites a class the pastor already assigned.
 */
export function getGroupIdToApply(
  member: Pick<NextGenerationMember, 'roleProfiles' | 'groupId'> | null | undefined,
): HomeroomId | null {
  if (!member || member.groupId) return null;
  return getRequestedSchoolClass(member);
}
