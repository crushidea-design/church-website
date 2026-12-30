import { createHash } from 'node:crypto';
import { getAuth } from 'firebase-admin/auth';
import type { DocumentSnapshot, Firestore, QueryDocumentSnapshot } from 'firebase-admin/firestore';
import {
  getAppDb, initializeFirebaseAdmin, isVerifiedOwner, jsonResponse, verifyRequestUser,
} from '../../netlify/functions/_shared/firebase-admin.mjs';
import { isHomeroom } from '../../src/lib/schoolHomerooms.js';

export const config = { path: '/api/school/roster-link' };
const histories = ['attendance', 'school_weekly', 'school_journey', 'bible_reading_year'] as const;
const maxRecords = 160; // three writes per record plus the link, member, target lock and roster row
type Actor = { uid: string; owner: boolean };
type RequestData = { childId: string; action: 'preview' | 'connect'; confirmation?: string };
type Identity = (uid: string) => Promise<{ disabled: boolean; email?: string }>;

class LinkError extends Error {
  constructor(code: string, readonly status = 409) { super(code); }
}

const safeId = (id: unknown): id is string =>
  typeof id === 'string' && /^[a-zA-Z0-9:_-]{1,200}$/.test(id);
const normalized = (name: unknown) => typeof name === 'string' ? name.normalize('NFC').replace(/\s+/g, '') : '';
const version = (doc: DocumentSnapshot) => [doc.ref.path, doc.updateTime?.seconds, doc.updateTime?.nanoseconds];

export async function linkRoster(db: Firestore, actor: Actor, input: RequestData, identity: Identity) {
  if (!safeId(input.childId) || !safeId(actor.uid) ||
      (input.action !== 'preview' && input.action !== 'connect') ||
      (input.action === 'connect' && !/^[a-f0-9]{64}$/.test(input.confirmation ?? ''))) {
    throw new LinkError('INVALID_REQUEST', 400);
  }
  const members = db.collection('next_generation_members');
  const children = db.collection('next_generation_children');
  const source = children.doc(input.childId);
  const archive = db.collection('_school_roster_links').doc(input.childId);

  return db.runTransaction(async tx => {
    if (!actor.owner) {
      const [site, school] = await tx.getAll(db.collection('users').doc(actor.uid), members.doc(actor.uid));
      if (site.get('role') !== 'admin' && !(school.get('role') === 'member' && school.get('isNextGenerationAdmin') === true))
        throw new LinkError('FORBIDDEN', 403);
    }
    const [child, previous] = await tx.getAll(source, archive);
    if (previous.exists) throw new LinkError('ALREADY_LINKED');
    const row = child.data();
    if (!row || row.kind !== 'proxy' || row.createdByAdmin !== true || row.careType !== 'teacher_assigned' ||
        row.linkedUid || !Array.isArray(row.parentUids) || row.parentUids.length > 10 || !isHomeroom(row.groupId) ||
        !normalized(row.displayName)) throw new LinkError('INVALID_ROSTER');

    // Only the school roster can grant access. Never infer a guardian from a
    // parent-editable summary, a sibling's name or an address entered at signup.
    const parentIds: string[] = row.parentUids;
    if (!parentIds.every(safeId) || new Set(parentIds).size !== parentIds.length)
      throw new LinkError('INVALID_GUARDIAN');
    const [roster, candidates] = await Promise.all([
      tx.get(children.select('displayName')),
      tx.get(members.where('role', '==', 'member').select('displayName', 'department', 'departments')),
    ]);
    const sameName = (d: QueryDocumentSnapshot) => normalized(d.get('displayName')) === normalized(row.displayName);
    const matches = candidates.docs.filter(d => {
      const roles = d.get('departments');
      return sameName(d) && (Array.isArray(roles) && roles.length ? roles.includes('학생') : d.get('department') === '학생');
    });
    if (matches.length > 1 || roster.docs.filter(sameName).length !== 1) throw new LinkError('AMBIGUOUS');
    if (!matches.length) throw new LinkError('NO_STUDENT');
    const uid = matches[0].id;
    if (!safeId(uid) || uid === input.childId) throw new LinkError('INVALID_ACCOUNT');
    const lock = db.collection('_school_roster_targets').doc(uid);
    const [student, linked] = await tx.getAll(members.doc(uid), lock);
    if (linked.exists) throw new LinkError('ALREADY_LINKED');
    const assigned = student.get('groupId');
    if (assigned && assigned !== row.groupId) throw new LinkError('CLASS_MISMATCH');
    const account = await identity(uid);
    if (account.disabled || !account.email) throw new LinkError('INVALID_ACCOUNT');

    const alreadyLinked = await tx.get(members.where('childIds', 'array-contains', uid));
    if (parentIds.length && alreadyLinked.docs.some(p => !parentIds.includes(p.id)))
      throw new LinkError('GUARDIAN_CONFLICT');
    const guardians = parentIds.length
      ? await tx.getAll(...parentIds.map(id => members.doc(id)))
      : alreadyLinked.docs;
    const emailKey = (v: unknown) => typeof v === 'string' ? v.trim().toLowerCase() : '';
    const declared = emailKey(student.get('parentEmail'));
    if (parentIds.length && declared && !guardians.some(p => emailKey(p.get('email')) === declared))
      throw new LinkError('GUARDIAN_CONFLICT');
    const family = guardians.map(p => {
      const roles = p.get('departments');
      const eligible = Array.isArray(roles) && roles.length ? roles.includes('학부모') : p.get('department') === '학부모';
      if (p.id === uid || p.get('role') !== 'member' || !eligible)
        throw new LinkError('INVALID_GUARDIAN');
      const proxy = p.get('proxyChildren') ?? [];
      const ids = p.get('childIds') ?? [];
      const names = p.get('childNames') ?? [];
      if (![proxy, ids, names].every(Array.isArray) ||
          proxy.some((c: { id?: string; name?: string }) => c?.id !== input.childId &&
            normalized(c?.name) === normalized(row.displayName)))
        throw new LinkError('GUARDIAN_CONFLICT');
      const childIds = Array.from(new Set([...ids.filter((id: string) => id !== input.childId), uid]));
      return {
        doc: p, label: String(p.get('displayName') || '이름 미등록'),
        update: {
          childIds, 'roleProfiles.parent.childIds': childIds,
          childNames: names.some((n: string) => normalized(n) === normalized(row.displayName))
            ? names : [...names, row.displayName],
          proxyChildren: proxy.filter((c: { id?: string }) => c?.id !== input.childId),
        },
      };
    }).sort((a, b) => a.doc.id.localeCompare(b.doc.id));

    const sets = await Promise.all(histories.map(name =>
      tx.get(db.collection('next_generation_' + name).where('studentUid', '==', input.childId).limit(maxRecords + 1))));
    if (sets.reduce((n, s) => n + s.size, 0) > maxRecords) throw new LinkError('TOO_MANY');
    const moves = sets.flatMap((set, i) => set.docs.map(doc => {
      const period = histories[i] === 'bible_reading_year' ? doc.get('year') : doc.get('weekKey');
      if (doc.id !== period + '_' + input.childId || !/^\d{4}(-\d{2}-\d{2})?$/.test(String(period)))
        throw new LinkError('INVALID_HISTORY');
      return { doc, target: doc.ref.parent.doc(period + '_' + uid), original: archive.collection(histories[i]).doc(doc.id) };
    }));
    // Never replace a student's check-in, promise, journey or reading entry.
    if (moves.length) {
      const current = await tx.getAll(...moves.map(m => m.target));
      if (current.some(d => d.exists)) throw new LinkError('OVERLAP');
    }
    const confirmation = createHash('sha256').update(JSON.stringify([
      actor.uid, version(child), version(student), account.email, family.map(p => version(p.doc)), moves.map(m => version(m.doc)),
    ])).digest('hex');
    const summary = {
      name: row.displayName, email: account.email, room: row.groupId, unassigned: !assigned,
      guardians: family.map(p => p.label),
      attendance: sets[0].size, weekly: sets[1].size, journey: sets[2].size, reading: sets[3].size,
    };
    if (input.action === 'preview') return { ...summary, confirmation };
    if (input.confirmation !== confirmation) throw new LinkError('CHANGED');

    // Admin SDK only. No client read/write rules on the originals or target lock.
    tx.create(archive, { original: row, studentUid: uid, linkedAt: new Date(), linkedBy: actor.uid, count: moves.length });
    tx.create(lock, { childId: input.childId });
    for (const { doc, target, original } of moves) {
      tx.create(original, doc.data());
      tx.create(target, { ...doc.data(), studentUid: uid });
      tx.delete(doc.ref);
    }
    if (parentIds.length) {
      for (const p of family) tx.update(p.doc.ref, p.update);
    }
    tx.update(student.ref, { groupId: row.groupId, 'roleProfiles.student.groupId': row.groupId });
    tx.delete(source);
    return { ...summary, connected: true };
  });
}

function respond(data: unknown, status = 200) {
  const response = jsonResponse(data, status);
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

export default async function schoolRosterLink(req: Request) {
  if (req.method !== 'POST') return respond({ code: 'METHOD_NOT_ALLOWED' }, 405);
  if (!req.headers.get('authorization')?.startsWith('Bearer ')) return respond({ code: 'AUTH_REQUIRED' }, 401);
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') return respond({ code: 'FORBIDDEN' }, 403);
  try {
    if (!initializeFirebaseAdmin()) return respond({ code: 'UNAVAILABLE' }, 503);
    const actor = await verifyRequestUser(req).catch(() => null);
    if (!actor?.uid) return respond({ code: 'AUTH_REQUIRED' }, 401);
    const payload = await req.json().catch(() => null);
    if (!payload || typeof payload !== 'object') throw new LinkError('INVALID_REQUEST', 400);
    const result = await linkRoster(getAppDb(), { uid: actor.uid, owner: isVerifiedOwner(actor) }, payload,
      uid => getAuth().getUser(uid));
    return respond(result);
  } catch (err) {
    if (err instanceof LinkError) return respond({ code: err.message }, err.status);
    if ((err as { code?: string })?.code === 'auth/user-not-found') return respond({ code: 'INVALID_ACCOUNT' }, 409);
    return respond({ code: 'UNAVAILABLE' }, 503);
  }
}
