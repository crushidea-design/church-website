import { getAppDb } from './firebase-admin.mjs';

// Keep both scheduled tasks on the same publication boundary, before reading
// any content chunks. A private draft can precede the published copy.
export async function findPublicManuscript(sundayKey: string) {
  const snapshot = await getAppDb().collection('posts')
    .where('category', '==', 'next_generation')
    .where('subCategory', '==', 'elementary_script')
    .where('nextGenerationWeekKey', '==', sundayKey)
    .where('isPublished', '==', true)
    .get();
  return snapshot.docs.find((doc) => {
    const data = doc.data();
    return data.isPublished === true && data.isArchived !== true
      && (!data.nextGenerationDepartmentSlug || data.nextGenerationDepartmentSlug === 'elementary');
  });
}
