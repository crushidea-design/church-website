import { readFileSync } from 'node:fs';
import { assertFails, initializeTestEnvironment, type RulesTestContext, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  fetchUnpublishedPreparationPosts,
  publishPreparationPosts,
  publishUploadedMaterial,
  setSundaySchool2027Flag,
  undoPreparationPublication,
} from '../src/features/sunday-school/api';
import { materialFields } from '../src/features/next-generation/materialEdit';
import { saveMaterialEdit, type MaterialEdit } from '../src/features/next-generation/saveMaterialEdit';
import * as clock from '../src/features/sunday-school/home/useSchoolDay';

// Only substitute the app's connection. Reads, transactions and rules run against the emulator.
type Client = ReturnType<RulesTestContext['firestore']>;
let admin: Client;
let guest: Client;
vi.mock('../src/lib/firebase', () => ({ get db() { return admin; } }));

const projectId = 'demo-church-review';
// Another port may be needed when a different session already holds 8180.
const port = Number(/^(?:127\.0\.0\.1|localhost):(\d+)$/.exec(process.env.FIRESTORE_EMULATOR_HOST ?? '')?.[1]);
const local = process.env.GCLOUD_PROJECT === projectId && port > 0;
const opening = '2027-01-03';
const lesson = '2027-01-10';
const common = ['elementary_script', 'family_column'];
const classes = ['workbook_jaram', 'workbook_seum', 'workbook_didim', 'guide_jaram', 'guide_seum', 'guide_didim'];
const family = 'family_worship';
const adminId = 'school-rehearsal-admin';
const postId = (week: string, tab: string) => `rehearsal-${week}-${tab}`;
const pdfUrl = (id: string) => `https://files.example.test/${id}.pdf`;

async function prepare(week: string, tabs: string[]) {
  const batch = admin.batch();
  for (const tab of tabs) {
    const id = postId(week, tab);
    const createdAt = new Date('2026-12-31T12:00:00+09:00');
    batch.set(admin.doc('posts/' + id), {
      title: `${week} ${tab}`, content: '주일학교 모의 자료', category: 'next_generation',
      authorId: adminId, authorName: '모의 관리자', createdAt, updatedAt: createdAt,
      isPublished: false, isArchived: false, attachmentCount: 1, subCategory: tab,
      nextGenerationDepartmentSlug: 'elementary', nextGenerationTabSlug: tab, nextGenerationWeekKey: week,
      ...(tab === family ? { youtubeUrl: 'https://youtu.be/abcdefghijk' }
        : { nextGenerationTopicId: week === lesson ? 'heidelberg-ld-01' : 'unassigned' }),
    });
    batch.set(admin.doc('next_generation_post_files/' + id), { postId: id, pdfUrl: pdfUrl(id), updatedAt: createdAt });
  }
  await batch.commit();
}

async function editor(week: string, tab: string): Promise<MaterialEdit> {
  const id = postId(week, tab);
  const source = (await admin.doc('posts/' + id).get({ source: 'server' })).data()!;
  return {
    source, fields: materialFields(source, []), id, admin: true, week, chosenTopic: null,
    title: '제목 수정 ' + tab, content: '본문 수정', youtubeUrl: source.youtubeUrl ?? '',
    attachments: [{ name: '모의 자료.pdf', type: 'pdf', url: pdfUrl(id) }],
    filesChanged: false, oldChunkIds: [],
  };
}

// Check the public list as well as bookmarked links to posts and PDF metadata.
// Force server reads so a cached public document cannot mask an undo.
async function checkGuest(week: string, visible: string[]) {
  const list = await guest.collection('posts').where('category', '==', 'next_generation')
    .where('nextGenerationWeekKey', '==', week).where('isPublished', '==', true).get({ source: 'server' });
  expect(list.docs.map(d => d.id).sort()).toEqual(visible.map(tab => postId(week, tab)).sort());
  const tabs = week === opening ? [...common, family] : [...common, ...classes, family];
  for (const tab of tabs) {
    const id = postId(week, tab);
    const read = (collection: string) => guest.doc(collection + '/' + id).get({ source: 'server' });
    if (visible.includes(tab)) {
      expect((await read('posts')).data()).toMatchObject({ nextGenerationWeekKey: week, isPublished: true });
      expect((await read('next_generation_post_files')).data()?.pdfUrl).toBe(pdfUrl(id));
    } else {
      await assertFails(read('posts'));
      await assertFails(read('next_generation_post_files'));
    }
  }
}

describe.skipIf(!local)('2027 Sunday school release rehearsal (local Firestore only)', () => {
  let env: RulesTestEnvironment;
  beforeAll(async () => {
    env = await initializeTestEnvironment({
      projectId,
      firestore: { host: '127.0.0.1', port, rules: readFileSync('firestore.rules', 'utf8') },
    });
    // Only the synthetic admin identity is provisioned outside the rules.
    await env.withSecurityRulesDisabled(ctx => ctx.firestore().doc('users/' + adminId).set({ role: 'admin' }));
    admin = env.authenticatedContext(adminId).firestore();
    guest = env.unauthenticatedContext().firestore();
  }, 20_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await env?.cleanup();
  });

  it('publishes only reviewed Sunday materials and revokes only the selected receipts', async () => {
    // Move the school day without changing Firestore's clock or retry timers.
    let now = new Date('2027-01-02T23:59:59+09:00');
    const schoolDay = clock.schoolDay;
    vi.spyOn(clock, 'schoolDay').mockImplementation((date = now) => schoolDay(date));
    await setSundaySchool2027Flag(false);
    await prepare(opening, [...common, family]);
    await prepare(lesson, [...common, ...classes, family]);
    // Make an actual partial edit to every draft, including a stale-editor conflict.
    for (const [date, tabs] of [[opening, [...common, family]], [lesson, [...common, ...classes, family]]] as const) {
      for (const tab of tabs) {
        const edit = await editor(date, tab);
        const file = admin.doc('next_generation_post_files/' + edit.id);
        const before = (await file.get()).data();
        await saveMaterialEdit(edit);
        if (tab === family) await expect(saveMaterialEdit(edit)).rejects.toThrow('변경');
        const after = (await admin.doc('posts/' + edit.id).get()).data()!;
        expect(after).toMatchObject({
          title: edit.title, content: edit.content, nextGenerationTabSlug: tab,
          nextGenerationWeekKey: date, isPublished: false,
        });
        expect(after.nextGenerationTopicId).toEqual(edit.source.nextGenerationTopicId);
        expect(after).not.toHaveProperty('pdfUrl');
        expect((await file.get()).data()).toEqual(before);
      }
    }
    const { posts } = await fetchUnpublishedPreparationPosts();
    expect(posts).toHaveLength(12);
    const select = (week: string, tabs: string[]) => tabs.map(tab => {
      const post = posts.find(p => p.id === postId(week, tab));
      if (!post) throw new Error('Missing draft ' + postId(week, tab));
      return post;
    });

    await checkGuest(opening, []);
    await checkGuest(lesson, []);
    const first = select(opening, common);
    expect(await publishPreparationPosts(first)).toMatchObject({ published: [], failed: first.map(p => p.id) });

    now = new Date(opening + 'T08:00:00+09:00');
    const [future] = select(lesson, ['workbook_jaram']);
    const launch = await publishPreparationPosts([...first, future]);
    expect(launch.published.map(r => r.id)).toEqual(first.map(p => p.id));
    expect(launch.failed).toEqual([future.id]);
    const active = await editor(opening, common[0]);
    await expect(saveMaterialEdit({ ...active, week: lesson })).rejects.toThrow('미래');
    await expect(saveMaterialEdit({ ...active, week: '2027-01-04' })).rejects.toThrow('일요일');
    await setSundaySchool2027Flag(true);
    await checkGuest(opening, common);
    await checkGuest(lesson, []);

    // The family sheet is reviewed separately after the Sunday message.
    now = new Date(opening + 'T13:00:00+09:00');
    const worship = await publishPreparationPosts(select(opening, [family]));
    expect(worship.published.map(r => r.id)).toEqual([postId(opening, family)]);
    await checkGuest(opening, [...common, family]);
    const activeGuide = await editor(opening, family);
    await expect(saveMaterialEdit({ ...activeGuide, youtubeUrl: '' })).rejects.toThrow('찬송');
    await expect(saveMaterialEdit({ ...activeGuide, filesChanged: true, attachments: [] })).rejects.toThrow('PDF');

    now = new Date(lesson + 'T13:00:00+09:00');
    await expect(saveMaterialEdit({ ...activeGuide, week: lesson })).rejects.toThrow('이미 있습니다');
    // A draft outside the reviewed selection must also prevent a duplicate class release.
    const duplicate = admin.doc('posts/rehearsal-extra-class');
    await duplicate.set((await admin.doc('posts/' + future.id).get()).data()!);
    const conflict = await publishPreparationPosts([future]);
    expect(conflict.published).toEqual([]);
    expect(conflict.failures.get(future.id)).toContain('같은 종류');
    await checkGuest(lesson, []);
    await duplicate.delete();
    const second = select(lesson, [...common, ...classes, family]);
    const next = await publishPreparationPosts(second);
    expect(next.published.map(r => r.id)).toEqual(second.map(p => p.id));
    expect(next.failed).toEqual([]);
    await checkGuest(lesson, [...common, ...classes, family]);

    for (const receipt of [...worship.published, ...next.published]) await undoPreparationPublication(receipt);
    await checkGuest(opening, common);
    await checkGuest(lesson, []);
    await expect(undoPreparationPublication(worship.published[0])).rejects.toThrow();
    await setSundaySchool2027Flag(false);
    now = new Date('2027-01-17T13:00:00+09:00');
    await expect(saveMaterialEdit({ ...active, week: '2027-01-17' })).rejects.toThrow('전환 전');
    await checkGuest(opening, common);
    for (const receipt of launch.published) await undoPreparationPublication(receipt);
    await checkGuest(opening, []);
    expect((await fetchUnpublishedPreparationPosts()).posts).toHaveLength(12);
    // Test a deliberate private correction, a long manuscript and a return to short text.
    const guide = await editor(lesson, family);
    const full = '첫 수업 자료를 함께 읽어요. '.repeat(650);
    const week = '2027-01-17';
    await saveMaterialEdit({ ...guide, week, content: full, filesChanged: true });
    const record = admin.doc('posts/' + guide.id);
    const moved = (await record.get()).data()!;
    expect(moved).toMatchObject({ nextGenerationWeekKey: week, isLongContent: true, isPublished: false });
    const parts = await admin.collection('post_contents').where('postId', '==', guide.id).get();
    expect(parts.size).toBeGreaterThan(1);
    expect(parts.docs.map(d => d.data()).sort((a, b) => a.index - b.index).map(p => p.content).join('')).toBe(full);
    await assertFails(guest.doc('post_contents/' + parts.docs[0].id).get({ source: 'server' }));
    await saveMaterialEdit({ ...guide, source: moved, oldChunkIds: parts.docs.map(d => d.id) });
    expect((await record.get()).data()).toMatchObject({ nextGenerationWeekKey: lesson, content: guide.content });
    expect((await admin.collection('post_contents').where('postId', '==', guide.id).get()).empty).toBe(true);
    await checkGuest(lesson, []);

    // A regular upload must respect rollback, even if the public form was opened earlier.
    await prepare(week, [...common, family]);
    const finish = (tab: string) => publishUploadedMaterial({ id: postId(week, tab), week, tab, authorId: adminId });
    await expect(finish(common[0])).resolves.toContain('꺼져');
    await assertFails(guest.doc('posts/' + postId(week, common[0])).get({ source: 'server' }));
    // Reviewed family worship is intentionally independent from the screen switch.
    await expect(finish(family)).resolves.toBeNull();
    await setSundaySchool2027Flag(true);
    await expect(finish(common[0])).resolves.toBeNull();
    const revised = await editor(week, common[1]);
    await saveMaterialEdit(revised);
    await expect(finish(common[1])).resolves.toContain('바뀌었습니다');
    await assertFails(guest.doc('posts/' + revised.id).get({ source: 'server' }));
    await setSundaySchool2027Flag(false);
  }, 60_000);
});
