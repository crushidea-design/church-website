import { linkRoster } from '../firebase-functions/src/school-roster-link';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import type { Firestore } from 'firebase/firestore';
import firebaseCompat from 'firebase/compat/app';
import 'firebase/compat/firestore';
import { ensureUserProfile } from '../src/lib/userProfile';

vi.mock('../netlify/functions/_shared/firebase-admin.mjs', async () => {
  const { initializeApp, getApps } = await import('firebase-admin/app');
  const { getFirestore } = await import('firebase-admin/firestore');
  const app = getApps().find((app) => app.name === 'rules-integration') || initializeApp({ projectId: 'demo-church-review' }, 'rules-integration');
  return {
    initializeFirebaseAdmin: () => true,
    getAppDb: () => getFirestore(app),
    verifyRequestUser: async (req: Request) => ({ uid: req.headers.get('x-test-user') || 'owner', name: 'Test Member' }),
    jsonResponse: (data: unknown, status = 200) => new Response(JSON.stringify(data), { status }),
  };
});
import commentHandler from '../netlify/functions/post-comments.mts';
import { runScheduledJob } from '../netlify/functions/_shared/scheduled-job.mjs';
import { getAppDb } from '../netlify/functions/_shared/firebase-admin.mjs';
import { stageMaterialNotices, unreadMaterials } from '../firebase-functions/src/material-inbox';
import { MCCHEYNE_AUTHOR_UID } from '../netlify/functions/_shared/mccheyne-site-state.mjs';
import { claimNotification } from '../netlify/functions/_shared/notification-claim.mjs';

const enabled = Boolean(process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_STORAGE_EMULATOR_HOST);
describe.skipIf(!enabled)('deployed security rule contracts (emulators only)', () => {
  let env: RulesTestEnvironment;
  beforeAll(async () => {
    env = await initializeTestEnvironment({
      projectId: 'demo-church-review',
      firestore: { rules: readFileSync('firestore.rules', 'utf8') },
      storage: { rules: readFileSync('storage.rules', 'utf8') },
    });
  });
  beforeEach(async () => {
    await env.clearFirestore();
    await env.clearStorage();
    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      for (const uid of ['owner', 'other']) await db.doc(`users/${uid}`).set({ uid, email: `${uid}@example.com`, displayName: uid, role: 'regular', createdAt: new Date() });
      await db.doc('posts/post1').set({ title: 'Post', content: 'Body', category: 'community', isPublished: true, authorId: 'owner', authorName: 'Owner', createdAt: new Date(), commentCount: 0 });
      await context.storage().ref('pdfs/legacy.pdf').put(new Uint8Array([1]), { contentType: 'application/pdf' });
    });
  });
  afterAll(async () => { await env?.cleanup(); });

  it('requires approval, private defaults and explicit sharing for family logs', async () => {
    const make = (user: string) => env.authenticatedContext(user).firestore();
    const path = 'next_generation_family_worship_logs/2027-01-03_owner';
    const family = make('owner').doc(path);
    const row = { parentUid: 'owner', weekKey: '2027-01-03', childUids: [], photoPath: 'family-worship/owner/2027-01-03_photo' };
    const register = (uid: string, role: string, department = '학부모') => env.withSecurityRulesDisabled(async c => {
      await c.firestore().doc('next_generation_members/' + uid).set({ role, department, isNextGenerationAdmin: false });
    });
    await register('owner', 'pending');
    await register('other', 'member');
    await register('teacher', 'member', '교사');
    await assertFails(family.set(row));
    await register('owner', 'member');
    await assertFails(family.set({ ...row, isPublic: true }));
    await assertFails(family.set({ ...row, photoUrl: 'https://example.com/photo' }));
    await assertFails(family.set({ ...row, photoPath: 'family-worship/other/2027-01-03_photo' }));
    await assertSucceeds(family.set(row));
    await assertSucceeds(family.get());
    await assertSucceeds(make('teacher').doc(path).get());
    await assertFails(make('other').doc(path).get());
    await assertFails(family.update({isPublic: true}));
    await assertSucceeds(family.update({isPublic: true, shareWithMembers: true}));
    await assertSucceeds(make('other').doc(path).get());
    await assertFails(env.unauthenticatedContext().firestore().doc(path).get());
    await register('other', 'pending');
    await register('owner', 'rejected');
    await assertFails(make('other').doc(path).get());
    await assertFails(family.get());
    await assertFails(family.update({note: 'x'}));
  });

  it('reserves official posts and all linked data for management, including former authors', async () => {
    const post = { title: 'lesson', content: 'text', isPublished: true, category: 'next_generation',
      subCategory: 'workbook_seum', authorId: 'owner', authorName: 'Test', createdAt: new Date() };
    const school = 'posts/lesson';
    const chunk = { postId: 'lesson', content: 'body', index: 0, createdAt: new Date() };
    const files = { postId: 'lesson', pdfName: 'lesson.pdf', updatedAt: new Date() };
    await env.withSecurityRulesDisabled(async c => {
      const db = c.firestore();
      await db.doc(school).set(post);
      await db.doc('post_contents/old').set(chunk);
      await db.doc('post_pdfs/old').set({ postId: 'lesson', index: 0, data: 'a' });
      await db.doc('next_generation_post_files/lesson').set(files);
      await db.doc('next_generation_members/owner').set({role:'member',department:'교사'});
      await db.doc('next_generation_members/manager').set({role:'member',isNextGenerationAdmin:true});
    });
    const db = env.authenticatedContext('owner').firestore();
    await assertFails(db.doc('posts/new').set(post));
    await assertFails(db.doc(school).update({title:'edited'}));
    await assertFails(db.doc(school).delete());
    await assertFails(db.doc('post_contents/new').set(chunk));
    await assertFails(db.doc('post_contents/old').set({...chunk,postId:'post1'}));
    await assertFails(db.doc('post_pdfs/new').set({postId:'lesson',index:0,data:'b'}));
    await assertFails(db.doc('next_generation_post_files/lesson').set(files));
    for (const path of ['post_contents/old','post_pdfs/old','next_generation_post_files/lesson']) {
      await assertFails(db.doc(path).delete());
    }
    const manager = env.authenticatedContext('manager').firestore();
    await assertSucceeds(manager.doc('posts/new').set({...post,authorId:'manager'}));
    await assertSucceeds(manager.doc(school).update({title:'updated'}));
    await assertSucceeds(manager.doc('post_contents/new').set(chunk));
    await assertSucceeds(manager.doc('next_generation_post_files/lesson').set(files));
    await assertFails(manager.doc('posts/post1').update({title:'unrelated'}));
  });

  it('blocks direct access to family photos and direct writes to official files', async () => {
    const path = 'family-worship/owner/2027-01-03_test';
    const official = 'pdfs/materials/test.pdf';
    const store = env.authenticatedContext('owner').storage();
    const meta = { contentType:'application/pdf', customMetadata: {ownerUid:'owner'} };
    const photoMeta = {contentType:'image/png'};
    const bytes = new Uint8Array([1]);
    await env.withSecurityRulesDisabled(async c => {
      await c.storage().ref(path).put(bytes,photoMeta);
      await c.storage().ref(official).put(bytes,meta);
    });
    await assertFails(store.ref(path).getDownloadURL());
    await assertFails(env.unauthenticatedContext().storage().ref(path).getDownloadURL());
    await assertFails(store.ref(path).delete());
    await assertFails(Promise.resolve(store.ref(path+'2').put(bytes,photoMeta)));
    await assertFails(Promise.resolve(store.ref(official+'2').put(bytes,meta)));
    await assertFails(Promise.resolve(store.ref(official).put(bytes,meta)));
    await assertFails(store.ref(official).delete());
    await assertSucceeds(store.ref(official).getDownloadURL());
  });

  it('requires the server for private lesson preparation even for approved teachers', async () => {
    const path = 'pdfs/materials/sunday-school/preparation/2027-01-03/workbook_seum/test.pdf';
    const index = '_sunday_school_previews/2027-01-03';
    await env.withSecurityRulesDisabled(async c => {
      await c.firestore().doc('next_generation_members/owner').set({ role: 'member', department: '교사', groupIds: ['seum'] });
      await c.firestore().doc(index).set({ slots: {} });
      await c.storage().ref(path).put(new Uint8Array([1]), {
        contentType: 'application/pdf', customMetadata: { schoolGuide: 'preparation' },
      });
    });
    for (const c of [env.unauthenticatedContext(), env.authenticatedContext('owner'), env.authenticatedContext('other')]) {
      await assertFails(c.firestore().doc(index).get());
      await assertFails(c.firestore().doc(index).set({ slots: {} }));
      await assertFails(c.storage().ref(path).getDownloadURL());
      await assertFails(c.storage().ref(path).delete());
    }
  });

  it('protects guide posts, text, PDFs and lists even on past Sundays', async () => {
    const profiles = {
      parent: { department: '학부모', groupIds: ['seum'] }, student: { department: '학생', groupId: 'seum' },
      waiting: { department: '교사', role: 'pending', groupIds: ['seum'] },
      otherClass: { department: '교사', groupIds: ['jaram'] },
      teacher: { department: '학부모', departments: ['교사','학부모'], groupIds: ['seum'] },
      manager: { department: '학부모', isNextGenerationAdmin: true },
    };
    await env.withSecurityRulesDisabled(async ctx => {
      const db = ctx.firestore();
      for (const [id, profile] of Object.entries(profiles))
        await db.doc('next_generation_members/' + id).set({ role: 'member', ...profile });
      for (const [id, tabs] of Object.entries({
        guide: { nextGenerationTabSlug: 'guide_seum' }, legacy: { subCategory: 'elementary_guide' },
        mismatch: { subCategory: 'guide_seum', nextGenerationTabSlug: 'workbook_seum' },
        lesson: { subCategory: 'workbook_seum' },
      })) {
        await db.doc('posts/' + id).set({ ...tabs, category: 'next_generation', authorId: 'parent',
          nextGenerationWeekKey: '2020-01-05', isPublished: true });
        for (const name of ['post_contents','post_pdfs','next_generation_post_files'])
          await db.doc(name + '/' + id).set({ postId: id });
      }
    });
    for (const uid of ['', ...Object.keys(profiles)]) {
      const db = (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).firestore();
      const assigned = ['teacher','manager'].includes(uid);
      const common = assigned || uid === 'otherClass';
      for (const c of ['posts','post_contents','post_pdfs','next_generation_post_files']) {
        await (assigned ? assertSucceeds : assertFails)(db.doc(c + '/guide').get());
        await (common ? assertSucceeds : assertFails)(db.doc(c + '/legacy').get());
        await assertSucceeds(db.doc(c + '/lesson').get());
      }
      await (assigned ? assertSucceeds : assertFails)(db.doc('posts/mismatch').get());
      if (!assigned) {
        await assertFails(db.collection('post_contents').where('postId','==','guide').get());
        await assertFails(db.collection('post_pdfs').where('postId','==','guide').get());
      }
      if (uid !== 'manager') await assertFails(db.collection('posts').where('category', '==', 'next_generation').where('isPublished', '==', true).get());
    }
    await env.withSecurityRulesDisabled(ctx => ctx.firestore().doc('next_generation_members/teacher').update({role:'rejected'}));
    await assertFails(env.authenticatedContext('teacher').firestore().doc('posts/guide').get());
  }, 30000);

  it('prevents direct download and removal of a guide protection tag', async () => {
    const name = 'pdfs/materials/guide.pdf';
    const owner = env.authenticatedContext('owner').storage().ref(name);
    await env.withSecurityRulesDisabled(async ctx => {
      await ctx.storage().ref(name).put(new Uint8Array([1]), {contentType:'application/pdf',
        customMetadata: {ownerUid:'owner', schoolGuide:'elementary_guide'}});
    });
    await assertFails(env.unauthenticatedContext().storage().ref(name).getDownloadURL());
    await assertFails(owner.getDownloadURL());
    await assertFails(owner.updateMetadata({customMetadata:{ownerUid:'owner', schoolGuide:null}}));
  });

  it('keeps non-sermon drafts and their full content admin-only, including after unpublishing', async () => {
    const admin = env.authenticatedContext('admin', { email: 'crushidea@gmail.com', email_verified: true }).firestore();
    const readers = [env.unauthenticatedContext(), env.authenticatedContext('owner'), env.authenticatedContext('other')];
    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      await db.doc('posts/draft').set({ category: 'today_word', authorId: 'owner', isPublished: false });
      await db.doc('posts/published').set({ category: 'today_word', authorId: 'owner', isPublished: true });
      await db.doc('post_contents/draft_0').set({ postId: 'draft', index: 0, content: 'private draft' });
      await db.doc('post_contents/published_0').set({ postId: 'published', index: 0, content: 'published body' });
    });
    for (const context of readers) {
      const db = context.firestore();
      await assertFails(db.doc('posts/draft').get());
      await assertFails(db.doc('post_contents/draft_0').get());
      await assertFails(db.collection('post_contents').where('postId', '==', 'draft').get());
      await assertFails(db.collection('posts').where('category', '==', 'today_word').get());
      const publicPosts = await assertSucceeds(db.collection('posts').where('category', '==', 'today_word').where('isPublished', '==', true).get());
      expect(publicPosts.docs.map(doc => doc.id)).toEqual(['published']);
      await assertSucceeds(db.doc('post_contents/published_0').get());
    }
    await assertSucceeds(admin.doc('posts/draft').get());
    await assertSucceeds(admin.doc('post_contents/draft_0').get());
    await env.withSecurityRulesDisabled(context => context.firestore().doc('posts/published').update({ isPublished: false }));
    for (const context of readers) {
      await assertFails(context.firestore().doc('posts/published').get());
      await assertFails(context.firestore().doc('post_contents/published_0').get());
    }
    await assertSucceeds(admin.doc('posts/published').get());
  });

  it('requires legacy backfill and retains existing sermon membership restrictions', async () => {
    await env.withSecurityRulesDisabled(async context => {
      await context.firestore().doc('posts/legacy').set({ category: 'today_word', authorId: 'owner' });
      await context.firestore().doc('posts/sermon').set({ category: 'sermon', authorId: 'owner', isPublished: true });
    });
    await assertFails(env.unauthenticatedContext().firestore().doc('posts/legacy').get());
    await env.withSecurityRulesDisabled(context => context.firestore().doc('posts/legacy').update({ isPublished: true }));
    await assertSucceeds(env.unauthenticatedContext().firestore().doc('posts/legacy').get());
    await assertFails(env.unauthenticatedContext().firestore().doc('posts/sermon').get());
    await assertSucceeds(env.authenticatedContext('other').firestore().doc('posts/sermon').get());
  });

  it('keeps storybook images and scripts private until the weekly release and rechecks approval', async () => {
    const paths = ['next_generation_storybooks/episode-1', 'next_generation_storybooks/slide-example'];
    const future = new Date(Date.now() + 86400000);
    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      for (const file of paths) await db.doc(file).set({ payload: 'fixture', releaseAt: future });
      for (const [uid, department] of [['pastor', '교사'], ['teacher', '교사'], ['parent', '학부모'], ['student', '학생'], ['pending', '교사'], ['dual', '청년']]) {
        await db.doc('next_generation_members/' + uid).set({
          department, departments: uid === 'dual' ? ['청년', '학부모'] : [department],
          role: uid === 'pending' ? 'pending' : 'member', isNextGenerationAdmin: uid === 'pastor',
        });
      }
    });
    const dbFor = (uid: string) => uid ? env.authenticatedContext(uid).firestore() : env.unauthenticatedContext().firestore();
    const pastor = dbFor('pastor');
    const siteOwner = env.authenticatedContext('siteOwner', { email: 'crushidea@gmail.com', email_verified: true }).firestore();
    await assertSucceeds(siteOwner.doc(paths[0]).get());
    await assertFails(pastor.collection('next_generation_storybooks').get());
    await assertFails(pastor.doc(paths[0]).set({ payload: 'overwrite' }));
    for (const file of paths) {
      await assertSucceeds(pastor.doc(file).get());
      for (const uid of ['', 'owner', 'pending', 'student', 'teacher', 'parent', 'dual']) await assertFails(dbFor(uid).doc(file).get());
    }
    await env.withSecurityRulesDisabled(async context => {
      for (const path of paths) await context.firestore().doc(path).update({ releaseAt: new Date(0) });
      await context.firestore().doc('next_generation_storybooks/episode-2').set({ releaseAt: future });
      await context.firestore().doc('next_generation_storybooks/slide-undated').set({ data: 'no date' });
    });
    for (const uid of ['teacher', 'parent']) {
      await assertSucceeds(dbFor(uid).doc(paths[0]).get());
      await assertFails(dbFor(uid).doc('next_generation_storybooks/episode-2').get());
      await assertFails(dbFor(uid).doc('next_generation_storybooks/slide-undated').get());
    }
    for (const uid of ['teacher', 'parent', 'dual']) await assertSucceeds(dbFor(uid).doc(paths[1]).get());
    for (const uid of ['', 'pending', 'student', 'owner']) await assertFails(dbFor(uid).doc(paths[0]).get());
    await env.withSecurityRulesDisabled(async context => {
      for (const uid of ['parent', 'pastor']) await context.firestore().doc('next_generation_members/' + uid).update({ role: 'rejected' });
    });
    await assertFails(dbFor('parent').doc(paths[0]).get());
    await assertFails(pastor.doc(paths[1]).get());
    await env.withSecurityRulesDisabled(context => context.firestore().doc(paths[1]).update({ releaseAt: future }));
    await assertFails(dbFor('teacher').doc(paths[1]).get());
  });

  it('lets anyone read the Sunday school catalog but only next-generation pastors write it', async () => {
    const paths = ['next_generation_school_terms/t1', 'next_generation_school_curriculum/2027-01-03', 'next_generation_school_classes/seed'];
    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      for (const path of paths) await db.doc(path).set({ name: 'seed' });
      await db.doc('next_generation_members/teacher').set({ role: 'member', department: '교사' });
      await db.doc('next_generation_members/pastor').set({ role: 'member', isNextGenerationAdmin: true });
    });
    const anon = env.unauthenticatedContext().firestore();
    const teacher = env.authenticatedContext('teacher').firestore();
    const pastor = env.authenticatedContext('pastor').firestore();
    const admin = env.authenticatedContext('admin', { email: 'crushidea@gmail.com', email_verified: true }).firestore();
    for (const path of paths) {
      await assertSucceeds(anon.doc(path).get());
      await assertFails(anon.doc(path).set({ name: 'x' }));
      await assertFails(teacher.doc(path).set({ name: 'x' }));
      await assertSucceeds(pastor.doc(path).set({ name: 'by-pastor' }));
      await assertSucceeds(admin.doc(path).set({ name: 'by-admin' }));
    }
  });

  it('hides attachments of private next-generation posts like the post itself', async () => {
    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      const post = { category: 'next_generation', title: 't', content: 'c', authorId: 'author' };
      await db.doc('posts/publicPost').set({ ...post, isPublished: true });
      await db.doc('posts/privatePost').set({ ...post, isPublished: false });
      await db.doc('next_generation_post_files/publicPost').set({ postId: 'publicPost', pdfUrl: 'https://example.com/a.pdf' });
      await db.doc('next_generation_post_files/privatePost').set({ postId: 'privatePost', pdfUrl: 'https://example.com/b.pdf' });
      await db.doc('next_generation_members/ngPastor').set({ role: 'member', isNextGenerationAdmin: true });
      await db.doc('next_generation_members/ngMember').set({ role: 'member', department: '학부모' });
    });
    const guest = env.unauthenticatedContext().firestore();
    const member = env.authenticatedContext('ngMember').firestore();
    const pastor = env.authenticatedContext('ngPastor').firestore();
    const author = env.authenticatedContext('author').firestore();

    await assertSucceeds(guest.doc('next_generation_post_files/publicPost').get());
    await assertFails(guest.doc('next_generation_post_files/privatePost').get());
    await assertFails(member.doc('next_generation_post_files/privatePost').get());
    await assertSucceeds(pastor.doc('next_generation_post_files/privatePost').get());
    await assertSucceeds(author.doc('next_generation_post_files/privatePost').get());
    await assertFails(guest.collection('next_generation_post_files').get());
  });

  it('lets a student request a class at sign-up but not assign one', async () => {
    const signup = (uid: string, extra: Record<string, unknown>) => ({
      uid, email: `${uid}@example.com`, displayName: '학생', role: 'pending',
      department: '학생', departments: ['학생'], primaryDepartment: '학생',
      church: '한우리교회', intro: '', provider: 'email', createdAt: new Date(), ...extra,
    });
    const requester = env.authenticatedContext('requester').firestore();
    const selfAssigner = env.authenticatedContext('selfAssigner').firestore();

    await assertSucceeds(requester.doc('next_generation_members/requester')
      .set(signup('requester', { roleProfiles: { student: { requestedGroupId: 'seum' } } })));
    await assertFails(selfAssigner.doc('next_generation_members/selfAssigner')
      .set(signup('selfAssigner', { groupId: 'seum' })));
  });

  it('lets teachers read only the student member docs of their own class', async () => {
    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      await db.doc('next_generation_members/teacher').set({ role: 'member', department: '교사', departments: ['교사'], groupIds: ['seum'] });
      await db.doc('next_generation_members/noClassTeacher').set({ role: 'member', department: '교사', departments: ['교사'] });
      await db.doc('next_generation_members/student').set({ role: 'member', department: '학생', departments: ['학생'], groupId: 'seum' });
      await db.doc('next_generation_members/otherStudent').set({ role: 'member', department: '학생', departments: ['학생'], groupId: 'didim' });
      await db.doc('next_generation_members/unassigned').set({ role: 'member', department: '학생', departments: ['학생'] });
    });
    const teacher = env.authenticatedContext('teacher').firestore();
    const noClassTeacher = env.authenticatedContext('noClassTeacher').firestore();
    const student = env.authenticatedContext('student').firestore();

    await assertSucceeds(teacher.doc('next_generation_members/student').get());
    await assertSucceeds(teacher.collection('next_generation_members')
      .where('role', '==', 'member').where('departments', 'array-contains', '학생').where('groupId', 'in', ['seum']).get());
    await assertFails(teacher.doc('next_generation_members/otherStudent').get());
    await assertFails(teacher.doc('next_generation_members/unassigned').get());
    await assertFails(teacher.collection('next_generation_members').where('departments', 'array-contains', '학생').get());
    await assertFails(noClassTeacher.doc('next_generation_members/student').get());
    await assertFails(student.doc('next_generation_members/otherStudent').get());
  });

  it('lets a linked parent read the child member doc, and nobody else unlinked', async () => {
    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      await db.doc('next_generation_members/kid').set({ role: 'member', department: '학생', departments: ['학생'], groupId: 'seum' });
      await db.doc('next_generation_members/linkedParent').set({ role: 'member', department: '학부모', departments: ['학부모'], childIds: ['kid'] });
      await db.doc('next_generation_members/unlinkedParent').set({ role: 'member', department: '학부모', departments: ['학부모'], childIds: ['someoneElse'] });
      await db.doc('next_generation_members/noChildrenParent').set({ role: 'member', department: '학부모', departments: ['학부모'] });
      await db.doc('next_generation_members/pendingParent').set({ role: 'pending', department: '학부모', departments: ['학부모'], childIds: ['kid'] });
    });
    await assertSucceeds(env.authenticatedContext('linkedParent').firestore().doc('next_generation_members/kid').get());
    await assertFails(env.authenticatedContext('unlinkedParent').firestore().doc('next_generation_members/kid').get());
    await assertFails(env.authenticatedContext('noChildrenParent').firestore().doc('next_generation_members/kid').get());
    await assertFails(env.authenticatedContext('pendingParent').firestore().doc('next_generation_members/kid').get());
    await assertFails(env.unauthenticatedContext().firestore().doc('next_generation_members/kid').get());
    // the link grants only that child's doc, not other members
    await assertFails(env.authenticatedContext('linkedParent').firestore().doc('next_generation_members/unlinkedParent').get());
  });

  it('keeps parent and student journey date checks from overwriting each other', async () => {
    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      await db.doc('next_generation_members/student').set({ role: 'member', department: '학생', departments: ['학생'], groupId: 'seum' });
      await db.doc('next_generation_members/parent').set({ role: 'member', department: '학부모', departments: ['학부모'], childIds: ['student'] });
    });
    const { FieldValue } = firebaseCompat.firestore;
    const fields = (kind: 'worship' | 'practice', date: string, checked: boolean, by: string) => ({
      weekKey: '2027-03-14', studentUid: 'student', studentName: '학생', classId: 'seum',
      [kind === 'worship' ? 'familyWorshipDates' : 'practiceDates']: checked ? FieldValue.arrayUnion(date) : FieldValue.arrayRemove(date),
      [kind === 'worship' ? 'practiceDates' : 'familyWorshipDates']: FieldValue.arrayUnion(),
      updatedBy: by, updatedAt: new Date(),
    });
    const path = 'next_generation_school_journey/2027-03-14_student';
    const student = env.authenticatedContext('student').firestore();
    const parent = env.authenticatedContext('parent').firestore();
    // first write creates the document (merge), later writes touch only their own list
    await assertSucceeds(parent.doc(path).set(fields('worship', '2027-03-15', true, 'parent'), { merge: true }));
    await assertSucceeds(student.doc(path).set(fields('practice', '2027-03-16', true, 'student'), { merge: true }));
    await assertSucceeds(parent.doc(path).set(fields('worship', '2027-03-17', true, 'parent'), { merge: true }));
    await assertSucceeds(student.doc(path).set(fields('practice', '2027-03-16', false, 'student'), { merge: true }));
    const data = (await student.doc(path).get()).data()!;
    expect(data.familyWorshipDates).toEqual(['2027-03-15', '2027-03-17']);
    expect(data.practiceDates).toEqual([]);
  });

  it('lets class teachers write the Sunday school weekly record and limits who can read it', async () => {
    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      await db.doc('next_generation_members/teacher').set({ role: 'member', department: '교사', departments: ['교사'], groupIds: ['seum'] });
      await db.doc('next_generation_members/otherTeacher').set({ role: 'member', department: '교사', departments: ['교사'], groupIds: ['didim'] });
      await db.doc('next_generation_members/student').set({ role: 'member', department: '학생', departments: ['학생'], groupId: 'seum' });
      await db.doc('next_generation_members/parent').set({ role: 'member', department: '학부모', departments: ['학부모'], childIds: ['student'] });
      await db.doc('next_generation_members/pastor').set({ role: 'member', isNextGenerationAdmin: true });
      await db.doc('next_generation_school_weekly/2027-03-07_student').set({
        weekKey: '2027-03-07', studentUid: 'student', studentName: '학생', classId: 'seum', promise: '기도하기', updatedBy: 'teacher', updatedAt: new Date(),
      });
    });
    const record = (overrides: Record<string, unknown> = {}) => ({
      weekKey: '2027-03-14', studentUid: 'student', studentName: '학생', classId: 'seum', promise: '아침에 동생에게 인사하기',
      memoryChecked: true, memoryQuestion: 3, updatedBy: 'teacher', updatedAt: new Date(), ...overrides,
    });
    const teacher = env.authenticatedContext('teacher').firestore();
    const otherTeacher = env.authenticatedContext('otherTeacher').firestore();
    const student = env.authenticatedContext('student').firestore();
    const parent = env.authenticatedContext('parent').firestore();
    const pastor = env.authenticatedContext('pastor').firestore();

    await assertSucceeds(teacher.doc('next_generation_school_weekly/2027-03-14_student').set(record()));
    await assertSucceeds(teacher.doc('next_generation_school_weekly/2027-03-14_student').get());
    await assertSucceeds(teacher.doc('next_generation_school_weekly/2027-03-14_student').set(record({ promise: '밤에 부모님께 감사하기' })));
    await assertSucceeds(pastor.doc('next_generation_school_weekly/2027-03-14_student').get());
    await assertSucceeds(student.doc('next_generation_school_weekly/2027-03-14_student').get());
    await assertSucceeds(parent.doc('next_generation_school_weekly/2027-03-14_student').get());

    await assertFails(otherTeacher.doc('next_generation_school_weekly/2027-03-14_student').get());
    await assertFails(otherTeacher.doc('next_generation_school_weekly/2027-03-21_student').set(record({ weekKey: '2027-03-21', updatedBy: 'otherTeacher' })));
    await assertFails(otherTeacher.doc('next_generation_school_weekly/2027-03-14_student').set(record({ updatedBy: 'otherTeacher' })));
    await assertFails(student.doc('next_generation_school_weekly/2027-03-14_student').set(record({ updatedBy: 'student' })));
    await assertFails(parent.doc('next_generation_school_weekly/2027-03-14_student').set(record({ updatedBy: 'parent' })));
    await assertFails(teacher.doc('next_generation_school_weekly/2027-03-21_student').set(record({ weekKey: '2027-03-21', extra: 'x' })));
    await assertFails(teacher.doc('next_generation_school_weekly/2027-03-21_student').set(record({ weekKey: '2027-03-21', promise: 'ㅇ'.repeat(201) })));
    await assertFails(teacher.doc('next_generation_school_weekly/2027-03-21_student').set(record({ weekKey: '2027-03-21', classId: 'other' })));
    await assertFails(teacher.doc('next_generation_school_weekly/2027-03-21_student').set(record({ weekKey: '2027-03-21', memoryChecked: 'yes' })));
    await assertFails(teacher.doc('next_generation_school_weekly/wrong-id').set(record({ weekKey: '2027-03-21' })));
    await assertSucceeds(teacher.doc('next_generation_school_weekly/2027-03-21_student').set(record({ weekKey: '2027-03-21', promise: 'ㅇ'.repeat(200) })));
    await assertFails(teacher.doc('next_generation_school_weekly/2027-03-21_student').delete());
    await assertSucceeds(pastor.doc('next_generation_school_weekly/2027-03-21_student').delete());
  });

  it('lets students and their parents write the Sunday school journey and limits who can read it', async () => {
    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      await db.doc('next_generation_members/teacher').set({ role: 'member', department: '교사', departments: ['교사'], groupIds: ['seum'] });
      await db.doc('next_generation_members/otherTeacher').set({ role: 'member', department: '교사', departments: ['교사'], groupIds: ['didim'] });
      await db.doc('next_generation_members/student').set({ role: 'member', department: '학생', departments: ['학생'], groupId: 'seum' });
      await db.doc('next_generation_members/parent').set({ role: 'member', department: '학부모', departments: ['학부모'], childIds: ['student'] });
      await db.doc('next_generation_members/proxyParent').set({ role: 'member', department: '학부모', departments: ['학부모'] });
      await db.doc('next_generation_members/strangerParent').set({ role: 'member', department: '학부모', departments: ['학부모'], childIds: ['someoneElse'] });
      await db.doc('next_generation_members/pastor').set({ role: 'member', isNextGenerationAdmin: true });
      await db.doc('next_generation_children/proxyKid').set({ kind: 'proxy', displayName: '대리', groupId: 'seed', parentUids: ['proxyParent'] });
      await db.doc('next_generation_attendance/2027-03-14_proxyKid').set({
        weekKey: '2027-03-14', sundayDate: '2027-03-14', studentUid: 'proxyKid', studentName: '대리', groupId: 'seed', present: true, checkedBy: 'pastor',
      });
      await db.doc('next_generation_school_weekly/2027-03-14_proxyKid').set({
        weekKey: '2027-03-14', studentUid: 'proxyKid', studentName: '대리', classId: 'seed', updatedBy: 'pastor', updatedAt: new Date(),
      });
    });
    const journey = (overrides: Record<string, unknown> = {}) => ({
      weekKey: '2027-03-14', studentUid: 'student', studentName: '학생', classId: 'seum',
      familyWorshipDates: ['2027-03-15'], practiceDates: ['2027-03-15', '2027-03-16'], updatedBy: 'student', updatedAt: new Date(), ...overrides,
    });
    const path = 'next_generation_school_journey/2027-03-14_student';
    const student = env.authenticatedContext('student').firestore();
    const parent = env.authenticatedContext('parent').firestore();
    const proxyParent = env.authenticatedContext('proxyParent').firestore();
    const strangerParent = env.authenticatedContext('strangerParent').firestore();
    const teacher = env.authenticatedContext('teacher').firestore();
    const otherTeacher = env.authenticatedContext('otherTeacher').firestore();
    const pastor = env.authenticatedContext('pastor').firestore();
    const anon = env.unauthenticatedContext().firestore();

    // student and linked parent write; both update and read
    await assertSucceeds(student.doc(path).set(journey()));
    await assertSucceeds(parent.doc(path).set(journey({ updatedBy: 'parent', familyWorshipDates: ['2027-03-15', '2027-03-17'] })));
    await assertSucceeds(student.doc(path).get());
    await assertSucceeds(parent.doc(path).get());
    await assertSucceeds(pastor.doc(path).get());
    // teacher of the class reads (query by class and week), cannot write
    await assertSucceeds(teacher.doc(path).get());
    await assertSucceeds(teacher.collection('next_generation_school_journey').where('classId', '==', 'seum').where('weekKey', '==', '2027-03-14').get());
    await assertFails(teacher.doc(path).set(journey({ updatedBy: 'teacher' })));
    await assertFails(teacher.doc('next_generation_school_journey/2027-03-21_student').set(journey({ weekKey: '2027-03-21', updatedBy: 'teacher' })));
    // others cannot read or write
    await assertFails(otherTeacher.doc(path).get());
    await assertFails(strangerParent.doc(path).get());
    await assertFails(strangerParent.doc(path).set(journey({ updatedBy: 'strangerParent' })));
    await assertFails(proxyParent.doc(path).set(journey({ updatedBy: 'proxyParent' })));
    await assertFails(anon.doc(path).get());
    // shape checks
    const next = 'next_generation_school_journey/2027-03-21_student';
    await assertFails(student.doc(next).set(journey({ weekKey: '2027-03-21', extra: 'x' })));
    await assertFails(student.doc(next).set(journey({ weekKey: '2027-03-21', classId: 'other' })));
    await assertFails(student.doc(next).set(journey({ weekKey: '2027-03-21', updatedBy: 'parent' })));
    await assertFails(student.doc(next).set(journey({ weekKey: '2027-03-21', familyWorshipDates: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] })));
    await assertFails(student.doc(next).set(journey({ weekKey: '2027-03-21', practiceDates: 'x' })));
    await assertFails(student.doc(next).set(journey({ weekKey: 'not-a-date' })));
    await assertFails(student.doc('next_generation_school_journey/wrong-id').set(journey({ weekKey: '2027-03-21' })));
    await assertFails(student.doc(next).set(journey({ weekKey: '2027-03-21', studentUid: 'someoneElse' })));
    await assertFails(student.doc(path).set(journey({ weekKey: '2027-03-21' })));
    await assertSucceeds(student.doc(next).set(journey({ weekKey: '2027-03-21', familyWorshipDates: [], practiceDates: [] })));
    // delete: pastor only
    await assertFails(student.doc(next).delete());
    await assertFails(parent.doc(next).delete());
    await assertSucceeds(pastor.doc(next).delete());

    // proxy child: the parent listed in next_generation_children.parentUids writes and reads
    const proxyPath = 'next_generation_school_journey/2027-03-14_proxyKid';
    const proxyJourney = journey({ studentUid: 'proxyKid', studentName: '대리', classId: 'seed', updatedBy: 'proxyParent' });
    await assertSucceeds(proxyParent.doc(proxyPath).set(proxyJourney));
    await assertSucceeds(proxyParent.doc(proxyPath).get());
    await assertSucceeds(proxyParent.collection('next_generation_school_journey').where('studentUid', '==', 'proxyKid').where('weekKey', 'in', ['2027-03-14']).get());
    await assertFails(parent.doc(proxyPath).get());
    await assertFails(strangerParent.doc(proxyPath).set(proxyJourney));
    // proxy parent can also read that child's attendance and weekly record
    await assertSucceeds(proxyParent.collection('next_generation_attendance').where('studentUid', '==', 'proxyKid').get());
    await assertSucceeds(proxyParent.collection('next_generation_school_weekly').where('studentUid', '==', 'proxyKid').get());
    await assertFails(strangerParent.collection('next_generation_attendance').where('studentUid', '==', 'proxyKid').get());
  });

  it('lets students and parents write the yearly Bible reading and limits who can read it', async () => {
    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      await db.doc('next_generation_members/teacher').set({ role: 'member', department: '교사', departments: ['교사'], groupIds: ['seum'] });
      await db.doc('next_generation_members/otherTeacher').set({ role: 'member', department: '교사', departments: ['교사'], groupIds: ['didim'] });
      await db.doc('next_generation_members/student').set({ role: 'member', department: '학생', departments: ['학생'], groupId: 'seum' });
      await db.doc('next_generation_members/parent').set({ role: 'member', department: '학부모', departments: ['학부모'], childIds: ['student'] });
      await db.doc('next_generation_members/proxyParent').set({ role: 'member', department: '학부모', departments: ['학부모'] });
      await db.doc('next_generation_members/strangerParent').set({ role: 'member', department: '학부모', departments: ['학부모'], childIds: ['someoneElse'] });
      await db.doc('next_generation_members/pastor').set({ role: 'member', isNextGenerationAdmin: true });
      await db.doc('next_generation_children/proxyKid').set({ kind: 'proxy', displayName: '대리', groupId: 'didim', parentUids: ['proxyParent'] });
    });
    const reading = (overrides: Record<string, unknown> = {}) => ({
      year: 2027, studentUid: 'student', studentName: '학생', classId: 'seum', chaptersRead: 26,
      log: [{ date: '2027-01-02', to: 26 }], updatedBy: 'student', updatedAt: new Date(), ...overrides,
    });
    const path = 'next_generation_bible_reading_year/2027_student';
    const student = env.authenticatedContext('student').firestore();
    const parent = env.authenticatedContext('parent').firestore();
    const proxyParent = env.authenticatedContext('proxyParent').firestore();
    const strangerParent = env.authenticatedContext('strangerParent').firestore();
    const teacher = env.authenticatedContext('teacher').firestore();
    const otherTeacher = env.authenticatedContext('otherTeacher').firestore();
    const pastor = env.authenticatedContext('pastor').firestore();
    const anon = env.unauthenticatedContext().firestore();

    // student and linked parent write; both read; pastor reads
    await assertSucceeds(student.doc(path).set(reading()));
    await assertSucceeds(parent.doc(path).set(reading({ updatedBy: 'parent', chaptersRead: 30, log: [{ date: '2027-01-02', to: 26 }, { date: '2027-01-03', to: 30 }] })));
    await assertSucceeds(student.doc(path).get());
    await assertSucceeds(parent.doc(path).get());
    await assertSucceeds(pastor.doc(path).get());
    await assertSucceeds(student.collection('next_generation_bible_reading_year').where('studentUid', '==', 'student').where('year', '==', 2027).get());
    // teacher of the class reads (query by class and year), cannot write
    await assertSucceeds(teacher.doc(path).get());
    await assertSucceeds(teacher.collection('next_generation_bible_reading_year').where('classId', '==', 'seum').where('year', '==', 2027).get());
    await assertFails(teacher.doc(path).set(reading({ updatedBy: 'teacher' })));
    // others cannot read or write
    await assertFails(otherTeacher.doc(path).get());
    await assertFails(strangerParent.doc(path).get());
    await assertFails(strangerParent.doc(path).set(reading({ updatedBy: 'strangerParent' })));
    await assertFails(proxyParent.doc(path).set(reading({ updatedBy: 'proxyParent' })));
    await assertFails(anon.doc(path).get());
    // shape checks
    const next = 'next_generation_bible_reading_year/2028_student';
    await assertFails(student.doc(next).set(reading({ year: 2028, extra: 'x' })));
    await assertFails(student.doc(next).set(reading({ year: 2028, classId: 'other' })));
    await assertFails(student.doc(next).set(reading({ year: 2028, updatedBy: 'parent' })));
    await assertFails(student.doc(next).set(reading({ year: 2028, chaptersRead: 1190 })));
    await assertFails(student.doc(next).set(reading({ year: 2028, chaptersRead: -1 })));
    await assertFails(student.doc(next).set(reading({ year: 2028, chaptersRead: 1.5 })));
    await assertFails(student.doc(next).set(reading({ year: 2028, chaptersRead: '26' })));
    await assertFails(student.doc(next).set(reading({ year: '2028' })));
    await assertFails(student.doc(next).set(reading({ year: 2028, log: 'x' })));
    await assertFails(student.doc(next).set(reading({ year: 2028, log: Array.from({ length: 401 }, () => ({ date: '2027-01-02', to: 1 })) })));
    await assertFails(student.doc('next_generation_bible_reading_year/wrong-id').set(reading({ year: 2028 })));
    await assertFails(student.doc(next).set(reading({ year: 2028, studentUid: 'someoneElse' })));
    await assertFails(student.doc(path).set(reading({ year: 2028 })));
    await assertSucceeds(student.doc(next).set(reading({ year: 2028, chaptersRead: 0, log: [] })));
    await assertSucceeds(student.doc(next).set(reading({ year: 2028, chaptersRead: 1189, log: Array.from({ length: 400 }, () => ({ date: '2028-01-02', to: 1189 })) })));
    // delete: pastor only
    await assertFails(student.doc(next).delete());
    await assertFails(parent.doc(next).delete());
    await assertSucceeds(pastor.doc(next).delete());

    // proxy child (디딤): the parent in next_generation_children.parentUids writes and reads
    const proxyPath = 'next_generation_bible_reading_year/2027_proxyKid';
    await assertSucceeds(proxyParent.doc(proxyPath).set(reading({ studentUid: 'proxyKid', studentName: '대리', classId: 'didim', updatedBy: 'proxyParent' })));
    await assertSucceeds(proxyParent.collection('next_generation_bible_reading_year').where('studentUid', '==', 'proxyKid').where('year', '==', 2027).get());
    await assertFails(parent.doc(proxyPath).get());
    await assertFails(strangerParent.doc(proxyPath).set(reading({ studentUid: 'proxyKid', updatedBy: 'strangerParent' })));
  });

  it.each(['seum', 'didim'])('keeps %s attendance and activity private while sharing its teacher guide', async level => {
    const rooms = [level + '1', level + '2'];
    const weekKey = '2027-01-03';
    const client = (uid: string) => env.authenticatedContext(uid).firestore();
    const guide = 'posts/' + level + '-guide';
    await env.withSecurityRulesDisabled(async ctx => {
      const db = ctx.firestore();
      const batch = db.batch();
      batch.set(db.doc(guide), { category: 'next_generation', authorId: 'owner', nextGenerationTabSlug: 'guide_' + level,
        nextGenerationWeekKey: weekKey, isPublished: true });
      rooms.forEach((room, i) => {
        batch.set(db.doc('next_generation_members/t' + i), {
          role: 'member', department: '청년', departments: ['청년', '교사'], groupIds: [room],
        });
        batch.set(db.doc('next_generation_members/s' + i), { role: 'member', department: '학생', groupId: room });
        batch.set(db.doc('next_generation_children/c' + i), { groupId: room, parentUids: ['p'] });
      });
      batch.set(db.doc('next_generation_members/p'), { role: 'member', department: '학부모' });
      await batch.commit();
    });
    await assertFails(client('p').doc(guide).get());
    for (const [i, room] of rooms.entries()) {
      const teacher = client('t' + i);
      const other = client('t' + (1 - i));
      const student = client('s' + i);
      await assertSucceeds(teacher.doc(guide).get());
      await assertFails(student.doc(guide).get());
      await assertSucceeds(teacher.collection('next_generation_members').where('groupId', 'in', [room]).get());
      await assertFails(other.doc('next_generation_members/s' + i).get());
      await assertFails(other.doc('next_generation_children/c' + i).get());
      const batch = teacher.batch();
      for (const uid of ['s' + i, 'c' + i]) {
        const base = { studentUid: uid, studentName: '예시', weekKey };
        batch.set(teacher.doc('next_generation_attendance/' + weekKey + '_' + uid), {
          ...base, groupId: room, present: true, checkedBy: 't' + i, checkedAt: new Date(),
        });
        batch.set(teacher.doc('next_generation_school_weekly/' + weekKey + '_' + uid), {
          ...base, classId: room, promise: '기도하기', updatedBy: 't' + i, updatedAt: new Date(),
        });
      }
      await assertSucceeds(batch.commit());
      const uid = 's' + i;
      const fields = { studentUid: uid, studentName: '예시', classId: room, updatedBy: uid, updatedAt: new Date() };
      const paths = ['next_generation_attendance/' + weekKey + '_' + uid, 'next_generation_school_weekly/' + weekKey + '_' + uid,
        'next_generation_school_journey/' + weekKey + '_' + uid, 'next_generation_bible_reading_year/2027_' + uid];
      await assertSucceeds(student.doc(paths[2]).set({ ...fields, weekKey, familyWorshipDates: [], practiceDates: [] }));
      await assertSucceeds(student.doc(paths[3]).set({ ...fields, year: 2027, chaptersRead: 1, log: [] }));
      for (const path of paths) {
        await assertSucceeds(teacher.doc(path).get());
        await assertFails(other.doc(path).get());
      }
      await assertSucceeds(teacher.doc(paths[0]).update({ present: false }));
      await assertFails(other.doc(paths[0]).update({ present: true, checkedBy: 't' + (1 - i) }));
      await assertFails(other.doc('next_generation_attendance/2027-01-10_' + uid).set({
        studentUid: uid, weekKey: '2027-01-10', groupId: rooms[1 - i], present: true, checkedBy: 't' + (1 - i),
      }));
    }
  }, 30_000);

  describe('roster account link', () => {
    const childId = 'roll-only';
    const uid = 'signup';
    const base = { action: 'preview', childId } as const;
    const manager = { uid: 'head', owner: false };
    const identity = async () => ({ email: 'student@example.test', disabled: false });
    const member = 'next_generation_members/';
    const childPath = 'next_generation_children/' + childId;
    const at = 'next_generation_attendance/2027-01-03_';
    const archived = '_school_roster_links/' + childId;
    const record = { weekKey: '2027-01-03', studentUid: childId, studentName: '가상 학생',
      groupId: 'seed', present: true, period2: true, checkedBy: 'teacher' };
    const preview = async () => {
      const plan = await linkRoster(getAppDb(), manager, base, identity);
      if (!('confirmation' in plan)) throw Error('Expected a preview');
      return plan;
    };
    const connect = (confirmation?: string) =>
      linkRoster(getAppDb(), manager, { ...base, action: 'connect', confirmation }, identity);

    beforeEach(async () => {
      const db = getAppDb();
      const batch = db.batch();
      batch.set(db.doc(member + 'head'), { role: 'member', isNextGenerationAdmin: true });
      batch.set(db.doc(member + 'teacher'), { role: 'member', department: '교사', groupIds: ['seed'] });
      batch.set(db.doc(member + 'guardian'), { role: 'member', department: '학부모', childIds: [uid] });
      batch.set(db.doc(member + uid), { role: 'member', department: '학생', displayName: '가상 학생', groupId: '' });
      batch.set(db.doc(childPath), { displayName: '가상 학생', kind: 'proxy', careType: 'teacher_assigned',
        parentUids: [], linkedUid: null, createdByAdmin: true, groupId: 'seed' });
      batch.set(db.doc(at + childId), record);
      await batch.commit();
    });

    it('requires approval and confirmation, moves all histories once and preserves family access', async () => {
      const db = getAppDb();
      const histories = ['school_weekly/2027-01-03_', 'school_journey/2027-01-03_', 'bible_reading_year/2027_'];
      for (const path of histories) {
        await db.doc('next_generation_' + path + childId).set({
          studentUid: childId, classId: 'seed', weekKey: '2027-01-03', year: 2027, updatedBy: 'original',
        });
      }
      const plan = await preview();
      expect(plan).toMatchObject({ attendance: 1, weekly: 1, journey: 1, reading: 1, unassigned: true });
      expect((await db.doc(childPath).get()).exists).toBe(true);
      await expect(connect()).rejects.toThrow('INVALID_REQUEST');
      await expect(connect(plan.confirmation)).resolves.toMatchObject({ connected: true });
      await expect(connect(plan.confirmation)).rejects.toThrow('ALREADY_LINKED');
      expect((await db.doc(childPath).get()).exists).toBe(false);
      expect((await db.doc(at + childId).get()).exists).toBe(false);
      expect((await db.doc(member + uid).get()).get('groupId')).toBe('seed');
      expect((await db.doc(at + uid).get()).data()).toEqual({ ...record, studentUid: uid });
      expect((await db.doc(archived + '/attendance/2027-01-03_' + childId).get()).data()).toEqual(record);
      for (const path of histories) {
        expect((await db.doc('next_generation_' + path + uid).get()).data()).toMatchObject({ studentUid: uid, updatedBy: 'original' });
      }
      for (const viewer of [uid, 'guardian', 'teacher', 'head']) {
        const c = env.authenticatedContext(viewer).firestore();
        await assertSucceeds(c.doc(at + uid).get());
        await assertFails(c.doc(archived).get());
        await assertFails(c.doc(archived + '/attendance/2027-01-03_' + childId).get());
        await assertFails(c.doc('_school_roster_targets/' + uid).get());
      }
      await assertFails(env.authenticatedContext('teacher').firestore().doc(at + childId).set(record));
    });

    it('keeps two verified guardians, other children and all attendance when the child joins', async () => {
      const db = getAppDb();
      const family = ['guardian', 'coParent'];
      const otherChild = { id: 'younger', name: '다른 자녀', grade: '초2', usesPhone: false, groupId: 'jaram' };
      const row = { id: childId, name: '가상 학생', groupId: 'seed', usesPhone: false, managedBySchool: true };
      await db.doc(childPath).update({ parentUids: family });
      await db.doc(member + uid).update({ parentEmail: 'first@example.test' });
      await db.doc(member + 'guardian').update({
        displayName: '보호자 가', email: 'first@example.test', childNames: ['가상 학생'],
        proxyChildren: [row], childIds: [uid],
      });
      await db.doc(member + 'coParent').set({
        displayName: '보호자 나', role: 'member', department: '교사', departments: ['교사', '학부모'],
        groupIds: ['didim1'], childIds: ['older'], childNames: ['다른 학생'], proxyChildren: [row, otherChild],
      });
      for (const id of family) {
        const c = env.authenticatedContext(id).firestore();
        await assertSucceeds(c.doc(at + childId).get());
        await assertFails(c.doc(childPath).delete());
        await assertFails(c.doc(childPath).update({ parentUids: [id] }));
      }
      const plan = await preview();
      expect(plan.guardians).toEqual(expect.arrayContaining(['보호자 가', '보호자 나']));
      await connect(plan.confirmation);
      expect((await db.doc(member + 'guardian').get()).data()).toMatchObject({
        childIds: [uid], childNames: ['가상 학생'], proxyChildren: [],
      });
      expect((await db.doc(member + 'coParent').get()).data()).toMatchObject({
        childIds: ['older', uid], childNames: ['다른 학생', '가상 학생'],
        proxyChildren: [otherChild], groupIds: ['didim1'], roleProfiles: { parent: { childIds: ['older', uid] } },
      });
      for (const id of family) {
        const c = env.authenticatedContext(id).firestore();
        await assertSucceeds(c.doc(member + uid).get());
        await assertSucceeds(c.doc(at + uid).get());
        await assertFails(c.doc(archived).get());
      }
      await assertFails(env.authenticatedContext('unrelated').firestore().doc(at + uid).get());
    });

    it('rechecks family changes and refuses contradictory or revoked guardian links', async () => {
      const db = getAppDb();
      await db.doc(childPath).update({ parentUids: ['guardian'] });
      const plan = await preview();
      await db.doc(member + 'guardian').update({ displayName: '변경' });
      await expect(connect(plan.confirmation)).rejects.toThrow('CHANGED');
      await db.doc(member + 'guardian').update({ role: 'pending' });
      await expect(preview()).rejects.toThrow('INVALID_GUARDIAN');
      await db.doc(member + 'guardian').update({ role: 'member' });
      await db.doc(member + uid).update({ parentEmail: 'different@example.test' });
      await expect(preview()).rejects.toThrow('GUARDIAN_CONFLICT');
      await db.doc(member + uid).update({ parentEmail: '' });
      await db.doc(member + 'other').set({ role: 'member', department: '학부모', childIds: [uid] });
      await expect(preview()).rejects.toThrow('GUARDIAN_CONFLICT');
      expect((await db.doc(at + childId).get()).data()).toEqual(record);
      expect((await db.doc(at + uid).get()).exists).toBe(false);
    });

    it('reserves shared or school rosters for pastors while allowing ordinary family edits', async () => {
      const db = getAppDb();
      const family = env.authenticatedContext('guardian').firestore();
      const pastor = env.authenticatedContext('head').firestore();
      const baseChild = { kind: 'proxy', groupId: 'seed', parentUids: ['guardian'],
        createdBy: 'guardian', visibility: 'family_and_teachers', displayName: '학생' };
      for (const extra of [{ createdByAdmin: true }, { parentUids: ['guardian', 'coParent'] }]) {
        await db.doc(childPath).set({ ...baseChild, ...extra });
        await assertFails(family.doc(childPath).update({ displayName: '변경', parentUids: ['guardian'] }));
        await assertFails(family.doc(childPath).delete());
        await assertSucceeds(pastor.doc(childPath).update({ displayName: '수정' }));
      }
      await db.doc(childPath).set(baseChild);
      await assertSucceeds(family.doc(childPath).update({ displayName: '가족 수정' }));
      await assertSucceeds(family.doc(childPath).delete());
    });

    it('continues a split homeroom roll without changing other weeks or reviving the old row', async () => {
      const db = getAppDb();
      const earlier = 'next_generation_attendance/2026-12-20_' + uid;
      const next = 'next_generation_attendance/2027-01-10_';
      const prior = { ...record, weekKey: '2026-12-20', studentUid: uid, groupId: 'didim1' };
      const following = { ...record, weekKey: '2027-01-10', groupId: 'didim1' };
      await db.doc(member + 'teacher').update({ groupIds: ['didim1'] });
      await db.doc(member + 'other').set({ role: 'member', department: '교사', groupIds: ['didim2'] });
      await db.doc(member + uid).update({ groupId: 'didim1' });
      await db.doc(childPath).update({ groupId: 'didim1' });
      await db.doc(at + childId).update({ groupId: 'didim1' });
      await db.doc(earlier).set(prior);
      const plan = await preview();
      expect(plan).toMatchObject({ room: 'didim1', unassigned: false, attendance: 1 });
      await connect(plan.confirmation);
      const teacher = env.authenticatedContext('teacher').firestore();
      expect((await teacher.doc(earlier).get()).data()).toEqual(prior);
      expect((await teacher.doc(at + uid).get()).data()).toMatchObject({ studentUid: uid, groupId: 'didim1' });
      await assertFails(env.authenticatedContext('other').firestore().doc(at + uid).get());
      await assertFails(teacher.doc(next + childId).set(following));
      await assertSucceeds(teacher.doc(next + uid).set({ ...following, studentUid: uid }));
    });

    it('fails closed for a teacher, parent, revoked manager, pending student or disabled login', async () => {
      const db = getAppDb();
      for (const actor of ['teacher', 'guardian', uid]) {
        await expect(linkRoster(db, { uid: actor, owner: false }, base, identity)).rejects.toThrow('FORBIDDEN');
      }
      await expect(linkRoster(db, manager, base, async () => ({ disabled: true }))).rejects.toThrow('INVALID_ACCOUNT');
      const plan = await preview();
      await db.doc(member + 'head').update({ isNextGenerationAdmin: false });
      await expect(connect(plan.confirmation)).rejects.toThrow('FORBIDDEN');
      await db.doc(member + 'head').update({ isNextGenerationAdmin: true });
      await db.doc(member + uid).update({ role: 'pending' });
      await expect(connect(plan.confirmation)).rejects.toThrow('NO_STUDENT');
      expect((await db.doc(at + childId).get()).data()).toEqual(record);
    });

    it('refuses stale previews, different rooms, ambiguous names, linked children and overwrites', async () => {
      const db = getAppDb();
      const plan = await preview();
      await db.doc(at + childId).update({ present: false });
      await expect(connect(plan.confirmation)).rejects.toThrow('CHANGED');
      await db.doc(at + uid).set({ ...record, studentUid: uid });
      await expect(preview()).rejects.toThrow('OVERLAP');
      await db.doc(member + uid).update({ groupId: 'jaram' });
      await expect(preview()).rejects.toThrow('CLASS_MISMATCH');
      await db.doc(member + 'twin').set({ role: 'member', displayName: '가상학생', department: '학생' });
      await expect(preview()).rejects.toThrow('AMBIGUOUS');
      await db.doc(childPath).update({ parentUids: ['guardian'], createdByAdmin: false });
      await expect(preview()).rejects.toThrow('INVALID_ROSTER');
      expect((await db.doc(at + childId).get()).get('present')).toBe(false);
      expect((await db.doc(at + uid).get()).get('present')).toBe(true);
      expect((await db.doc(archived).get()).exists).toBe(false);
    });
  });

  it('limits attendance to assigned teachers, the student, linked parents and pastors after roster changes', async () => {
    const path = 'next_generation_attendance/2027-01-10_memberKid';
    const client = (id: string) => env.authenticatedContext(id).firestore();
    await env.withSecurityRulesDisabled(async ctx => {
      const db = ctx.firestore();
      const members = {
        assigned: { department: '교사', groupIds: ['seum'] },
        unassigned: { department: '교사' }, removed: { department: '교사', groupIds: [] },
        different: { department: '교사', groupIds: ['didim'] },
        guardian: { department: '학부모', childIds: ['memberKid'] },
        otherFamily: { department: '학부모', childIds: ['differentKid'] },
        memberKid: { department: '학생', groupId: 'seum' },
        minister: { department: '교사', isNextGenerationAdmin: true },
      };
      for (const [id, fields] of Object.entries(members)) {
        await db.doc('next_generation_members/' + id).set({ role: 'member', ...fields });
      }
    });
    await assertSucceeds(client('assigned').doc(path).set({
      weekKey: '2027-01-10', sundayDate: '2027-01-10', studentUid: 'memberKid', studentName: '모의 학생',
      groupId: 'seum', present: true, checkedBy: 'assigned', checkedAt: new Date(),
    }));
    const list = (id: string) => client(id).collection('next_generation_attendance')
      .where('groupId', '==', 'seum').where('weekKey', 'in', ['2027-01-10']).get();
    await assertSucceeds(list('assigned'));
    for (const id of ['assigned', 'memberKid', 'guardian', 'minister']) await assertSucceeds(client(id).doc(path).get());
    for (const id of ['unassigned', 'removed', 'different', 'otherFamily']) {
      await assertFails(client(id).doc(path).get());
      await assertFails(list(id));
    }
    await assertFails(env.unauthenticatedContext().firestore().doc(path).get());
    await env.withSecurityRulesDisabled(ctx => ctx.firestore().doc('next_generation_members/assigned').update({ groupIds: [] }));
    await assertFails(client('assigned').doc(path).get({ source: 'server' }));
    await assertFails(client('assigned').doc(path).update({ present: false, checkedBy: 'assigned' }));
  }, 15000);

  it('requires current parent or teacher membership for proxy child links and current parent membership for family records', async () => {
    const childPath = 'next_generation_children/child';
    const recordPaths = ['attendance', 'school_weekly', 'school_journey', 'bible_reading_year']
      .map(name => 'next_generation_' + name + '/record');
    await env.withSecurityRulesDisabled(async ctx => {
      const db = ctx.firestore();
      await db.doc(childPath).set({ parentUids: ['parent'], assignedTeacherUids: ['teacher'], groupId: 'seed' });
      await db.doc('next_generation_members/parent').set({ role: 'member', department: '학부모' });
      await db.doc('next_generation_members/teacher').set({ role: 'member', department: '교사' });
      for (const path of recordPaths) await db.doc(path).set({ studentUid: 'child', classId: 'seed', groupId: 'seed' });
    });
    const parent = env.authenticatedContext('parent').firestore();
    const teacher = env.authenticatedContext('teacher').firestore();
    await assertSucceeds(teacher.doc(childPath).get());
    for (const path of [childPath, ...recordPaths]) await assertSucceeds(parent.doc(path).get());
    await env.withSecurityRulesDisabled(async ctx => {
      await ctx.firestore().doc('next_generation_members/parent').update({ role: 'rejected' });
      await ctx.firestore().doc('next_generation_members/teacher').update({ role: 'pending' });
    });
    await assertFails(teacher.doc(childPath).get({ source: 'server' }));
    for (const path of [childPath, ...recordPaths]) await assertFails(parent.doc(path).get({ source: 'server' }));
  });

  it('accepts only boolean period2 and publicWorship on attendance', async () => {
    await env.withSecurityRulesDisabled(async context => {
      await context.firestore().doc('next_generation_members/teacher').set({ role: 'member', department: '교사', departments: ['교사'], groupIds: ['seum'] });
    });
    const teacher = env.authenticatedContext('teacher').firestore();
    const attendance = (overrides: Record<string, unknown> = {}) => ({
      weekKey: '2027-03-14', sundayDate: '2027-03-14', studentUid: 'student', studentName: '학생', groupId: 'seum',
      present: true, checkedBy: 'teacher', checkedAt: new Date(), ...overrides,
    });
    await assertSucceeds(teacher.doc('next_generation_attendance/2027-03-14_student').set(attendance()));
    await assertSucceeds(teacher.doc('next_generation_attendance/2027-03-14_student').set(attendance({ period2: true, publicWorship: false })));
    await assertFails(teacher.doc('next_generation_attendance/2027-03-21_student').set(attendance({ weekKey: '2027-03-21', period2: 'yes' })));
    await assertFails(teacher.doc('next_generation_attendance/2027-03-21_student').set(attendance({ weekKey: '2027-03-21', publicWorship: 1 })));
    await assertFails(teacher.doc('next_generation_attendance/2027-03-21_student').set(attendance({ weekKey: '2027-03-21', unknown: true })));
  });

  it('denies stale summary snippets to public readers while retaining other public settings', async () => {
    await env.withSecurityRulesDisabled(async context => {
      await context.firestore().doc('settings/latest_posts_summary').set({ today_word: { id: 'draft', content: 'stale snippet' } });
      await context.firestore().doc('settings/church_info').set({ name: 'church' });
    });
    for (const context of [env.unauthenticatedContext(), env.authenticatedContext('other')]) {
      await assertFails(context.firestore().doc('settings/latest_posts_summary').get());
      await assertSucceeds(context.firestore().doc('settings/church_info').get());
    }
    await assertSucceeds(env.authenticatedContext('admin', { email: 'crushidea@gmail.com', email_verified: true }).firestore().doc('settings/latest_posts_summary').get());
  });

  it('allows uploads with the authenticated owner and blocks forged metadata', async () => {
    const owner = env.authenticatedContext('owner').storage();
    await assertSucceeds(Promise.resolve(owner.ref('pdfs/owned.pdf').put(new Uint8Array([1]), { contentType: 'application/pdf', customMetadata: { ownerUid: 'owner' } })));
    await assertFails(Promise.resolve(owner.ref('pdfs/forged.pdf').put(new Uint8Array([1]), { contentType: 'application/pdf', customMetadata: { ownerUid: 'other' } })));
    const other = env.authenticatedContext('other').storage();
    await assertFails(Promise.resolve(other.ref('pdfs/owned.pdf').put(new Uint8Array([2]), { contentType: 'application/pdf', customMetadata: { ownerUid: 'other' } })));
    await assertFails(other.ref('pdfs/owned.pdf').delete());
    await assertSucceeds(owner.ref('pdfs/owned.pdf').delete());
  });
  it('preserves old attachment reads but prevents arbitrary legacy deletion', async () => {
    await assertSucceeds(env.unauthenticatedContext().storage().ref('pdfs/legacy.pdf').getDownloadURL());
    await assertFails(env.authenticatedContext('other').storage().ref('pdfs/legacy.pdf').delete());
    await assertSucceeds(env.authenticatedContext('admin', { email: 'crushidea@gmail.com', email_verified: true }).storage().ref('pdfs/legacy.pdf').delete());
  });
  it('allows post editing but blocks independent counter manipulation and direct comment creation', async () => {
    const owner = env.authenticatedContext('owner').firestore();
    await assertSucceeds(owner.doc('posts/post1').update({ title: 'Edited' }));
    await assertFails(owner.doc('posts/post1').update({ commentCount: 1 }));
    await assertFails(env.authenticatedContext('other').firestore().doc('posts/post1').update({ commentCount: 1 }));
    await assertFails(owner.doc('comments/comment1').set({ postId: 'post1', authorId: 'owner', authorName: 'Owner', content: 'Comment', createdAt: new Date() }));
  });
  it('does not allow a member to promote their own role', async () => {
    await assertFails(env.authenticatedContext('other').firestore().doc('users/other').update({ role: 'admin' }));
    const unverified = env.authenticatedContext('other', { email: 'crushidea@gmail.com', email_verified: false }).firestore();
    await assertFails(unverified.doc('users/other').update({ role: 'admin' }));
    await assertFails(unverified.doc('settings/church_info').set({ introTitle1: 'Forged' }));
  });

  it('preserves existing membership on email login and creates a new profile once', async () => {
    const existing = env.authenticatedContext('owner').firestore();
    const before = (await existing.doc('users/owner').get()).data();
    await ensureUserProfile(existing as unknown as Firestore, { uid: 'owner', email: 'owner@example.com', displayName: 'Changed' });
    expect((await existing.doc('users/owner').get()).data()).toEqual(before);
    const fresh = env.authenticatedContext('fresh').firestore();
    const user = { uid: 'fresh', email: 'fresh@example.com', displayName: 'New Member' };
    await Promise.all([ensureUserProfile(fresh as unknown as Firestore, user), ensureUserProfile(fresh as unknown as Firestore, user)]);
    expect((await fresh.doc('users/fresh').get()).data()).toMatchObject({ uid: 'fresh', role: 'user', displayName: 'New Member' });
  });

  it('persists material alerts once, scoped to the recipient and independent of push registration', async () => {
    const db = getAppDb();
    const week = '2027-01-03';
    const family = { kind: 'family' as const, week };
    const notice = [{ id: 'family-' + week, message: '찬송 링크' }];
    const collection = 'next_generation_notifications';
    const path = collection + '/material-' + notice[0].id;
    const pastor = env.authenticatedContext(MCCHEYNE_AUTHOR_UID).firestore();
    const other = env.authenticatedContext('other').firestore();
    await db.collection(collection).add({ uid: 'other', type: 'material', isRead: false });
    await db.collection(collection).add({ uid: MCCHEYNE_AUTHOR_UID, type: 'announcement', isRead: false });
    await Promise.all([stageMaterialNotices(db, family, notice), stageMaterialNotices(db, family, notice)]);
    expect(await unreadMaterials(db)).toBe(1);
    const list = await assertSucceeds(pastor.collection(collection)
      .where('uid', '==', MCCHEYNE_AUTHOR_UID).where('type', '==', 'material').get());
    expect(list.size).toBe(1);
    expect(list.docs[0].data()).toMatchObject({ kind: 'family', week, isRead: false, message: '찬송 링크' });
    await assertFails(other.doc(path).get());
    await assertFails(other.doc(path).update({ isRead: true }));
    await assertFails(pastor.doc(path).update({ message: 'overwrite' }));
    await stageMaterialNotices(db, { kind: 'school', week }, [{ id: 'school-' + week, message: '공과' }]);
    expect(await unreadMaterials(db)).toBe(2);
    await assertSucceeds(pastor.doc(path).update({ isRead: true }));
    expect((await stageMaterialNotices(db, family, notice)).pending).toHaveLength(0);
    expect(await unreadMaterials(db)).toBe(1);
    await assertSucceeds(pastor.doc(collection + '/material-school-' + week).update({ isRead: true }));
    expect(await unreadMaterials(db)).toBe(0);
    await db.doc('_weekly_material_alerts/previous').set({ status: 'sent' });
    expect((await stageMaterialNotices(db, family, [{ id: 'previous', message: 'old' }])).pending).toHaveLength(0);
    expect(await unreadMaterials(db)).toBe(0);
  }, 15000);

  it('gives only one concurrent worker permission to send a scheduled notification', async () => {
    const db = getAppDb();
    const ref = db.collection('scheduled_notifications').doc('one');
    await ref.set({ status: 'pending', scheduledAt: new Date(0) });
    const claims = await Promise.all([claimNotification(db, ref), claimNotification(db, ref)]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect((await ref.get()).data()?.status).toBe('processing');
    expect(await claimNotification(db, ref)).toBeNull();
  }, 15000); // Admin SDK initialization and transaction contention can exceed 5s locally.

  it('denies client access to scheduler ownership and run records, including admin clients', async () => {
    for (const context of [env.authenticatedContext('owner'), env.authenticatedContext('admin', { email: 'crushidea@gmail.com', email_verified: true })]) {
      const db = context.firestore();
      await assertFails(db.doc('_scheduler_control/jobs').set({ owners: { wordFruitAutoDraft: 'firebase' } }));
      await assertFails(db.doc('_scheduled_job_runs/test').set({ status: 'completed' }));
      await assertFails(db.doc('_scheduler_control/jobs').get());
      await assertFails(db.collection('_scheduled_job_runs').get());
    }
  });

  it('claims a scheduler slot once across concurrent providers and ownership changes', async ({ onTestFinished }) => {
    // Use an active Saturday slot even when CI runs during the 2027 program pause.
    vi.useFakeTimers({ toFake: ['Date'] });
    onTestFinished(() => { vi.useRealTimers(); });
    vi.setSystemTime(new Date('2026-10-17T14:00:00Z'));
    const db = getAppDb();
    const control = db.collection('_scheduler_control').doc('jobs');
    await control.set({ owners: { wordFruitAutoDraft: 'firebase' } });
    let calls = 0;
    const work = async () => { calls += 1; return Response.json({ ok: true }); };
    await Promise.all(Array.from({ length: 5 }, () => runScheduledJob('wordFruitAutoDraft', 'firebase', work)));
    await control.set({ owners: { wordFruitAutoDraft: 'netlify' } });
    await runScheduledJob('wordFruitAutoDraft', 'netlify', work);
    expect(calls).toBe(1);
    const records = await db.collection('_scheduled_job_runs').get();
    expect(records.size).toBe(1);
    expect(records.docs[0].data().status).toBe('completed');
  }, 15000);

  it('keeps comments and counts atomic across duplicate and concurrent requests', async () => {
    const call = (method: string, commentId: string, uid = 'owner') => commentHandler(new Request('https://example.test/api/post-comments', {
      method, headers: { 'x-test-user': uid }, body: JSON.stringify({ postId: 'post1', commentId, content: 'A comment' }),
    }));
    const responses = await Promise.all([call('POST', 'one'), call('POST', 'one'), call('POST', 'two')]);
    expect(responses.map((response) => response.status)).toEqual([200, 200, 200]);
    const db = env.authenticatedContext('owner').firestore();
    expect((await db.doc('posts/post1').get()).data()?.commentCount).toBe(2);
    expect((await db.collection('comments').where('authorId', '==', 'owner').get()).size).toBe(2);
    expect((await call('DELETE', 'one', 'other')).status).toBe(403);
    expect((await call('DELETE', 'one')).status).toBe(200);
    expect((await call('DELETE', 'one')).status).toBe(200);
    expect((await db.doc('posts/post1').get()).data()?.commentCount).toBe(1);
    expect((await db.collection('comments').where('authorId', '==', 'owner').get()).size).toBe(1);
  }, 15000);
});
