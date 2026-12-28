import { useEffect, useState } from 'react';
import { doc, onSnapshot, setDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';

import { DEFAULT_SCHOOL_IDENTITY, type SchoolIdentity } from './intro/identityDefaults';
export { SCHOOL_NAME, DEFAULT_SCHOOL_IDENTITY, type SchoolIdentity } from './intro/identityDefaults';

// `settings` is publicly readable and only the site admin can write it.
export const SCHOOL_IDENTITY_DOC = { collection: 'settings', id: 'sunday_school_identity' } as const;

const FIELDS = Object.keys(DEFAULT_SCHOOL_IDENTITY) as Array<keyof SchoolIdentity>;

/** Stored values win when they are non-empty strings; anything else falls back to the default. */
export function normalizeSchoolIdentity(data: unknown): SchoolIdentity {
  const source = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const result = { ...DEFAULT_SCHOOL_IDENTITY };
  for (const field of FIELDS) {
    const value = source[field];
    if (typeof value === 'string' && value.trim()) result[field] = value.trim();
  }
  return result;
}

export function useSchoolIdentity(): { identity: SchoolIdentity; loading: boolean; stored: boolean } {
  const [state, setState] = useState({ identity: DEFAULT_SCHOOL_IDENTITY, loading: true, stored: false });

  useEffect(() => {
    return onSnapshot(
      doc(db, SCHOOL_IDENTITY_DOC.collection, SCHOOL_IDENTITY_DOC.id),
      (snap) => {
        setState({ identity: normalizeSchoolIdentity(snap.data()), loading: false, stored: snap.exists() });
      },
      (err) => {
        console.error('Failed to load sunday school identity', err);
        setState({ identity: DEFAULT_SCHOOL_IDENTITY, loading: false, stored: false });
      },
    );
  }, []);

  return state;
}

export function saveSchoolIdentity(identity: SchoolIdentity) {
  const clean = Object.fromEntries(FIELDS.map((field) => [field, identity[field].trim()]));
  return setDoc(doc(db, SCHOOL_IDENTITY_DOC.collection, SCHOOL_IDENTITY_DOC.id), clean, { merge: true });
}
