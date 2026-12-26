import { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDocs,
  getDocsFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  runTransaction,
  startAfter,
  Timestamp,
  type QueryDocumentSnapshot,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../../lib/firebase';
import {
  DEFAULT_SCHOOL_CLASSES,
  DEFAULT_SCHOOL_CURRICULUM,
  DEFAULT_SCHOOL_TERMS,
} from './seedData';
import {
  SCHOOL_CLASSES_COLLECTION,
  SCHOOL_CURRICULUM_COLLECTION,
  SCHOOL_TERMS_COLLECTION,
} from './types';
import type { CurriculumEntry, SchoolClass, SchoolTerm } from './types';
import { SUNDAY_SCHOOL_FLAG_DOC, SUNDAY_SCHOOL_FLAG_FIELD } from './flags';
import { existingMaterialMessage, existingWeeklyMaterials, familyWorshipReady } from './familyWorshipReview';
import { schoolDay } from './home/useSchoolDay';
export { readWeekPosts } from './familyWorshipReview';
import { isSchoolTransitionPost, preparationHold, type InventoryPost } from './admin/transition';
import {
  buildHeidelbergTopics,
  buildPreparationTabs,
  pickMissing,
} from './admin/preparationCatalog';

export interface SundaySchoolCatalog {
  terms: SchoolTerm[];
  curriculum: CurriculumEntry[];
  classes: SchoolClass[];
  loading: boolean;
  usingFallback: boolean;
  /** Per collection: true while the collection is empty/unreadable and defaults are shown. */
  fallback: { terms: boolean; curriculum: boolean; classes: boolean };
}

interface Slot<T> {
  items: T[];
  ready: boolean;
  fallback: boolean;
}

function useCollectionWithFallback<T extends { id: string }>(
  collectionName: string,
  orderField: string,
  defaults: T[],
): Slot<T> {
  const [slot, setSlot] = useState<Slot<T>>({ items: defaults, ready: false, fallback: true });

  useEffect(() => {
    const q = query(collection(db, collectionName), orderBy(orderField));
    return onSnapshot(
      q,
      (snap) => {
        if (snap.empty) {
          setSlot({ items: defaults, ready: true, fallback: true });
          return;
        }
        setSlot({
          items: snap.docs.map((d) => ({ ...(d.data() as Omit<T, 'id'>), id: d.id }) as T),
          ready: true,
          fallback: false,
        });
      },
      (err) => {
        console.error(`Failed to load ${collectionName}`, err);
        setSlot({ items: defaults, ready: true, fallback: true });
      },
    );
  }, [collectionName, orderField, defaults]);

  return slot;
}

// The intro lists rooms and dates. It has no use for a live subscription
// to every lesson in the curriculum.
export function useIntroCatalog() {
  const terms = useCollectionWithFallback<SchoolTerm>(SCHOOL_TERMS_COLLECTION, 'order', DEFAULT_SCHOOL_TERMS);
  const classes = useCollectionWithFallback<SchoolClass>(SCHOOL_CLASSES_COLLECTION, 'order', DEFAULT_SCHOOL_CLASSES);
  return { terms: terms.items, classes: classes.items };
}

export function useSundaySchoolCatalog(): SundaySchoolCatalog {
  const terms = useCollectionWithFallback<SchoolTerm>(SCHOOL_TERMS_COLLECTION, 'order', DEFAULT_SCHOOL_TERMS);
  const curriculum = useCollectionWithFallback<CurriculumEntry>(
    SCHOOL_CURRICULUM_COLLECTION,
    'date',
    DEFAULT_SCHOOL_CURRICULUM,
  );
  const classes = useCollectionWithFallback<SchoolClass>(SCHOOL_CLASSES_COLLECTION, 'order', DEFAULT_SCHOOL_CLASSES);

  return {
    terms: terms.items,
    curriculum: curriculum.items,
    classes: classes.items,
    loading: !(terms.ready && curriculum.ready && classes.ready),
    usingFallback: terms.fallback || curriculum.fallback || classes.fallback,
    fallback: { terms: terms.fallback, curriculum: curriculum.fallback, classes: classes.fallback },
  };
}

async function seedCollectionIfEmpty<T extends { id: string }>(collectionName: string, defaults: T[]) {
  const existing = await getDocs(query(collection(db, collectionName), limit(1)));
  if (!existing.empty) return false;
  const batch = writeBatch(db);
  for (const item of defaults) {
    batch.set(doc(db, collectionName, item.id), {
      ...item,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();
  return true;
}

/** Writes the default catalog into any collection that is still empty. Never overwrites. */
export async function seedSundaySchoolCatalogIfEmpty() {
  const terms = await seedCollectionIfEmpty(SCHOOL_TERMS_COLLECTION, DEFAULT_SCHOOL_TERMS);
  const curriculum = await seedCollectionIfEmpty(SCHOOL_CURRICULUM_COLLECTION, DEFAULT_SCHOOL_CURRICULUM);
  const classes = await seedCollectionIfEmpty(SCHOOL_CLASSES_COLLECTION, DEFAULT_SCHOOL_CLASSES);
  return { terms, curriculum, classes };
}

function upsert<T extends { id: string }>(collectionName: string, item: T) {
  return setDoc(doc(db, collectionName, item.id), { ...item, updatedAt: serverTimestamp() }, { merge: true });
}

export const upsertSchoolTerm = (term: SchoolTerm) => upsert(SCHOOL_TERMS_COLLECTION, term);
export const upsertCurriculumEntry = (entry: CurriculumEntry) => upsert(SCHOOL_CURRICULUM_COLLECTION, entry);
export const upsertSchoolClass = (schoolClass: SchoolClass) => upsert(SCHOOL_CLASSES_COLLECTION, schoolClass);

const OPTIONAL_CURRICULUM_FIELDS = ['session', 'lordsDay', 'questions', 'note', 'isCommunionSunday'] as const;

/** Saves an entry and clears optional fields that were emptied in the editor. */
export function saveCurriculumEntry(entry: CurriculumEntry) {
  const data: Record<string, unknown> = { ...entry, updatedAt: serverTimestamp() };
  for (const field of OPTIONAL_CURRICULUM_FIELDS) {
    if (entry[field] === undefined) data[field] = deleteField();
  }
  // merge: true merges nested maps, so emptied memory fields must be deleted one by one.
  if (entry.memory === undefined) {
    data.memory = deleteField();
  } else {
    const memory: Record<string, unknown> = {};
    for (const key of ['question', 'jaram', 'seum', 'didim', 'promiseExamples'] as const) {
      memory[key] = entry.memory[key] === undefined ? deleteField() : entry.memory[key];
    }
    data.memory = memory;
  }
  return setDoc(doc(db, SCHOOL_CURRICULUM_COLLECTION, entry.id), data, { merge: true });
}

export const deleteCurriculumEntry = (id: string) => deleteDoc(doc(db, SCHOOL_CURRICULUM_COLLECTION, id));

export interface PreparationCatalogResult {
  tabs: { existing: number; created: number };
  topics: { existing: number; created: number };
}

const BATCH_LIMIT = 400;

/**
 * Creates the hidden 2027 resource tabs and Heidelberg topics that do not exist
 * yet. Existing documents are never read back or modified.
 */
export async function createMissingPreparationCatalog(): Promise<PreparationCatalogResult> {
  const [tabSnap, topicSnap] = await Promise.all([
    getDocs(collection(db, 'next_generation_resource_tabs')),
    getDocs(collection(db, 'next_generation_topics')),
  ]);
  const allTabs = buildPreparationTabs();
  const allTopics = buildHeidelbergTopics();
  const missingTabs = pickMissing(
    tabSnap.docs.map((d) => d.id),
    allTabs,
  );
  const missingTopics = pickMissing(
    topicSnap.docs.map((d) => d.id),
    allTopics,
  );

  const writes: Array<{ collectionName: string; slug: string; data: object }> = [
    ...missingTabs.map((item) => ({ collectionName: 'next_generation_resource_tabs', slug: item.slug, data: item })),
    ...missingTopics.map((item) => ({ collectionName: 'next_generation_topics', slug: item.slug, data: item })),
  ];
  for (let start = 0; start < writes.length; start += BATCH_LIMIT) {
    const batch = writeBatch(db);
    for (const write of writes.slice(start, start + BATCH_LIMIT)) {
      batch.set(doc(db, write.collectionName, write.slug), {
        ...write.data,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  }

  return {
    tabs: { existing: allTabs.length - missingTabs.length, created: missingTabs.length },
    topics: { existing: allTopics.length - missingTopics.length, created: missingTopics.length },
  };
}

export interface PreparationPostSummary {
  id: string;
  title: string;
  tabSlug: string;
  weekKey: string;
  topicId: string;
  nextGenerationDepartmentSlug: string;
  scheduled: boolean;
  createdDate: string;
  isArchived: boolean;
  revision: string;
}

function preparationPost(id: string, data: Record<string, unknown>): PreparationPostSummary {
  const string = (value: unknown) => typeof value === 'string' ? value : '';
  return {
    id,
    title: string(data.title),
    tabSlug: string(data.nextGenerationTabSlug || data.subCategory),
    weekKey: string(data.nextGenerationWeekKey),
    topicId: string(data.nextGenerationTopicId),
    nextGenerationDepartmentSlug: string(data.nextGenerationDepartmentSlug),
    scheduled: data.scheduledAt != null,
    createdDate: data.createdAt instanceof Timestamp ? schoolDay(data.createdAt.toDate()).today : '',
    isArchived: data.isArchived === true,
    revision: JSON.stringify([data.createdAt, data.updatedAt, data.authorId]),
  };
}

/** Use the existing isPublished + category + createdAt index, paging older drafts on demand. */
export async function fetchUnpublishedPreparationPosts(after?: QueryDocumentSnapshot) {
  const snapshot = await getDocsFromServer(
    query(
      collection(db, 'posts'),
      where('isPublished', '==', false),
      where('category', '==', 'next_generation'),
      orderBy('createdAt', 'desc'),
      ...(after ? [startAfter(after)] : []),
      limit(100),
    ),
  );
  return {
    posts: snapshot.docs.map((postDoc) => preparationPost(postDoc.id, postDoc.data())),
    cursor: snapshot.docs.length === 100 ? snapshot.docs[99] : undefined,
  };
}

/** Posts used by the preservation check (plan §5-3); read-only. */
export interface InventoryFetchResult {
  published: PreservationPostRecord[];
  unpublished: PreservationPostRecord[];
  /** True when a query hit the limit, so the counts may be incomplete. */
  truncated: boolean;
}

type PreservationPostRecord = InventoryPost;

export const INVENTORY_QUERY_LIMIT = 1000;

/** Reads next-generation posts (published and private) for counting. Admin only for the private half. */
export async function fetchPostsForInventory(): Promise<InventoryFetchResult> {
  const run = async (isPublished: boolean) => {
    const snapshot = await getDocsFromServer(
      query(
        collection(db, 'posts'),
        where('isPublished', '==', isPublished),
        where('category', '==', 'next_generation'),
        orderBy('createdAt', 'desc'),
        limit(INVENTORY_QUERY_LIMIT),
      ),
    );
    return {
      posts: snapshot.docs.map((postDoc) => postDoc.data() as PreservationPostRecord),
      full: snapshot.docs.length >= INVENTORY_QUERY_LIMIT,
    };
  };
  const [published, unpublished] = await Promise.all([run(true), run(false)]);
  return { published: published.posts, unpublished: unpublished.posts, truncated: published.full || unpublished.full };
}

export interface PublicationReceipt {
  id: string;
  title: string;
  tabSlug: string;
  weekKey: string;
  publishedAt: number;
}

/** Only finish the administrator's just-created draft, while the release is still allowed. */
export async function publishUploadedMaterial(input: {
  id: string; week: string; tab: string; authorId: string;
}): Promise<string | null> {
  const { id, week, tab, authorId } = input;
  const conflicts = await existingWeeklyMaterials(week, [tab], true, id);
  if (conflicts.length) return existingMaterialMessage(week, conflicts);
  return runTransaction(db, async tx => {
    const ref = doc(db, 'posts', id);
    const post = (await tx.get(ref)).data();
    if (!post || post.category !== 'next_generation' || post.nextGenerationDepartmentSlug !== 'elementary' ||
      post.isPublished !== false || post.isArchived || post.scheduledAt != null || post.authorId !== authorId ||
      post.nextGenerationTabSlug !== tab || post.nextGenerationWeekKey !== week ||
      !post.createdAt?.isEqual(post.updatedAt)) {
      return '업로드 중 글이 바뀌었습니다.';
    }
    const hold = preparationHold(preparationPost(id, post), schoolDay().today);
    if (hold) return hold;
    if (tab !== 'family_worship') {
      const flags = await tx.get(doc(db, SUNDAY_SCHOOL_FLAG_DOC.collection, SUNDAY_SCHOOL_FLAG_DOC.id));
      if (flags.data()?.[SUNDAY_SCHOOL_FLAG_FIELD] !== true) return '주일학교 화면 전환이 꺼져 있습니다.';
    }
    if (post.attachmentCount || tab === 'family_worship') {
      const files = (await tx.get(doc(db, 'next_generation_post_files', id))).data();
      if (!files || files.postId !== id) return '첨부 저장을 확인하지 못했습니다.';
      if (tab === 'family_worship' && !familyWorshipReady(files.pdfUrl, post.youtubeUrl)) {
        return '예배지 PDF와 찬송 유튜브 링크를 확인해 주세요.';
      }
    }
    tx.update(ref, { isPublished: true, updatedAt: serverTimestamp() });
    return null;
  });
}

class PublicationHold extends Error {}

/** The transaction rechecks the reviewed revision. Only committed changes get receipts. */
export async function publishPreparationPosts(
  posts: PreparationPostSummary[],
  onPublished?: (receipt: PublicationReceipt) => void,
) {
  const failures = new Map<string, string>();
  const published: PublicationReceipt[] = [];
  for (const reviewed of posts) {
    let receipt: PublicationReceipt;
    try {
      const hold = preparationHold(reviewed, schoolDay().today);
      if (hold) throw new PublicationHold(hold);
      const conflicts = await existingWeeklyMaterials(reviewed.weekKey, [reviewed.tabSlug], true, reviewed.id);
      if (conflicts.length) {
        throw new PublicationHold('같은 주일에 같은 종류의 글이 있습니다. 비공개·보관 자료도 확인해 주세요.');
      }
      const ref = doc(db, 'posts', reviewed.id);
      receipt = await runTransaction(db, async (tx) => {
        const data = (await tx.get(ref)).data();
        if (!data || data.category !== 'next_generation' || data.isPublished !== false) {
          throw new PublicationHold('비공개 준비 글이 아닙니다. 목록을 새로고침해 주세요.');
        }
        const current = preparationPost(reviewed.id, data);
        if (!isSchoolTransitionPost(current) || preparationHold(current, schoolDay().today) ||
          current.revision !== reviewed.revision || current.title !== reviewed.title ||
          current.tabSlug !== reviewed.tabSlug || current.weekKey !== reviewed.weekKey ||
          current.topicId !== reviewed.topicId || current.nextGenerationDepartmentSlug !== reviewed.nextGenerationDepartmentSlug) {
          throw new PublicationHold('검토한 글이 바뀌었습니다. 새로고침 후 내용을 다시 확인해 주세요.');
        }
        const { id, title, tabSlug, weekKey } = current;
        if (tabSlug === 'family_worship') {
          const files = (await tx.get(doc(db, 'next_generation_post_files', id))).data();
          if (!familyWorshipReady(files?.pdfUrl, data.youtubeUrl)) {
            throw new PublicationHold('예배지 PDF와 찬송 유튜브 링크를 확인해 주세요.');
          }
        }
        const publishedAt = Date.now();
        tx.update(ref, { isPublished: true, updatedAt: Timestamp.fromMillis(publishedAt) });
        return { id, title, tabSlug, weekKey, publishedAt };
      });
    } catch (error) {
      failures.set(reviewed.id, error instanceof PublicationHold ? error.message : '권한과 연결 상태를 확인한 뒤 다시 시도해 주세요.');
      continue;
    }
    published.push(receipt);
    onPublished?.(receipt);
  }
  return { published, failed: [...failures.keys()], failures };
}

/** Never hide a post that another editor has changed since this publication. */
export async function undoPreparationPublication(receipt: PublicationReceipt) {
  const ref = doc(db, 'posts', receipt.id);
  await runTransaction(db, async (tx) => {
    const data = (await tx.get(ref)).data();
    if (!data || data.category !== 'next_generation' || data.isPublished !== true ||
      !data.updatedAt?.isEqual(Timestamp.fromMillis(receipt.publishedAt))) throw new Error('Revision changed');
    const current = preparationPost(receipt.id, data);
    if (!isSchoolTransitionPost(current) || current.scheduled || current.title !== receipt.title ||
      current.weekKey !== receipt.weekKey || current.tabSlug !== receipt.tabSlug) throw new Error('Review required');
    tx.update(ref, { isPublished: false, updatedAt: serverTimestamp() });
  });
}

/** Turns the 2027 school screens on or off (settings write requires the site admin). */
export function setSundaySchool2027Flag(enabled: boolean) {
  const ref = doc(db, SUNDAY_SCHOOL_FLAG_DOC.collection, SUNDAY_SCHOOL_FLAG_DOC.id);
  // A queued offline write could switch the public site much later than intended.
  return runTransaction(db, async tx => {
    if ((await tx.get(ref)).data()?.[SUNDAY_SCHOOL_FLAG_FIELD] === enabled) return;
    tx.set(ref, { [SUNDAY_SCHOOL_FLAG_FIELD]: enabled }, { merge: true });
  });
}
