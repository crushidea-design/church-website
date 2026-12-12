import { onSchedule } from 'firebase-functions/v2/scheduler';
import { googleReadRequest } from '../../netlify/functions/_shared/mccheyne-drive.mjs';
import { initializeFirebaseAdmin, getAppDb } from '../../netlify/functions/_shared/firebase-admin.mjs';
import { applySyncConfiguration, runtimeAccount } from './mccheyne-sync.js';
import { FOLDER, SCHOOL_FOLDER, SCHOOL_CHECK, syncSchoolMaterials, type SchoolIssue } from './sunday-school-materials.js';
import { schoolPublisher, schoolDrive } from './sunday-school-publisher.js';

export const sundaySchoolMaterialsSync = onSchedule(
  {
    region: 'asia-northeast1',
    schedule: '25 5 * * *',
    timeZone: 'Asia/Seoul',
    serviceAccount: runtimeAccount,
    memory: '512MiB',
    timeoutSeconds: 540,
    maxInstances: 1,
    concurrency: 1,
    retryCount: 0,
  },
  async () => {
    applySyncConfiguration();
    if (!initializeFirebaseAdmin()) throw Error('FIREBASE_NOT_CONFIGURED');
    const source = schoolDrive(googleReadRequest());
    const root = await source.meta(SCHOOL_FOLDER);
    if (root.trashed !== false || root.mimeType !== FOLDER) throw Error('SCHOOL_FOLDER_UNAVAILABLE');
    const db = getAppDb();
    const issues: SchoolIssue[] = [];
    const result = await syncSchoolMaterials({
      ...schoolPublisher(db, source),
      list: source.list,
      diagnostic: (week, code, tab) => {
        issues.push({ week, code, tab: tab ?? null });
        console.warn('Sunday school material', week, code, tab || '');
      },
    });
    // A successful rerun replaces earlier holds, including when the list is now empty.
    await db.doc(SCHOOL_CHECK).set({ checkedAt: new Date().toISOString(), issues });
    console.info('Sunday school daily sync', result);
    if (result.failed) throw Error('SUNDAY_SCHOOL_SYNC_INCOMPLETE');
  },
);
