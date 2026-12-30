// Attendance, family records and pastoral assignments always use the exact group.
// Only teaching materials (including teacher previews) and memory texts are shared.
export const HOMEROOM_IDS = ['seed', 'jaram', 'seum1', 'seum2', 'didim1', 'didim2'] as const;
export type HomeroomId = typeof HOMEROOM_IDS[number];
export type SchoolClassId = 'seed' | 'jaram' | 'seum' | 'didim';
// Keep reading records from before the split without assigning either new room.
export type SchoolGroupId = HomeroomId | SchoolClassId;

export const GROUP_NAMES: Record<SchoolGroupId, string> = {
  seed: '씨앗반', jaram: '자람반',
  seum1: '세움 1반(남)', seum2: '세움 2반(여)',
  didim1: '디딤 1반(남)', didim2: '디딤 2반(여)',
  seum: '세움반', didim: '디딤반',
};

export function isHomeroom(id: unknown): id is HomeroomId {
  return typeof id === 'string' && (HOMEROOM_IDS as readonly string[]).includes(id);
}

export function isSplitHomeroom(id: string): boolean {
  return isHomeroom(id) && id !== 'seed' && id !== 'jaram';
}

// Each split-room write verifies the student's current assignment in the rules.
// Leave room for teacher and proxy lookups within the per-batch access limit.
export const SPLIT_ROOM_BATCH_SIZE = 4;

export function isSchoolGroup(id: unknown): id is SchoolGroupId {
  return isHomeroom(id) || id === 'seum' || id === 'didim';
}

export function materialClass(id: SchoolGroupId): SchoolClassId;
export function materialClass(id: unknown): SchoolClassId | undefined;
export function materialClass(id: unknown): SchoolClassId | undefined {
  if (!isSchoolGroup(id)) return undefined;
  if (id === 'seum1' || id === 'seum2') return 'seum';
  if (id === 'didim1' || id === 'didim2') return 'didim';
  return id;
}

export function manageableHomerooms(isPastor: boolean, groups?: readonly string[]): HomeroomId[] {
  return HOMEROOM_IDS.filter(id => isPastor || groups?.includes(id));
}
