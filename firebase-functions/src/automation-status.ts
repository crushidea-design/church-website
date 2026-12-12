import { getAppDb } from '../../netlify/functions/_shared/firebase-admin.mjs';

const jobs = ['familyWorship', 'schoolMaterials', 'missingAlert'] as const;
const counts = ['success', 'pending', 'held', 'failed', 'skipped', 'sent'] as const;
const reasons = new Set([
  'APPROVAL_EVIDENCE_REQUIRED', 'NOT_RELEASED', 'EXISTING_WEEK', 'UNPUBLISHED_CONFLICT',
  'MULTIPLE_PDFS_FOR_WEEK', 'MULTIPLE_FILES_FOR_TAB', 'UNKNOWN_TOPIC', 'AMBIGUOUS_TOPIC',
  'DUPLICATE_DATE_FOLDER', 'INVALID_WEEK_DESCRIPTION', 'INVALID_HYMN_LINK', 'MISSING_MATERIAL',
  'PUBLICATION_UNCONFIRMED', 'INVALID_CLASS', 'CHECK_FAILED', 'PROCESSING_FAILED',
  'INVALID_PDF', 'INVALID_PDF_METADATA', 'SOURCE_CHANGED', 'TOPIC_CHANGED', 'PDF_CHANGED',
  'MISSING_WEEK', 'INVALID_SUNDAY', 'PDF_WEEK_MISMATCH', 'UNRECOGNIZED_PDF_HEADING',
  'OUTSIDE_APPROVED_FOLDER', 'PDF_SIZE_CHANGED', 'MATERIAL_PUSH_NEEDS_REVIEW',
]);
const collectionName = '_material_automation_status';

type Job = typeof jobs[number];
type Summary = {
  status: 'ok' | 'pending' | 'error' | 'skipped';
  weekKey?: string;
  reason?: string;
} & Partial<Record<typeof counts[number], number>>;
export type AutomationRun = Summary & { finishedAt: number };
export type AutomationStatus = Record<Job, AutomationRun | null>;

// Apply the same allowlist on writes and reads. Never pass through Drive metadata,
// exception messages, posts, or notification recipients, even from an older document.
function project(input: Partial<AutomationRun> | undefined): AutomationRun | null {
  if (!input) return null;
  const { status, weekKey, reason, finishedAt } = input;
  if (status !== 'ok' && status !== 'pending' && status !== 'error' && status !== 'skipped') return null;
  if (!Number.isSafeInteger(finishedAt) || finishedAt <= 0 || finishedAt > 8640000000000000) return null;
  const run: AutomationRun = { status, finishedAt };
  if (typeof weekKey === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(weekKey)) {
    const day = new Date(weekKey + 'T00:00:00Z');
    if (day.getUTCDay() === 0 && day.toISOString().startsWith(weekKey)) run.weekKey = weekKey;
  }
  if (reasons.has(reason)) run.reason = reason;
  for (const key of counts) {
    if (Number.isSafeInteger(input[key]) && input[key] >= 0) run[key] = input[key];
  }
  return run;
}

export async function recordAutomationStatus(kind: Job, summary: Summary): Promise<void> {
  try {
    const run = project({ ...summary, finishedAt: Date.now() });
    if (run && jobs.includes(kind)) await getAppDb().collection(collectionName).doc(kind).set(run);
  } catch {
    // Reporting must never turn a completed publication or notification into a retry.
    console.warn('Could not save material automation status');
  }
}

export async function getAutomationStatus(): Promise<AutomationStatus> {
  const db = getAppDb();
  const collection = db.collection(collectionName);
  const docs = await db.getAll(...jobs.map((job) => collection.doc(job)));
  return Object.fromEntries(jobs.map((job, index) => [job, project(docs[index].data())])) as AutomationStatus;
}
