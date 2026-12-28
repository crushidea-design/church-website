import { recordAutomationStatus } from './automation-status.js';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { googleReadRequest } from '../../netlify/functions/_shared/mccheyne-drive.mjs';
import { initializeFirebaseAdmin, getAppDb } from '../../netlify/functions/_shared/firebase-admin.mjs';
import { applySyncConfiguration, runtimeAccount } from './mccheyne-sync.js';
import { FOLDER, SCHOOL_FOLDER, SCHOOL_CHECK, syncSchoolMaterials, type SchoolIssue } from './sunday-school-materials.js';
import { scheduledSchoolPublisher, schoolDrive } from './sunday-school-publisher.js';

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
    let failed: boolean;
    try {
      applySyncConfiguration();
      if (!initializeFirebaseAdmin()) throw Error('FIREBASE_NOT_CONFIGURED');
      const source = schoolDrive(googleReadRequest());
      const root = await source.meta(SCHOOL_FOLDER);
      if (root.trashed !== false || root.mimeType !== FOLDER) throw Error('SCHOOL_FOLDER_UNAVAILABLE');
      const db = getAppDb();
      const issues: SchoolIssue[] = [];
      const publisher = scheduledSchoolPublisher(db, source);
      const result = await syncSchoolMaterials({
        ...publisher,
        list: source.list,
        diagnostic: (week, code, tab) => {
          issues.push({ week, code, tab: tab ?? null });
          console.warn('Sunday school material', week, code, tab || '');
        },
      });
      await publisher.commit();
      // A successful rerun replaces earlier holds, including when the list is now empty.
      await db.doc(SCHOOL_CHECK).set({ checkedAt: new Date().toISOString(), issues });
      const issue = issues.find(item => item.code === 'PROCESSING_FAILED') ?? issues[0];
      await recordAutomationStatus('schoolMaterials', {
        status: result.failed ? 'error' : result.held || result.pending ? 'pending' : 'ok',
        success: result.published, skipped: result.skipped, held: result.held, failed: result.failed, pending: result.pending,
        weekKey: issue?.week ?? result.weekKey,
        reason: issue?.code ?? (result.pending ? 'NOT_RELEASED' : undefined),
      });
      console.info('Sunday school daily sync', result);
      failed = result.failed > 0;
    } catch (error) {
      await recordAutomationStatus('schoolMaterials', { status: 'error', failed: 1, reason: 'CHECK_FAILED' });
      throw error;
    }
    if (failed) throw Error('SUNDAY_SCHOOL_SYNC_INCOMPLETE');
  },
);
