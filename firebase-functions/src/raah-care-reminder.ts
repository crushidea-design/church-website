import { onSchedule } from 'firebase-functions/v2/scheduler';
import { defineSecret } from 'firebase-functions/params';
import { checkDueCare } from '../../netlify/functions/_shared/raah-care-reminder.mjs';

export const raahCareDueReminder = onSchedule({
  region: 'asia-northeast1', schedule: '0 10 * * *', timeZone: 'Asia/Seoul',
  secrets: [defineSecret('SUPABASE_URL'), defineSecret('SUPABASE_SERVICE_ROLE_KEY')],
  timeoutSeconds: 120, maxInstances: 1, concurrency: 1, retryCount: 2, maxRetrySeconds: 600,
}, async (event) => {
  try {
    await checkDueCare(event.scheduleTime);
  } catch {
    // Provider errors may contain request metadata. Only emit a fixed diagnostic.
    throw Error('RAAH_REMINDER_CHECK_FAILED');
  }
});
