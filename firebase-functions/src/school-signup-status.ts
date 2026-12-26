import { getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import {
  getAppDb, initializeFirebaseAdmin, isVerifiedOwner, jsonResponse, verifyRequestUser,
} from '../../netlify/functions/_shared/firebase-admin.mjs';

export const config = { path: '/api/school/signup-status' };

const starts = '_school_signup_starts';
const members = 'next_generation_members';
const windowMs = 30 * 86400000;
const limit = 100;

type Candidate = { uid: string; at: number; source: 'school' | 'unknown' };
type Account = { localId: string; createdAt: string; disabled?: boolean; providerUserInfo?: { providerId: string }[] };

function respond(data: unknown, status = 200) {
  const response = jsonResponse(data, status);
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

// No client-provided IDs, profile fields or roles. The membership document is
// authoritative even if the start request arrives after a completed signup.
async function syncStart(uid: string) {
  const db = getAppDb();
  const marker = db.collection(starts).doc(uid);
  await db.runTransaction(async tx => {
    const membership = await tx.get(db.collection(members).doc(uid));
    if (membership.exists) tx.delete(marker);
    else tx.set(marker, { openedAt: new Date() });
  });
}

// Only the verified site owner may check unassigned accounts. Request just
// recent account metadata, never a user export, password fields or provider IDs
// that identify the person. The verified token's audience is the Firebase project.
async function recentAccounts(project: string, cutoff: number) {
  const token = await getApp().options.credential?.getAccessToken();
  if (!token) throw Error('Auth unavailable');
  const url = new URL('https://identitytoolkit.googleapis.com/v1/projects/' + encodeURIComponent(project) + '/accounts:query');
  url.searchParams.set('fields', 'userInfo(localId,createdAt,disabled,providerUserInfo(providerId))');
  const response = await fetch(url, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token.access_token, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sortBy: 'CREATED_AT', order: 'DESC', limit: limit + 1 }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw Error('Auth unavailable');
  const data: { userInfo?: Account[] } = await response.json();
  const accounts = (data.userInfo ?? []).filter(a => Number(a.createdAt) >= cutoff);
  const candidates = accounts.slice(0, limit).filter(a => !a.disabled && a.localId && !a.localId.includes('/') &&
    a.providerUserInfo?.some(p => p.providerId === 'google.com' || p.providerId === 'password'));
  return { candidates, truncated: accounts.length > limit };
}

function maskedEmail(value: string) {
  const [local, domain] = value.split('@');
  if (!local || !domain) return '';
  return local.slice(0, Math.min(2, local.length - 1)) + '***@' + domain;
}

async function getIncomplete(ownerProject?: string) {
  const db = getAppDb();
  const cutoff = Date.now() - windowMs;
  const forms = await db.collection(starts).where('openedAt', '>=', new Date(cutoff))
    .orderBy('openedAt', 'desc').limit(limit + 1).get();
  const entries = new Map<string, Candidate>();
  for (const doc of forms.docs.slice(0, limit)) {
    entries.set(doc.id, { uid: doc.id, at: doc.get('openedAt').toMillis(), source: 'school' });
  }
  let truncated = forms.size > limit;
  let unknownUnavailable = false;
  if (ownerProject) {
    try {
      const recent = await recentAccounts(ownerProject, cutoff);
      truncated ||= recent.truncated;
      for (const a of recent.candidates) {
        if (!entries.has(a.localId)) entries.set(a.localId, {
          uid: a.localId, at: Number(a.createdAt), source: 'unknown',
        });
      }
    } catch {
      // Keep confirmed form starts available, without reporting a false zero.
      unknownUnavailable = true;
    }
  }

  const candidates = [...entries.values()];
  const refs = candidates.flatMap(c => {
    const ref = db.collection(members).doc(c.uid);
    return c.source === 'school' ? [ref] : [ref, db.collection('users').doc(c.uid)];
  });
  const existing = refs.length ? await db.getAll(...refs, { fieldMask: ['role'] }) : [];
  // Pending, approved and rejected applications are all final for this view.
  // Never infer an attempted school signup from an ordinary site membership.
  for (const doc of existing) if (doc.exists) entries.delete(doc.id);
  const missing = [...entries.values()];
  const rows = [];
  for (let i = 0; i < missing.length; i += limit) {
    const batch = missing.slice(i, i + limit).map(({ uid }) => ({ uid }));
    const { users } = await getAuth().getUsers(batch);
    for (const user of users) {
      const entry = entries.get(user.uid);
      if (!entry || user.disabled || !user.email ||
        isVerifiedOwner({ email: user.email, email_verified: user.emailVerified })) continue;
      rows.push({
        ...entry, name: user.displayName?.trim().slice(0, 60) || '',
        email: maskedEmail(user.email),
        provider: user.providerData.some(p => p.providerId === 'google.com') ? 'Google' : '이메일',
      });
    }
  }
  return { rows: rows.sort((a, b) => b.at - a.at), truncated, unknownUnavailable };
}

export default async function signupStatus(req: Request) {
  if (req.method !== 'GET' && req.method !== 'POST') return respond({ code: 'METHOD_NOT_ALLOWED' }, 405);
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') return respond({ code: 'FORBIDDEN' }, 403);
  if (!req.headers.get('authorization')?.startsWith('Bearer ')) return respond({ code: 'AUTH_REQUIRED' }, 401);
  try {
    if (!initializeFirebaseAdmin()) return respond({ code: 'UNAVAILABLE' }, 503);
    const user = await verifyRequestUser(req).catch(() => null);
    if (!user?.uid || user.uid.includes('/')) return respond({ code: 'AUTH_REQUIRED' }, 401);
    if (req.method === 'POST') {
      if (!user.email) return respond({ code: 'FORBIDDEN' }, 403);
      await syncStart(user.uid);
      return respond({ ok: true });
    }
    const owner = isVerifiedOwner(user);
    if (!owner) {
      const member = (await getAppDb().collection(members).doc(user.uid).get()).data();
      if (member?.role !== 'member' || member.isNextGenerationAdmin !== true) return respond({ code: 'FORBIDDEN' }, 403);
    }
    return respond(await getIncomplete(owner ? user.aud : undefined));
  } catch {
    return respond({ code: 'UNAVAILABLE' }, 503);
  }
}
