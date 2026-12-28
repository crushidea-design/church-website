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
    expect(plan(opening)).toMatchObject({ tabs: plan(week).tabs, topicId: 'unassigned', label: '개강' });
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
  it('fills an empty or partial 2027 folder description from the schedule', () => {
    const parse = (description?: string, name = week) => parseWeek({ ...folder, name, description }, topics, plan(name));
    const auto = { date: week, topicId: 'heidelberg-ld-01', title: '[하이델베르크 제1주일] 유일한 위로 정리',
      content: '하이델베르크 요리문답 제1문을 함께 배웁니다.' };
    for (const empty of [undefined, '', ' \n ', '<div><br></div>', '[하이델베르크 제1주일]']) expect(parse(empty)).toEqual(auto);
    expect(parse('이번 주는 위로를 배웁니다.\n함께 읽어 주세요.')).toEqual({ ...auto, content: '이번 주는 위로를 배웁니다.\n함께 읽어 주세요.' });
    expect(parse('[하이델베르크 제1주일] "나의 위로"')).toEqual({ ...auto, title: '[하이델베르크 제1주일] "나의 위로"' });
    expect(parse('', opening)).toMatchObject({ topicId: 'unassigned', title: '[개강] 표어 골 2:6-7, 새 주일학교 소개', content: '새 학기를 시작하는 주일입니다.' });
    expect(parse('', '2027-07-04')).toMatchObject({ title: '[방학] 방학에도 예배를 잇는 가정' });
    // Every scheduled Sunday with materials must work without a description.
    for (const { date } of DEFAULT_SCHOOL_CURRICULUM.filter(e => e.date === e.sundayKey && plan(e.date).tabs.length)) {
      const current = plan(date);
      const known = [{ ...topics[0], id: current.topicId }];
      const parsed = parseWeek({ ...folder, name: date, description: '' }, known, current);
      expect(parsed.title.startsWith('[' + current.label + '] ')).toBe(true);
      expect(parsed.title + parsed.content).not.toMatch(/undefined|NaN/);
    }
  });
  it('still holds a description copied from another week or left unreadable', () => {
    const parse = (description: string) => () => parseWeek({ ...folder, description }, topics, plan(week));
    expect(parse('[하이델베르크 제2주일] 다른 주\n소개')).toThrow('UNKNOWN_TOPIC');
    expect(parse('[하이델베르크 제2주일]')).toThrow('UNKNOWN_TOPIC');
    expect(parse('[하이델베르크 제1주일 위로\n소개')).toThrow('INVALID_WEEK_DESCRIPTION');
    expect(parse('<script>x</script>')).toThrow('INVALID_WEEK_DESCRIPTION');
    expect(() => parseWeek({ ...folder, description: '' }, topics, { ...plan(week), title: '' })).toThrow('INVALID_WEEK_DESCRIPTION');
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
    const before = new Date('2027-01-02T14:59:59Z');
    for (const tab of ['elementary_script', 'family_column', 'workbook_seum'] as const) expect(schoolReleased(opening, tab, true, before)).toBe(false);
    expect(schoolReleased(opening, 'workbook_seum', false, new Date('2027-01-04T01:00:00Z'))).toBe(false);
    // Class guides open at Korean midnight one Sunday ahead, still behind the switch.
    expect(schoolReleased(week, 'guide_seum', true, before)).toBe(false);
    expect(schoolReleased(week, 'guide_seum', true, new Date('2027-01-02T15:00:00Z'))).toBe(true);
    expect(schoolReleased(week, 'guide_seum', false, new Date('2027-01-02T15:00:00Z'))).toBe(false);
    expect(schoolReleased(week, 'workbook_seum', true, new Date('2027-01-02T15:00:00Z'))).toBe(false);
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
function fixture(previews?: Parameters<typeof schoolPublisher>[3]) {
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
  const publisher = schoolPublisher(db, source, upload, previews);
  const candidates = names.map((name, i) => ({ folder, file: file(name, i), week: parseWeek(folder, topics, plan(week)), tab: plan(week).tabs[i] }));
  return { publisher, source, rows, upload, candidates };
}

it('stages the five approved files privately, keeping guide access and Sunday publication independent', async ({ onTestFinished }) => {
  onTestFinished(() => { vi.useRealTimers(); });
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2027-01-03T05:25:00+09:00'));
  const stage = vi.fn();
  const { publisher, rows, upload, candidates, source } = fixture({ week, stage });
  for (const candidate of candidates) await publisher.publish(candidate);
  expect(stage.mock.calls.map(call => call[1])).toEqual(plan(week).tabs.slice(0, 5));
  expect(upload).toHaveBeenCalledTimes(3);
  expect([...rows.keys()].filter(k => k.startsWith('posts/'))).toHaveLength(3);
  expect(rows.has('_sunday_school_materials/' + week + '-elementary_script')).toBe(false);
  source.approved.mockResolvedValueOnce(false);
  await expect(publisher.publish(candidates[0])).rejects.toThrow('APPROVAL_EVIDENCE_REQUIRED');
  rows.set('settings/next_generation_flags', { sunday_school_2027: false });
  await publisher.publish(candidates[1]);
  rows.set('settings/next_generation_flags', { sunday_school_2027: true });
  vi.setSystemTime(new Date('2027-01-10T05:25:00+09:00'));
  for (const candidate of candidates) await publisher.publish(candidate);
  expect(stage).toHaveBeenCalledTimes(5);
  expect(upload).toHaveBeenCalledTimes(8);
  expect([...rows.keys()].filter(k => k.startsWith('posts/'))).toHaveLength(8);
});

describe('게시 직전 보호', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
  it('publishes the approved opening guides early and the other five only from January 3 KST, once per slot', async () => {
    const { publisher, rows, upload } = fixture();
    vi.useFakeTimers();
    rows.set('next_generation_school_curriculum/' + opening, { ...DEFAULT_SCHOOL_CURRICULUM.find(e => e.date === opening) });
    const first = { ...folder, name: opening, description: '[개강] 그 안에서 행하라\n골로새서 2장 6–7절' };
    const run = () => syncSchoolMaterials({
      publish: publisher.publish, plan: async date => plan(date), topics: async () => [],
      list: async id => id === SCHOOL_FOLDER ? [first] : names.map(file), diagnostic: vi.fn(),
    });
    vi.setSystemTime(new Date('2027-01-02T14:59:59Z'));
    const early = plan(opening).tabs.filter(tab => tab.startsWith('guide_'));
    expect(await run()).toMatchObject({ pending: 5, published: 3, held: 0, failed: 0 });
    expect([...rows.keys()].filter(key => key.startsWith('posts/')).sort()).toEqual(early.map(tab => 'posts/school-' + opening + '-' + tab).sort());
    for (const tab of early) {
      const file = rows.get('next_generation_post_files/school-' + opening + '-' + tab);
      expect(file?.pdfUrl).toMatch(/^https:.*pdf$/);
      expect(file?.pdfBase64).not.toContain('token=');
    }
    vi.setSystemTime(new Date('2027-01-03T05:25:00+09:00'));
    expect(await run()).toMatchObject({ published: 5, skipped: 3, held: 0, failed: 0 });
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
  describe('reviewer uploads and edits', () => {
    const personName = 'people/test_approver';
    const reviewer = { emailAddress: MCCHEYNE_AUTHOR_EMAIL };
    const id = 'school_material_2';
    const by = (person: string, detail: object) => ({
      timestamp: '2027-01-08T01:00:00Z', actor: { user: { knownUser: { personName: person } } },
      target: { driveItem: { name: 'items/' + id } }, detail,
    });
    const moved = (parent = folder.id) => ({ move: { addedParents: [{ driveItem: { name: 'items/' + parent } }] } });
    const upload = by(personName, { create: { upload: {} } });
    const move = by(personName, moved());
    const edit = by(personName, { edit: {} });
    const before = '2027-01-08T00:00:00Z';
    const later = '2027-01-08T13:00:00Z';
    async function check(actions: object[], changes: { file?: Partial<DriveItem>; folder?: Partial<DriveItem> } = {}) {
      vi.stubEnv('MCCHEYNE_APPROVER_PERSON', personName);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const candidate = fixture().candidates[2];
      const approved = await schoolDrive(async () => ({ activities: actions.length ? [{ actions }] : [] })).approved({
        ...candidate,
        file: { ...candidate.file, createdTime: before, modifiedTime: before, lastModifyingUser: reviewer, ...changes.file },
        folder: { ...folder, modifiedTime: later, lastModifyingUser: reviewer, ...changes.folder },
      });
      const reasons = warn.mock.calls.map(call => call.slice(3).filter(Boolean).join(' '));
      expect(JSON.stringify(warn.mock.calls)).not.toMatch(/@|people\//);
      warn.mockRestore();
      return approved ? 'APPROVED' : reasons.join();
    }
    it('accepts a move or a direct upload, then later edits, all by the reviewer', async () => {
      expect(fixture().candidates[2].file.id).toBe(id);
      expect(await check([move])).toBe('APPROVED');
      expect(await check([upload])).toBe('APPROVED');
      expect(await check([upload, edit], { file: { modifiedTime: later } })).toBe('APPROVED');
      expect(await check([move, edit], { file: { modifiedTime: later } })).toBe('APPROVED');
    });
    it('refuses files touched by someone else or without a reviewer upload or move', async () => {
      const changed = { file: { modifiedTime: later } };
      expect(await check([])).toBe('UPLOAD_EVIDENCE_MISSING');
      expect(await check([by('people/other', { create: { upload: {} } })])).toBe('ACTIVITY_ACTOR_OR_TARGET_UNVERIFIED');
      expect(await check([by(personName, { create: { copy: {} } })])).toBe('CREATED_WITHOUT_UPLOAD');
      expect(await check([by('people/other', moved())])).toBe('LATEST_ACTOR_UNVERIFIED');
      expect(await check([by(personName, moved('other_folder'))])).toBe('LATEST_DESTINATION_UNVERIFIED');
      expect(await check([move, by('people/other', { edit: {} })], changed)).toBe('ACTIVITY_ACTOR_OR_TARGET_UNVERIFIED');
      expect(await check([move, edit], { file: { modifiedTime: later, lastModifyingUser: { emailAddress: 'other@example.com' } } })).toBe('LAST_EDITOR_MISMATCH');
      expect(await check([upload], { file: { lastModifyingUser: undefined } })).toBe('LAST_EDITOR_HIDDEN');
      expect(await check([move], { file: { modifiedTime: 'invalid' } })).toBe('');
    });
    it('keeps the strict move rule when the folder editor is hidden or someone else', async () => {
      const other = { lastModifyingUser: { emailAddress: 'other@example.com' } };
      expect(await check([move], { folder: other })).toBe('MODIFIED_NOT_BEFORE_MOVE FOLDER_OTHER_EDITOR');
      expect(await check([move], { folder: { lastModifyingUser: {} } })).toBe('MODIFIED_NOT_BEFORE_MOVE FOLDER_EDITOR_HIDDEN');
      expect(await check([move], { file: { modifiedTime: later }, folder: { ...other, modifiedTime: before } })).toBe('MODIFIED_NOT_BEFORE_MOVE FILE');
      expect(await check([upload], { folder: { ...other, modifiedTime: before } })).toBe('NO_MOVE');
      expect(await check([move], { folder: { ...other, modifiedTime: before } })).toBe('APPROVED');
    });
  });
  it('holds the post when the schedule title changes while publishing', async () => {
    const { publisher, rows, source, candidates } = fixture();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-01-10T00:00:00Z'));
    const blank = { ...folder, description: '' };
    const candidate = { ...candidates[2], folder: blank, week: parseWeek(blank, topics, plan(week)) };
    const key = 'next_generation_school_curriculum/' + week;
    const original = rows.get(key)!;
    source.download.mockImplementationOnce(async () => {
      rows.set(key, { ...original, title: '바뀐 제목' });
      return Buffer.from('%PDF-');
    });
    await expect(publisher.publish(candidate)).rejects.toThrow('TOPIC_CHANGED');
    rows.set(key, original);
    expect(await publisher.publish(candidate)).toBe('published');
    expect(rows.get('posts/school-' + week + '-' + candidate.tab)).toMatchObject({ title: '[하이델베르크 제1주일] 유일한 위로 정리' });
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
