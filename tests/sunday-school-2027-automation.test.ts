import { describe, expect, it, vi, afterEach } from 'vitest';
import type { Firestore } from 'firebase-admin/firestore';
import { DEFAULT_SCHOOL_CURRICULUM, DEFAULT_SCHOOL_TERMS } from '../src/features/sunday-school/seedData';
import { familyApprovalFloor, familyEligible, koreaDay, planForSunday, schoolReleased } from '../firebase-functions/src/sunday-school-policy';
import { parseWeek, tabFromName, syncSchoolMaterials, FOLDER, PDF, SCHOOL_FOLDER, type Candidate, type DriveItem, type SchoolIssue } from '../firebase-functions/src/sunday-school-materials';
import { schoolDrive, schoolPublisher } from '../firebase-functions/src/sunday-school-publisher';
import { checkTarget, hasPublishedMaterial, materialChecks, materialNotices, missingSchoolMaterials } from '../firebase-functions/src/weekly-material-check';
import { MCCHEYNE_AUTHOR_EMAIL, MCCHEYNE_AUTHOR_UID } from '../netlify/functions/_shared/mccheyne-site-state.mjs';

const opening = '2027-01-03';
const week = '2027-01-10';
const plan = (date: string) => planForSunday(date, DEFAULT_SCHOOL_TERMS, DEFAULT_SCHOOL_CURRICULUM.find(e => e.date === date));
const folder: DriveItem = {
  id: 'school_week_2027', parents: [SCHOOL_FOLDER], trashed: false, mimeType: FOLDER, name: week,
  description: '[하이델베르크 제1주일] 유일한 위로\n제1문',
};
const names = ['공통 강해 원고.pdf', '예배를 잇는 가정.pdf', '자람반 공과.pdf', '공과_세움.pdf', '디딤반_공과.pdf',
  '자람반 공과 가이드.pdf', '세움반 공과가이드.pdf', '디딤반_공과_가이드.pdf'];
const file = (name: string, i: number): DriveItem => ({
  name, id: 'school_material_' + i, parents: [folder.id], trashed: false, mimeType: PDF,
});
const topics = [{ id: 'heidelberg-ld-01', name: '하이델베르크 제1주일 (1~2문)', departmentSlug: 'elementary', isVisible: false }];

describe('주차별 게시·누락 점검', () => {
  it('keeps the family hold separate from all eight opening-week materials on the same Monday', () => {
    const time = '2027-01-04T01:00:00Z';
    const checkedAt = '2027-01-03T20:15:00Z';
    const held = { week: opening, code: 'INVALID_HYMN_LINK' };
    const checks = materialChecks(time, {
      checkedAt, issues: [{ week: opening, tab: 'guide_didim', code: 'MULTIPLE_FILES_FOR_TAB' }],
    }, { checkedAt, issues: [held, held] });
    expect(checks.map(c => c.target.kind)).toEqual(['family', 'school']);
    const [family, school] = checks;
    const tabs = plan(opening).tabs;
    expect(tabs).toHaveLength(8);
    const notices = materialNotices(family.target, ['가정예배교안 PDF와 찬송 링크'], family.issues, new Set(), tabs, true);
    expect(notices).toHaveLength(1);
    expect(notices[0].message).toContain('유튜브');
    expect(materialNotices(family.target, [], family.issues, new Set(['family_worship']), tabs, true)).toEqual([]);
    const posted = new Set(tabs.filter(tab => tab !== 'guide_didim'));
    expect(missingSchoolMaterials(posted, [], tabs, opening)).toEqual(['디딤반 공과 가이드']);
    expect(materialNotices(school.target, [], school.issues, posted, tabs, true)[0].message).toContain('디딤반 공과 가이드');
    const next = materialChecks('2027-01-05T01:00:00Z', undefined, {
      checkedAt: '2027-01-04T20:15:00Z', issues: [held],
    });
    expect(next).toHaveLength(1);
    expect(materialNotices(next[0].target, [], next[0].issues, new Set())[0].id).toBe(notices[0].id);
  });

  it('checks each opening and regular week nine days in advance and respects holidays', () => {
    expect(checkTarget('2026-12-25T01:00:00Z')?.week).toBe(opening);
    expect(checkTarget('2027-01-01T01:00:00Z')?.week).toBe(week);
    expect(plan(opening)).toEqual({ tabs: plan(week).tabs, topicId: 'unassigned', label: '개강' });
    for (const date of ['2027-03-28', '2027-06-20', '2027-06-27']) {
      expect(plan(date).tabs).toEqual(['elementary_script', 'family_column']);
    }
    const later = DEFAULT_SCHOOL_CURRICULUM.find(e => e.date === week)!;
    expect(planForSunday(week, DEFAULT_SCHOOL_TERMS, { ...later, kind: 'opening' }).tabs)
      .toEqual(['elementary_script', 'family_column']);
    expect(plan(week).tabs).toEqual(['elementary_script', 'family_column', 'workbook_jaram', 'workbook_seum', 'workbook_didim',
      'guide_jaram', 'guide_seum', 'guide_didim']);
    expect(plan('2027-02-07').tabs).toEqual([]);
    expect(plan('2027-07-04').tabs).toEqual(['family_column']);
    expect(() => planForSunday(week, DEFAULT_SCHOOL_TERMS)).toThrow('CHECK_FAILED');
    expect(missingSchoolMaterials(new Set(), names.filter((_, i) => i !== 4), plan(week).tabs, week)).toEqual(['디딤반 공과']);
  });
  it('publishes eight regular PDFs and skips retired seed PDFs without generating holds', async () => {
    const oldFiles = ['씨앗반 찬송·동화.pdf', '씨앗반_동화.pdf', '씨앗반 구연동화.pdf'];
    const published: string[] = [];
    const diagnostic = vi.fn();
    const result = await syncSchoolMaterials({
      list: async id => id === SCHOOL_FOLDER ? [folder] : [...names, ...oldFiles].map(file),
      plan: async () => plan(week), topics: async () => topics,
      publish: async c => { published.push(c.tab); return 'published'; }, diagnostic,
    });
    expect(result).toMatchObject({ published: 8, skipped: 3, held: 0, failed: 0 });
    expect(published).toEqual(plan(week).tabs);
    expect(diagnostic).not.toHaveBeenCalled();
    for (const name of oldFiles) expect(tabFromName(name, week)).toBeUndefined();
    expect(missingSchoolMaterials(new Set(), names, plan(week).tabs, week)).toEqual([]);
    expect(missingSchoolMaterials(new Set(published), [], plan(week).tabs, week)).toEqual([]);
    expect(missingSchoolMaterials(new Set(), oldFiles, plan(week).tabs, week)).toHaveLength(8);
  });

  it('keeps guides distinct from worksheets, missing, duplicate and out-of-plan materials', async () => {
    expect(tabFromName('공과가이드.pdf', '2026-12-27')).toBe('elementary_guide');
    expect(tabFromName('공과 가이드_세움반.pdf'.normalize('NFD'), week)).toBe('guide_seum');
    expect(tabFromName('자람반 공과 세움반 가이드.pdf', week)).toBeUndefined();
    expect(tabFromName('디딤반 공과 교사용 가이드.pdf', week)).toBeUndefined();
    expect(tabFromName('디딤반 공과 가 이 드.pdf', week)).toBeUndefined();
    expect(tabFromName('씨앗반 공과 가이드.pdf', week)).toBeUndefined();
    expect(missingSchoolMaterials(new Set(['elementary_guide']), names.slice(0, -1), plan(week).tabs, week))
      .toEqual(['디딤반 공과 가이드']);
    const diagnostic = vi.fn();
    const published: string[] = [];
    const result = await syncSchoolMaterials({
      list: async id => id === SCHOOL_FOLDER ? [folder] : [...names, '세움반 공과 가이드.pdf'].map(file),
      plan: async () => plan(week), topics: async () => topics,
      publish: async c => { published.push(c.tab); return 'published'; }, diagnostic,
    });
    expect(result).toMatchObject({ published: 7, held: 1 });
    expect(diagnostic).toHaveBeenCalledWith(week, 'MULTIPLE_FILES_FOR_TAB', 'guide_seum');
    expect(published).toContain('workbook_seum');
    expect(published).not.toContain('guide_seum');
    expect(missingSchoolMaterials(new Set(), names, plan(opening).tabs, opening)).toEqual([]);
    expect(missingSchoolMaterials(new Set(), names.slice(0, 2), plan(opening).tabs, opening))
      .toEqual(['자람반 공과', '세움반 공과', '디딤반 공과', '자람반 공과 가이드', '세움반 공과 가이드', '디딤반 공과 가이드']);
  });

  it('ignores retired slots in earlier snapshots but keeps real holds', () => {
    const target = { kind: 'school' as const, week };
    const stale = { week, code: 'APPROVAL_EVIDENCE_REQUIRED', tab: 'seed_songs_stories' } as unknown as SchoolIssue;
    const notices = materialNotices(target, [], [stale, { week, tab: 'workbook_seum', code: 'INVALID_PDF' }], new Set(), plan(week).tabs);
    expect(notices).toHaveLength(1);
    expect(notices[0].message).toContain('세움반 공과');
  });

  it('admits only the scheduled Heidelberg topic and an explicit opening label', () => {
    expect(parseWeek(folder, topics, plan(week)).topicId).toBe('heidelberg-ld-01');
    expect(() => parseWeek(folder, [{ ...topics[0], id: 'heidelberg-ld-02' }], plan(week))).toThrow('UNKNOWN_TOPIC');
    expect(() => parseWeek({ ...folder, description: '[개강] 제목\n소개' }, topics, plan(week))).toThrow('UNKNOWN_TOPIC');
    expect(parseWeek({ ...folder, name: opening, description: '[개강] 첫 주\n소개' }, topics, plan(opening)).topicId).toBe('unassigned');
  });
  it('keeps 2026 assignments, isolates groups and refuses ambiguous and unassigned materials', async () => {
    expect(tabFromName('공과_자람.pdf', '2026-12-27')).toBe('elementary_workbook');
    const candidates: Candidate[] = [];
    const all = [...names, '공과.pdf', '공과가이드.pdf', '공과_디딤_자람.pdf', '세움반 공과.pdf'];
    const result = await syncSchoolMaterials({
      list: async id => id === SCHOOL_FOLDER ? [folder] : all.map(file),
      plan: async () => plan(week), topics: async () => topics,
      publish: async c => { candidates.push(c); return 'published'; }, diagnostic: vi.fn(),
    });
    expect(result).toMatchObject({ published: 7, held: 4 });
    expect(candidates.map(c => c.tab)).toEqual(plan(week).tabs.filter(id => id !== 'workbook_seum'));
  });
  it('uses Korean civil midnight and reserves Sunday for the manual family path', () => {
    expect(koreaDay(new Date('2027-01-02T15:00:00Z'))).toBe(opening);
    expect(schoolReleased(opening, true, new Date('2027-01-02T14:59:59Z'))).toBe(false);
    expect(schoolReleased(opening, false, new Date('2027-01-04T01:00:00Z'))).toBe(false);
    expect(familyEligible('2026-12-27', '2026-12-27')).toBe(true);
    expect(familyEligible(opening, opening)).toBe(false);
    expect(familyEligible(opening, '2027-01-04')).toBe(true);
    expect(familyApprovalFloor(opening, '2026-12-27T01:00:00Z')).toBe('2027-01-02T14:59:59.999Z');
    expect(familyApprovalFloor(opening, '2027-01-03T05:00:00Z')).toBe('2027-01-03T05:00:00.000Z');
  });
  it('checks both published lists on Monday and never lets a prior reminder suppress verification', () => {
    const checks = materialChecks('2027-01-04T01:00:00Z');
    expect(checks.map(c => c.target)).toEqual([{ kind: 'family', week: opening }, { kind: 'school', week: opening }]);
    const before = materialNotices(checks[1].target, ['칼럼'], [], new Set(), plan(opening).tabs);
    const after = materialNotices(checks[1].target, ['칼럼'], [], new Set(), plan(opening).tabs, true);
    expect(before[0].id).not.toBe(after[0].id);
    const published = { isPublished: true, youtubeUrl: 'https://youtu.be/abcdefghijk', nextGenerationWeekKey: opening };
    const url = 'https://example.org/testing.pdf';
    expect(hasPublishedMaterial(opening, published, true, url)).toBe(true);
    expect(hasPublishedMaterial(opening, published, true)).toBe(false);
    expect(hasPublishedMaterial(opening, { ...published, isArchived: true }, true, url)).toBe(false);
    expect(hasPublishedMaterial(opening, { ...published, youtubeUrl: 'not-a-video' }, true, url)).toBe(false);
    expect(hasPublishedMaterial(opening, { ...published, isPublished: false }, true, url)).toBe(false);
  });
});

// Each transaction stages writes until its callback succeeds. No Firestore or Drive endpoints are touched.
function fixture() {
  type Row = Record<string, unknown>;
  const rows = new Map<string, Row>();
  const doc = (path: string) => ({
    path, id: path.split('/').at(-1)!, get: async () => snap(path),
  });
  const snap = (path: string) => ({
    id: path.split('/').at(-1), data: () => rows.get(path), get: (key: string) => rows.get(path)?.[key],
  });
  const collection = (name: string) => {
    const query = {
      name, doc: (id: string) => doc(name + '/' + id), select: () => query, where: () => query,
    };
    return query;
  };
  const db = { doc, collection, runTransaction: async (callback: (tx: unknown) => Promise<unknown>) => {
    const changes = new Map<string, Row>();
    const set = (ref: { path: string }, data: Row) => changes.set(ref.path, data);
    const result = await callback({
      get: async (ref: { path?: string; name?: string }) => ref.path ? snap(ref.path) : {
        docs: [...rows.keys()].filter(k => k.startsWith(ref.name + '/')).map(snap),
      },
      set, create: (ref: { path: string }, data: Row) => { expect(rows.has(ref.path)).toBe(false); set(ref, data); },
    });
    for (const [key, row] of changes) rows.set(key, row);
    return result;
  }} as unknown as Firestore;
  rows.set('settings/next_generation_flags', { sunday_school_2027: true });
  rows.set('next_generation_topics/' + topics[0].id, topics[0]);
  rows.set('next_generation_school_terms/2027-1', { ...DEFAULT_SCHOOL_TERMS[0] });
  rows.set('next_generation_school_curriculum/' + week, { ...DEFAULT_SCHOOL_CURRICULUM.find(e => e.date === week) });
  rows.set('users/' + MCCHEYNE_AUTHOR_UID, { role: 'admin', displayName: 'test', email: MCCHEYNE_AUTHOR_EMAIL });
  const source = { approved: vi.fn(async () => true), current: vi.fn(), download: vi.fn(async () => Buffer.from('%PDF-')), list: vi.fn(), meta: vi.fn() };
  const upload = vi.fn();
  const publisher = schoolPublisher(db, source, upload);
  const candidates = names.map((name, i) => ({ folder, file: file(name, i), week: parseWeek(folder, topics, plan(week)), tab: plan(week).tabs[i] }));
  return { publisher, source, rows, upload, candidates };
}

describe('게시 직전 보호', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
  it('publishes the eight approved opening PDFs only from January 3 KST, once per slot', async () => {
    const { publisher, rows, upload } = fixture();
    vi.useFakeTimers();
    rows.set('next_generation_school_curriculum/' + opening, { ...DEFAULT_SCHOOL_CURRICULUM.find(e => e.date === opening) });
    const first = { ...folder, name: opening, description: '[개강] 그 안에서 행하라\n골로새서 2장 6–7절' };
    const run = () => syncSchoolMaterials({
      publish: publisher.publish, plan: async date => plan(date), topics: async () => [],
      list: async id => id === SCHOOL_FOLDER ? [first] : names.map(file), diagnostic: vi.fn(),
    });
    vi.setSystemTime(new Date('2027-01-02T14:59:59Z'));
    expect(await run()).toMatchObject({ pending: 8, published: 0, held: 0, failed: 0 });
    expect(upload).not.toHaveBeenCalled();
    vi.setSystemTime(new Date('2027-01-03T05:25:00+09:00'));
    expect(await run()).toMatchObject({ published: 8, held: 0, failed: 0 });
    expect(await run()).toMatchObject({ published: 0, skipped: 8 });
    expect(upload).toHaveBeenCalledTimes(8);
    for (const tab of plan(week).tabs) {
      expect(rows.get('posts/school-' + opening + '-' + tab)).toMatchObject({
        title: '[개강] 그 안에서 행하라', nextGenerationTopicId: 'unassigned',
        nextGenerationWeekKey: opening, nextGenerationTabSlug: tab, isPublished: true,
      });
    }
  });

  it('requires the designated approver to move the exact PDF after the last description and file edits', async () => {
    const personName = 'people/test_approver';
    vi.stubEnv('MCCHEYNE_APPROVER_PERSON', personName);
    const candidate = fixture().candidates[2];
    const action = {
      timestamp: '2027-01-08T01:00:01Z',
      actor: { user: { knownUser: { personName } } },
      target: { driveItem: { name: 'items/' + candidate.file.id } },
      detail: { move: { addedParents: [{ driveItem: { name: 'items/' + folder.id } }] } },
    };
    const drive = schoolDrive(async () => ({ activities: [{ actions: [action] }] }));
    const reviewed = {
      ...candidate, file: { ...candidate.file, modifiedTime: '2027-01-08T00:00:00Z' },
      folder: { ...folder, modifiedTime: '2027-01-08T01:00:00Z' },
    };
    expect(await drive.approved(reviewed)).toBe(true);
    expect(await drive.approved({ ...reviewed, folder: { ...folder, modifiedTime: '2027-01-08T01:00:02Z' } })).toBe(false);
    expect(await drive.approved({ ...reviewed, file: { ...reviewed.file, modifiedTime: action.timestamp } })).toBe(false);
    vi.stubEnv('MCCHEYNE_APPROVER_PERSON', 'people/different');
    expect(await drive.approved(reviewed)).toBe(false);
  });
  it('keeps the approval only when the reviewer made the last folder change', async () => {
    const personName = 'people/test_approver';
    vi.stubEnv('MCCHEYNE_APPROVER_PERSON', personName);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const candidate = fixture().candidates[2];
    const move = (person: string, parent = folder.id) => ({
      timestamp: '2027-01-08T01:00:00Z', actor: { user: { knownUser: { personName: person } } },
      target: { driveItem: { name: 'items/' + candidate.file.id } },
      detail: { move: { addedParents: [{ driveItem: { name: 'items/' + parent } }] } },
    });
    const check = (lastModifyingUser: DriveItem['lastModifyingUser'], options: { fileTime?: string; folderTime?: string; action?: object } = {}) =>
      schoolDrive(async () => ({ activities: options.action === undefined ? [{ actions: [move(personName)] }] : [{ actions: [options.action] }] }))
        .approved({
          ...candidate, file: { ...candidate.file, modifiedTime: options.fileTime ?? '2027-01-08T00:00:00Z' },
          folder: { ...folder, modifiedTime: options.folderTime ?? '2027-01-08T13:00:00Z', lastModifyingUser },
        });
    const reviewer = { emailAddress: MCCHEYNE_AUTHOR_EMAIL };
    expect(await check(reviewer)).toBe(true);
    expect(warn).not.toHaveBeenCalled();
    // The change relaxes the folder time only, never the file or the move itself.
    expect(await check(reviewer, { fileTime: '2027-01-08T01:00:00Z' })).toBe(false);
    expect(await check(reviewer, { action: move('people/other') })).toBe(false);
    expect(await check(reviewer, { action: move(personName, 'other_folder') })).toBe(false);
    expect(await check(reviewer, { folderTime: 'invalid' })).toBe(false);
    warn.mockClear();
    expect(await check({ emailAddress: 'other@example.com' })).toBe(false);
    expect(await check({})).toBe(false);
    expect(await check(undefined)).toBe(false);
    expect(warn.mock.calls.map(call => call.at(-1))).toEqual(['FOLDER_OTHER_EDITOR', 'FOLDER_EDITOR_HIDDEN', 'FOLDER_EDITOR_HIDDEN']);
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/@|people\//);
    warn.mockRestore();
  });
  it('does not upload unapproved, early, disabled or privately reserved material', async () => {
    const { publisher, source, rows, upload, candidates } = fixture();
    const target = candidates[2];
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-09T13:00:00Z'));
    expect(await publisher.publish(target)).toBe('pending');
    vi.setSystemTime(new Date('2027-01-10T00:00:00Z'));
    source.approved.mockResolvedValueOnce(false);
    await expect(publisher.publish(target)).rejects.toThrow('APPROVAL_EVIDENCE_REQUIRED');
    rows.set('settings/next_generation_flags', { sunday_school_2027: false });
    expect(await publisher.publish(target)).toBe('pending');
    rows.set('settings/next_generation_flags', { sunday_school_2027: true });
    rows.set('posts/private', { category: 'next_generation', isPublished: false, nextGenerationTabSlug: target.tab, nextGenerationWeekKey: week });
    await expect(publisher.publish(target)).rejects.toThrow('UNPUBLISHED_CONFLICT');
    expect([...rows.keys()].some(k => k.startsWith('_sunday_school_materials/'))).toBe(false);
    expect(upload).not.toHaveBeenCalled();
    expect(source.download).not.toHaveBeenCalled();
  });
  it('holds a duplicate date folder added during upload and reuses the reservation after cleanup', async () => {
    const { publisher, source, rows, upload, candidates } = fixture();
    const target = candidates[2];
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-10T00:00:00Z'));
    const folders = [folder];
    const drive = schoolDrive(async raw => {
      const query = new URL(raw).searchParams.get('q');
      return { files: query?.includes(SCHOOL_FOLDER) ? folders : [target.file] };
    });
    source.current.mockImplementation(drive.current);
    upload.mockImplementationOnce(async () => folders.push({ ...folder, id: 'duplicate_folder' }));
    await expect(publisher.publish(target)).rejects.toThrow('DUPLICATE_DATE_FOLDER');
    expect([...rows.keys()].some(k => k.startsWith('posts/'))).toBe(false);
    folders.shift();
    await expect(publisher.publish(target)).rejects.toThrow('SOURCE_CHANGED');
    folders[0] = folder;
    expect(await publisher.publish(target)).toBe('published');
    expect(await publisher.publish(target)).toBe('skipped');
    expect(upload).toHaveBeenCalledTimes(2);
    expect(upload.mock.calls[1]).toEqual(upload.mock.calls[0]);
    expect([...rows.keys()].filter(k => k.startsWith('posts/'))).toHaveLength(1);
  });
  it('does not convert a guide to a student workbook or accept another class during publication', async () => {
    const { publisher, rows, candidates } = fixture();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-10T00:00:00Z'));
    for (const tab of ['workbook_jaram', 'guide_seum'] as const) {
      await expect(publisher.publish({ ...candidates[5], tab })).rejects.toThrow('INVALID_CLASS');
    }
    expect([...rows.keys()].some(k => k.startsWith('posts/'))).toBe(false);
  });

  it('atomically rechecks the screen switch and does not publish duplicate workbooks or guides on retry', async () => {
    const { publisher, upload, rows, candidates } = fixture();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-10T00:00:00Z'));
    upload.mockImplementationOnce(async () => rows.set('settings/next_generation_flags', { sunday_school_2027: false }));
    await expect(publisher.publish(candidates[2])).rejects.toThrow('NOT_RELEASED');
    expect([...rows.keys()].some(k => k.startsWith('posts/'))).toBe(false);
    rows.set('settings/next_generation_flags', { sunday_school_2027: true });
    for (const candidate of candidates.slice(2)) {
      expect(await publisher.publish(candidate)).toBe('published');
      expect(await publisher.publish(candidate)).toBe('skipped');
      expect(rows.get('posts/school-' + week + '-' + candidate.tab)).toMatchObject({
        isPublished: true, nextGenerationWeekKey: week, nextGenerationTabSlug: candidate.tab,
      });
    }
    expect([...rows.keys()].filter(k => k.startsWith('posts/'))).toHaveLength(6);
  });
});
