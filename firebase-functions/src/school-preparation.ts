import { createHash } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { getStorage } from 'firebase-admin/storage';
import { canReadGuideTab } from '../../src/lib/schoolGuideAccess.js';
import { FIRST_SCHOOL_WEEK, koreaDay } from './sunday-school-policy.js';

// All other tabs, including the actual guides, stay on their existing publication paths.
const permissions = {
  elementary_script: 'elementary_guide',
  workbook_jaram: 'guide_jaram',
  workbook_seum: 'guide_seum',
  workbook_didim: 'guide_didim',
  family_column: 'elementary_guide',
} as const;
type PreviewTab = keyof typeof permissions;
export const previewTab = (tab: string): tab is PreviewTab => Object.hasOwn(permissions, tab);
export const previewCollection = '_sunday_school_previews';
export const previewPath = (week: string, tab: PreviewTab, digest: string) =>
  `pdfs/materials/sunday-school/preparation/${week}/${tab}/${digest}.pdf`;

// Exactly the following Sunday, [previous Sunday 00:00, lesson Sunday 00:00) in Seoul.
export function preparationWeek(now = new Date()) {
  const date = new Date(koreaDay(now) + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + 7 - date.getUTCDay());
  const sunday = date.toISOString().slice(0, 10);
  return sunday >= FIRST_SCHOOL_WEEK ? sunday : null;
}

export function canPreview(tab: string, member: Parameters<typeof canReadGuideTab>[1], manager: boolean) {
  return previewTab(tab) && canReadGuideTab(permissions[tab], member, manager);
}

// The job may create objects only under sunday-school/. Storage denies all
// direct reads with a schoolGuide tag. "preparation" is not a valid guide tab,
// so these files cannot be served via the existing guide-file endpoint either.
// Commit an allowlist only after scanning the week. Holds and removals disappear on resync.
export function preparationBatch(db: Firestore, bucket: string) {
  const week = preparationWeek();
  const slots: Partial<Record<PreviewTab, string>> = {};
  const index = week ? db.collection(previewCollection).doc(week) : null;
  let previous: Record<string, string> | undefined;
  return {
    week,
    async stage(date: string, tab: PreviewTab, bytes: Buffer) {
      if (!week || !index || date !== week) throw Error('INVALID_PREPARATION_WEEK');
      const digest = createHash('sha256').update(bytes).digest('hex');
      previous ??= (await index.get()).data()?.slots ?? {};
      if (previous?.[tab] === digest) {
        slots[tab] = digest;
        return;
      }
      const file = getStorage().bucket(bucket).file(previewPath(week, tab, digest));
      try {
        await file.save(bytes, {
          resumable: false, preconditionOpts: { ifGenerationMatch: 0 },
          metadata: { contentType: 'application/pdf', cacheControl: 'private, no-store',
            metadata: { schoolGuide: 'preparation', week, tab, digest } },
        });
      } catch (error) {
        // A re-run of an unchanged PDF cannot replace the immutable copy.
        if (Number((error as { code?: number }).code) !== 412) throw error;
      }
      slots[tab] = digest;
    },
    async commit() {
      if (!week || week !== preparationWeek()) return;
      await index?.set({ slots });
      console.info('Sunday school preparation', week, Object.keys(slots).length);
    },
  };
}
