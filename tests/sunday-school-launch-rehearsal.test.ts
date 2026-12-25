import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { Socket } from 'node:net';
import type { Firestore } from 'firebase-admin/firestore';
import { DEFAULT_SCHOOL_CURRICULUM, DEFAULT_SCHOOL_TERMS } from '../src/features/sunday-school/seedData';
import { schoolDay } from '../src/features/sunday-school/home/useSchoolDay';
import { currentWeekLinks, groupWeeklyMaterials } from '../src/features/sunday-school/home/weeklyMaterials';
import { FOLDER, PDF, SCHOOL_FOLDER, syncSchoolMaterials, type DriveItem, type SchoolIssue } from '../firebase-functions/src/sunday-school-materials';
import { schoolDrive, schoolPublisher } from '../firebase-functions/src/sunday-school-publisher';
import { familyApprovalFloor, familyEligible } from '../firebase-functions/src/sunday-school-policy';
import { REVIEW_FOLDER, hymnLink, parseGuideHeading, sundayFromName } from '../firebase-functions/src/family-worship-guide';
import { verifyApprovedMove } from '../netlify/functions/_shared/mccheyne-drive.mjs';
import { hasPublishedMaterial, materialChecks, materialNotices, missingSchoolMaterials } from '../firebase-functions/src/weekly-material-check';

vi.mock('../netlify/functions/_shared/mccheyne-site-state.mjs', () => ({
  MCCHEYNE_AUTHOR_UID: 'test-admin', MCCHEYNE_AUTHOR_EMAIL: 'test@example.invalid',
}));

const opening = '2027-01-03';
const lesson = '2027-01-10';
const common = ['강의원고.pdf', '예배를 잇는 가정.pdf'];
const classes = ['자람반 공과.pdf', '세움반 공과.pdf', '디딤반 공과.pdf',
  '자람반 공과 가이드.pdf', '세움반 공과 가이드.pdf', '디딤반 공과 가이드.pdf'];
const at = (day: string, time: string) => new Date(day + 'T' + time + ':00+09:00');
const approver = 'people/test_approver';
const flag = 'settings/next_generation_flags';
type Row = Record<string, unknown>;

// Keep posts, attached files and receipts together across consecutive runs.
// Filtering by week is essential here: both Sundays use the same common tabs.
function localStore() {
  const rows = new Map<string, Row>();
  rows.set(flag, { sunday_school_2027: false });
  rows.set('users/test-admin', { role: 'admin', displayName: '모의 관리자', email: 'test@example.invalid' });
  rows.set('next_generation_topics/heidelberg-ld-01', { name: '하이델베르크 제1주일', departmentSlug: 'elementary', isVisible: false });
  rows.set('next_generation_school_terms/2027-1', { ...DEFAULT_SCHOOL_TERMS[0] });
  for (const row of DEFAULT_SCHOOL_CURRICULUM.slice(0, 3)) {
    rows.set('next_generation_school_curriculum/' + row.id, { ...row });
  }

  const snapshot = (path: string) => ({
    id: path.split('/')[1], data: () => rows.get(path), get: (key: string) => rows.get(path)?.[key],
  });
  const doc = (path: string) => ({ path, id: path.split('/')[1], get: async () => snapshot(path) });
  function collection(name: string, filter: (row: Row) => boolean = () => true) {
    return {
      doc: (id: string) => doc(name + '/' + id),
      select: () => collection(name, filter),
      where: (key: string, op: '==' | '>=' | '<', value: string | Date) => collection(name, row => {
        if (!filter(row)) return false;
        if (op === '==') return row[key] === value;
        const time = row[key];
        return time instanceof Date && value instanceof Date && (op === '>=' ? time >= value : time < value);
      }),
      get: async () => ({
        docs: [...rows].filter(([path, data]) => path.startsWith(name + '/') && filter(data)).map(([path]) => snapshot(path)),
      }),
    };
  }
  const db = { doc, collection, runTransaction: async (callback: (tx: unknown) => Promise<unknown>) => {
    const changes = new Map<string, Row>();
    const set = ({ path }: { path: string }, data: Row) => changes.set(path, data);
    const outcome = await callback({
      get: (ref: { get(): Promise<unknown> }) => ref.get(),
      set,
      create: (ref: { path: string }, data: Row) => {
        if (rows.has(ref.path) || changes.has(ref.path)) throw Error('DUPLICATE_WRITE');
        set(ref, data);
      },
    });
    for (const [key, row] of changes) rows.set(key, row);
    return outcome;
  }} as unknown as Firestore;
  return { rows, db };
}

function moveEvidence(id: string, parent: string, timestamp: string) {
  return { activities: [{ actions: [{
    timestamp, actor: { user: { knownUser: { personName: approver } } },
    target: { driveItem: { name: 'items/' + id } },
    detail: { move: { addedParents: [{ driveItem: { name: 'items/' + parent } }] } },
  }] }] };
}

function rehearsal() {
  const { db, rows } = localStore();
  const files = new Map<string, DriveItem>();
  const bytes = Buffer.from('%PDF-1.4 rehearsal');
  function add(id: string, name: string, parent: string, description?: string) {
    files.set(id, {
      id, name, parents: [parent], description, trashed: false, mimeType: description ? FOLDER : PDF,
      modifiedTime: '2026-12-23T04:00:00Z', size: String(bytes.length), version: '1',
      md5Checksum: createHash('md5').update(bytes).digest('hex'),
    });
  }
  add(opening, opening, SCHOOL_FOLDER, '[개강] 새 학기\n개강 주일 안내');
  add(lesson, lesson, SCHOOL_FOLDER, '[하이델베르크 제1주일] 위로\n제1문');
  [...common, ...classes].forEach((name, i) => add('opening-file-' + i, name, opening));
  [...common, ...classes].forEach((name, i) => add('lesson-file-' + i, name, lesson));

  const unapproved = new Set<string>();
  const drive = schoolDrive(async (rawUrl, body) => {
    const url = new URL(rawUrl);
    if (url.hostname === 'driveactivity.googleapis.com') {
      const id = (body as { itemName: string }).itemName.slice('items/'.length);
      if (unapproved.has(id)) return { activities: [] };
      return moveEvidence(id, files.get(id)!.parents![0], '2026-12-24T04:00:00Z');
    }
    const query = url.searchParams.get('q');
    if (query) return { files: [...files.values()].filter(item => query.includes("'" + item.parents![0] + "' in parents")) };
    const id = url.pathname.split('/').at(-1)!;
    if (!files.has(id)) throw Error('UNKNOWN_FIXTURE');
    return url.searchParams.has('alt') ? [bytes] : files.get(id);
  });
  const upload = vi.fn(async () => {});
  const publisher = schoolPublisher(db, drive, upload);
  async function run(day: string) {
    vi.setSystemTime(at(day, '05:25'));
    const issues: SchoolIssue[] = [];
    const result = await syncSchoolMaterials({
      ...publisher, list: drive.list,
      diagnostic: (week, code, tab) => issues.push({ week, code, tab: tab ?? null }),
    });
    return { ...result, issues };
  }
  function posts(week: string) {
    return [...rows].filter(([path, row]) => path.startsWith('posts/') && row.nextGenerationWeekKey === week)
      .map(([path, row]) => ({
        id: path.slice(6), nextGenerationWeekKey: week, nextGenerationTabSlug: String(row.nextGenerationTabSlug),
        isPublished: row.isPublished === true, isArchived: row.isArchived === true,
        youtubeUrl: row.youtubeUrl as string | undefined, topic: row.nextGenerationTopicId,
      }));
  }
  function delivered(week: string) {
    return new Set(posts(week).filter(post => hasPublishedMaterial(week, post, post.nextGenerationTabSlug === 'family_worship',
      rows.get('next_generation_post_files/' + post.id)?.pdfUrl as string | undefined)).map(post => post.nextGenerationTabSlug));
  }
  return { rows, files, unapproved, run, posts, delivered, upload, add, plan: publisher.plan };
}

describe('주일학교 개강과 첫 수업 연속 모의 운영', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.stubEnv('MCCHEYNE_APPROVER_PERSON', approver);
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(Error('NETWORK_FORBIDDEN'));
    vi.spyOn(Socket.prototype, 'connect').mockImplementation(() => { throw Error('NETWORK_FORBIDDEN'); });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('keeps both weeks pending, releases the opening with the next guides, then delivers each class without replacing the first week', async () => {
    const r = rehearsal();
    expect(await r.run('2026-12-25')).toMatchObject({ pending: 16, published: 0, held: 0, failed: 0 });
    expect(await r.run(opening)).toMatchObject({ pending: 16, published: 0 });
    expect(r.upload).not.toHaveBeenCalled();
    r.rows.set(flag, { sunday_school_2027: true }); // Switched on after the Sunday morning run.
    expect(await r.run('2027-01-04')).toMatchObject({ published: 11, pending: 5, held: 0, failed: 0 });
    const first = r.posts(opening);
    expect(new Set(first.map(post => post.topic))).toEqual(new Set(['unassigned']));
    expect(r.delivered(opening)).toEqual(new Set((await r.plan(opening)).tabs));
    expect(await r.run('2027-01-09')).toMatchObject({ skipped: 11, pending: 5, published: 0 });
    // Only the class guides may appear before their own Sunday.
    expect(r.posts(lesson).map(post => post.nextGenerationTabSlug).sort()).toEqual(['guide_didim', 'guide_jaram', 'guide_seum']);
    expect(await r.run(lesson)).toMatchObject({ published: 5, skipped: 11, held: 0, failed: 0 });
    expect(await r.run('2027-01-11')).toMatchObject({ skipped: 16, published: 0 });
    expect(r.upload).toHaveBeenCalledTimes(16);
    expect(r.posts(opening)).toEqual(first);
    const second = r.posts(lesson);
    expect(second).toHaveLength(8);
    expect(second.every(p => p.topic === 'heidelberg-ld-01')).toBe(true);
    expect(r.delivered(lesson)).toEqual(new Set((await r.plan(lesson)).tabs));
    for (const classFilter of ['jaram', 'seum', 'didim'] as const) {
      const groups = groupWeeklyMaterials({ posts: [...first, ...second], classFilter, sundayKey: lesson });
      const link = currentWeekLinks(groups, classFilter).workbook;
      const tab = 'workbook_' + classFilter;
      expect(link).toBe('/next/post/school-' + lesson + '-' + tab);
      // Manuscript, family column, class lesson and its guide.
      expect(groups.flatMap(g => g.posts)).toHaveLength(4);
    }
  });

  it('distinguishes missing, unapproved and duplicate class files and only retries the outstanding three', async () => {
    const r = rehearsal();
    r.files.delete('lesson-file-4');
    r.add('second-jaram-copy', '공과_자람반.pdf', lesson);
    r.unapproved.add('lesson-file-3');
    const { issues } = await r.run('2027-01-01');
    const [friday] = materialChecks(at('2027-01-01', '10:00').toISOString(), { checkedAt: new Date().toISOString(), issues });
    const expected = (await r.plan(lesson)).tabs;
    const names = [...r.files.values()].filter(f => f.parents?.[0] === lesson).map(f => f.name);
    const missing = missingSchoolMaterials(new Set(), names, expected, friday.target.week);
    expect(missing).toEqual(['디딤반 공과']);
    const noticeIds = materialNotices(friday.target, missing, friday.issues, new Set(), expected).map(n => n.id);
    expect(noticeIds).toEqual([
      'school-2027-01-10',
      'hold-2027-01-10-workbook_jaram-MULTIPLE_FILES_FOR_TAB',
      'hold-2027-01-10-workbook_seum-APPROVAL_EVIDENCE_REQUIRED',
    ]);
    r.rows.set(flag, { sunday_school_2027: true });
    expect(await r.run(opening)).toMatchObject({ published: 11, held: 2, failed: 0 });
    expect(await r.run(lesson)).toMatchObject({ published: 2, held: 2, skipped: 11, failed: 0 });
    const posted = r.delivered(lesson);
    expect(missingSchoolMaterials(posted, [], expected, lesson)).toEqual(['자람반 공과', '세움반 공과', '디딤반 공과']);
    r.files.delete('second-jaram-copy');
    r.unapproved.clear();
    r.add('lesson-file-4', '디딤반 공과.pdf', lesson);
    expect(await r.run('2027-01-11')).toMatchObject({ published: 3, skipped: 13, held: 0, failed: 0 });
    expect(missingSchoolMaterials(r.delivered(lesson), [], expected, lesson)).toEqual([]);
    expect(r.upload).toHaveBeenCalledTimes(16);
  });

  it('keeps the manual Jan 3 guide through Saturday and verifies the Jan 10 automatic guide against its own approval and attachment', async () => {
    const r = rehearsal();
    const video = hymnLink('https://youtu.be/abcdefghijk');
    const familyPost = { isPublished: true, nextGenerationTabSlug: 'family_worship', youtubeUrl: video };
    const linksAt = (date: Date) => currentWeekLinks(groupWeeklyMaterials({
      posts: [...r.posts(opening), ...r.posts(lesson)], classFilter: 'all', sundayKey: schoolDay(date).sunday,
    }), 'all');
    const familyCheck = (day: string) => materialChecks(at(day, '10:00').toISOString()).find(c => c.target.kind === 'family')!.target;

    expect(familyEligible(opening, schoolDay(at(opening, '05:15')).today)).toBe(false);
    r.rows.set('posts/manual-opening', { ...familyPost, nextGenerationWeekKey: opening });
    r.rows.set('next_generation_post_files/manual-opening', { pdfUrl: 'https://example.invalid/opening.pdf' });
    expect(r.delivered(familyCheck('2027-01-04').week)).toContain('family_worship');
    expect(linksAt(at('2027-01-09', '23:59')).worship).toBe('/next/post/manual-opening');
    expect(linksAt(at(lesson, '00:00')).worship).toBeUndefined();

    const week = sundayFromName('가정예배지 2027년 1월 10일.pdf');
    const monday = familyCheck('2027-01-11');
    expect(monday.week).toBe(week);
    expect(familyEligible(week, schoolDay(at(lesson, '05:15')).today)).toBe(false);
    expect(familyEligible(week, schoolDay(at('2027-01-11', '05:15')).today)).toBe(true);
    const id = 'test-family-second-week';
    const approval = (date: Date) => verifyApprovedMove(async () => moveEvidence(id, REVIEW_FOLDER, date.toISOString()),
      { id, modifiedTime: familyApprovalFloor(week, at('2027-01-08', '15:00').toISOString()) }, REVIEW_FOLDER);
    expect(await approval(at('2027-01-09', '23:59'))).toBe(false);
    expect(await approval(at(lesson, '14:00'))).toBe(true);

    // Use the actual heading parser with synthetic extracted words, not a Drive download.
    const words = ['2027년 1월 10일', '가정예배지', '모의 수업', '시 1:1-2'].map((str, i) => ({
      str, transform: [12, 0, 0, 12, 60, 560 - 35 * i], width: 80,
    }));
    const guide = parseGuideHeading(words, [0, 0, 842, 595], week);
    expect(guide.title).toBe('1월 10일 주간 가정예배교안');
    r.rows.set('posts/' + id, { ...guide, ...familyPost, nextGenerationWeekKey: week });
    expect(r.delivered(monday.week)).not.toContain('family_worship');
    r.rows.set('next_generation_post_files/' + id, { pdfUrl: 'https://example.invalid/lesson.pdf' });
    expect(r.delivered(monday.week)).toContain('family_worship');
    expect(linksAt(at('2027-01-11', '10:00')).worship).toBe('/next/post/' + id);
    expect(r.posts(opening).map(post => post.id)).toEqual(['manual-opening']);
  });
});
