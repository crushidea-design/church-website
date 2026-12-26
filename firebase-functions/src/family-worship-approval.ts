import type { ReadRequest } from '../../netlify/functions/_shared/mccheyne-drive.mjs';
import { evaluateApprovalMoves } from '../../netlify/functions/_shared/mccheyne-move-evidence.mjs';
import { MCCHEYNE_AUTHOR_EMAIL } from '../../netlify/functions/_shared/mccheyne-site-state.mjs';
import { REVIEW_FOLDER } from './family-worship-guide.js';
import { FIRST_SCHOOL_WEEK, familyApprovalFloor } from './sunday-school-policy.js';

export type ReviewedSource = {
  id: string;
  parents: string[];
  modifiedTime: string;
  createdTime: string;
  lastModifyingUser?: { emailAddress?: string };
};

type Actor = { user?: { knownUser?: { personName?: string } } };
type Target = { driveItem?: { name?: string } };
type Action = {
  actor?: Actor;
  target?: Target;
  detail?: { create?: { upload?: object }; move?: object; edit?: object; rename?: object; permissionChange?: object };
};
type Page = {
  nextPageToken?: string;
  activities?: { actions?: Action[]; actors?: Actor[]; targets?: Target[] }[];
};

export type FamilySource = ReviewedSource;

type Policy = {
  folderId: string;
  approver: string;
  // The time a move must follow, given the file's own time.
  floor?: (time: string) => string;
  // Direct uploads before this time do not count.
  uploadsFrom?: number;
};

export function familyApproved(request: ReadRequest, file: FamilySource, week: string, approver: string,
  diagnose?: (code: string) => void) {
  return reviewerApproved(request, file, {
    folderId: REVIEW_FOLDER, approver, floor: time => familyApprovalFloor(week, time),
    uploadsFrom: week < FIRST_SCHOOL_WEEK ? undefined : Date.parse(week + 'T00:00:00+09:00'),
  }, diagnose);
}

// The reviewer approves a file by moving it into the folder or uploading it there.
// The reader sees only the approved folder. A direct upload needs positive
// CREATE/UPLOAD evidence, never just the absence of a MOVE.
// `diagnose` receives fixed codes only and never changes the decision.
export async function reviewerApproved(request: ReadRequest, file: ReviewedSource,
  { folderId, approver, floor = time => time, uploadsFrom }: Policy, diagnose?: (code: string) => void) {
  const deny = (code: string) => {
    diagnose?.(code);
    return false;
  };
  if (!/^people\/[\w-]+$/.test(approver) || file.parents?.length !== 1 || file.parents[0] !== folderId)
    return deny('SOURCE_NOT_ELIGIBLE');
  const pages: Page[] = [];
  let pageToken = '';
  do {
    if (pages.length >= 5) return deny('INCOMPLETE_ACTIVITY');
    const page: Page = await request('https://driveactivity.googleapis.com/v2/activity:query', {
      itemName: 'items/' + file.id, pageSize: 100, consolidationStrategy: { none: {} },
      filter: 'detail.action_detail_case:(CREATE MOVE EDIT RENAME)', ...(pageToken ? { pageToken } : {}),
    });
    if (!page || typeof page !== 'object' || Array.isArray(page) ||
        (Object.hasOwn(page, 'nextPageToken') && typeof page.nextPageToken !== 'string')) return deny('MALFORMED_ACTIVITY');
    pages.push(page);
    pageToken = page.nextPageToken || '';
  } while (pageToken);

  const context = { documentId: file.id, folderId, approver, complete: true };
  const move = evaluateApprovalMoves(pages, { ...context, modifiedTime: floor(file.modifiedTime) });
  if (move.approved) return true;
  if (move.reason !== 'NO_MOVE' && move.reason !== 'MODIFIED_NOT_BEFORE_MOVE') return deny(move.reason);

  // An owner may add the hymn link after upload. Do not infer authorship
  // from the folder, file name, or a later metadata edit by itself.
  if (file.lastModifyingUser?.emailAddress !== MCCHEYNE_AUTHOR_EMAIL)
    return deny(file.lastModifyingUser?.emailAddress ? 'LAST_EDITOR_MISMATCH' : 'LAST_EDITOR_HIDDEN');
  if (!Number.isFinite(Date.parse(file.createdTime))) return deny('SOURCE_NOT_ELIGIBLE');
  let uploads = 0;
  for (const page of pages) {
    for (const entry of page.activities ?? []) {
      for (const action of entry.actions ?? []) {
        const actor = Object.hasOwn(action, 'actor') ? action.actor : entry.actors?.length === 1 ? entry.actors[0] : null;
        const target = Object.hasOwn(action, 'target') ? action.target : entry.targets?.length === 1 ? entry.targets[0] : null;
        if (actor?.user?.knownUser?.personName !== approver || Object.keys(actor).length !== 1 ||
            Object.keys(actor.user).length !== 1 || target?.driveItem?.name !== 'items/' + file.id ||
            Object.keys(target).length !== 1) return deny('ACTIVITY_ACTOR_OR_TARGET_UNVERIFIED');
        const detail = action.detail;
        if (detail?.create) {
          if (!detail.create.upload || typeof detail.create.upload !== 'object' ||
              Array.isArray(detail.create.upload) || Object.keys(detail.create).length !== 1) return deny('CREATED_WITHOUT_UPLOAD');
          uploads++;
        // Uploading into a shared folder also records the access inherited from it.
        // It leaves the file itself unchanged, and the actor is already verified above.
        } else if (!detail?.move && !detail?.edit && !detail?.rename && !detail?.permissionChange)
          return deny('UNEXPECTED_ACTIVITY');
      }
    }
  }
  if (move.reason === 'NO_MOVE') {
    if (uploads !== 1) return deny('UPLOAD_EVIDENCE_MISSING');
    return uploadsFrom === undefined || Date.parse(file.createdTime) >= uploadsFrom ||
      deny('UPLOADED_BEFORE_SUNDAY');
  }
  // A later edit must still have a verified move into
  // this exact folder, after the applicable release boundary.
  const original = evaluateApprovalMoves(pages, { ...context, modifiedTime: floor(file.createdTime) });
  return original.approved || deny(original.reason);
}
